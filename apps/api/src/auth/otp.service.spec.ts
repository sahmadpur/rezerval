import { createHash } from 'crypto';
import RedisMock from 'ioredis-mock';
import type Redis from 'ioredis';
import { Test, TestingModule } from '@nestjs/testing';
import { Locale, OtpPurpose } from '@prisma/client';
import { PrismaService } from '../core/prisma.service';
import { REDIS_CLIENT } from '../core/redis.module';
import { MailerService } from '../notifications/mailer.service';
import { OtpService, TooManyRequestsException } from './otp.service';

type MailerSendMock = jest.Mock<
  ReturnType<MailerService['send']>,
  Parameters<MailerService['send']>
>;

const TEST_EMAIL_DOMAIN = 'otp-service-test.rezerval.az';
const TEST_IP = '203.0.113.10';

function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@${TEST_EMAIL_DOMAIN}`;
}

function sentCode(mailerSend: MailerSendMock, callIndex = 0): string {
  const params = mailerSend.mock.calls[callIndex][3];
  return params.code as string;
}

describe('OtpService', () => {
  let service: OtpService;
  let prisma: PrismaService;
  let redis: Redis;
  let mailerSend: MailerSendMock;

  beforeAll(async () => {
    const send = jest.fn().mockResolvedValue(undefined) as MailerSendMock;
    const mailerStub = { send };

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        OtpService,
        PrismaService,
        { provide: REDIS_CLIENT, useValue: new RedisMock() },
        { provide: MailerService, useValue: mailerStub },
      ],
    }).compile();

    service = moduleRef.get(OtpService);
    prisma = moduleRef.get(PrismaService);
    redis = moduleRef.get(REDIS_CLIENT);
    mailerSend = send;
    await prisma.$connect();
  });

  beforeEach(async () => {
    // Fresh rate-limit counters per test -- tests share one Redis mock
    // instance (and some share TEST_IP) but must not interfere.
    await redis.flushall();
  });

  afterEach(async () => {
    mailerSend.mockClear();
    await prisma.otpCode.deleteMany({
      where: { email: { contains: TEST_EMAIL_DOMAIN } },
    });
    await prisma.user.deleteMany({
      where: { email: { contains: TEST_EMAIL_DOMAIN } },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('happy path: request() sends an otp_code email and verify() with the correct code returns true', async () => {
    const email = uniqueEmail('happy');

    await service.request(email, OtpPurpose.REGISTER, TEST_IP);

    expect(mailerSend).toHaveBeenCalledTimes(1);
    const [to, type, locale, params] = mailerSend.mock.calls[0];
    expect(to).toBe(email);
    expect(type).toBe('otp_code');
    expect(locale).toBe(Locale.az); // no User row -> default az
    expect(params.purpose).toBe(OtpPurpose.REGISTER);
    const code = sentCode(mailerSend);
    expect(code).toMatch(/^\d{6}$/);

    const result = await service.verify(email, OtpPurpose.REGISTER, code);
    expect(result).toBe(true);
  });

  it('throws TooManyRequestsException on the 4th request within 15 minutes (per email)', async () => {
    const email = uniqueEmail('rate-email');

    await service.request(email, OtpPurpose.LOGIN, '203.0.113.11');
    await service.request(email, OtpPurpose.LOGIN, '203.0.113.12');
    await service.request(email, OtpPurpose.LOGIN, '203.0.113.13');

    await expect(
      service.request(email, OtpPurpose.LOGIN, '203.0.113.14'),
    ).rejects.toThrow(TooManyRequestsException);
  });

  it('throws TooManyRequestsException on the 4th request within 15 minutes (per IP)', async () => {
    const ip = '203.0.113.20';

    await service.request(uniqueEmail('rate-ip-1'), OtpPurpose.LOGIN, ip);
    await service.request(uniqueEmail('rate-ip-2'), OtpPurpose.LOGIN, ip);
    await service.request(uniqueEmail('rate-ip-3'), OtpPurpose.LOGIN, ip);

    await expect(
      service.request(uniqueEmail('rate-ip-4'), OtpPurpose.LOGIN, ip),
    ).rejects.toThrow(TooManyRequestsException);
  });

  it('fails the 6th verify attempt even with the correct code (max 5 attempts)', async () => {
    const email = uniqueEmail('max-attempts');
    await service.request(email, OtpPurpose.LOGIN, TEST_IP);
    const code = sentCode(mailerSend);

    for (let i = 0; i < 5; i++) {
      const result = await service.verify(email, OtpPurpose.LOGIN, 'wrong1');
      expect(result).toBe(false);
    }

    const sixthAttempt = await service.verify(email, OtpPurpose.LOGIN, code);
    expect(sixthAttempt).toBe(false);
  });

  it('fails verification for an expired code', async () => {
    const email = uniqueEmail('expired');
    const code = '654321';
    const codeHash = createHash('sha256').update(code).digest('hex');

    await prisma.otpCode.create({
      data: {
        email,
        codeHash,
        purpose: OtpPurpose.RESET,
        expiresAt: new Date(Date.now() - 60 * 1000), // 1 min in the past
      },
    });

    const result = await service.verify(email, OtpPurpose.RESET, code);
    expect(result).toBe(false);
  });

  it('fails the second verify of an already-consumed code', async () => {
    const email = uniqueEmail('consumed');
    await service.request(email, OtpPurpose.LOGIN, TEST_IP);
    const code = sentCode(mailerSend);

    const first = await service.verify(email, OtpPurpose.LOGIN, code);
    expect(first).toBe(true);

    const second = await service.verify(email, OtpPurpose.LOGIN, code);
    expect(second).toBe(false);
  });

  it('peek() validates the code but does not consume it, so verify() still works afterwards', async () => {
    const email = uniqueEmail('peek-then-verify');
    await service.request(email, OtpPurpose.REGISTER, TEST_IP);
    const code = sentCode(mailerSend);

    const peek1 = await service.peek(email, OtpPurpose.REGISTER, code);
    expect(peek1).toBe(true);
    const peek2 = await service.peek(email, OtpPurpose.REGISTER, code);
    expect(peek2).toBe(true);

    const verified = await service.verify(email, OtpPurpose.REGISTER, code);
    expect(verified).toBe(true);

    // Now that verify() consumed it, both peek() and verify() fail.
    const peekAfterConsume = await service.peek(
      email,
      OtpPurpose.REGISTER,
      code,
    );
    expect(peekAfterConsume).toBe(false);
    const verifyAfterConsume = await service.verify(
      email,
      OtpPurpose.REGISTER,
      code,
    );
    expect(verifyAfterConsume).toBe(false);
  });

  it('peek() with a wrong code still counts toward the 5-attempt limit', async () => {
    const email = uniqueEmail('peek-attempts');
    await service.request(email, OtpPurpose.REGISTER, TEST_IP);
    const code = sentCode(mailerSend);

    for (let i = 0; i < 5; i++) {
      const result = await service.peek(email, OtpPurpose.REGISTER, 'wrong1');
      expect(result).toBe(false);
    }

    // 6th attempt (with the correct code) is rejected purely on attempt count.
    const sixthAttempt = await service.peek(email, OtpPurpose.REGISTER, code);
    expect(sixthAttempt).toBe(false);
  });

  it('invalidates prior unconsumed codes for the same email+purpose on a new request', async () => {
    const email = uniqueEmail('supersede');
    await service.request(email, OtpPurpose.LOGIN, TEST_IP);
    const firstCode = sentCode(mailerSend);

    await service.request(email, OtpPurpose.LOGIN, TEST_IP);
    const secondCode = sentCode(mailerSend, 1);

    const firstStillWorks = await service.verify(
      email,
      OtpPurpose.LOGIN,
      firstCode,
    );
    expect(firstStillWorks).toBe(false);

    const secondWorks = await service.verify(
      email,
      OtpPurpose.LOGIN,
      secondCode,
    );
    expect(secondWorks).toBe(true);
  });
});

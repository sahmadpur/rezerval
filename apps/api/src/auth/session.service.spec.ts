import { createHash } from 'crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../core/prisma.service';
import { SessionService } from './session.service';

const TEST_EMAIL_DOMAIN = 'session-service-test.rezerval.az';

describe('SessionService', () => {
  let service: SessionService;
  let prisma: PrismaService;
  let userId: string;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [SessionService, PrismaService],
    }).compile();

    service = moduleRef.get(SessionService);
    prisma = moduleRef.get(PrismaService);
    await prisma.$connect();

    const user = await prisma.user.create({
      data: {
        email: `owner-${Date.now()}@${TEST_EMAIL_DOMAIN}`,
        fullName: 'Session Test User',
        roles: ['CUSTOMER'],
      },
    });
    userId = user.id;
  });

  afterEach(async () => {
    await prisma.session.deleteMany({ where: { userId } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { contains: TEST_EMAIL_DOMAIN } },
    });
    await prisma.$disconnect();
  });

  it('issue() stores only the SHA-256 hash of the token, never the token itself', async () => {
    const { token } = await service.issue(userId, false);

    const tokenHash = createHash('sha256').update(token).digest('hex');
    const row = await prisma.session.findUnique({ where: { tokenHash } });

    expect(row).not.toBeNull();
    expect(row!.tokenHash).not.toBe(token);
  });

  it('issue(rememberMe=false) expires in ~24h; issue(rememberMe=true) expires in ~30d', async () => {
    const short = await service.issue(userId, false);
    const shortHours =
      (short.expiresAt.getTime() - Date.now()) / (1000 * 60 * 60);
    expect(shortHours).toBeGreaterThan(23.9);
    expect(shortHours).toBeLessThan(24.1);

    const long = await service.issue(userId, true);
    const longDays =
      (long.expiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
    expect(longDays).toBeGreaterThan(29.9);
    expect(longDays).toBeLessThan(30.1);
  });

  it('findValid() returns the session+user for a valid token, null for an unknown one', async () => {
    const { token } = await service.issue(userId, false);

    const found = await service.findValid(token);
    expect(found).not.toBeNull();
    expect(found!.userId).toBe(userId);
    expect(found!.user.id).toBe(userId);

    const notFound = await service.findValid('not-a-real-token');
    expect(notFound).toBeNull();
  });

  it('findValid() returns null for an expired session', async () => {
    const token = 'expired-token-fixture';
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await prisma.session.create({
      data: {
        tokenHash,
        userId,
        expiresAt: new Date(Date.now() - 1000),
      },
    });

    const found = await service.findValid(token);
    expect(found).toBeNull();
  });

  it('revoke() deletes the session so findValid() no longer finds it', async () => {
    const { token } = await service.issue(userId, false);
    expect(await service.findValid(token)).not.toBeNull();

    await service.revoke(token);

    expect(await service.findValid(token)).toBeNull();
  });

  it('revokeAllForUser() deletes every session for that user', async () => {
    const a = await service.issue(userId, false);
    const b = await service.issue(userId, true);

    await service.revokeAllForUser(userId);

    expect(await service.findValid(a.token)).toBeNull();
    expect(await service.findValid(b.token)).toBeNull();
  });

  it('issue() records impersonatedByAdminId when provided', async () => {
    const admin = await prisma.user.create({
      data: {
        email: `admin-${Date.now()}@${TEST_EMAIL_DOMAIN}`,
        fullName: 'Session Test Admin',
        roles: ['ADMIN'],
      },
    });

    const { token } = await service.issue(userId, false, admin.id);
    const found = await service.findValid(token);

    expect(found!.impersonatedByAdminId).toBe(admin.id);

    await prisma.user.delete({ where: { id: admin.id } });
  });
});

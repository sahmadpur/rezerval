import type { Server } from 'http';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type Redis from 'ioredis';
import { AppModule } from '../app.module';
import { REDIS_CLIENT } from '../core/redis.module';
import { PrismaService } from '../core/prisma.service';
import { MailerService } from '../notifications/mailer.service';
import { CLOCK, type Clock } from './clock';
import { slugify } from './slug.util';

const TEST_EMAIL_DOMAIN = 'businesses-reg-e2e-test.rezerval.az';
const PASSWORD = 'Password123!';

type MailerSendMock = jest.Mock<
  ReturnType<MailerService['send']>,
  Parameters<MailerService['send']>
>;

type ApiErrorBody = {
  statusCode: number;
  error: string;
  message: string;
  details?: unknown;
};

type RegisterResponseBody = { business: { id: string; slug: string } };
type OwnerDtoResponseBody = {
  publicName: string;
  voen: string;
  city: string;
  descriptionAz: string | null;
  cancellationPolicyHours: number;
  requireCustomerFin: boolean;
  workingHours: unknown[];
};

function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@${TEST_EMAIL_DOMAIN}`;
}

function lastSentCode(mailerSend: MailerSendMock): string {
  const calls = mailerSend.mock.calls;
  const params = calls[calls.length - 1][3];
  return params.code as string;
}

let publicNameCounter = 0;
/** A unique, human-looking business name -- avoids slug collisions across tests running against the shared dev DB. */
function uniquePublicName(label: string): string {
  publicNameCounter += 1;
  return `${label} ${Date.now()}-${publicNameCounter}`;
}

/** A full, valid `businessRegistrationSchema` payload; override fields as needed per test. */
function validBusinessPayload(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    publicName: uniquePublicName('Test Business'),
    legalName: 'Test Business MMC',
    voen: '1234567890',
    legalForm: 'MMC',
    category: 'BARBER',
    contactFullName: 'Test Contact',
    phone: '+994501234567',
    email: 'contact@test-business.example',
    city: 'Baku',
    street: 'Test street 1',
    requireCustomerFin: false,
    autoConfirmBookings: true,
    cancellationPolicyHours: 2,
    plan: 'STANDARD',
    services: [
      { nameAz: 'Saç kəsimi', durationMin: 30, priceAzn: 15, bufferMin: 0 },
    ],
    workingHours: [{ weekday: 0, startMin: 540, endMin: 1080 }],
    ...overrides,
  };
}

describe('Businesses registration + owner settings (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  let mailerSend: MailerSendMock;
  let fixedClock: { current: Date };

  beforeAll(async () => {
    const send = jest.fn().mockResolvedValue(undefined) as MailerSendMock;
    fixedClock = { current: new Date() };
    const clock: Clock = { now: () => fixedClock.current };

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MailerService)
      .useValue({ send })
      .overrideProvider(CLOCK)
      .useValue(clock)
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();

    prisma = moduleRef.get(PrismaService);
    redis = moduleRef.get(REDIS_CLIENT);
    mailerSend = send;
  });

  function httpServer(): Server {
    return app.getHttpServer() as Server;
  }

  beforeEach(async () => {
    // Fresh OTP request-rate-limit counters per test -- otherwise the
    // shared per-IP limit (3 requests/15min) trips across tests, since
    // supertest requests all originate from the same loopback IP (see
    // auth.e2e-spec.ts precedent). Several tests here register more than
    // one user (multiple owners), so this matters even more here.
    await redis.flushall();
    mailerSend.mockClear();
    fixedClock.current = new Date();
  });

  afterAll(async () => {
    await prisma.business.deleteMany({
      where: { owner: { email: { contains: TEST_EMAIL_DOMAIN } } },
    });
    await prisma.session.deleteMany({
      where: { user: { email: { contains: TEST_EMAIL_DOMAIN } } },
    });
    await prisma.otpCode.deleteMany({
      where: { email: { contains: TEST_EMAIL_DOMAIN } },
    });
    await prisma.user.deleteMany({
      where: { email: { contains: TEST_EMAIL_DOMAIN } },
    });
    await app.close();
  });

  /** Registers + logs in a fresh CUSTOMER user; returns an authenticated supertest agent (cookies persist across its requests). */
  async function newAuthenticatedAgent(
    label: string,
  ): Promise<{ agent: ReturnType<typeof request.agent>; email: string }> {
    const email = uniqueEmail(label);
    const server = httpServer();

    await request(server)
      .post('/api/v1/auth/register/start')
      .send({ email })
      .expect(204);
    const code = lastSentCode(mailerSend);
    await request(server)
      .post('/api/v1/auth/register/complete')
      .send({
        email,
        code,
        password: PASSWORD,
        fullName: 'Owner Test User',
        phone: '+994501234567',
        preferredLanguage: 'az',
      })
      .expect(200);

    const agent = request.agent(server);
    await agent
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    return { agent, email };
  }

  it('registers a business end-to-end: creates Business + Services + Staff/StaffService + WorkingHours + Subscription atomically, grants BUSINESS_OWNER, and audit-logs', async () => {
    const { agent, email } = await newAuthenticatedAgent('happy-path');

    const payload = validBusinessPayload({
      publicName: 'Səlim Bərbər',
      services: [
        { nameAz: 'Saç kəsimi', durationMin: 30, priceAzn: 15, bufferMin: 5 },
        { nameAz: 'Saqqal', durationMin: 20, priceAzn: 10, bufferMin: 0 },
      ],
      workingHours: [
        {
          weekday: 0,
          startMin: 540,
          endMin: 1080,
          breakStartMin: 780,
          breakEndMin: 840,
        },
        { weekday: 1, startMin: 540, endMin: 1080 },
      ],
      staff: [{ name: 'Elvin', serviceIndexes: [0, 1] }],
    });

    const res = await agent
      .post('/api/v1/businesses')
      .send(payload)
      .expect(201);

    expect(res.body as RegisterResponseBody).toEqual({
      business: { id: expect.any(String) as string, slug: 'selim-berber' },
    });
    const businessId = (res.body as RegisterResponseBody).business.id;

    const business = await prisma.business.findUnique({
      where: { id: businessId },
    });
    expect(business).not.toBeNull();
    expect(business!.slug).toBe('selim-berber');
    expect(business!.status).toBe('ACTIVE');

    const services = await prisma.service.findMany({ where: { businessId } });
    expect(services).toHaveLength(2);

    const staff = await prisma.staffMember.findMany({
      where: { businessId },
      include: { services: true },
    });
    expect(staff).toHaveLength(1);
    expect(staff[0].name).toBe('Elvin');
    expect(staff[0].services).toHaveLength(2);

    const hours = await prisma.workingHours.findMany({ where: { businessId } });
    expect(hours).toHaveLength(2);

    const subscription = await prisma.subscription.findUnique({
      where: { businessId },
    });
    expect(subscription).not.toBeNull();
    expect(subscription!.plan).toBe('STANDARD');
    expect(subscription!.status).toBe('TRIAL');

    const user = await prisma.user.findUnique({ where: { email } });
    expect(user!.roles).toContain('BUSINESS_OWNER');

    const auditRow = await prisma.auditLog.findFirst({
      where: { action: 'business.register', targetId: businessId },
    });
    expect(auditRow).not.toBeNull();
    expect(auditRow!.actorId).toBe(user!.id);
  });

  it('computes trial fields from a fixed clock: registering at 2026-01-17 (Baku) yields trialEndsAt 2026-04-17, billingAnchorDay 17, currentPeriodEnd 2026-02-17', async () => {
    const { agent } = await newAuthenticatedAgent('trial-dates');
    // 12:00 in Asia/Baku (UTC+4, no DST) on 2026-01-17.
    fixedClock.current = new Date('2026-01-17T08:00:00.000Z');

    const res = await agent
      .post('/api/v1/businesses')
      .send(
        validBusinessPayload({
          publicName: uniquePublicName('Trial Dates Salon'),
        }),
      )
      .expect(201);

    const subscription = await prisma.subscription.findUnique({
      where: { businessId: (res.body as RegisterResponseBody).business.id },
    });
    expect(subscription!.billingAnchorDay).toBe(17);
    expect(subscription!.trialEndsAt.toISOString()).toBe(
      '2026-04-17T08:00:00.000Z',
    );
    expect(subscription!.currentPeriodEnd.toISOString()).toBe(
      '2026-02-17T08:00:00.000Z',
    );
  });

  it('rolls back the whole transaction when a staff member references an out-of-range service index (400, nothing persisted)', async () => {
    const { agent } = await newAuthenticatedAgent('bad-staff-index');
    const publicName = uniquePublicName('Rollback Salon');

    const res = await agent
      .post('/api/v1/businesses')
      .send(
        validBusinessPayload({
          publicName,
          services: [
            {
              nameAz: 'Saç kəsimi',
              durationMin: 30,
              priceAzn: 15,
              bufferMin: 0,
            },
          ],
          staff: [{ name: 'Ghost', serviceIndexes: [5] }],
        }),
      )
      .expect(400);

    expect((res.body as ApiErrorBody).statusCode).toBe(400);

    const business = await prisma.business.findFirst({ where: { publicName } });
    expect(business).toBeNull();
    const orphanServices = await prisma.service.findMany({
      where: { nameAz: 'Saç kəsimi', business: { publicName } },
    });
    expect(orphanServices).toHaveLength(0);
  });

  it('assigns collision-suffixed slugs (-2, -3, ...) when publicName transliterates to an existing slug', async () => {
    const first = await newAuthenticatedAgent('collision-1');
    const second = await newAuthenticatedAgent('collision-2');
    const third = await newAuthenticatedAgent('collision-3');
    const publicName = uniquePublicName('Collision Salon');
    const expectedBase = slugify(publicName);

    const res1 = await first.agent
      .post('/api/v1/businesses')
      .send(validBusinessPayload({ publicName }))
      .expect(201);
    expect((res1.body as RegisterResponseBody).business.slug).toBe(
      expectedBase,
    );

    const res2 = await second.agent
      .post('/api/v1/businesses')
      .send(validBusinessPayload({ publicName }))
      .expect(201);
    expect((res2.body as RegisterResponseBody).business.slug).toBe(
      `${expectedBase}-2`,
    );

    const res3 = await third.agent
      .post('/api/v1/businesses')
      .send(validBusinessPayload({ publicName }))
      .expect(201);
    expect((res3.body as RegisterResponseBody).business.slug).toBe(
      `${expectedBase}-3`,
    );
  });

  it('rejects a second business for a user who already owns one (409)', async () => {
    const { agent } = await newAuthenticatedAgent('second-business');

    await agent
      .post('/api/v1/businesses')
      .send(validBusinessPayload({ publicName: uniquePublicName('First Biz') }))
      .expect(201);

    const res = await agent
      .post('/api/v1/businesses')
      .send(
        validBusinessPayload({ publicName: uniquePublicName('Second Biz') }),
      )
      .expect(409);
    expect((res.body as ApiErrorBody).statusCode).toBe(409);
  });

  it('maps a raced registration -- DB-level Business.ownerId unique violation, past the findFirst pre-check -- to 409, not a 500', async () => {
    const { agent, email } = await newAuthenticatedAgent('owner-race');
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });

    // Simulates the race window the pre-check can't close: a conflicting
    // Business row already exists for this owner (as if a concurrent
    // request won), but `findFirst` is stubbed to miss it once, forcing
    // `register()` down to the real DB-constraint P2002 catch this test
    // exists to prove (Task 2.1 review fix: `Business.ownerId` is now
    // `@unique`).
    const racingBusiness = await prisma.business.create({
      data: {
        ownerId: user.id,
        slug: `race-winner-${Date.now()}`,
        publicName: 'Race Winner',
        legalName: 'Race Winner MMC',
        voen: '1234567890',
        legalForm: 'MMC',
        category: 'BARBER',
        contactFullName: 'Race Contact',
        phone: '+994501234567',
        email: 'race@example.com',
        city: 'Baku',
        street: 'Race street 1',
      },
    });
    const findFirstSpy = jest
      .spyOn(prisma.business, 'findFirst')
      .mockResolvedValueOnce(null);

    try {
      const res = await agent
        .post('/api/v1/businesses')
        .send(
          validBusinessPayload({ publicName: uniquePublicName('Race Loser') }),
        )
        .expect(409);
      expect((res.body as ApiErrorBody).statusCode).toBe(409);
    } finally {
      findFirstSpy.mockRestore();
    }

    // The "loser" left nothing behind -- only the pre-existing business remains.
    const businesses = await prisma.business.findMany({
      where: { ownerId: user.id },
    });
    expect(businesses).toHaveLength(1);
    expect(businesses[0].id).toBe(racingBusiness.id);
  });

  it('requires authentication to register a business (401 without a session)', async () => {
    await request(httpServer())
      .post('/api/v1/businesses')
      .send(validBusinessPayload())
      .expect(401);
  });

  it('GET /businesses/mine returns 403 for an authenticated user who owns no business', async () => {
    const { agent } = await newAuthenticatedAgent('no-business');
    await agent.get('/api/v1/businesses/mine').expect(403);
  });

  it('GET /businesses/mine returns 401 without a session', async () => {
    await request(httpServer()).get('/api/v1/businesses/mine').expect(401);
  });

  it('GET /businesses/mine returns the full owned business incl. services/staff/hours/subscription', async () => {
    const { agent } = await newAuthenticatedAgent('get-mine');
    const publicName = uniquePublicName('Get Mine Salon');

    await agent
      .post('/api/v1/businesses')
      .send(
        validBusinessPayload({
          publicName,
          staff: [{ name: 'Rena', serviceIndexes: [0] }],
        }),
      )
      .expect(201);

    const res = await agent.get('/api/v1/businesses/mine').expect(200);
    const body = res.body as OwnerDtoResponseBody & {
      services: Array<{ nameAz: string }>;
      staff: Array<{ name: string }>;
      subscription: { plan: string; status: string };
    };

    expect(body.publicName).toBe(publicName);
    expect(body.services[0].nameAz).toBe('Saç kəsimi');
    expect(body.staff[0].name).toBe('Rena');
    expect(body.subscription.plan).toBe('STANDARD');
    expect(body.subscription.status).toBe('TRIAL');
    expect(body.workingHours).toHaveLength(1);
  });

  it('PATCH /businesses/mine updates editable settings and persists them', async () => {
    const { agent } = await newAuthenticatedAgent('patch-settings');
    await agent
      .post('/api/v1/businesses')
      .send(
        validBusinessPayload({ publicName: uniquePublicName('Patch Salon') }),
      )
      .expect(201);

    const res = await agent
      .patch('/api/v1/businesses/mine')
      .send({
        descriptionAz: 'Yeni təsvir',
        cancellationPolicyHours: 6,
        requireCustomerFin: true,
        city: 'Ganja',
      })
      .expect(200);

    expect(res.body).toMatchObject({
      descriptionAz: 'Yeni təsvir',
      cancellationPolicyHours: 6,
      requireCustomerFin: true,
      city: 'Ganja',
    });
  });

  it('PATCH /businesses/mine rejects a restricted field (voen) with 400 and leaves data unchanged', async () => {
    const { agent } = await newAuthenticatedAgent('patch-restricted');
    await agent
      .post('/api/v1/businesses')
      .send(
        validBusinessPayload({
          publicName: uniquePublicName('Restricted Patch Salon'),
        }),
      )
      .expect(201);

    const res = await agent
      .patch('/api/v1/businesses/mine')
      .send({ voen: '9999999999' })
      .expect(400);
    expect((res.body as ApiErrorBody).statusCode).toBe(400);

    const mine = await agent.get('/api/v1/businesses/mine').expect(200);
    expect((mine.body as OwnerDtoResponseBody).voen).toBe('1234567890');
  });

  it('PATCH /businesses/mine requires an owned business (403 without one)', async () => {
    const { agent } = await newAuthenticatedAgent('patch-no-business');
    await agent
      .patch('/api/v1/businesses/mine')
      .send({ cancellationPolicyHours: 3 })
      .expect(403);
  });
});

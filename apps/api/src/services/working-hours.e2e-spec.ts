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

const TEST_EMAIL_DOMAIN = 'working-hours-e2e-test.rezerval.az';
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

function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@${TEST_EMAIL_DOMAIN}`;
}

function lastSentCode(mailerSend: MailerSendMock): string {
  const calls = mailerSend.mock.calls;
  const params = calls[calls.length - 1][3];
  return params.code as string;
}

let publicNameCounter = 0;
function uniquePublicName(label: string): string {
  publicNameCounter += 1;
  return `${label} ${Date.now()}-${publicNameCounter}`;
}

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
    // No businessHours seeded via registration for these tests: start from
    // an empty set, except where a test's overrides say otherwise.
    workingHours: [],
    ...overrides,
  };
}

describe('Working hours replace (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  let mailerSend: MailerSendMock;

  beforeAll(async () => {
    const send = jest.fn().mockResolvedValue(undefined) as MailerSendMock;

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MailerService)
      .useValue({ send })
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
    await redis.flushall();
    mailerSend.mockClear();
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

  async function ownerWithBusiness(
    label: string,
    overrides: Record<string, unknown> = {},
  ): Promise<{
    agent: ReturnType<typeof request.agent>;
    businessId: string;
    serviceId: string;
  }> {
    const { agent } = await newAuthenticatedAgent(label);
    const res = await agent
      .post('/api/v1/businesses')
      .send(validBusinessPayload(overrides))
      .expect(201);
    const businessId = (res.body as { business: { id: string } }).business.id;
    const service = await prisma.service.findFirstOrThrow({
      where: { businessId },
    });
    return { agent, businessId, serviceId: service.id };
  }

  it('replaces business-level working hours atomically: PUT twice, second call replaces the first (counts + values)', async () => {
    const { agent, businessId } = await ownerWithBusiness('replace-twice');

    await agent
      .put('/api/v1/working-hours')
      .send({
        businessHours: [
          { weekday: 0, startMin: 540, endMin: 1080 },
          { weekday: 1, startMin: 540, endMin: 1080 },
        ],
        staffOverrides: [],
      })
      .expect(200);

    let rows = await prisma.workingHours.findMany({
      where: { businessId, staffId: null },
    });
    expect(rows).toHaveLength(2);

    await agent
      .put('/api/v1/working-hours')
      .send({
        businessHours: [
          {
            weekday: 2,
            startMin: 600,
            endMin: 1000,
            breakStartMin: 720,
            breakEndMin: 780,
          },
        ],
        staffOverrides: [],
      })
      .expect(200);

    rows = await prisma.workingHours.findMany({
      where: { businessId, staffId: null },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      weekday: 2,
      startMin: 600,
      endMin: 1000,
      breakStartMin: 720,
      breakEndMin: 780,
    });
  });

  it('replaces per-staff override hours atomically, independent of businessHours', async () => {
    const { agent, businessId, serviceId } =
      await ownerWithBusiness('replace-staff');
    const staffRes = await agent
      .post('/api/v1/staff')
      .send({ name: 'Elvin', serviceIds: [serviceId] })
      .expect(201);
    const staffId = (staffRes.body as { id: string }).id;

    await agent
      .put('/api/v1/working-hours')
      .send({
        businessHours: [{ weekday: 0, startMin: 540, endMin: 1080 }],
        staffOverrides: [
          {
            staffId,
            hours: [
              { weekday: 0, startMin: 600, endMin: 900 },
              { weekday: 1, startMin: 600, endMin: 900 },
            ],
          },
        ],
      })
      .expect(200);

    let staffRows = await prisma.workingHours.findMany({ where: { staffId } });
    expect(staffRows).toHaveLength(2);
    let businessRows = await prisma.workingHours.findMany({
      where: { businessId, staffId: null },
    });
    expect(businessRows).toHaveLength(1);

    await agent
      .put('/api/v1/working-hours')
      .send({
        businessHours: [{ weekday: 0, startMin: 540, endMin: 1080 }],
        staffOverrides: [
          { staffId, hours: [{ weekday: 3, startMin: 660, endMin: 960 }] },
        ],
      })
      .expect(200);

    staffRows = await prisma.workingHours.findMany({ where: { staffId } });
    expect(staffRows).toHaveLength(1);
    expect(staffRows[0]).toMatchObject({
      weekday: 3,
      startMin: 660,
      endMin: 960,
    });
    businessRows = await prisma.workingHours.findMany({
      where: { businessId, staffId: null },
    });
    expect(businessRows).toHaveLength(1);
  });

  it('true full-state replace: a staffId with a prior override that is omitted from a later PUT has its rows deleted (falls back to business hours)', async () => {
    const { agent, businessId, serviceId } = await ownerWithBusiness(
      'omit-staff-override',
    );
    const staffRes = await agent
      .post('/api/v1/staff')
      .send({ name: 'Elvin', serviceIds: [serviceId] })
      .expect(201);
    const staffId = (staffRes.body as { id: string }).id;

    await agent
      .put('/api/v1/working-hours')
      .send({
        businessHours: [{ weekday: 0, startMin: 540, endMin: 1080 }],
        staffOverrides: [
          { staffId, hours: [{ weekday: 0, startMin: 600, endMin: 900 }] },
        ],
      })
      .expect(200);

    let staffRows = await prisma.workingHours.findMany({ where: { staffId } });
    expect(staffRows).toHaveLength(1);

    // Second PUT's payload omits `staffId` entirely (not `{staffId, hours:
    // []}` -- genuinely absent, as the settings UI would send after a user
    // removes that staff member's custom hours). The prior override rows
    // for `staffId` must be gone, and the new businessHours must be
    // exactly what was sent.
    await agent
      .put('/api/v1/working-hours')
      .send({
        businessHours: [{ weekday: 1, startMin: 480, endMin: 1020 }],
        staffOverrides: [],
      })
      .expect(200);

    staffRows = await prisma.workingHours.findMany({ where: { staffId } });
    expect(staffRows).toHaveLength(0);

    const businessRows = await prisma.workingHours.findMany({
      where: { businessId, staffId: null },
    });
    expect(businessRows).toHaveLength(1);
    expect(businessRows[0]).toMatchObject({
      weekday: 1,
      startMin: 480,
      endMin: 1020,
    });
  });

  it('`staffOverrides: []` clears every staff-level override for the business, leaving only businessHours', async () => {
    const { agent, businessId, serviceId } = await ownerWithBusiness(
      'clear-all-overrides',
    );
    const staffARes = await agent
      .post('/api/v1/staff')
      .send({ name: 'Staff A', serviceIds: [serviceId] })
      .expect(201);
    const staffAId = (staffARes.body as { id: string }).id;
    const staffBRes = await agent
      .post('/api/v1/staff')
      .send({ name: 'Staff B', serviceIds: [serviceId] })
      .expect(201);
    const staffBId = (staffBRes.body as { id: string }).id;

    await agent
      .put('/api/v1/working-hours')
      .send({
        businessHours: [{ weekday: 0, startMin: 540, endMin: 1080 }],
        staffOverrides: [
          {
            staffId: staffAId,
            hours: [{ weekday: 0, startMin: 600, endMin: 900 }],
          },
          {
            staffId: staffBId,
            hours: [{ weekday: 1, startMin: 600, endMin: 900 }],
          },
        ],
      })
      .expect(200);

    expect(
      await prisma.workingHours.findMany({ where: { staffId: staffAId } }),
    ).toHaveLength(1);
    expect(
      await prisma.workingHours.findMany({ where: { staffId: staffBId } }),
    ).toHaveLength(1);

    await agent
      .put('/api/v1/working-hours')
      .send({
        businessHours: [{ weekday: 0, startMin: 540, endMin: 1080 }],
        staffOverrides: [],
      })
      .expect(200);

    expect(
      await prisma.workingHours.findMany({ where: { staffId: staffAId } }),
    ).toHaveLength(0);
    expect(
      await prisma.workingHours.findMany({ where: { staffId: staffBId } }),
    ).toHaveLength(0);
    const businessRows = await prisma.workingHours.findMany({
      where: { businessId, staffId: null },
    });
    expect(businessRows).toHaveLength(1);
  });

  it('rejects a row with a break outside the working window (400) and leaves prior hours unchanged', async () => {
    const { agent, businessId } = await ownerWithBusiness('invalid-break');

    await agent
      .put('/api/v1/working-hours')
      .send({
        businessHours: [{ weekday: 0, startMin: 540, endMin: 1080 }],
        staffOverrides: [],
      })
      .expect(200);

    const res = await agent
      .put('/api/v1/working-hours')
      .send({
        businessHours: [
          {
            weekday: 1,
            startMin: 540,
            endMin: 1080,
            // break starts before the window opens -- invalid.
            breakStartMin: 100,
            breakEndMin: 700,
          },
        ],
        staffOverrides: [],
      })
      .expect(400);
    expect((res.body as ApiErrorBody).statusCode).toBe(400);

    const rows = await prisma.workingHours.findMany({
      where: { businessId, staffId: null },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ weekday: 0, startMin: 540, endMin: 1080 });
  });

  it("rejects a staffOverrides.staffId that does not belong to the caller's business (400), leaves hours unchanged", async () => {
    const other = await ownerWithBusiness('other-biz');
    const otherStaffRes = await other.agent
      .post('/api/v1/staff')
      .send({ name: 'Foreign', serviceIds: [other.serviceId] })
      .expect(201);
    const foreignStaffId = (otherStaffRes.body as { id: string }).id;

    const { agent, businessId } = await ownerWithBusiness('caller-biz');
    await agent
      .put('/api/v1/working-hours')
      .send({
        businessHours: [{ weekday: 0, startMin: 540, endMin: 1080 }],
        staffOverrides: [],
      })
      .expect(200);

    const res = await agent
      .put('/api/v1/working-hours')
      .send({
        businessHours: [{ weekday: 1, startMin: 540, endMin: 1080 }],
        staffOverrides: [
          {
            staffId: foreignStaffId,
            hours: [{ weekday: 0, startMin: 540, endMin: 1080 }],
          },
        ],
      })
      .expect(400);
    expect((res.body as ApiErrorBody).statusCode).toBe(400);

    const rows = await prisma.workingHours.findMany({
      where: { businessId, staffId: null },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ weekday: 0, startMin: 540, endMin: 1080 });
  });

  it('requires an owned business (403) and authentication (401)', async () => {
    await request(httpServer())
      .put('/api/v1/working-hours')
      .send({ businessHours: [], staffOverrides: [] })
      .expect(401);

    const { agent } = await newAuthenticatedAgent('no-business');
    await agent
      .put('/api/v1/working-hours')
      .send({ businessHours: [], staffOverrides: [] })
      .expect(403);
  });
});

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

const TEST_EMAIL_DOMAIN = 'staff-e2e-test.rezerval.az';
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

type StaffDtoBody = {
  id: string;
  name: string;
  isActive: boolean;
  serviceIds: string[];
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
      { nameAz: 'Saqqal', durationMin: 20, priceAzn: 10, bufferMin: 0 },
    ],
    workingHours: [{ weekday: 0, startMin: 540, endMin: 1080 }],
    ...overrides,
  };
}

describe('Staff CRUD (e2e)', () => {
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
    await prisma.booking.deleteMany({
      where: {
        business: { owner: { email: { contains: TEST_EMAIL_DOMAIN } } },
      },
    });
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

  /** Authenticated agent + owned business; returns its 2 seeded service ids too. */
  async function ownerWithBusiness(
    label: string,
    overrides: Record<string, unknown> = {},
  ): Promise<{
    agent: ReturnType<typeof request.agent>;
    businessId: string;
    serviceIds: string[];
  }> {
    const { agent } = await newAuthenticatedAgent(label);
    const res = await agent
      .post('/api/v1/businesses')
      .send(validBusinessPayload(overrides))
      .expect(201);
    const businessId = (res.body as { business: { id: string } }).business.id;
    const services = await prisma.service.findMany({ where: { businessId } });
    return { agent, businessId, serviceIds: services.map((s) => s.id) };
  }

  it('creates a staff member with linked services (201)', async () => {
    const { agent, serviceIds } = await ownerWithBusiness('create');

    const res = await agent
      .post('/api/v1/staff')
      .send({ name: 'Elvin', serviceIds })
      .expect(201);

    const body = res.body as StaffDtoBody;
    expect(body.name).toBe('Elvin');
    expect(body.isActive).toBe(true);
    expect(body.serviceIds.sort()).toEqual([...serviceIds].sort());
  });

  it('rejects serviceIds belonging to another business (400)', async () => {
    const other = await ownerWithBusiness('other-biz');
    const { agent, serviceIds } = await ownerWithBusiness('caller-biz');

    const res = await agent
      .post('/api/v1/staff')
      .send({ name: 'Cross', serviceIds: [other.serviceIds[0], serviceIds[0]] })
      .expect(400);
    expect((res.body as ApiErrorBody).statusCode).toBe(400);

    const created = await prisma.staffMember.findMany({
      where: { name: 'Cross' },
    });
    expect(created).toHaveLength(0);
  });

  it('PATCH replaces staff-service links exactly when serviceIds given', async () => {
    const { agent, serviceIds } = await ownerWithBusiness('patch-replace');
    const created = await agent
      .post('/api/v1/staff')
      .send({ name: 'Rena', serviceIds: [serviceIds[0], serviceIds[1]] })
      .expect(201);
    const staffId = (created.body as StaffDtoBody).id;

    const res = await agent
      .patch(`/api/v1/staff/${staffId}`)
      .send({ serviceIds: [serviceIds[0]] })
      .expect(200);

    expect((res.body as StaffDtoBody).serviceIds).toEqual([serviceIds[0]]);

    const links = await prisma.staffService.findMany({ where: { staffId } });
    expect(links).toHaveLength(1);
    expect(links[0].serviceId).toBe(serviceIds[0]);
  });

  it('PATCH updates name without touching links when serviceIds omitted', async () => {
    const { agent, serviceIds } = await ownerWithBusiness('patch-name-only');
    const created = await agent
      .post('/api/v1/staff')
      .send({ name: 'Original', serviceIds: [serviceIds[0]] })
      .expect(201);
    const staffId = (created.body as StaffDtoBody).id;

    const res = await agent
      .patch(`/api/v1/staff/${staffId}`)
      .send({ name: 'Renamed' })
      .expect(200);

    expect(res.body).toMatchObject({ id: staffId, name: 'Renamed' });
    expect((res.body as StaffDtoBody).serviceIds).toEqual([serviceIds[0]]);
  });

  it('hard-deletes a staff member with no bookings (row + links gone)', async () => {
    const { agent, serviceIds } = await ownerWithBusiness('hard-delete');
    const created = await agent
      .post('/api/v1/staff')
      .send({ name: 'ToDelete', serviceIds: [serviceIds[0]] })
      .expect(201);
    const staffId = (created.body as StaffDtoBody).id;

    const res = await agent.delete(`/api/v1/staff/${staffId}`).expect(200);
    expect(res.body).toMatchObject({ id: staffId, deleted: true });

    const row = await prisma.staffMember.findUnique({ where: { id: staffId } });
    expect(row).toBeNull();
    const links = await prisma.staffService.findMany({ where: { staffId } });
    expect(links).toHaveLength(0);
  });

  it('soft-deletes a staff member with bookings (isActive:false, row remains)', async () => {
    const { agent, businessId, serviceIds } =
      await ownerWithBusiness('soft-delete');
    const created = await agent
      .post('/api/v1/staff')
      .send({ name: 'Booked', serviceIds: [serviceIds[0]] })
      .expect(201);
    const staffId = (created.body as StaffDtoBody).id;

    await prisma.booking.create({
      data: {
        businessId,
        serviceId: serviceIds[0],
        staffId,
        startsAt: new Date('2026-08-01T08:00:00.000Z'),
        endsAt: new Date('2026-08-01T08:30:00.000Z'),
        priceAzn: 10,
      },
    });

    const res = await agent.delete(`/api/v1/staff/${staffId}`).expect(200);
    expect(res.body).toMatchObject({
      id: staffId,
      deleted: false,
      isActive: false,
    });

    const row = await prisma.staffMember.findUnique({ where: { id: staffId } });
    expect(row).not.toBeNull();
    expect(row!.isActive).toBe(false);
  });

  it("404s when acting on another business's staff member (PATCH and DELETE)", async () => {
    const other = await ownerWithBusiness('other-biz-2');
    const otherStaff = await prisma.staffMember.create({
      data: { businessId: other.businessId, name: 'Ghost' },
    });
    const { agent } = await ownerWithBusiness('caller-biz-2');

    const patchRes = await agent
      .patch(`/api/v1/staff/${otherStaff.id}`)
      .send({ name: 'Hijacked' })
      .expect(404);
    expect((patchRes.body as ApiErrorBody).statusCode).toBe(404);

    const deleteRes = await agent
      .delete(`/api/v1/staff/${otherStaff.id}`)
      .expect(404);
    expect((deleteRes.body as ApiErrorBody).statusCode).toBe(404);
  });

  it('requires an owned business (403) and authentication (401)', async () => {
    await request(httpServer())
      .post('/api/v1/staff')
      .send({ name: 'X', serviceIds: [] })
      .expect(401);

    const { agent } = await newAuthenticatedAgent('no-business');
    await agent
      .post('/api/v1/staff')
      .send({ name: 'X', serviceIds: [] })
      .expect(403);
  });
});

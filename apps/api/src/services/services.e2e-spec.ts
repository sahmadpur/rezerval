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

const TEST_EMAIL_DOMAIN = 'services-e2e-test.rezerval.az';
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

type ServiceDtoBody = {
  id: string;
  nameAz: string;
  nameRu: string | null;
  nameEn: string | null;
  durationMin: number;
  priceAzn: number;
  bufferMin: number;
  isActive: boolean;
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
    workingHours: [{ weekday: 0, startMin: 540, endMin: 1080 }],
    ...overrides,
  };
}

describe('Services CRUD (e2e)', () => {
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

  /** Authenticated agent + owned business (with 1 service and no staff by default). */
  async function ownerWithBusiness(
    label: string,
    overrides: Record<string, unknown> = {},
  ): Promise<{
    agent: ReturnType<typeof request.agent>;
    businessId: string;
  }> {
    const { agent } = await newAuthenticatedAgent(label);
    const res = await agent
      .post('/api/v1/businesses')
      .send(validBusinessPayload(overrides))
      .expect(201);
    return {
      agent,
      businessId: (res.body as { business: { id: string } }).business.id,
    };
  }

  it('creates a service (201) and lists it via GET /businesses/mine', async () => {
    const { agent } = await ownerWithBusiness('create');

    const res = await agent
      .post('/api/v1/services')
      .send({ nameAz: 'Manikür', durationMin: 45, priceAzn: 20, bufferMin: 10 })
      .expect(201);

    const body = res.body as ServiceDtoBody;
    expect(body).toMatchObject({
      nameAz: 'Manikür',
      durationMin: 45,
      priceAzn: 20,
      bufferMin: 10,
      isActive: true,
    });
    expect(body.id).toEqual(expect.any(String));

    const mine = await agent.get('/api/v1/businesses/mine').expect(200);
    const services = (mine.body as { services: ServiceDtoBody[] }).services;
    expect(services.some((s) => s.id === body.id)).toBe(true);
  });

  it('updates a service via PATCH (200), partial update only touches given fields', async () => {
    const { agent } = await ownerWithBusiness('update');
    const created = await agent
      .post('/api/v1/services')
      .send({ nameAz: 'Massaj', durationMin: 60, priceAzn: 30, bufferMin: 0 })
      .expect(201);
    const id = (created.body as ServiceDtoBody).id;

    const res = await agent
      .patch(`/api/v1/services/${id}`)
      .send({ priceAzn: 35 })
      .expect(200);

    expect(res.body).toMatchObject({
      id,
      nameAz: 'Massaj',
      durationMin: 60,
      priceAzn: 35,
      bufferMin: 0,
    });
  });

  it('hard-deletes a service with no bookings (row gone)', async () => {
    const { agent, businessId } = await ownerWithBusiness('hard-delete', {
      services: [
        { nameAz: 'Saç kəsimi', durationMin: 30, priceAzn: 15, bufferMin: 0 },
        { nameAz: 'Saqqal', durationMin: 20, priceAzn: 10, bufferMin: 0 },
      ],
    });
    const services = await prisma.service.findMany({ where: { businessId } });
    const target = services.find((s) => s.nameAz === 'Saqqal')!;

    const res = await agent.delete(`/api/v1/services/${target.id}`).expect(200);
    expect(res.body).toMatchObject({ id: target.id, deleted: true });

    const row = await prisma.service.findUnique({ where: { id: target.id } });
    expect(row).toBeNull();
  });

  it('soft-deletes a service that has bookings (isActive:false, row remains)', async () => {
    const { agent, businessId } = await ownerWithBusiness('soft-delete', {
      services: [
        { nameAz: 'Saç kəsimi', durationMin: 30, priceAzn: 15, bufferMin: 0 },
        { nameAz: 'Saqqal', durationMin: 20, priceAzn: 10, bufferMin: 0 },
      ],
    });
    const services = await prisma.service.findMany({ where: { businessId } });
    const target = services.find((s) => s.nameAz === 'Saqqal')!;

    await prisma.booking.create({
      data: {
        businessId,
        serviceId: target.id,
        startsAt: new Date('2026-08-01T08:00:00.000Z'),
        endsAt: new Date('2026-08-01T08:30:00.000Z'),
        priceAzn: 10,
      },
    });

    const res = await agent.delete(`/api/v1/services/${target.id}`).expect(200);
    expect(res.body).toMatchObject({
      id: target.id,
      deleted: false,
      isActive: false,
    });

    const row = await prisma.service.findUnique({ where: { id: target.id } });
    expect(row).not.toBeNull();
    expect(row!.isActive).toBe(false);
  });

  it('soft-deletes when the only booking is CANCELLED (ANY booking, not just active ones, forces soft-delete)', async () => {
    const { agent, businessId } = await ownerWithBusiness(
      'soft-delete-cancelled',
      {
        services: [
          {
            nameAz: 'Saç kəsimi',
            durationMin: 30,
            priceAzn: 15,
            bufferMin: 0,
          },
          { nameAz: 'Saqqal', durationMin: 20, priceAzn: 10, bufferMin: 0 },
        ],
      },
    );
    const services = await prisma.service.findMany({ where: { businessId } });
    const target = services.find((s) => s.nameAz === 'Saqqal')!;

    // Its only booking is cancelled -- still counts as "has bookings" for
    // the soft/hard-delete decision: booking history (incl. cancellations)
    // must keep pointing at a real Service row, so this is a deliberate
    // "ANY bookings, regardless of status" choice, not a bug.
    await prisma.booking.create({
      data: {
        businessId,
        serviceId: target.id,
        startsAt: new Date('2026-08-01T08:00:00.000Z'),
        endsAt: new Date('2026-08-01T08:30:00.000Z'),
        priceAzn: 10,
        status: 'CANCELLED_BY_CUSTOMER',
      },
    });

    const res = await agent.delete(`/api/v1/services/${target.id}`).expect(200);
    expect(res.body).toMatchObject({
      id: target.id,
      deleted: false,
      isActive: false,
    });

    const row = await prisma.service.findUnique({ where: { id: target.id } });
    expect(row).not.toBeNull();
    expect(row!.isActive).toBe(false);
  });

  it('refuses to delete the last active service of the business (409)', async () => {
    const { agent, businessId } = await ownerWithBusiness('last-service', {
      services: [
        {
          nameAz: 'Yeganə xidmət',
          durationMin: 30,
          priceAzn: 15,
          bufferMin: 0,
        },
      ],
    });
    const service = await prisma.service.findFirstOrThrow({
      where: { businessId },
    });

    const res = await agent
      .delete(`/api/v1/services/${service.id}`)
      .expect(409);
    expect((res.body as ApiErrorBody).statusCode).toBe(409);

    const row = await prisma.service.findUnique({ where: { id: service.id } });
    expect(row).not.toBeNull();
    expect(row!.isActive).toBe(true);
  });

  it("404s when acting on another business's service (PATCH and DELETE)", async () => {
    const other = await ownerWithBusiness('other-biz');
    const otherService = await prisma.service.findFirstOrThrow({
      where: { businessId: other.businessId },
    });
    const { agent } = await ownerWithBusiness('caller-biz');

    const patchRes = await agent
      .patch(`/api/v1/services/${otherService.id}`)
      .send({ priceAzn: 99 })
      .expect(404);
    expect((patchRes.body as ApiErrorBody).statusCode).toBe(404);

    const deleteRes = await agent
      .delete(`/api/v1/services/${otherService.id}`)
      .expect(404);
    expect((deleteRes.body as ApiErrorBody).statusCode).toBe(404);
  });

  it('requires an owned business (403) and authentication (401)', async () => {
    await request(httpServer())
      .post('/api/v1/services')
      .send({ nameAz: 'X', durationMin: 30, priceAzn: 10, bufferMin: 0 })
      .expect(401);

    const { agent } = await newAuthenticatedAgent('no-business');
    await agent
      .post('/api/v1/services')
      .send({ nameAz: 'X', durationMin: 30, priceAzn: 10, bufferMin: 0 })
      .expect(403);
  });
});

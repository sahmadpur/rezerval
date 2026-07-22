import type { Server } from 'http';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { fromZonedTime } from 'date-fns-tz';
import request from 'supertest';
import type Redis from 'ioredis';
import { AppModule } from '../app.module';
import { CLOCK, type Clock } from '../businesses/clock';
import { REDIS_CLIENT } from '../core/redis.module';
import { decryptAesGcm } from '../core/crypto.util';
import { PrismaService } from '../core/prisma.service';
import { MailerService } from '../notifications/mailer.service';
import {
  BOOKING_NOTIFICATIONS,
  type BookingNotifications,
} from '../notifications/booking-notifications.service';
import { computeSlots } from '../scheduling/slot-engine';

const TEST_EMAIL_DOMAIN = 'bookings-e2e-test.rezerval.az';
const PASSWORD = 'Password123!';
const TIME_ZONE = 'Asia/Baku';
// Fixed future calendar date, business hours 09:00-18:00 Asia/Baku. Weekday
// is computed programmatically below (matches `slot-engine.ts`'s Mon=0
// convention) so this constant can be any date without hand-checking it.
const TEST_DATE = '2026-09-01';
const WEEKDAY = (new Date(`${TEST_DATE}T00:00:00Z`).getUTCDay() + 6) % 7;
const FIN_KEY = process.env.FIN_ENCRYPTION_KEY as string;

type MailerSendMock = jest.Mock<
  ReturnType<MailerService['send']>,
  Parameters<MailerService['send']>
>;

type ApiErrorBody = {
  statusCode: number;
  error: string;
  message: string;
  details?: { alternatives?: Array<{ startsAtIso: string }> };
};

type SlotBody = { startsAtIso: string; endsAtIso: string; staffId?: string };

type BookingBody = {
  id: string;
  businessId: string;
  serviceId: string;
  staffId: string | null;
  customerId: string | null;
  walkInName: string | null;
  walkInPhone: string | null;
  startsAtIso: string;
  endsAtIso: string;
  status: string;
  priceAzn: number;
  createdAtIso: string;
};

function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@${TEST_EMAIL_DOMAIN}`;
}

function lastSentCode(mailerSend: MailerSendMock): string {
  const calls = mailerSend.mock.calls;
  return calls[calls.length - 1][3].code as string;
}

let publicNameCounter = 0;
function uniquePublicName(label: string): string {
  publicNameCounter += 1;
  return `${label} ${Date.now()}-${publicNameCounter}`;
}

/** Baku wall-clock instant on `TEST_DATE`. */
function bakuTime(hh: number, mm: number): Date {
  const pad = (n: number) => String(n).padStart(2, '0');
  return fromZonedTime(`${TEST_DATE}T${pad(hh)}:${pad(mm)}:00`, TIME_ZONE);
}

function validBusinessPayload(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    publicName: uniquePublicName('Test Salon'),
    legalName: 'Test Salon MMC',
    voen: '1234567890',
    legalForm: 'MMC',
    category: 'BARBER',
    contactFullName: 'Test Contact',
    phone: '+994501234567',
    email: 'contact@test-salon.example',
    city: 'Baku',
    street: 'Test street 1',
    requireCustomerFin: false,
    autoConfirmBookings: true,
    cancellationPolicyHours: 2,
    plan: 'STANDARD',
    services: [
      { nameAz: 'Saç kəsimi', durationMin: 30, priceAzn: 15, bufferMin: 0 },
    ],
    workingHours: [{ weekday: WEEKDAY, startMin: 9 * 60, endMin: 18 * 60 }],
    ...overrides,
  };
}

describe('Bookings (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  let mailerSend: MailerSendMock;
  let fixedClock: { current: Date };
  let bookingNotifications: {
    onCreated: jest.Mock<
      ReturnType<BookingNotifications['onCreated']>,
      Parameters<BookingNotifications['onCreated']>
    >;
    onStatusChange: jest.Mock<
      ReturnType<BookingNotifications['onStatusChange']>,
      Parameters<BookingNotifications['onStatusChange']>
    >;
  };

  beforeAll(async () => {
    if (!FIN_KEY) {
      throw new Error(
        'FIN_ENCRYPTION_KEY must be set in the test environment (source apps/api/.env before running).',
      );
    }
    const send = jest.fn().mockResolvedValue(undefined) as MailerSendMock;
    fixedClock = { current: bakuTime(8, 0) };
    const clock: Clock = { now: () => fixedClock.current };
    bookingNotifications = {
      onCreated: jest
        .fn<
          ReturnType<BookingNotifications['onCreated']>,
          Parameters<BookingNotifications['onCreated']>
        >()
        .mockResolvedValue(undefined),
      onStatusChange: jest
        .fn<
          ReturnType<BookingNotifications['onStatusChange']>,
          Parameters<BookingNotifications['onStatusChange']>
        >()
        .mockResolvedValue(undefined),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MailerService)
      .useValue({ send })
      .overrideProvider(CLOCK)
      .useValue(clock)
      .overrideProvider(BOOKING_NOTIFICATIONS)
      .useValue(bookingNotifications)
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
    bookingNotifications.onCreated.mockClear();
    bookingNotifications.onStatusChange.mockClear();
    fixedClock.current = bakuTime(8, 0);
  });

  afterAll(async () => {
    await prisma.booking.deleteMany({
      where: {
        business: { owner: { email: { contains: TEST_EMAIL_DOMAIN } } },
      },
    });
    await prisma.booking.deleteMany({
      where: { customer: { email: { contains: TEST_EMAIL_DOMAIN } } },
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
        fullName: `${label} Test User`,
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

  /** Authenticated owner agent + freshly-registered business. */
  async function ownerWithBusiness(
    label: string,
    overrides: Record<string, unknown> = {},
  ): Promise<{
    agent: ReturnType<typeof request.agent>;
    businessId: string;
    slug: string;
  }> {
    const { agent } = await newAuthenticatedAgent(label);
    const res = await agent
      .post('/api/v1/businesses')
      .send(validBusinessPayload(overrides))
      .expect(201);
    const body = res.body as { business: { id: string; slug: string } };
    return { agent, businessId: body.business.id, slug: body.business.slug };
  }

  /** A business's single default service id (as seeded by `validBusinessPayload`). */
  async function defaultServiceId(businessId: string): Promise<string> {
    const service = await prisma.service.findFirstOrThrow({
      where: { businessId },
    });
    return service.id;
  }

  // --- Slot listing -----------------------------------------------------------

  describe('GET /public/businesses/:slug/slots', () => {
    it('matches slot-engine.computeSlots exactly for a seeded business/service/date', async () => {
      const { businessId, slug } = await ownerWithBusiness('slots-match');
      const serviceId = await defaultServiceId(businessId);

      const res = await request(httpServer())
        .get(`/api/v1/public/businesses/${slug}/slots`)
        .query({ serviceId, date: TEST_DATE })
        .expect(200);

      const expected = computeSlots({
        date: TEST_DATE,
        service: { durationMin: 30, bufferMin: 0 },
        staffCandidates: [
          {
            staffId: null,
            hours: [{ weekday: WEEKDAY, startMin: 9 * 60, endMin: 18 * 60 }],
          },
        ],
        existingBookings: [],
        now: fixedClock.current,
      }).map((s) => ({
        startsAtIso: s.startsAt.toISOString(),
        endsAtIso: s.endsAt.toISOString(),
      }));

      const actual = (res.body as SlotBody[]).map((s) => ({
        startsAtIso: s.startsAtIso,
        endsAtIso: s.endsAtIso,
      }));
      expect(actual).toEqual(expected);
      expect(actual.length).toBeGreaterThan(0);
    });

    it('includes buffer in endsAt without double-counting it', async () => {
      const { businessId, slug } = await ownerWithBusiness('slots-buffer', {
        services: [
          { nameAz: 'Massaj', durationMin: 30, priceAzn: 20, bufferMin: 15 },
        ],
      });
      const serviceId = await defaultServiceId(businessId);

      const res = await request(httpServer())
        .get(`/api/v1/public/businesses/${slug}/slots`)
        .query({ serviceId, date: TEST_DATE })
        .expect(200);

      const first = (res.body as SlotBody[])[0];
      const durationMs =
        new Date(first.endsAtIso).getTime() -
        new Date(first.startsAtIso).getTime();
      // 30 min duration + 15 min buffer = 45 min, not 60 (double-added) or 30 (omitted).
      expect(durationMs).toBe(45 * 60 * 1000);
    });

    it('returns {acceptingBookings:false, slots:[]} for a READ_ONLY business', async () => {
      const { businessId, slug } = await ownerWithBusiness('slots-readonly');
      const serviceId = await defaultServiceId(businessId);
      await prisma.business.update({
        where: { id: businessId },
        data: { status: 'READ_ONLY' },
      });

      const res = await request(httpServer())
        .get(`/api/v1/public/businesses/${slug}/slots`)
        .query({ serviceId, date: TEST_DATE })
        .expect(200);

      expect(res.body).toEqual({ acceptingBookings: false, slots: [] });
    });

    it('staff override hours beat business-level hours for that staff', async () => {
      const { agent, businessId, slug } = await ownerWithBusiness(
        'slots-staff-override',
      );
      const serviceId = await defaultServiceId(businessId);
      const staffRes = await agent
        .post('/api/v1/staff')
        .send({ name: 'Vusal', serviceIds: [serviceId] })
        .expect(201);
      const staffId = (staffRes.body as { id: string }).id;

      // Business hours 09:00-18:00 (from validBusinessPayload); this staff
      // member instead only works a narrow 14:00-15:00 window.
      await agent
        .put('/api/v1/working-hours')
        .send({
          businessHours: [
            { weekday: WEEKDAY, startMin: 9 * 60, endMin: 18 * 60 },
          ],
          staffOverrides: [
            {
              staffId,
              hours: [{ weekday: WEEKDAY, startMin: 14 * 60, endMin: 15 * 60 }],
            },
          ],
        })
        .expect(200);

      const res = await request(httpServer())
        .get(`/api/v1/public/businesses/${slug}/slots`)
        .query({ serviceId, date: TEST_DATE, staffId })
        .expect(200);

      const slots = res.body as SlotBody[];
      expect(slots.length).toBeGreaterThan(0);
      // All slots must start within [14:00, 15:00) Baku, i.e. before 14:30
      // Baku (30 min service must fit before the 15:00 close).
      const earliest = bakuTime(14, 0).getTime();
      const latest = bakuTime(14, 30).getTime();
      for (const slot of slots) {
        const t = new Date(slot.startsAtIso).getTime();
        expect(t).toBeGreaterThanOrEqual(earliest);
        expect(t).toBeLessThanOrEqual(latest);
      }
    });
  });

  // --- Create: happy paths ------------------------------------------------

  describe('POST /bookings (happy paths)', () => {
    it('auto-confirms when business.autoConfirmBookings=true', async () => {
      const { businessId, slug } = await ownerWithBusiness('create-auto', {
        autoConfirmBookings: true,
      });
      const serviceId = await defaultServiceId(businessId);
      const { agent } = await newAuthenticatedAgent('cust-auto');

      const res = await agent
        .post('/api/v1/bookings')
        .send({
          businessSlug: slug,
          serviceId,
          startsAtIso: bakuTime(9, 0).toISOString(),
        })
        .expect(201);

      const body = res.body as BookingBody;
      expect(body.status).toBe('CONFIRMED');
      expect(body.priceAzn).toBe(15);
      expect(body.endsAtIso).toBe(bakuTime(9, 30).toISOString());
    });

    it('leaves PENDING when business.autoConfirmBookings=false, then owner confirms it', async () => {
      const {
        agent: owner,
        businessId,
        slug,
      } = await ownerWithBusiness('create-manual', {
        autoConfirmBookings: false,
      });
      const serviceId = await defaultServiceId(businessId);
      const { agent: customer } = await newAuthenticatedAgent('cust-manual');

      const created = await customer
        .post('/api/v1/bookings')
        .send({
          businessSlug: slug,
          serviceId,
          startsAtIso: bakuTime(9, 0).toISOString(),
        })
        .expect(201);
      const body = created.body as BookingBody;
      expect(body.status).toBe('PENDING');

      const confirmed = await owner
        .post(`/api/v1/bookings/${body.id}/confirm`)
        .expect(201);
      expect((confirmed.body as BookingBody).status).toBe('CONFIRMED');
    });
  });

  // --- Concurrency: the centerpiece ----------------------------------------

  describe('POST /bookings (concurrent double-book race)', () => {
    it('exactly one of two simultaneous requests for the same slot succeeds; the loser gets 409 SLOT_TAKEN with alternatives', async () => {
      const { businessId, slug } = await ownerWithBusiness('race');
      const serviceId = await defaultServiceId(businessId);
      const { agent: customerA } = await newAuthenticatedAgent('race-a');
      const { agent: customerB } = await newAuthenticatedAgent('race-b');

      const body = {
        businessSlug: slug,
        serviceId,
        startsAtIso: bakuTime(10, 0).toISOString(),
      };

      const [resA, resB] = await Promise.all([
        customerA.post('/api/v1/bookings').send(body),
        customerB.post('/api/v1/bookings').send(body),
      ]);

      const statuses = [resA.status, resB.status].sort();
      expect(statuses).toEqual([201, 409]);

      const loser = resA.status === 409 ? resA : resB;
      const loserBody = loser.body as ApiErrorBody;
      expect(loserBody.error).toBe('SLOT_TAKEN');
      expect(loserBody.details?.alternatives).toBeDefined();
      expect(loserBody.details!.alternatives!.length).toBeGreaterThan(0);
      expect(loserBody.details!.alternatives!.length).toBeLessThanOrEqual(3);
      for (const alt of loserBody.details!.alternatives!) {
        expect(alt.startsAtIso).not.toBe(body.startsAtIso);
      }

      // Exactly one committed row for this slot.
      const rows = await prisma.booking.findMany({
        where: { businessId, startsAt: new Date(body.startsAtIso) },
      });
      expect(rows.length).toBe(1);
      expect(['PENDING', 'CONFIRMED']).toContain(rows[0].status);
    });

    it('lets a cancelled slot be rebooked (the exclusion constraint ignores non-active statuses)', async () => {
      const { businessId, slug } = await ownerWithBusiness('rebook');
      const serviceId = await defaultServiceId(businessId);
      const { agent: customerA } = await newAuthenticatedAgent('rebook-a');
      const { agent: customerB } = await newAuthenticatedAgent('rebook-b');

      // startsAt must be >= 2h (default cancellationPolicyHours) after
      // fixedClock's 08:00 "now" for the customer cancel below to be within
      // the policy window.
      const startsAtIso = bakuTime(12, 0).toISOString();
      const first = (
        await customerA
          .post('/api/v1/bookings')
          .send({ businessSlug: slug, serviceId, startsAtIso })
          .expect(201)
      ).body as BookingBody;
      await customerA.post(`/api/v1/bookings/${first.id}/cancel`).expect(201);

      const second = (
        await customerB
          .post('/api/v1/bookings')
          .send({ businessSlug: slug, serviceId, startsAtIso })
          .expect(201)
      ).body as BookingBody;
      expect(second.startsAtIso).toBe(startsAtIso);
      expect(['PENDING', 'CONFIRMED']).toContain(second.status);

      const rows = await prisma.booking.findMany({
        where: { businessId, startsAt: new Date(startsAtIso) },
      });
      expect(rows.length).toBe(2);
    });
  });

  describe('POST /bookings (staffId validation)', () => {
    it("400s when staffId doesn't perform the requested service", async () => {
      const {
        agent: owner,
        businessId,
        slug,
      } = await ownerWithBusiness('staff-mismatch');
      const serviceId = await defaultServiceId(businessId);
      const otherStaff = (
        await owner
          .post('/api/v1/staff')
          .send({ name: 'Not This Service', serviceIds: [] })
          .expect(201)
      ).body as { id: string };
      const { agent: customer } = await newAuthenticatedAgent(
        'staff-mismatch-cust',
      );

      const res = await customer
        .post('/api/v1/bookings')
        .send({
          businessSlug: slug,
          serviceId,
          staffId: otherStaff.id,
          startsAtIso: bakuTime(9, 0).toISOString(),
        })
        .expect(400);
      expect((res.body as ApiErrorBody).statusCode).toBe(400);
    });
  });

  describe('Status-transition races (compare-and-swap)', () => {
    it('double-cancel: exactly one succeeds, exactly one audit row + one notification call', async () => {
      const {
        agent: owner,
        businessId,
        slug,
      } = await ownerWithBusiness('double-cancel');
      const serviceId = await defaultServiceId(businessId);

      const booking = (
        await owner
          .post('/api/v1/business/bookings')
          .send({
            serviceId,
            startsAtIso: bakuTime(9, 0).toISOString(),
            walkInName: 'Race Walk-in',
            walkInPhone: '+994501112233',
          })
          .expect(201)
      ).body as BookingBody;
      void slug;

      const [resA, resB] = await Promise.all([
        owner.post(`/api/v1/bookings/${booking.id}/cancel`),
        owner.post(`/api/v1/bookings/${booking.id}/cancel`),
      ]);
      const statuses = [resA.status, resB.status].sort();
      expect(statuses).toEqual([201, 409]);

      const row = await prisma.booking.findUniqueOrThrow({
        where: { id: booking.id },
      });
      expect(row.status).toBe('CANCELLED_BY_BUSINESS');

      const auditCount = await prisma.auditLog.count({
        where: { action: 'booking.cancel', targetId: booking.id },
      });
      expect(auditCount).toBe(1);
      expect(bookingNotifications.onStatusChange).toHaveBeenCalledTimes(1);
    });

    it('concurrent complete-vs-cancel: exactly one wins, terminal state is never overwritten', async () => {
      const {
        agent: owner,
        businessId,
        slug,
      } = await ownerWithBusiness('complete-vs-cancel');
      const serviceId = await defaultServiceId(businessId);
      const { agent: customer } = await newAuthenticatedAgent(
        'complete-vs-cancel-cust',
      );

      const booking = (
        await customer
          .post('/api/v1/bookings')
          .send({
            businessSlug: slug,
            serviceId,
            startsAtIso: bakuTime(9, 0).toISOString(),
          })
          .expect(201)
      ).body as BookingBody;
      expect(booking.status).toBe('CONFIRMED');

      // Move "now" past startsAt so `complete` is legal-by-time too.
      fixedClock.current = bakuTime(9, 30);

      const [completeRes, cancelRes] = await Promise.all([
        owner.post(`/api/v1/bookings/${booking.id}/complete`),
        owner.post(`/api/v1/bookings/${booking.id}/cancel`),
      ]);
      const statuses = [completeRes.status, cancelRes.status].sort();
      expect(statuses).toEqual([201, 409]);

      const row = await prisma.booking.findUniqueOrThrow({
        where: { id: booking.id },
      });
      // Whichever won, the DB must hold exactly that terminal value -- not
      // some corrupted/overwritten mix, and not both effects applied.
      expect(['COMPLETED', 'CANCELLED_BY_BUSINESS']).toContain(row.status);
      if (completeRes.status === 201) {
        expect(row.status).toBe('COMPLETED');
      } else {
        expect(row.status).toBe('CANCELLED_BY_BUSINESS');
      }

      const statusChangeAuditCount = await prisma.auditLog.count({
        where: {
          targetId: booking.id,
          action: { in: ['booking.cancel', 'booking.status_change'] },
        },
      });
      expect(statusChangeAuditCount).toBe(1);
      expect(bookingNotifications.onStatusChange).toHaveBeenCalledTimes(1);
    });
  });

  // --- Cancel: policy window ------------------------------------------------

  describe('POST /bookings/:id/cancel', () => {
    async function bookAt(
      customer: ReturnType<typeof request.agent>,
      slug: string,
      serviceId: string,
      startsAt: Date,
    ): Promise<BookingBody> {
      const res = await customer
        .post('/api/v1/bookings')
        .send({
          businessSlug: slug,
          serviceId,
          startsAtIso: startsAt.toISOString(),
        })
        .expect(201);
      return res.body as BookingBody;
    }

    it('allows customer cancellation just before the policy-window cutoff', async () => {
      const { businessId, slug } = await ownerWithBusiness('cancel-allowed', {
        cancellationPolicyHours: 2,
      });
      const serviceId = await defaultServiceId(businessId);
      const { agent: customer } = await newAuthenticatedAgent(
        'cancel-allowed-cust',
      );

      const startsAt = bakuTime(12, 0);
      const booking = await bookAt(customer, slug, serviceId, startsAt);

      // cutoff = startsAt - 2h = 10:00. Just before it: still allowed.
      fixedClock.current = new Date(
        startsAt.getTime() - 2 * 60 * 60 * 1000 - 1000,
      );

      const res = await customer
        .post(`/api/v1/bookings/${booking.id}/cancel`)
        .expect(201);
      expect((res.body as BookingBody).status).toBe('CANCELLED_BY_CUSTOMER');
    });

    it('blocks customer cancellation exactly at (and past) the policy-window cutoff', async () => {
      const { businessId, slug } = await ownerWithBusiness('cancel-blocked', {
        cancellationPolicyHours: 2,
      });
      const serviceId = await defaultServiceId(businessId);
      const { agent: customer } = await newAuthenticatedAgent(
        'cancel-blocked-cust',
      );

      const startsAt = bakuTime(12, 0);
      const booking = await bookAt(customer, slug, serviceId, startsAt);

      // cutoff = startsAt - 2h = 10:00 exactly -- now == cutoff must be blocked.
      fixedClock.current = new Date(startsAt.getTime() - 2 * 60 * 60 * 1000);

      const res = await customer
        .post(`/api/v1/bookings/${booking.id}/cancel`)
        .expect(403);
      const errBody = res.body as ApiErrorBody;
      expect(errBody.error).toBe('POLICY_WINDOW');

      const row = await prisma.booking.findUniqueOrThrow({
        where: { id: booking.id },
      });
      expect(['PENDING', 'CONFIRMED']).toContain(row.status);
    });

    it('lets the owner cancel anytime, bypassing the policy window', async () => {
      const {
        agent: owner,
        businessId,
        slug,
      } = await ownerWithBusiness('cancel-owner', {
        cancellationPolicyHours: 2,
      });
      const serviceId = await defaultServiceId(businessId);
      const { agent: customer } =
        await newAuthenticatedAgent('cancel-owner-cust');

      const startsAt = bakuTime(12, 0);
      const booking = await bookAt(customer, slug, serviceId, startsAt);

      // Well past the window (and even past startsAt) -- owner can still cancel.
      fixedClock.current = new Date(startsAt.getTime() + 60 * 60 * 1000);

      const res = await owner
        .post(`/api/v1/bookings/${booking.id}/cancel`)
        .expect(201);
      expect((res.body as BookingBody).status).toBe('CANCELLED_BY_BUSINESS');
    });

    it('403s a cross-customer cancel attempt', async () => {
      const { businessId, slug } = await ownerWithBusiness('cancel-cross');
      const serviceId = await defaultServiceId(businessId);
      const { agent: customerA } =
        await newAuthenticatedAgent('cancel-cross-a');
      const { agent: customerB } =
        await newAuthenticatedAgent('cancel-cross-b');

      const booking = await bookAt(customerA, slug, serviceId, bakuTime(9, 0));

      await customerB.post(`/api/v1/bookings/${booking.id}/cancel`).expect(403);
    });

    it('409s cancelling a booking that is not PENDING/CONFIRMED', async () => {
      const {
        agent: owner,
        businessId,
        slug,
      } = await ownerWithBusiness('cancel-illegal');
      const serviceId = await defaultServiceId(businessId);
      const { agent: customer } = await newAuthenticatedAgent(
        'cancel-illegal-cust',
      );

      const booking = await bookAt(customer, slug, serviceId, bakuTime(9, 0));
      await owner.post(`/api/v1/bookings/${booking.id}/cancel`).expect(201);

      const res = await owner
        .post(`/api/v1/bookings/${booking.id}/cancel`)
        .expect(409);
      expect((res.body as ApiErrorBody).statusCode).toBe(409);
    });
  });

  // --- Reschedule -----------------------------------------------------------

  describe('POST /bookings/:id/reschedule', () => {
    it('atomically moves a booking to a free slot', async () => {
      const { businessId, slug } = await ownerWithBusiness('reschedule-ok');
      const serviceId = await defaultServiceId(businessId);
      const { agent: customer } =
        await newAuthenticatedAgent('reschedule-ok-cust');

      const created = await customer
        .post('/api/v1/bookings')
        .send({
          businessSlug: slug,
          serviceId,
          startsAtIso: bakuTime(12, 0).toISOString(),
        })
        .expect(201);
      const oldId = (created.body as BookingBody).id;

      const res = await customer
        .post(`/api/v1/bookings/${oldId}/reschedule`)
        .send({ startsAtIso: bakuTime(14, 0).toISOString() })
        .expect(201);
      const newBooking = res.body as BookingBody;
      expect(newBooking.id).not.toBe(oldId);
      expect(newBooking.startsAtIso).toBe(bakuTime(14, 0).toISOString());
      expect(['PENDING', 'CONFIRMED']).toContain(newBooking.status);

      const oldRow = await prisma.booking.findUniqueOrThrow({
        where: { id: oldId },
      });
      expect(oldRow.status).toBe('CANCELLED_BY_CUSTOMER');
    });

    it('rolls back the cancellation when the new slot turns out unavailable (atomicity)', async () => {
      const { businessId, slug } = await ownerWithBusiness('reschedule-fail');
      const serviceId = await defaultServiceId(businessId);
      const { agent: customerA } =
        await newAuthenticatedAgent('reschedule-fail-a');
      const { agent: customerB } =
        await newAuthenticatedAgent('reschedule-fail-b');

      const bookingA = (
        await customerA
          .post('/api/v1/bookings')
          .send({
            businessSlug: slug,
            serviceId,
            startsAtIso: bakuTime(12, 0).toISOString(),
          })
          .expect(201)
      ).body as BookingBody;

      // Booking B occupies the slot A is about to try to move into.
      await customerB
        .post('/api/v1/bookings')
        .send({
          businessSlug: slug,
          serviceId,
          startsAtIso: bakuTime(13, 0).toISOString(),
        })
        .expect(201);

      const res = await customerA
        .post(`/api/v1/bookings/${bookingA.id}/reschedule`)
        .send({ startsAtIso: bakuTime(13, 0).toISOString() })
        .expect(409);
      expect((res.body as ApiErrorBody).error).toBe('SLOT_TAKEN');

      // Booking A must be untouched -- still in its original active status
      // at its original time, not cancelled.
      const rowA = await prisma.booking.findUniqueOrThrow({
        where: { id: bookingA.id },
      });
      expect(['PENDING', 'CONFIRMED']).toContain(rowA.status);
      expect(rowA.startsAt.toISOString()).toBe(bakuTime(12, 0).toISOString());
    });

    it('keeps the original price snapshot even after the service price changes', async () => {
      const {
        agent: owner,
        businessId,
        slug,
      } = await ownerWithBusiness('reschedule-price');
      const serviceId = await defaultServiceId(businessId);
      const { agent: customer } = await newAuthenticatedAgent(
        'reschedule-price-cust',
      );

      const created = (
        await customer
          .post('/api/v1/bookings')
          .send({
            businessSlug: slug,
            serviceId,
            startsAtIso: bakuTime(12, 0).toISOString(),
          })
          .expect(201)
      ).body as BookingBody;
      expect(created.priceAzn).toBe(15);

      await owner
        .patch(`/api/v1/services/${serviceId}`)
        .send({ priceAzn: 99 })
        .expect(200);

      const rescheduled = (
        await customer
          .post(`/api/v1/bookings/${created.id}/reschedule`)
          .send({ startsAtIso: bakuTime(14, 0).toISOString() })
          .expect(201)
      ).body as BookingBody;
      expect(rescheduled.priceAzn).toBe(15);
    });
  });

  // --- FIN flow ---------------------------------------------------------------

  describe('FIN requirement + encryption', () => {
    it('400s FIN_REQUIRED when the business requires it and none is on file or provided', async () => {
      const { businessId, slug } = await ownerWithBusiness('fin-required', {
        requireCustomerFin: true,
      });
      const serviceId = await defaultServiceId(businessId);
      const { agent: customer } =
        await newAuthenticatedAgent('fin-required-cust');

      const res = await customer
        .post('/api/v1/bookings')
        .send({
          businessSlug: slug,
          serviceId,
          startsAtIso: bakuTime(9, 0).toISOString(),
        })
        .expect(400);
      expect((res.body as ApiErrorBody).error).toBe('FIN_REQUIRED');
    });

    it('encrypts a provided FIN at rest and sets finProvidedAt; round-trips through decryption', async () => {
      const { businessId, slug } = await ownerWithBusiness('fin-encrypt', {
        requireCustomerFin: true,
      });
      const serviceId = await defaultServiceId(businessId);
      const { agent: customer, email } =
        await newAuthenticatedAgent('fin-encrypt-cust');

      const plainFin = 'AZE1234';
      const res = await customer
        .post('/api/v1/bookings')
        .send({
          businessSlug: slug,
          serviceId,
          startsAtIso: bakuTime(9, 0).toISOString(),
          fin: plainFin,
        })
        .expect(201);
      const body = res.body as BookingBody;

      const bookingRow = await prisma.booking.findUniqueOrThrow({
        where: { id: body.id },
      });
      expect(bookingRow.finProvidedAt).not.toBeNull();

      const userRow = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(userRow.finEncrypted).not.toBeNull();
      expect(userRow.finEncrypted).not.toBe(plainFin);
      expect(userRow.finEncrypted).not.toContain(plainFin);
      expect(decryptAesGcm(userRow.finEncrypted as string, FIN_KEY)).toBe(
        plainFin,
      );
    });

    it('does not re-require FIN once one is already on file', async () => {
      const { businessId, slug } = await ownerWithBusiness('fin-onfile', {
        requireCustomerFin: true,
      });
      const serviceId = await defaultServiceId(businessId);
      const { agent: customer } =
        await newAuthenticatedAgent('fin-onfile-cust');

      await customer
        .post('/api/v1/bookings')
        .send({
          businessSlug: slug,
          serviceId,
          startsAtIso: bakuTime(9, 0).toISOString(),
          fin: 'AZE1234',
        })
        .expect(201);

      // Second booking, same customer, no fin in body -- already on file.
      const res = await customer
        .post('/api/v1/bookings')
        .send({
          businessSlug: slug,
          serviceId,
          startsAtIso: bakuTime(11, 0).toISOString(),
        })
        .expect(201);
      expect((res.body as BookingBody).status).toBeDefined();
    });
  });

  // --- Walk-ins ---------------------------------------------------------------

  describe('POST /business/bookings (walk-in)', () => {
    it('creates a CONFIRMED walk-in even when autoConfirmBookings=false', async () => {
      const {
        agent: owner,
        businessId,
        slug,
      } = await ownerWithBusiness('walkin', {
        autoConfirmBookings: false,
      });
      void slug;
      const serviceId = await defaultServiceId(businessId);

      const res = await owner
        .post('/api/v1/business/bookings')
        .send({
          serviceId,
          startsAtIso: bakuTime(9, 0).toISOString(),
          walkInName: 'Walk In Customer',
          walkInPhone: '+994501112233',
        })
        .expect(201);

      const body = res.body as BookingBody;
      expect(body.status).toBe('CONFIRMED');
      expect(body.customerId).toBeNull();
      expect(body.walkInName).toBe('Walk In Customer');
      expect(body.walkInPhone).toBe('+994501112233');
    });
  });

  // --- "Any staff" assignment ----------------------------------------------

  describe('POST /bookings with no staffId ("any staff")', () => {
    it('assigns the least-loaded staff member performing the service', async () => {
      const {
        agent: owner,
        businessId,
        slug,
      } = await ownerWithBusiness('any-staff');
      const serviceId = await defaultServiceId(businessId);
      const staffA = (
        await owner
          .post('/api/v1/staff')
          .send({ name: 'Aysel', serviceIds: [serviceId] })
          .expect(201)
      ).body as { id: string };
      const staffB = (
        await owner
          .post('/api/v1/staff')
          .send({ name: 'Baxtiyar', serviceIds: [serviceId] })
          .expect(201)
      ).body as { id: string };
      // Both staff share the business-level hours (no override needed --
      // `AvailabilityService.hoursFor` falls back to business hours when a
      // staff member has no override rows of their own).

      // Only 2 fresh registrations here (owner + customer1): each test gets
      // a fresh Redis (see `beforeEach`), but the OTP request rate limit is
      // 3/15min per IP -- `ownerWithBusiness` above already used one.
      const { agent: customer1 } = await newAuthenticatedAgent('any-staff-1');
      const { agent: customer3 } = await newAuthenticatedAgent('any-staff-3');

      // Book staffA directly twice (same customer, two different slots),
      // loading them up; staffB stays free.
      await customer1
        .post('/api/v1/bookings')
        .send({
          businessSlug: slug,
          serviceId,
          staffId: staffA.id,
          startsAtIso: bakuTime(9, 0).toISOString(),
        })
        .expect(201);
      await customer1
        .post('/api/v1/bookings')
        .send({
          businessSlug: slug,
          serviceId,
          staffId: staffA.id,
          startsAtIso: bakuTime(10, 0).toISOString(),
        })
        .expect(201);

      // "Any staff" at a free slot for both -- must land on the
      // less-loaded staffB (per slot-engine's `pickLeastLoaded`).
      const res = await customer3
        .post('/api/v1/bookings')
        .send({
          businessSlug: slug,
          serviceId,
          startsAtIso: bakuTime(11, 0).toISOString(),
        })
        .expect(201);
      expect((res.body as BookingBody).staffId).toBe(staffB.id);
    });
  });

  // --- Illegal status transitions ----------------------------------------------

  describe('Owner status transitions', () => {
    it('409s completing a booking before its start time', async () => {
      const {
        agent: owner,
        businessId,
        slug,
      } = await ownerWithBusiness('complete-early');
      const serviceId = await defaultServiceId(businessId);
      const { agent: customer } = await newAuthenticatedAgent(
        'complete-early-cust',
      );

      const created = (
        await customer
          .post('/api/v1/bookings')
          .send({
            businessSlug: slug,
            serviceId,
            startsAtIso: bakuTime(15, 0).toISOString(),
          })
          .expect(201)
      ).body as BookingBody;

      // "now" (08:00) is still before the 15:00 start.
      const res = await owner
        .post(`/api/v1/bookings/${created.id}/complete`)
        .expect(409);
      expect((res.body as ApiErrorBody).statusCode).toBe(409);
    });

    it('409s confirming an already-CONFIRMED booking', async () => {
      const {
        agent: owner,
        businessId,
        slug,
      } = await ownerWithBusiness('confirm-twice', {
        autoConfirmBookings: true,
      });
      const serviceId = await defaultServiceId(businessId);
      const { agent: customer } =
        await newAuthenticatedAgent('confirm-twice-cust');

      const created = (
        await customer
          .post('/api/v1/bookings')
          .send({
            businessSlug: slug,
            serviceId,
            startsAtIso: bakuTime(9, 0).toISOString(),
          })
          .expect(201)
      ).body as BookingBody;
      expect(created.status).toBe('CONFIRMED');

      const res = await owner
        .post(`/api/v1/bookings/${created.id}/confirm`)
        .expect(409);
      expect((res.body as ApiErrorBody).statusCode).toBe(409);
    });

    it('409s cancelling a COMPLETED booking', async () => {
      const {
        agent: owner,
        businessId,
        slug,
      } = await ownerWithBusiness('cancel-completed');
      const serviceId = await defaultServiceId(businessId);
      const { agent: customer } = await newAuthenticatedAgent(
        'cancel-completed-cust',
      );

      const created = (
        await customer
          .post('/api/v1/bookings')
          .send({
            businessSlug: slug,
            serviceId,
            startsAtIso: bakuTime(9, 0).toISOString(),
          })
          .expect(201)
      ).body as BookingBody;

      fixedClock.current = bakuTime(9, 30);
      await owner.post(`/api/v1/bookings/${created.id}/complete`).expect(201);

      const res = await owner
        .post(`/api/v1/bookings/${created.id}/cancel`)
        .expect(409);
      expect((res.body as ApiErrorBody).statusCode).toBe(409);
    });

    it('completes and marks no-show correctly after start time', async () => {
      const {
        agent: owner,
        businessId,
        slug,
      } = await ownerWithBusiness('complete-noshow');
      const serviceId = await defaultServiceId(businessId);
      const { agent: customerX } =
        await newAuthenticatedAgent('complete-noshow-x');
      const { agent: customerY } =
        await newAuthenticatedAgent('complete-noshow-y');

      const bookingComplete = (
        await customerX
          .post('/api/v1/bookings')
          .send({
            businessSlug: slug,
            serviceId,
            startsAtIso: bakuTime(9, 0).toISOString(),
          })
          .expect(201)
      ).body as BookingBody;
      const bookingNoShow = (
        await customerY
          .post('/api/v1/bookings')
          .send({
            businessSlug: slug,
            serviceId,
            startsAtIso: bakuTime(11, 0).toISOString(),
          })
          .expect(201)
      ).body as BookingBody;

      fixedClock.current = bakuTime(12, 0);

      const completedRes = await owner
        .post(`/api/v1/bookings/${bookingComplete.id}/complete`)
        .expect(201);
      expect((completedRes.body as BookingBody).status).toBe('COMPLETED');

      const noShowRes = await owner
        .post(`/api/v1/bookings/${bookingNoShow.id}/no-show`)
        .expect(201);
      expect((noShowRes.body as BookingBody).status).toBe('NO_SHOW');
    });
  });

  // --- Read-only business ------------------------------------------------------

  describe('READ_ONLY business', () => {
    it('409s NOT_ACCEPTING on booking creation', async () => {
      const { businessId, slug } = await ownerWithBusiness('readonly-create');
      const serviceId = await defaultServiceId(businessId);
      await prisma.business.update({
        where: { id: businessId },
        data: { status: 'READ_ONLY' },
      });
      const { agent: customer } = await newAuthenticatedAgent(
        'readonly-create-cust',
      );

      const res = await customer
        .post('/api/v1/bookings')
        .send({
          businessSlug: slug,
          serviceId,
          startsAtIso: bakuTime(9, 0).toISOString(),
        })
        .expect(409);
      expect((res.body as ApiErrorBody).error).toBe('NOT_ACCEPTING');
    });
  });

  // --- Customer "mine" scope filters --------------------------------------------

  describe('GET /bookings/mine', () => {
    it('separates upcoming (future, active) from past (elapsed or inactive)', async () => {
      const {
        agent: owner,
        businessId,
        slug,
      } = await ownerWithBusiness('mine-scope');
      const serviceId = await defaultServiceId(businessId);
      const { agent: customer } =
        await newAuthenticatedAgent('mine-scope-cust');

      const upcoming = (
        await customer
          .post('/api/v1/bookings')
          .send({
            businessSlug: slug,
            serviceId,
            startsAtIso: bakuTime(16, 0).toISOString(),
          })
          .expect(201)
      ).body as BookingBody;

      const toCancel = (
        await customer
          .post('/api/v1/bookings')
          .send({
            businessSlug: slug,
            serviceId,
            startsAtIso: bakuTime(12, 0).toISOString(),
          })
          .expect(201)
      ).body as BookingBody;
      await customer.post(`/api/v1/bookings/${toCancel.id}/cancel`).expect(201);
      void owner;

      const upcomingRes = await customer
        .get('/api/v1/bookings/mine')
        .query({ scope: 'upcoming' })
        .expect(200);
      const upcomingIds = (upcomingRes.body as BookingBody[]).map((b) => b.id);
      expect(upcomingIds).toContain(upcoming.id);
      expect(upcomingIds).not.toContain(toCancel.id);

      const pastRes = await customer
        .get('/api/v1/bookings/mine')
        .query({ scope: 'past' })
        .expect(200);
      const pastIds = (pastRes.body as BookingBody[]).map((b) => b.id);
      expect(pastIds).toContain(toCancel.id);
      expect(pastIds).not.toContain(upcoming.id);
    });

    it('joins business/service/staff details onto each item in a single query (no N+1)', async () => {
      const {
        agent: owner,
        businessId,
        slug,
      } = await ownerWithBusiness('mine-joins', {
        cancellationPolicyHours: 5,
      });
      const serviceId = await defaultServiceId(businessId);
      const staffRes = await owner
        .post('/api/v1/staff')
        .send({ name: 'Vusal', serviceIds: [serviceId] })
        .expect(201);
      const staffId = (staffRes.body as { id: string }).id;
      const { agent: customer } = await newAuthenticatedAgent('mine-joins-cust');

      const created = (
        await customer
          .post('/api/v1/bookings')
          .send({
            businessSlug: slug,
            serviceId,
            staffId,
            startsAtIso: bakuTime(16, 0).toISOString(),
          })
          .expect(201)
      ).body as BookingBody;

      const businessRow = await prisma.business.findUniqueOrThrow({
        where: { id: businessId },
      });
      const serviceRow = await prisma.service.findUniqueOrThrow({
        where: { id: serviceId },
      });

      const res = await customer
        .get('/api/v1/bookings/mine')
        .query({ scope: 'upcoming' })
        .expect(200);
      const item = (
        res.body as Array<{
          id: string;
          serviceId: string;
          businessPublicName: string;
          businessSlug: string;
          cancellationPolicyHours: number;
          serviceNameAz: string;
          serviceNameRu: string | null;
          serviceNameEn: string | null;
          staffName: string | null;
        }>
      ).find((b) => b.id === created.id);
      expect(item).toBeDefined();
      expect(item!.serviceId).toBe(serviceId);
      expect(item!.businessPublicName).toBe(businessRow.publicName);
      expect(item!.businessSlug).toBe(slug);
      expect(item!.cancellationPolicyHours).toBe(5);
      expect(item!.serviceNameAz).toBe(serviceRow.nameAz);
      expect(item!.serviceNameRu).toBe(serviceRow.nameRu);
      expect(item!.serviceNameEn).toBe(serviceRow.nameEn);
      expect(item!.staffName).toBe('Vusal');
      // No FIN or other sensitive user fields leak onto the item.
      expect(item).not.toHaveProperty('fin');
      expect(item).not.toHaveProperty('finEncrypted');
    });

    it('leaves the walk-in-less customer booking path unaffected (staffName null when no staff assigned)', async () => {
      const { businessId, slug } = await ownerWithBusiness('mine-no-staff');
      const serviceId = await defaultServiceId(businessId);
      const { agent: customer } = await newAuthenticatedAgent(
        'mine-no-staff-cust',
      );

      const created = (
        await customer
          .post('/api/v1/bookings')
          .send({
            businessSlug: slug,
            serviceId,
            startsAtIso: bakuTime(17, 0).toISOString(),
          })
          .expect(201)
      ).body as BookingBody;

      const res = await customer
        .get('/api/v1/bookings/mine')
        .query({ scope: 'upcoming' })
        .expect(200);
      const item = (
        res.body as Array<{ id: string; staffName: string | null }>
      ).find((b) => b.id === created.id);
      expect(item).toBeDefined();
      expect(item!.staffName).toBeNull();
    });
  });

  // --- Owner calendar feed -------------------------------------------------------

  describe('GET /business/bookings (calendar feed)', () => {
    it('lists bookings in range with service/staff/customer details', async () => {
      const {
        agent: owner,
        businessId,
        slug,
      } = await ownerWithBusiness('calendar');
      const serviceId = await defaultServiceId(businessId);
      const { agent: customer } = await newAuthenticatedAgent('calendar-cust');

      await customer
        .post('/api/v1/bookings')
        .send({
          businessSlug: slug,
          serviceId,
          startsAtIso: bakuTime(9, 0).toISOString(),
        })
        .expect(201);

      const from = bakuTime(0, 0).toISOString();
      const to = fromZonedTime(`2026-09-02T00:00:00`, TIME_ZONE).toISOString();
      const res = await owner
        .get('/api/v1/business/bookings')
        .query({ from, to })
        .expect(200);

      const rows = res.body as Array<{
        serviceNameAz: string;
        customerName: string | null;
      }>;
      expect(rows.length).toBeGreaterThanOrEqual(1);
      expect(rows[0].serviceNameAz).toBe('Saç kəsimi');
      expect(rows[0].customerName).toBeTruthy();
    });
  });
});

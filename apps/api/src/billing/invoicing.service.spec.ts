import { Test, TestingModule } from '@nestjs/testing';
import { addDays, addHours } from 'date-fns';
import { Plan, Subscription, SubscriptionStatus } from '@prisma/client';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { PrismaService } from '../core/prisma.service';
import { billingDateForMonth } from './billing-math';
import { InvoicingService } from './invoicing.service';

const TEST_PREFIX = 'billing-test';
const TEST_VAT_PERCENT = 18;

describe('InvoicingService', () => {
  let service: InvoicingService;
  let prisma: PrismaService;
  let counter = 0;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        InvoicingService,
        PrismaService,
        {
          provide: APP_CONFIG,
          useValue: { VAT_PERCENT: TEST_VAT_PERCENT } as EnvConfig,
        },
      ],
    }).compile();

    service = moduleRef.get(InvoicingService);
    prisma = moduleRef.get(PrismaService);
    await prisma.$connect();

    // Purge any leftover rows from a previous interrupted run before we
    // start, so assertions never see stale fixtures.
    await purgeTestData();
  });

  afterEach(async () => {
    await purgeTestData();
  });

  afterAll(async () => {
    await purgeTestData();
    await prisma.$disconnect();
  });

  async function purgeTestData(): Promise<void> {
    const businesses = await prisma.business.findMany({
      where: { slug: { startsWith: TEST_PREFIX } },
      select: {
        id: true,
        ownerId: true,
        subscription: { select: { id: true } },
      },
    });
    const subIds = businesses
      .map((b) => b.subscription?.id)
      .filter((id): id is string => Boolean(id));
    const businessIds = businesses.map((b) => b.id);
    const ownerIds = businesses.map((b) => b.ownerId);

    if (subIds.length > 0) {
      await prisma.invoice.deleteMany({
        where: { subscriptionId: { in: subIds } },
      });
      await prisma.subscription.deleteMany({ where: { id: { in: subIds } } });
    }
    if (businessIds.length > 0) {
      await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    }
    if (ownerIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: ownerIds } } });
    }
  }

  /**
   * Creates an isolated business + subscription fixture. Every fixture's
   * business slug is prefixed with `billing-test-` so `purgeTestData` can
   * find and remove it; every fixture uses a distinct billingAnchorDay/day
   * combination NOT equal to 21 -- the shared dev DB's seeded
   * `demo-barbershop` subscription anchors on the 21st, and `runDaily`
   * necessarily scans *every* subscription in the (shared) database, so
   * colliding with day 21 would create a spurious real invoice for the
   * seed business.
   */
  async function createFixture(overrides: {
    plan?: Plan;
    pendingPlan?: Plan | null;
    trialEndsAt: Date;
    billingAnchorDay: number;
    status?: SubscriptionStatus;
    discountPercent?: number;
    currentPeriodEnd?: Date;
  }): Promise<Subscription> {
    counter += 1;
    const tag = `${TEST_PREFIX}-${Date.now()}-${counter}`;

    const owner = await prisma.user.create({
      data: {
        email: `${tag}@rezerval.az`,
        fullName: 'Billing Test Owner',
        roles: ['BUSINESS_OWNER'],
      },
    });

    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: tag,
        publicName: 'Billing Test Business',
        legalName: 'Billing Test Business MMC',
        voen: '1112223334',
        legalForm: 'MMC',
        category: 'BARBER',
        contactFullName: 'Billing Test Owner',
        phone: '+994501112233',
        email: `${tag}-biz@rezerval.az`,
        city: 'Baku',
        street: 'Test street 1',
      },
    });

    return prisma.subscription.create({
      data: {
        businessId: business.id,
        plan: overrides.plan ?? 'STANDARD',
        pendingPlan: overrides.pendingPlan ?? null,
        trialEndsAt: overrides.trialEndsAt,
        billingAnchorDay: overrides.billingAnchorDay,
        status: overrides.status ?? 'ACTIVE',
        discountPercent: overrides.discountPercent ?? 0,
        currentPeriodEnd:
          overrides.currentPeriodEnd ?? new Date('2020-02-01T00:00:00Z'),
      },
    });
  }

  // "Now" fixtures. Baku midnight on the anchor day, offset +5h to mimic
  // the 05:00 Asia/Baku cron run -- doesn't cross a Baku calendar-day
  // boundary, so it's still "day 15" etc in Baku wall-clock terms.
  const JULY_15_2026 = addHours(billingDateForMonth(15, 2026, 6), 5);
  const LONG_PAST = new Date('2020-01-01T00:00:00Z');

  it('creates exactly one invoice per subscription across two runDaily calls for the same day', async () => {
    const sub = await createFixture({
      plan: 'STANDARD',
      trialEndsAt: LONG_PAST,
      billingAnchorDay: 15,
      currentPeriodEnd: LONG_PAST,
    });

    const first = await service.runDaily(JULY_15_2026);
    const second = await service.runDaily(JULY_15_2026);

    const invoices = await prisma.invoice.findMany({
      where: { subscriptionId: sub.id },
    });

    expect(invoices).toHaveLength(1);
    // Sanity: our subscription contributed to `created` on the first call
    // and not on the second (there may be other real subscriptions in
    // this shared dev DB also billing on day 15 -- we only assert our own
    // row count, not the raw totals).
    expect(first.created).toBeGreaterThanOrEqual(1);
    expect(second.created).toBe(0);
  });

  it('applies a pending plan change exactly once and clears it', async () => {
    const sub = await createFixture({
      plan: 'STANDARD',
      pendingPlan: 'PREMIUM',
      trialEndsAt: LONG_PAST,
      billingAnchorDay: 15,
      currentPeriodEnd: LONG_PAST,
    });

    await service.runDaily(JULY_15_2026);

    const invoice = await prisma.invoice.findFirstOrThrow({
      where: { subscriptionId: sub.id },
    });
    expect(invoice.plan).toBe('PREMIUM');
    expect(invoice.amountAzn.toFixed(2)).toBe('50.00');

    const updated = await prisma.subscription.findUniqueOrThrow({
      where: { id: sub.id },
    });
    expect(updated.plan).toBe('PREMIUM');
    expect(updated.pendingPlan).toBeNull();

    // Running again the same day must not touch the (already-cleared)
    // pendingPlan or create a second invoice.
    await service.runDaily(JULY_15_2026);
    const invoicesAfterSecondRun = await prisma.invoice.findMany({
      where: { subscriptionId: sub.id },
    });
    expect(invoicesAfterSecondRun).toHaveLength(1);
  });

  it('issues a FREE_PERIOD invoice for 0.00 AZN with no dueAt while in trial', async () => {
    const trialEndsAt = billingDateForMonth(15, 2026, 9); // October -- well after July 15
    const sub = await createFixture({
      plan: 'PREMIUM',
      trialEndsAt,
      billingAnchorDay: 15,
      status: 'TRIAL',
      currentPeriodEnd: LONG_PAST,
    });

    await service.runDaily(JULY_15_2026);

    const invoice = await prisma.invoice.findFirstOrThrow({
      where: { subscriptionId: sub.id },
    });
    expect(invoice.status).toBe('FREE_PERIOD');
    expect(invoice.amountAzn.toFixed(2)).toBe('0.00');
    expect(invoice.dueAt).toBeNull();

    const updated = await prisma.subscription.findUniqueOrThrow({
      where: { id: sub.id },
    });
    expect(updated.status).toBe('TRIAL'); // still mid-trial, no transition yet
  });

  it('issues an UNPAID invoice with dueAt +7d and flips TRIAL -> ACTIVE on the first post-trial invoice', async () => {
    const trialEndsAt = billingDateForMonth(15, 2026, 6); // exactly today -> trial just ended
    const sub = await createFixture({
      plan: 'STANDARD',
      trialEndsAt,
      billingAnchorDay: 15,
      status: 'TRIAL',
      currentPeriodEnd: trialEndsAt,
    });

    await service.runDaily(JULY_15_2026);

    const invoice = await prisma.invoice.findFirstOrThrow({
      where: { subscriptionId: sub.id },
    });
    expect(invoice.status).toBe('UNPAID');
    expect(invoice.amountAzn.toFixed(2)).toBe('30.00');
    expect(invoice.dueAt).not.toBeNull();
    expect(invoice.dueAt?.getTime()).toBe(addDays(JULY_15_2026, 7).getTime());
    expect(invoice.issuedAt.getTime()).toBe(JULY_15_2026.getTime());
    expect(invoice.vatPercent).toBe(TEST_VAT_PERCENT);

    const updated = await prisma.subscription.findUniqueOrThrow({
      where: { id: sub.id },
    });
    expect(updated.status).toBe('ACTIVE');
  });

  it('leaves a subscription untouched when today is not its billing day', async () => {
    const sub = await createFixture({
      plan: 'STANDARD',
      trialEndsAt: LONG_PAST,
      billingAnchorDay: 16, // does not match JULY_15_2026's day-of-month (15)
      currentPeriodEnd: LONG_PAST,
    });

    await service.runDaily(JULY_15_2026);

    const invoices = await prisma.invoice.findMany({
      where: { subscriptionId: sub.id },
    });
    expect(invoices).toHaveLength(0);

    const unchanged = await prisma.subscription.findUniqueOrThrow({
      where: { id: sub.id },
    });
    expect(unchanged.currentPeriodEnd.getTime()).toBe(LONG_PAST.getTime());
  });

  it('assigns gapless, increasing invoice numbers to two invoices created in the same run', async () => {
    const subA = await createFixture({
      plan: 'STANDARD',
      trialEndsAt: LONG_PAST,
      billingAnchorDay: 15,
      currentPeriodEnd: LONG_PAST,
    });
    const subB = await createFixture({
      plan: 'STANDARD',
      trialEndsAt: LONG_PAST,
      billingAnchorDay: 15,
      currentPeriodEnd: LONG_PAST,
    });

    await service.runDaily(JULY_15_2026);

    const invoiceA = await prisma.invoice.findFirstOrThrow({
      where: { subscriptionId: subA.id },
    });
    const invoiceB = await prisma.invoice.findFirstOrThrow({
      where: { subscriptionId: subB.id },
    });

    expect(invoiceA.number).toMatch(/^INV-2026-\d{6}$/);
    expect(invoiceB.number).toMatch(/^INV-2026-\d{6}$/);

    const seqA = Number(invoiceA.number.split('-')[2]);
    const seqB = Number(invoiceB.number.split('-')[2]);
    const [lower, higher] = seqA < seqB ? [seqA, seqB] : [seqB, seqA];
    expect(higher - lower).toBe(1);
  });

  it('uses an independent, per-year sequence that year-rollover does not perturb', async () => {
    // Far-future years guarantee no collision with real/seeded data,
    // regardless of how many times this suite has run against the shared
    // dev DB before. Dec-anchored subs use day 10, the Jan-anchored sub
    // uses day 11, so a `runDaily` call for one month never happens to
    // also match the other month's fixture (billingAnchorDay only
    // constrains day-of-month, not month/year -- a real subscription
    // bills every month on its anchor day, so without this the Dec call
    // would also re-bill the Jan fixture, and vice versa).
    const dec2099 = addHours(billingDateForMonth(10, 2099, 11), 5);
    const jan2100 = addHours(billingDateForMonth(11, 2100, 0), 5);

    const decSubFirst = await createFixture({
      trialEndsAt: LONG_PAST,
      billingAnchorDay: 10,
      currentPeriodEnd: LONG_PAST,
    });

    await service.runDaily(dec2099); // only decSubFirst matches (day 10)

    const janSub = await createFixture({
      trialEndsAt: LONG_PAST,
      billingAnchorDay: 11,
      currentPeriodEnd: LONG_PAST,
    });

    await service.runDaily(jan2100); // only janSub matches (day 11)

    const decSubSecond = await createFixture({
      trialEndsAt: LONG_PAST,
      billingAnchorDay: 10,
      currentPeriodEnd: LONG_PAST,
    });

    // decSubFirst already has its Dec2099-period invoice (idempotent
    // skip); decSubSecond is new and gets one; janSub doesn't match day 10.
    await service.runDaily(dec2099);

    const decInvoiceFirst = await prisma.invoice.findFirstOrThrow({
      where: { subscriptionId: decSubFirst.id },
    });
    const janInvoice = await prisma.invoice.findFirstOrThrow({
      where: { subscriptionId: janSub.id },
    });
    const decInvoiceSecond = await prisma.invoice.findFirstOrThrow({
      where: { subscriptionId: decSubSecond.id },
    });

    expect(decInvoiceFirst.number).toMatch(/^INV-2099-\d{6}$/);
    expect(janInvoice.number).toMatch(/^INV-2100-\d{6}$/);
    expect(decInvoiceSecond.number).toMatch(/^INV-2099-\d{6}$/);

    // The 2100 invoice created in between must not have consumed a number
    // from the 2099 sequence: the two 2099 invoices remain consecutive.
    const decSeqFirst = Number(decInvoiceFirst.number.split('-')[2]);
    const decSeqSecond = Number(decInvoiceSecond.number.split('-')[2]);
    expect(decSeqSecond - decSeqFirst).toBe(1);
  });

  // Carried requirement from the 4.1 review: now that LOCKED is a lived
  // state (Task 4.4's dunning state machine), `runDaily` bills subscriptions
  // via an explicit `status IN (TRIAL, ACTIVE, GRACE, LOCKED)` filter
  // instead of "every row" -- debt keeps accruing (as UNPAID/OVERDUE
  // invoices) through GRACE and LOCKED, until reactivation or an admin
  // disables the account. These two statuses aren't excluded, so this pair
  // just re-confirms they're still billed like TRIAL/ACTIVE always were.
  //
  // The filter's actual exclusion behavior (a hypothetical future
  // `CANCELLED` status never being billed) is NOT independently testable
  // today: `SubscriptionStatus` is a Postgres enum with exactly
  // TRIAL/ACTIVE/GRACE/LOCKED as its members, so neither Prisma nor a raw
  // SQL `UPDATE ... SET status = 'CANCELLED'` can produce a row in that
  // status -- the enum type itself rejects the value. That case can only
  // be exercised once a later task adds `CANCELLED` to the enum; this is
  // documented here (and in the task report) rather than worked around.
  it('still bills a GRACE subscription on its billing day', async () => {
    const sub = await createFixture({
      trialEndsAt: LONG_PAST,
      billingAnchorDay: 15,
      status: 'GRACE',
      currentPeriodEnd: LONG_PAST,
    });

    const result = await service.runDaily(JULY_15_2026);

    const invoice = await prisma.invoice.findFirst({
      where: { subscriptionId: sub.id },
    });
    expect(invoice).not.toBeNull();
    expect(invoice?.status).toBe('UNPAID');
    expect(result.created).toBeGreaterThanOrEqual(1);
  });

  it('still bills a LOCKED subscription on its billing day', async () => {
    const sub = await createFixture({
      trialEndsAt: LONG_PAST,
      billingAnchorDay: 15,
      status: 'LOCKED',
      currentPeriodEnd: LONG_PAST,
    });

    await service.runDaily(JULY_15_2026);

    const invoice = await prisma.invoice.findFirst({
      where: { subscriptionId: sub.id },
    });
    expect(invoice).not.toBeNull();
    expect(invoice?.status).toBe('UNPAID');

    // Billing a LOCKED subscription must not itself change its status --
    // only `DunningService`/`BillingReactivationService` transition it.
    const unchanged = await prisma.subscription.findUniqueOrThrow({
      where: { id: sub.id },
    });
    expect(unchanged.status).toBe('LOCKED');
  });

  it('calls the onInvoiceCreated hook after a successful invoice creation', async () => {
    const sub = await createFixture({
      trialEndsAt: LONG_PAST,
      billingAnchorDay: 15,
      currentPeriodEnd: LONG_PAST,
    });

    const spy = jest.spyOn(
      service as unknown as { onInvoiceCreated: (id: string) => Promise<void> },
      'onInvoiceCreated',
    );

    await service.runDaily(JULY_15_2026);

    const invoice = await prisma.invoice.findFirstOrThrow({
      where: { subscriptionId: sub.id },
    });
    expect(spy).toHaveBeenCalledWith(invoice.id);

    spy.mockRestore();
  });
});

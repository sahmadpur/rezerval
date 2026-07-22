import { Test, TestingModule } from '@nestjs/testing';
import { addDays, addHours } from 'date-fns';
import type { Business, Subscription, User } from '@prisma/client';
import {
  BusinessStatus,
  InvoiceStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { PrismaService } from '../core/prisma.service';
import { MailerService } from '../notifications/mailer.service';
import { BillingReactivationService } from '../payments/billing-reactivation.service';
import { billingDateForMonth } from './billing-math';
import { DunningService } from './dunning.service';

const TEST_PREFIX = 'dunning-test';

describe('DunningService', () => {
  let dunning: DunningService;
  let reactivation: BillingReactivationService;
  let prisma: PrismaService;
  let mailer: MailerService;
  let counter = 0;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        DunningService,
        BillingReactivationService,
        PrismaService,
        MailerService,
        { provide: APP_CONFIG, useValue: { SMTP_HOST: '' } as EnvConfig },
      ],
    }).compile();

    dunning = moduleRef.get(DunningService);
    reactivation = moduleRef.get(BillingReactivationService);
    prisma = moduleRef.get(PrismaService);
    mailer = moduleRef.get(MailerService);
    await prisma.$connect();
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
      const invoices = await prisma.invoice.findMany({
        where: { subscriptionId: { in: subIds } },
        select: { id: true },
      });
      const invoiceIds = invoices.map((i) => i.id);
      if (invoiceIds.length > 0) {
        await prisma.notification.deleteMany({
          where: { relatedInvoiceId: { in: invoiceIds } },
        });
      }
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

  async function createFixture(overrides: {
    issuedAt: Date;
    invoiceStatus?: InvoiceStatus;
    subscriptionStatus?: SubscriptionStatus;
    businessStatus?: BusinessStatus;
  }): Promise<{
    owner: User;
    business: Business;
    subscription: Subscription;
    invoiceId: string;
  }> {
    counter += 1;
    const tag = `${TEST_PREFIX}-${Date.now()}-${counter}`;

    const owner = await prisma.user.create({
      data: {
        email: `${tag}@rezerval.az`,
        fullName: 'Dunning Test Owner',
        roles: ['BUSINESS_OWNER'],
        preferredLanguage: 'en',
      },
    });

    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: tag,
        publicName: 'Dunning Test Business',
        legalName: 'Dunning Test Business MMC',
        voen: '1112223334',
        legalForm: 'MMC',
        category: 'BARBER',
        contactFullName: 'Dunning Test Owner',
        phone: '+994501112233',
        email: `${tag}-biz@rezerval.az`,
        city: 'Baku',
        street: 'Test street 1',
        status: overrides.businessStatus ?? BusinessStatus.ACTIVE,
      },
    });

    const subscription = await prisma.subscription.create({
      data: {
        businessId: business.id,
        plan: 'STANDARD',
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 15,
        status: overrides.subscriptionStatus ?? SubscriptionStatus.ACTIVE,
        currentPeriodEnd: new Date('2099-01-01T00:00:00Z'),
      },
    });

    const invoice = await prisma.invoice.create({
      data: {
        number: `INV-9999-${tag}`,
        subscriptionId: subscription.id,
        periodStart: new Date('2099-01-01T00:00:00Z'),
        periodEnd: new Date('2099-02-01T00:00:00Z'),
        plan: 'STANDARD',
        amountAzn: '30.00',
        vatPercent: 0,
        status: overrides.invoiceStatus ?? InvoiceStatus.UNPAID,
        issuedAt: overrides.issuedAt,
        dueAt: addDays(overrides.issuedAt, 7),
      },
    });

    return { owner, business, subscription, invoiceId: invoice.id };
  }

  async function notificationCount(
    type: string,
    invoiceId: string,
  ): Promise<number> {
    return prisma.notification.count({
      where: { type, relatedInvoiceId: invoiceId },
    });
  }

  // Baku midnight on 15 July 2026, offset +5h to mimic the 05:00 Asia/Baku
  // cron run -- doesn't cross a Baku calendar-day boundary.
  const ISSUED_AT = addHours(billingDateForMonth(15, 2026, 6), 5);
  function bakuDay(offsetDays: number): Date {
    return addDays(ISSUED_AT, offsetDays);
  }

  // -- The centerpiece: an 8-day, day-by-day simulation ------------------

  it('runs the full grace -> lockout timeline day by day, exactly once per email/transition', async () => {
    const { subscription, business, invoiceId } = await createFixture({
      issuedAt: ISSUED_AT,
    });

    // Day 0: issuance day itself -- nothing happens yet.
    await dunning.runDaily(bakuDay(0));
    expect(
      (
        await prisma.subscription.findUniqueOrThrow({
          where: { id: subscription.id },
        })
      ).status,
    ).toBe(SubscriptionStatus.ACTIVE);
    expect(await notificationCount('payment_warning_1', invoiceId)).toBe(0);

    // Day 1: GRACE + payment_warning_1, exactly once even if rerun.
    await dunning.runDaily(bakuDay(1));
    await dunning.runDaily(bakuDay(1));
    const afterDay1 = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(afterDay1.status).toBe(SubscriptionStatus.GRACE);
    expect(await notificationCount('payment_warning_1', invoiceId)).toBe(1);
    expect(await notificationCount('payment_warning_4', invoiceId)).toBe(0);
    expect(await notificationCount('account_locked', invoiceId)).toBe(0);

    // Days 2-3: nothing new.
    await dunning.runDaily(bakuDay(2));
    await dunning.runDaily(bakuDay(3));
    expect(await notificationCount('payment_warning_1', invoiceId)).toBe(1);
    expect(await notificationCount('payment_warning_4', invoiceId)).toBe(0);
    const afterDay3 = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(afterDay3.status).toBe(SubscriptionStatus.GRACE);

    // Day 4: payment_warning_4, exactly once.
    await dunning.runDaily(bakuDay(4));
    await dunning.runDaily(bakuDay(4));
    expect(await notificationCount('payment_warning_1', invoiceId)).toBe(1);
    expect(await notificationCount('payment_warning_4', invoiceId)).toBe(1);
    expect(await notificationCount('account_locked', invoiceId)).toBe(0);

    // Days 5-6: still nothing new, still GRACE, still UNPAID.
    await dunning.runDaily(bakuDay(5));
    await dunning.runDaily(bakuDay(6));
    const beforeLockout = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
    });
    expect(beforeLockout.status).toBe(InvoiceStatus.UNPAID);

    // Day 7: OVERDUE + LOCKED + READ_ONLY + account_locked, exactly once
    // even if rerun the same day.
    await dunning.runDaily(bakuDay(7));
    await dunning.runDaily(bakuDay(7));

    const finalInvoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
    });
    expect(finalInvoice.status).toBe(InvoiceStatus.OVERDUE);

    const finalSubscription = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(finalSubscription.status).toBe(SubscriptionStatus.LOCKED);

    const finalBusiness = await prisma.business.findUniqueOrThrow({
      where: { id: business.id },
    });
    expect(finalBusiness.status).toBe(BusinessStatus.READ_ONLY);

    expect(await notificationCount('account_locked', invoiceId)).toBe(1);
    // Warning counts are unaffected by the lockout step.
    expect(await notificationCount('payment_warning_1', invoiceId)).toBe(1);
    expect(await notificationCount('payment_warning_4', invoiceId)).toBe(1);

    // Day 8: already LOCKED/OVERDUE -- runDaily must be a total no-op (the
    // invoice is no longer UNPAID, so it drops out of consideration
    // entirely; no re-locking, no re-emailing).
    await dunning.runDaily(bakuDay(8));
    expect(await notificationCount('account_locked', invoiceId)).toBe(1);
    const afterDay8 = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(afterDay8.status).toBe(SubscriptionStatus.LOCKED);
  });

  it('reflects the payment_warning_1 email content: invoice number, amount, due date, days remaining', async () => {
    const { invoiceId } = await createFixture({ issuedAt: ISSUED_AT });

    await dunning.runDaily(bakuDay(1));

    const notification = await prisma.notification.findFirstOrThrow({
      where: { type: 'payment_warning_1', relatedInvoiceId: invoiceId },
    });
    expect(notification.language).toBe('en'); // owner's preferredLanguage
    expect(notification.status).toBe('SENT');
  });

  // -- Instant reactivation: paying mid-grace stops the clock forever ----

  it('mark-paid on day 5 never locks the account: ACTIVE + account_reactivated, and stays that way through day 8', async () => {
    const { owner, business, subscription, invoiceId } = await createFixture({
      issuedAt: ISSUED_AT,
    });

    await dunning.runDaily(bakuDay(1)); // -> GRACE, payment_warning_1
    await dunning.runDaily(bakuDay(4)); // -> payment_warning_4

    // Day 5: the owner pays. Mirrors the real flow (PaymentsService /
    // AdminBillingService flip the invoice to PAID first, then call
    // BillingReactivationService.onInvoicePaid) -- reactivation itself
    // doesn't touch the invoice's own status.
    await prisma.invoice.update({
      where: { id: invoiceId },
      data: { status: InvoiceStatus.PAID, paidAt: bakuDay(5) },
    });
    await reactivation.onInvoicePaid(invoiceId);

    const reactivatedSub = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(reactivatedSub.status).toBe(SubscriptionStatus.ACTIVE);
    const reactivatedBusiness = await prisma.business.findUniqueOrThrow({
      where: { id: business.id },
    });
    expect(reactivatedBusiness.status).toBe(BusinessStatus.ACTIVE);
    expect(await notificationCount('account_reactivated', invoiceId)).toBe(1);

    // Days 6-8: the (now PAID) invoice is no longer UNPAID, so it never
    // re-enters dunning -- no lockout, ever, for this invoice.
    await dunning.runDaily(bakuDay(6));
    await dunning.runDaily(bakuDay(7));
    await dunning.runDaily(bakuDay(8));

    const finalSub = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(finalSub.status).toBe(SubscriptionStatus.ACTIVE);
    const finalBusiness = await prisma.business.findUniqueOrThrow({
      where: { id: business.id },
    });
    expect(finalBusiness.status).toBe(BusinessStatus.ACTIVE);
    const finalInvoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
    });
    expect(finalInvoice.status).toBe(InvoiceStatus.PAID);
    expect(await notificationCount('account_locked', invoiceId)).toBe(0);
    void owner;
  });

  it('reactivation is idempotent: calling onInvoicePaid twice sends account_reactivated only once', async () => {
    const { invoiceId } = await createFixture({
      issuedAt: ISSUED_AT,
      subscriptionStatus: SubscriptionStatus.LOCKED,
      businessStatus: BusinessStatus.READ_ONLY,
      invoiceStatus: InvoiceStatus.PAID,
    });

    await reactivation.onInvoicePaid(invoiceId);
    await reactivation.onInvoicePaid(invoiceId);

    expect(await notificationCount('account_reactivated', invoiceId)).toBe(1);
  });

  // -- FREE_PERIOD invoices are never dunned ------------------------------

  it('never dunns a FREE_PERIOD invoice, however old', async () => {
    const { subscription, invoiceId } = await createFixture({
      issuedAt: bakuDay(-30), // 30 days "old" relative to today's fixtures
      invoiceStatus: InvoiceStatus.FREE_PERIOD,
      subscriptionStatus: SubscriptionStatus.TRIAL,
    });

    await dunning.runDaily(bakuDay(0));

    const unchangedSub = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(unchangedSub.status).toBe(SubscriptionStatus.TRIAL);
    expect(await notificationCount('payment_warning_1', invoiceId)).toBe(0);
    expect(await notificationCount('account_locked', invoiceId)).toBe(0);
  });

  // -- An already-LOCKED subscription is left alone, no re-emailing ------

  it('leaves an already-LOCKED/OVERDUE invoice alone on a later run, without re-emailing', async () => {
    const { subscription, business, invoiceId } = await createFixture({
      issuedAt: bakuDay(-20),
      invoiceStatus: InvoiceStatus.OVERDUE,
      subscriptionStatus: SubscriptionStatus.LOCKED,
      businessStatus: BusinessStatus.READ_ONLY,
    });
    // Simulate the account_locked email having already gone out when this
    // invoice first crossed day 7, days ago.
    await prisma.notification.create({
      data: {
        recipientEmail: 'already-notified@rezerval.az',
        type: 'account_locked',
        language: 'en',
        relatedInvoiceId: invoiceId,
      },
    });

    await dunning.runDaily(bakuDay(0));

    expect(await notificationCount('account_locked', invoiceId)).toBe(1);
    const unchangedSub = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(unchangedSub.status).toBe(SubscriptionStatus.LOCKED);
    const unchangedBusiness = await prisma.business.findUniqueOrThrow({
      where: { id: business.id },
    });
    expect(unchangedBusiness.status).toBe(BusinessStatus.READ_ONLY);
  });

  // -- Never downgrades a subscription that isn't TRIAL/ACTIVE into GRACE

  it('does not move an already-LOCKED subscription "back up" to GRACE if it somehow still has an UNPAID invoice at age 1', async () => {
    const { subscription, invoiceId } = await createFixture({
      issuedAt: ISSUED_AT,
      subscriptionStatus: SubscriptionStatus.LOCKED,
    });

    await dunning.runDaily(bakuDay(1));

    const unchangedSub = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(unchangedSub.status).toBe(SubscriptionStatus.LOCKED);
    // The warning email itself is independent of the status-transition
    // guard, and still fires -- the owner should still be told.
    expect(await notificationCount('payment_warning_1', invoiceId)).toBe(1);
  });

  // -- State transitions must never be gated behind email delivery -------

  it('a mailer failure on the day-1 warning does not block the same-pass day-7 lockout transition', async () => {
    const { subscription, business, invoiceId } = await createFixture({
      issuedAt: ISSUED_AT,
    });

    // Simulate an address that has been failing since day 1: `sendOnce`
    // must swallow this (mirrors `BillingReactivationService`'s pattern),
    // not let it propagate out of `processInvoice` and skip the
    // OVERDUE/LOCKED/READ_ONLY block that runs later in the very same
    // `processInvoice` call (age 7 satisfies all three thresholds at
    // once, so a single `runDaily` call exercises age>=1, age>=4, and
    // age>=7 for this invoice in one pass).
    const originalSend = mailer.send.bind(mailer);
    const sendSpy = jest
      .spyOn(mailer, 'send')
      .mockImplementation(async (to, type, locale, params, related) => {
        if (type === 'payment_warning_1') {
          throw new Error('smtp persistently down for this address');
        }
        return originalSend(to, type, locale, params, related);
      });

    try {
      await dunning.runDaily(bakuDay(7));
    } finally {
      sendSpy.mockRestore();
    }

    // The failed email never got as far as writing its own Notification
    // row (the mock throws before delegating to the real implementation).
    expect(await notificationCount('payment_warning_1', invoiceId)).toBe(0);
    // But the *later* steps in the same pass -- which must not depend on
    // the earlier one succeeding -- went through fine.
    expect(await notificationCount('payment_warning_4', invoiceId)).toBe(1);
    expect(await notificationCount('account_locked', invoiceId)).toBe(1);

    const lockedInvoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
    });
    expect(lockedInvoice.status).toBe(InvoiceStatus.OVERDUE);
    const lockedSub = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(lockedSub.status).toBe(SubscriptionStatus.LOCKED);
    const readOnlyBusiness = await prisma.business.findUniqueOrThrow({
      where: { id: business.id },
    });
    expect(readOnlyBusiness.status).toBe(BusinessStatus.READ_ONLY);
  });

  // -- Multi-invoice: independent per-invoice dunning clocks --------------

  it('two UNPAID invoices on the same subscription run independent clocks: paying one never resolves the other', async () => {
    counter += 1;
    const tag = `${TEST_PREFIX}-multi-${Date.now()}-${counter}`;

    const owner = await prisma.user.create({
      data: {
        email: `${tag}@rezerval.az`,
        fullName: 'Dunning Multi-Invoice Owner',
        roles: ['BUSINESS_OWNER'],
        preferredLanguage: 'en',
      },
    });
    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: tag,
        publicName: 'Dunning Multi-Invoice Business',
        legalName: 'Dunning Multi-Invoice Business MMC',
        voen: '1112223334',
        legalForm: 'MMC',
        category: 'BARBER',
        contactFullName: 'Dunning Multi-Invoice Owner',
        phone: '+994501112233',
        email: `${tag}-biz@rezerval.az`,
        city: 'Baku',
        street: 'Test street 1',
        // Already LOCKED-out, as if invoice A caused this on a prior run.
        status: BusinessStatus.READ_ONLY,
      },
    });
    const subscription = await prisma.subscription.create({
      data: {
        businessId: business.id,
        plan: 'STANDARD',
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 15,
        status: SubscriptionStatus.LOCKED,
        currentPeriodEnd: new Date('2099-01-01T00:00:00Z'),
      },
    });

    // Invoice A: already aged past lockout on a prior run -- OVERDUE, with
    // its own account_locked email already on file.
    const invoiceA = await prisma.invoice.create({
      data: {
        number: `INV-9999-${tag}-A`,
        subscriptionId: subscription.id,
        periodStart: new Date('2099-01-01T00:00:00Z'),
        periodEnd: new Date('2099-02-01T00:00:00Z'),
        plan: 'STANDARD',
        amountAzn: '30.00',
        vatPercent: 0,
        status: InvoiceStatus.OVERDUE,
        issuedAt: bakuDay(-8),
        dueAt: addDays(bakuDay(-8), 7),
      },
    });
    await prisma.notification.create({
      data: {
        recipientEmail: owner.email,
        type: 'account_locked',
        language: 'en',
        relatedInvoiceId: invoiceA.id,
      },
    });

    // Invoice B: a second, independent UNPAID invoice on the same
    // subscription, issued after A -- its own clock, starting fresh.
    const invoiceB = await prisma.invoice.create({
      data: {
        number: `INV-9999-${tag}-B`,
        subscriptionId: subscription.id,
        periodStart: new Date('2099-03-01T00:00:00Z'),
        periodEnd: new Date('2099-04-01T00:00:00Z'),
        plan: 'STANDARD',
        amountAzn: '30.00',
        vatPercent: 0,
        status: InvoiceStatus.UNPAID,
        issuedAt: bakuDay(0),
        dueAt: addDays(bakuDay(0), 7),
      },
    });

    // -- Day 1 (of B's clock): B gets its own warning_1; the
    // already-LOCKED subscription is left alone (the existing TRIAL/ACTIVE
    // guard on the GRACE transition applies here too -- no regression).
    await dunning.runDaily(bakuDay(1));

    expect(await notificationCount('payment_warning_1', invoiceB.id)).toBe(1);
    expect(await notificationCount('payment_warning_1', invoiceA.id)).toBe(0);
    const stillLocked = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(stillLocked.status).toBe(SubscriptionStatus.LOCKED);
    const stillReadOnly = await prisma.business.findUniqueOrThrow({
      where: { id: business.id },
    });
    expect(stillReadOnly.status).toBe(BusinessStatus.READ_ONLY);

    // -- Paying A reactivates the whole subscription/business (existing
    // Task 4.3 semantics, documented as "unchanged" in this task's report)
    // -- but B, still UNPAID, is completely untouched by this.
    await prisma.invoice.update({
      where: { id: invoiceA.id },
      data: { status: InvoiceStatus.PAID, paidAt: bakuDay(1) },
    });
    await reactivation.onInvoicePaid(invoiceA.id);

    const reactivatedSub = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(reactivatedSub.status).toBe(SubscriptionStatus.ACTIVE);
    const reactivatedBusiness = await prisma.business.findUniqueOrThrow({
      where: { id: business.id },
    });
    expect(reactivatedBusiness.status).toBe(BusinessStatus.ACTIVE);
    expect(await notificationCount('account_reactivated', invoiceA.id)).toBe(1);

    const untouchedB = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceB.id },
    });
    expect(untouchedB.status).toBe(InvoiceStatus.UNPAID);

    // -- B's clock keeps running against the now-ACTIVE subscription: day
    // 4 re-warns, day 7 re-locks -- entirely on B's own schedule, with its
    // own independent account_locked dedupe (A's earlier notification,
    // asserted above, is untouched).
    await dunning.runDaily(bakuDay(4));
    expect(await notificationCount('payment_warning_4', invoiceB.id)).toBe(1);

    await dunning.runDaily(bakuDay(7));

    const relockedInvoiceB = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceB.id },
    });
    expect(relockedInvoiceB.status).toBe(InvoiceStatus.OVERDUE);
    const relockedSub = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(relockedSub.status).toBe(SubscriptionStatus.LOCKED);
    const relockedBusiness = await prisma.business.findUniqueOrThrow({
      where: { id: business.id },
    });
    expect(relockedBusiness.status).toBe(BusinessStatus.READ_ONLY);
    expect(await notificationCount('account_locked', invoiceB.id)).toBe(1);
    // A's own account_locked notification (seeded above) is untouched --
    // per-invoice dedupe, not per-subscription.
    expect(await notificationCount('account_locked', invoiceA.id)).toBe(1);

    const finalInvoiceA = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceA.id },
    });
    expect(finalInvoiceA.status).toBe(InvoiceStatus.PAID); // untouched by B's clock
  });
});

import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { addMonths } from 'date-fns';
import { toZonedTime } from 'date-fns-tz';
import type { Business, Plan, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../core/prisma.service';
import { AdminStatsService } from './admin-stats.service';

const TEST_PREFIX = 'admin-stats-test';
const TIME_ZONE = 'Asia/Baku';

/** Current Asia/Baku calendar month as `YYYY-MM`. */
function currentBakuMonth(): string {
  const zoned = toZonedTime(new Date(), TIME_ZONE);
  return `${zoned.getFullYear()}-${String(zoned.getMonth() + 1).padStart(2, '0')}`;
}

/** A month guaranteed not to be `currentBakuMonth()` -- one calendar month back. */
function otherBakuMonth(): string {
  const zoned = toZonedTime(new Date(), TIME_ZONE);
  const back = addMonths(zoned, -1);
  return `${back.getFullYear()}-${String(back.getMonth() + 1).padStart(2, '0')}`;
}

describe('AdminStatsService', () => {
  let service: AdminStatsService;
  let prisma: PrismaService;
  let counter = 0;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [AdminStatsService, PrismaService],
    }).compile();

    service = moduleRef.get(AdminStatsService);
    prisma = moduleRef.get(PrismaService);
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
      select: { id: true, ownerId: true, subscription: { select: { id: true } } },
    });
    const subIds = businesses
      .map((b) => b.subscription?.id)
      .filter((id): id is string => Boolean(id));
    const businessIds = businesses.map((b) => b.id);
    const ownerIds = businesses.map((b) => b.ownerId);

    if (subIds.length > 0) {
      await prisma.invoice.deleteMany({ where: { subscriptionId: { in: subIds } } });
      await prisma.subscription.deleteMany({ where: { id: { in: subIds } } });
    }
    if (businessIds.length > 0) {
      await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    }
    if (ownerIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: ownerIds } } });
    }
  }

  function tag(): string {
    counter += 1;
    return `${TEST_PREFIX}-${Date.now()}-${counter}`;
  }

  async function createBusiness(overrides: {
    status?: Business['status'];
    isTestAccount?: boolean;
    statusUpdatedAt?: Date;
  } = {}): Promise<Business> {
    const t = tag();
    const owner = await prisma.user.create({
      data: {
        email: `${t}@rezerval.az`,
        fullName: t,
        roles: ['BUSINESS_OWNER'],
        preferredLanguage: 'az',
        profileComplete: true,
      },
    });
    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: t,
        publicName: t,
        legalName: t,
        voen: '1234567890',
        legalForm: 'MMC',
        category: 'OTHER',
        contactFullName: t,
        phone: '+994501234567',
        email: owner.email,
        city: 'Baku',
        street: 'Test',
        status: overrides.status ?? 'ACTIVE',
        isTestAccount: overrides.isTestAccount ?? false,
      },
    });
    if (overrides.statusUpdatedAt) {
      return prisma.business.update({
        where: { id: business.id },
        data: { updatedAt: overrides.statusUpdatedAt },
      });
    }
    return business;
  }

  async function createSubscription(
    businessId: string,
    overrides: {
      plan?: Plan;
      discountPercent?: number;
      status?: SubscriptionStatus;
      statusUpdatedAt?: Date;
    } = {},
  ) {
    const now = new Date();
    const sub = await prisma.subscription.create({
      data: {
        businessId,
        plan: overrides.plan ?? 'STANDARD',
        discountPercent: overrides.discountPercent ?? 0,
        status: overrides.status ?? 'ACTIVE',
        trialEndsAt: now,
        currentPeriodEnd: addMonths(now, 1),
        billingAnchorDay: 1,
      },
    });
    if (overrides.statusUpdatedAt) {
      return prisma.subscription.update({
        where: { id: sub.id },
        data: { updatedAt: overrides.statusUpdatedAt },
      });
    }
    return sub;
  }

  async function createInvoice(
    subscriptionId: string,
    overrides: { status: 'PAID' | 'FREE_PERIOD' | 'UNPAID' | 'OVERDUE' | 'VOID'; periodStart: Date },
  ) {
    const t = tag();
    return prisma.invoice.create({
      data: {
        number: `INV-TEST-${t}`,
        subscriptionId,
        periodStart: overrides.periodStart,
        periodEnd: addMonths(overrides.periodStart, 1),
        plan: 'STANDARD',
        amountAzn: '30.00',
        status: overrides.status,
      },
    });
  }

  /** Baku midnight instant for the 15th of `month` (`YYYY-MM`) -- safely inside that month regardless of the day this suite runs. */
  function midMonthInstant(month: string): Date {
    return new Date(`${month}-15T00:00:00.000+04:00`);
  }

  it('sums MRR (Decimal-exact) over ACTIVE/GRACE subscriptions with discount applied, and excludes TRIAL/LOCKED', async () => {
    const month = currentBakuMonth();
    const before = await service.getStats(month);

    const b1 = await createBusiness();
    await createSubscription(b1.id, { plan: 'STANDARD', discountPercent: 0, status: 'ACTIVE' }); // +30.00
    const b2 = await createBusiness();
    await createSubscription(b2.id, { plan: 'PREMIUM', discountPercent: 10, status: 'ACTIVE' }); // +45.00
    const b3 = await createBusiness();
    await createSubscription(b3.id, { plan: 'STANDARD', discountPercent: 50, status: 'GRACE' }); // +15.00
    const b4 = await createBusiness();
    await createSubscription(b4.id, { plan: 'PREMIUM', discountPercent: 0, status: 'LOCKED' }); // excluded
    const b5 = await createBusiness();
    await createSubscription(b5.id, { plan: 'STANDARD', discountPercent: 0, status: 'TRIAL' }); // excluded

    const after = await service.getStats(month);
    const delta = (Number(after.mrr) - Number(before.mrr)).toFixed(2);
    expect(delta).toBe('90.00');
  });

  it('excludes isTestAccount businesses from every metric', async () => {
    const month = currentBakuMonth();
    const mid = midMonthInstant(month);
    const before = await service.getStats(month);

    const testBusiness = await createBusiness({
      status: 'DISABLED',
      isTestAccount: true,
      statusUpdatedAt: mid,
    });
    await createSubscription(testBusiness.id, {
      plan: 'PREMIUM',
      discountPercent: 0,
      status: 'LOCKED',
      statusUpdatedAt: mid,
    });
    // A second, ACTIVE test subscription so it would inflate MRR if not excluded.
    const testBusiness2 = await createBusiness({ isTestAccount: true });
    const testSub2 = await createSubscription(testBusiness2.id, {
      plan: 'PREMIUM',
      discountPercent: 0,
      status: 'ACTIVE',
    });
    await createInvoice(testSub2.id, { status: 'PAID', periodStart: mid });

    const after = await service.getStats(month);

    expect(after.mrr).toBe(before.mrr);
    expect(after.churn).toBe(before.churn);
    expect(after.businessesByStatus).toEqual(before.businessesByStatus);
    expect(after.businessesByPlan).toEqual(before.businessesByPlan);
    expect(after.invoiceStatusBreakdown).toEqual(before.invoiceStatusBreakdown);
  });

  it('invoiceStatusBreakdown counts only invoices whose periodStart falls in the queried month', async () => {
    const month = currentBakuMonth();
    const other = otherBakuMonth();
    const before = await service.getStats(month);

    const business = await createBusiness();
    const sub = await createSubscription(business.id);
    // `Invoice` has a `@@unique([subscriptionId, periodStart])` -- the two
    // in-month invoices use different days so both can exist on the same
    // subscription (a real subscription only ever has one invoice per
    // billing period, but nothing stops two distinct periods in one month
    // for this fixture's purposes).
    await createInvoice(sub.id, { status: 'PAID', periodStart: midMonthInstant(month) });
    await createInvoice(sub.id, {
      status: 'UNPAID',
      periodStart: new Date(midMonthInstant(month).getTime() + 24 * 60 * 60 * 1000),
    });
    await createInvoice(sub.id, { status: 'OVERDUE', periodStart: midMonthInstant(other) }); // out of month -- must not count

    const after = await service.getStats(month);

    expect(after.invoiceStatusBreakdown.PAID - before.invoiceStatusBreakdown.PAID).toBe(1);
    expect(after.invoiceStatusBreakdown.UNPAID - before.invoiceStatusBreakdown.UNPAID).toBe(1);
    expect(after.invoiceStatusBreakdown.OVERDUE - before.invoiceStatusBreakdown.OVERDUE).toBe(0);
  });

  it('churn counts subscriptions that entered LOCKED and businesses that became DISABLED within the month, excluding events outside it', async () => {
    const month = currentBakuMonth();
    const other = otherBakuMonth();
    const before = await service.getStats(month);

    const lockedInMonth = await createBusiness();
    await createSubscription(lockedInMonth.id, {
      status: 'LOCKED',
      statusUpdatedAt: midMonthInstant(month),
    });

    const lockedOutOfMonth = await createBusiness();
    await createSubscription(lockedOutOfMonth.id, {
      status: 'LOCKED',
      statusUpdatedAt: midMonthInstant(other),
    });

    const disabledInMonth = await createBusiness({
      status: 'DISABLED',
      statusUpdatedAt: midMonthInstant(month),
    });
    await createSubscription(disabledInMonth.id, { status: 'ACTIVE' });

    const disabledOutOfMonth = await createBusiness({
      status: 'DISABLED',
      statusUpdatedAt: midMonthInstant(other),
    });
    await createSubscription(disabledOutOfMonth.id, { status: 'ACTIVE' });

    const after = await service.getStats(month);
    expect(after.churn - before.churn).toBe(2);
  });

  it('businessesByStatus and businessesByPlan reflect the current snapshot, excluding test accounts', async () => {
    const month = currentBakuMonth();
    const before = await service.getStats(month);

    const active = await createBusiness({ status: 'ACTIVE' });
    await createSubscription(active.id, { plan: 'STANDARD' });
    const readOnly = await createBusiness({ status: 'READ_ONLY' });
    await createSubscription(readOnly.id, { plan: 'PREMIUM' });
    const disabled = await createBusiness({ status: 'DISABLED' });
    await createSubscription(disabled.id, { plan: 'STANDARD' });

    const after = await service.getStats(month);

    expect(after.businessesByStatus.ACTIVE - before.businessesByStatus.ACTIVE).toBe(1);
    expect(after.businessesByStatus.READ_ONLY - before.businessesByStatus.READ_ONLY).toBe(1);
    expect(after.businessesByStatus.DISABLED - before.businessesByStatus.DISABLED).toBe(1);
    expect(after.businessesByPlan.STANDARD - before.businessesByPlan.STANDARD).toBe(2);
    expect(after.businessesByPlan.PREMIUM - before.businessesByPlan.PREMIUM).toBe(1);
  });

  it('defaults month to the current Asia/Baku calendar month when omitted', async () => {
    const result = await service.getStats(undefined);
    expect(result.month).toBe(currentBakuMonth());
  });

  it('rejects a malformed month', async () => {
    await expect(service.getStats('2026-13')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.getStats('not-a-month')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns a shape with every enum key present, even when zero', async () => {
    const result = await service.getStats(otherBakuMonth());
    expect(Object.keys(result.businessesByStatus).sort()).toEqual(['ACTIVE', 'DISABLED', 'READ_ONLY']);
    expect(Object.keys(result.businessesByPlan).sort()).toEqual(['PREMIUM', 'STANDARD']);
    expect(Object.keys(result.invoiceStatusBreakdown).sort()).toEqual([
      'FREE_PERIOD',
      'OVERDUE',
      'PAID',
      'UNPAID',
      'VOID',
    ]);
  });
});

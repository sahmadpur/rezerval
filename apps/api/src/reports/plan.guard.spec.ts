import { ExecutionContext } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { Business, Plan, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../core/prisma.service';
import { PremiumGuard } from './plan.guard';

const TEST_PREFIX = 'plan-guard-test';

function contextWithBusiness(business: Business | undefined): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ business }),
    }),
  } as unknown as ExecutionContext;
}

describe('PremiumGuard', () => {
  let guard: PremiumGuard;
  let prisma: PrismaService;
  let counter = 0;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [PremiumGuard, PrismaService],
    }).compile();

    guard = moduleRef.get(PremiumGuard);
    prisma = moduleRef.get(PrismaService);
    await prisma.$connect();
    await purgeTestData();
  }, 30000);

  afterAll(async () => {
    await purgeTestData();
    await prisma.$disconnect();
  }, 30000);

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
      await prisma.subscription.deleteMany({ where: { id: { in: subIds } } });
    }
    if (businessIds.length > 0) {
      await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    }
    if (ownerIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: ownerIds } } });
    }
  }

  async function fixture(
    plan: Plan,
    status: SubscriptionStatus,
  ): Promise<Business> {
    counter += 1;
    const tag = `${TEST_PREFIX}-${Date.now()}-${counter}`;
    const owner = await prisma.user.create({
      data: {
        email: `${tag}@rezerval.az`,
        fullName: 'Plan Guard Test Owner',
        roles: ['BUSINESS_OWNER'],
      },
    });
    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: tag,
        publicName: 'Plan Guard Test Business',
        legalName: 'Plan Guard Test Business MMC',
        voen: '1112223334',
        legalForm: 'MMC',
        category: 'BARBER',
        contactFullName: 'Plan Guard Test Owner',
        phone: '+994501112233',
        email: `${tag}-biz@rezerval.az`,
        city: 'Baku',
        street: 'Test street 1',
      },
    });
    await prisma.subscription.create({
      data: {
        businessId: business.id,
        plan,
        trialEndsAt: new Date('2099-01-01T00:00:00Z'),
        billingAnchorDay: 15,
        status,
        currentPeriodEnd: new Date('2099-02-01T00:00:00Z'),
      },
    });
    return business;
  }

  it('rejects (403 PREMIUM_REQUIRED) a STANDARD plan, ACTIVE (paid) subscription', async () => {
    const business = await fixture('STANDARD', 'ACTIVE');
    await expect(
      guard.canActivate(contextWithBusiness(business)),
    ).rejects.toMatchObject({
      status: 403,
      response: { error: 'PREMIUM_REQUIRED' },
    });
  });

  it('allows a PREMIUM plan, ACTIVE (paid) subscription', async () => {
    const business = await fixture('PREMIUM', 'ACTIVE');
    await expect(
      guard.canActivate(contextWithBusiness(business)),
    ).resolves.toBe(true);
  });

  it('allows a PREMIUM plan, TRIAL subscription (trial-with-premium unlocks per product decision)', async () => {
    const business = await fixture('PREMIUM', 'TRIAL');
    await expect(
      guard.canActivate(contextWithBusiness(business)),
    ).resolves.toBe(true);
  });

  it('rejects (403 PREMIUM_REQUIRED) a STANDARD plan, TRIAL subscription', async () => {
    const business = await fixture('STANDARD', 'TRIAL');
    await expect(
      guard.canActivate(contextWithBusiness(business)),
    ).rejects.toMatchObject({
      status: 403,
      response: { error: 'PREMIUM_REQUIRED' },
    });
  });

  it('rejects when the request has no resolved business (OwnerGuard should run first)', async () => {
    await expect(
      guard.canActivate(contextWithBusiness(undefined)),
    ).rejects.toMatchObject({
      status: 403,
      response: { error: 'PREMIUM_REQUIRED' },
    });
  });
});

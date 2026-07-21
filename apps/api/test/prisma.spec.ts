import { PrismaClient } from '@prisma/client';

describe('Booking overlap exclusion constraint', () => {
  const prisma = new PrismaClient();
  let businessId: string;
  let serviceId: string;
  let staffId: string;
  let ownerId: string;

  beforeAll(async () => {
    const owner = await prisma.user.create({
      data: {
        email: `overlap-test-owner-${Date.now()}@rezerval.az`,
        fullName: 'Overlap Test Owner',
        roles: ['BUSINESS_OWNER'],
      },
    });
    ownerId = owner.id;

    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: `overlap-test-business-${Date.now()}`,
        publicName: 'Overlap Test Business',
        legalName: 'Overlap Test Business MMC',
        voen: '1112223334',
        legalForm: 'MMC',
        category: 'BARBER',
        contactFullName: 'Overlap Test Owner',
        phone: '+994501112233',
        email: 'overlap-test@rezerval.az',
        city: 'Baku',
        street: 'Test street 1',
      },
    });
    businessId = business.id;

    const service = await prisma.service.create({
      data: {
        businessId: business.id,
        nameAz: 'Test xidmət',
        durationMin: 30,
        priceAzn: 10,
      },
    });
    serviceId = service.id;

    const staff = await prisma.staffMember.create({
      data: {
        businessId: business.id,
        name: 'Test Staff',
      },
    });
    staffId = staff.id;
  });

  afterEach(async () => {
    await prisma.booking.deleteMany({ where: { businessId } });
  });

  afterAll(async () => {
    await prisma.staffMember.delete({ where: { id: staffId } });
    await prisma.service.delete({ where: { id: serviceId } });
    await prisma.business.delete({ where: { id: businessId } });
    await prisma.user.delete({ where: { id: ownerId } });
    await prisma.$disconnect();
  });

  it('rejects a second CONFIRMED booking that overlaps an existing one for the same staff', async () => {
    const start = new Date('2026-08-03T09:00:00.000Z');
    const end = new Date('2026-08-03T09:30:00.000Z');

    await prisma.booking.create({
      data: {
        businessId,
        serviceId,
        staffId,
        startsAt: start,
        endsAt: end,
        status: 'CONFIRMED',
        priceAzn: 10,
      },
    });

    // Overlapping range for the same staff member
    const overlappingStart = new Date('2026-08-03T09:15:00.000Z');
    const overlappingEnd = new Date('2026-08-03T09:45:00.000Z');

    // Assert the rejection is specifically the `booking_no_overlap` exclusion
    // constraint (Postgres SQLSTATE 23P01), not some unrelated failure (typo'd
    // field, stale client, FK violation, etc). Prisma 6 surfaces exclusion
    // constraint violations as a PrismaClientUnknownRequestError whose
    // `.message` embeds the raw Postgres error (code + constraint name) —
    // `.code` / `.meta` are not populated for this error class, so we assert
    // on the message text.
    let caught: unknown;
    try {
      await prisma.booking.create({
        data: {
          businessId,
          serviceId,
          staffId,
          startsAt: overlappingStart,
          endsAt: overlappingEnd,
          status: 'CONFIRMED',
          priceAzn: 10,
        },
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    const message = (caught as Error).message;
    expect(message).toContain('23P01');
    expect(message).toContain('booking_no_overlap');
  });

  it('allows a second CONFIRMED booking for the same staff when ranges do not overlap', async () => {
    const start = new Date('2026-08-04T09:00:00.000Z');
    const end = new Date('2026-08-04T09:30:00.000Z');

    await prisma.booking.create({
      data: {
        businessId,
        serviceId,
        staffId,
        startsAt: start,
        endsAt: end,
        status: 'CONFIRMED',
        priceAzn: 10,
      },
    });

    const nonOverlappingStart = new Date('2026-08-04T09:30:00.000Z');
    const nonOverlappingEnd = new Date('2026-08-04T10:00:00.000Z');

    const second = await prisma.booking.create({
      data: {
        businessId,
        serviceId,
        staffId,
        startsAt: nonOverlappingStart,
        endsAt: nonOverlappingEnd,
        status: 'CONFIRMED',
        priceAzn: 10,
      },
    });

    expect(second.id).toBeDefined();
  });
});

import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

async function main() {
  // Admin user
  const adminPasswordHash = (await argon2.hash('admin1234!', {
    type: argon2.argon2id,
  })) as string;
  await prisma.user.upsert({
    where: { email: 'admin@rezerval.az' },
    update: {},
    create: {
      email: 'admin@rezerval.az',
      passwordHash: adminPasswordHash,
      fullName: 'RezervAl Admin',
      roles: ['ADMIN'],
      profileComplete: true,
      preferredLanguage: 'az',
    },
  });

  // Demo business owner
  const ownerPasswordHash = (await argon2.hash('owner1234!', {
    type: argon2.argon2id,
  })) as string;
  const owner = await prisma.user.upsert({
    where: { email: 'owner@rezerval.az' },
    update: {},
    create: {
      email: 'owner@rezerval.az',
      passwordHash: ownerPasswordHash,
      fullName: 'Demo Barbershop Owner',
      phone: '+994501234567',
      roles: ['BUSINESS_OWNER'],
      profileComplete: true,
      preferredLanguage: 'az',
    },
  });

  // Demo business (BARBER)
  const business = await prisma.business.upsert({
    where: { slug: 'demo-barbershop' },
    update: {},
    create: {
      ownerId: owner.id,
      slug: 'demo-barbershop',
      publicName: 'Demo Barbershop',
      legalName: 'Demo Barbershop MMC',
      voen: '1234567890',
      legalForm: 'MMC',
      category: 'BARBER',
      contactFullName: 'Demo Barbershop Owner',
      phone: '+994501234567',
      email: 'owner@rezerval.az',
      city: 'Baku',
      street: 'Nizami küçəsi 1',
      isTestAccount: true,
    },
  });

  // Two services
  const haircut = await prisma.service.upsert({
    where: { id: `${business.id}-haircut-seed` },
    update: {},
    create: {
      id: `${business.id}-haircut-seed`,
      businessId: business.id,
      nameAz: 'Saç kəsimi',
      nameRu: 'Стрижка',
      nameEn: 'Haircut',
      durationMin: 30,
      priceAzn: 15,
      bufferMin: 5,
    },
  });

  const beardTrim = await prisma.service.upsert({
    where: { id: `${business.id}-beard-trim-seed` },
    update: {},
    create: {
      id: `${business.id}-beard-trim-seed`,
      businessId: business.id,
      nameAz: 'Saqqal düzəlişi',
      nameRu: 'Стрижка бороды',
      nameEn: 'Beard trim',
      durationMin: 20,
      priceAzn: 10,
      bufferMin: 5,
    },
  });

  // One staff member, linked to both services
  const staff = await prisma.staffMember.upsert({
    where: { id: `${business.id}-staff-seed` },
    update: {},
    create: {
      id: `${business.id}-staff-seed`,
      businessId: business.id,
      name: 'Elvin Məmmədov',
      services: {
        create: [{ serviceId: haircut.id }, { serviceId: beardTrim.id }],
      },
    },
  });

  // Working hours: Mon-Sat 09:00-18:00 with 13:00-14:00 break (weekday 0=Monday .. 6=Sunday)
  const workingHoursData = [0, 1, 2, 3, 4, 5].map((weekday) => ({
    businessId: business.id,
    staffId: staff.id,
    weekday,
    startMin: 9 * 60,
    endMin: 18 * 60,
    breakStartMin: 13 * 60,
    breakEndMin: 14 * 60,
  }));

  for (const wh of workingHoursData) {
    const existing = await prisma.workingHours.findFirst({
      where: {
        businessId: wh.businessId,
        staffId: wh.staffId,
        weekday: wh.weekday,
      },
    });
    if (!existing) {
      await prisma.workingHours.create({ data: wh });
    }
  }

  // Subscription TRIAL/STANDARD
  const now = new Date();
  const trialEndsAt = new Date(now);
  trialEndsAt.setMonth(trialEndsAt.getMonth() + 3);

  await prisma.subscription.upsert({
    where: { businessId: business.id },
    update: {},
    create: {
      businessId: business.id,
      plan: 'STANDARD',
      trialEndsAt,
      billingAnchorDay: now.getDate() > 28 ? 28 : now.getDate(),
      status: 'TRIAL',
      currentPeriodEnd: trialEndsAt,
    },
  });

  // Demo customer
  const customerPasswordHash = (await argon2.hash('customer1234!', {
    type: argon2.argon2id,
  })) as string;
  await prisma.user.upsert({
    where: { email: 'customer@rezerval.az' },
    update: {},
    create: {
      email: 'customer@rezerval.az',
      passwordHash: customerPasswordHash,
      fullName: 'Demo Customer',
      phone: '+994507654321',
      roles: ['CUSTOMER'],
      profileComplete: true,
      preferredLanguage: 'az',
    },
  });

  console.log('Seed complete.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

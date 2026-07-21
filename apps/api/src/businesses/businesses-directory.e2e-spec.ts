import type { Server } from 'http';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { Business } from '@prisma/client';
import { AppModule } from '../app.module';
import { PrismaService } from '../core/prisma.service';

const TEST_EMAIL_DOMAIN = 'businesses-dir-e2e-test.rezerval.az';

type BusinessPublicListItem = { id: string; slug: string; publicName: string };
type ApiErrorBody = { statusCode: number; error: string; message: string };
type BusinessProfileResponseBody = {
  acceptingBookings: boolean;
  description: string;
  services: Array<{ name: string }>;
  staff: Array<{ id: string; name: string }>;
};

describe('Public businesses directory + profile (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let counter = 0;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();

    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    await prisma.business.deleteMany({
      where: { owner: { email: { contains: TEST_EMAIL_DOMAIN } } },
    });
    await prisma.user.deleteMany({
      where: { email: { contains: TEST_EMAIL_DOMAIN } },
    });
    await app.close();
  });

  function httpServer(): Server {
    return app.getHttpServer() as Server;
  }

  function uniqueSlug(label: string): string {
    counter += 1;
    return `${label}-${Date.now()}-${counter}`;
  }

  /**
   * Directly seeds a Business row (+ optionally one Service) via Prisma,
   * bypassing the registration flow. Each call creates its own owner user --
   * `Business.ownerId` is `@unique` (Task 2.1 review fix: one business per
   * owner enforced at the DB level), so distinct seeded businesses can't
   * share an owner the way earlier versions of this helper did.
   */
  async function seedBusiness(
    overrides: Partial<Business> & { slug: string },
  ): Promise<Business> {
    const owner = await prisma.user.create({
      data: {
        email: `owner-${overrides.slug}-${Date.now()}-${Math.random().toString(36).slice(2)}@${TEST_EMAIL_DOMAIN}`,
        fullName: 'Directory Test Owner',
        roles: ['BUSINESS_OWNER'],
      },
    });

    return prisma.business.create({
      data: {
        ownerId: owner.id,
        publicName: overrides.publicName ?? `Business ${overrides.slug}`,
        legalName: 'Seeded MMC',
        voen: '1234567890',
        legalForm: 'MMC',
        category: overrides.category ?? 'BARBER',
        contactFullName: 'Seed Contact',
        phone: '+994501234567',
        email: 'seed@example.com',
        city: overrides.city ?? 'Baku',
        street: 'Seed street 1',
        status: overrides.status ?? 'ACTIVE',
        isTestAccount: overrides.isTestAccount ?? false,
        descriptionAz: overrides.descriptionAz,
        descriptionRu: overrides.descriptionRu,
        descriptionEn: overrides.descriptionEn,
        ...overrides,
      },
    });
  }

  describe('GET /public/businesses (directory list)', () => {
    it('returns only ACTIVE, non-test-account businesses', async () => {
      const active = await seedBusiness({
        slug: uniqueSlug('active-visible'),
        publicName: `Active Visible ${Date.now()}`,
      });
      const readOnly = await seedBusiness({
        slug: uniqueSlug('read-only-hidden'),
        status: 'READ_ONLY',
      });
      const disabled = await seedBusiness({
        slug: uniqueSlug('disabled-hidden'),
        status: 'DISABLED',
      });
      const testAccount = await seedBusiness({
        slug: uniqueSlug('test-hidden'),
        isTestAccount: true,
      });

      const res = await request(httpServer())
        .get('/api/v1/public/businesses')
        .query({ query: active.publicName })
        .expect(200);

      const ids = (res.body as BusinessPublicListItem[]).map((b) => b.id);
      expect(ids).toContain(active.id);
      expect(ids).not.toContain(readOnly.id);
      expect(ids).not.toContain(disabled.id);
      expect(ids).not.toContain(testAccount.id);
    });

    it('filters by category', async () => {
      const doctor = await seedBusiness({
        slug: uniqueSlug('doctor-cat'),
        category: 'DOCTOR',
        publicName: uniqueSlug('CategoryFilterDoctor'),
      });
      const barber = await seedBusiness({
        slug: uniqueSlug('barber-cat'),
        category: 'BARBER',
        publicName: uniqueSlug('CategoryFilterBarber'),
      });

      const res = await request(httpServer())
        .get('/api/v1/public/businesses')
        .query({ category: 'DOCTOR', query: 'CategoryFilter' })
        .expect(200);

      const ids = (res.body as BusinessPublicListItem[]).map((b) => b.id);
      expect(ids).toContain(doctor.id);
      expect(ids).not.toContain(barber.id);
    });

    it('filters by city (case-insensitive)', async () => {
      const ganja = await seedBusiness({
        slug: uniqueSlug('ganja-city'),
        city: 'Ganja',
        publicName: uniqueSlug('CityFilterGanja'),
      });
      const baku = await seedBusiness({
        slug: uniqueSlug('baku-city'),
        city: 'Baku',
        publicName: uniqueSlug('CityFilterBaku'),
      });

      const res = await request(httpServer())
        .get('/api/v1/public/businesses')
        .query({ city: 'ganja', query: 'CityFilter' })
        .expect(200);

      const ids = (res.body as BusinessPublicListItem[]).map((b) => b.id);
      expect(ids).toContain(ganja.id);
      expect(ids).not.toContain(baku.id);
    });

    it('filters by query as a case-insensitive publicName substring match', async () => {
      const marker = uniqueSlug('QueryMarker');
      const matching = await seedBusiness({
        slug: uniqueSlug('match'),
        publicName: `Zeytun ${marker} Salon`,
      });
      const nonMatching = await seedBusiness({
        slug: uniqueSlug('no-match'),
        publicName: `Unrelated ${Date.now()}`,
      });

      const res = await request(httpServer())
        .get('/api/v1/public/businesses')
        .query({ query: marker.toLowerCase() })
        .expect(200);

      const ids = (res.body as BusinessPublicListItem[]).map((b) => b.id);
      expect(ids).toContain(matching.id);
      expect(ids).not.toContain(nonMatching.id);
    });

    it('rejects an invalid category (400)', async () => {
      const res = await request(httpServer())
        .get('/api/v1/public/businesses')
        .query({ category: 'NOT_A_CATEGORY' })
        .expect(400);
      expect((res.body as ApiErrorBody).statusCode).toBe(400);
    });

    it('paginates at 20 per page: page 1 has 20 items, page 2 has the remainder, with no overlap', async () => {
      const marker = uniqueSlug('PageMarker');
      const seeded = [];
      for (let i = 0; i < 23; i += 1) {
        seeded.push(
          await seedBusiness({
            slug: uniqueSlug(`page-${i}`),
            publicName: `${marker} ${i}`,
          }),
        );
      }

      const page1 = await request(httpServer())
        .get('/api/v1/public/businesses')
        .query({ query: marker, page: 1 })
        .expect(200);
      const page2 = await request(httpServer())
        .get('/api/v1/public/businesses')
        .query({ query: marker, page: 2 })
        .expect(200);

      const page1Ids = (page1.body as BusinessPublicListItem[]).map(
        (b) => b.id,
      );
      const page2Ids = (page2.body as BusinessPublicListItem[]).map(
        (b) => b.id,
      );

      expect(page1Ids).toHaveLength(20);
      expect(page2Ids).toHaveLength(3);
      expect(page1Ids.filter((id) => page2Ids.includes(id))).toHaveLength(0);
      const allIds = new Set([...page1Ids, ...page2Ids]);
      expect(allIds.size).toBe(23);
    });
  });

  describe('GET /public/businesses/:slug (profile)', () => {
    it('returns the public profile with active services (localized names) and staff names, acceptingBookings true for ACTIVE', async () => {
      const business = await seedBusiness({
        slug: uniqueSlug('profile-active'),
        descriptionAz: 'Salam',
        descriptionRu: 'Привет',
        descriptionEn: 'Hello',
      });
      await prisma.service.create({
        data: {
          businessId: business.id,
          nameAz: 'Saç kəsimi',
          nameRu: 'Стрижка',
          nameEn: 'Haircut',
          durationMin: 30,
          priceAzn: 15,
        },
      });
      await prisma.service.create({
        data: {
          businessId: business.id,
          nameAz: 'Deaktiv',
          durationMin: 10,
          priceAzn: 5,
          isActive: false,
        },
      });
      await prisma.staffMember.create({
        data: { businessId: business.id, name: 'Aygun' },
      });

      const res = await request(httpServer())
        .get(`/api/v1/public/businesses/${business.slug}`)
        .expect(200);
      const body = res.body as BusinessProfileResponseBody;

      expect(body.acceptingBookings).toBe(true);
      expect(body.description).toBe('Salam');
      expect(body.services).toHaveLength(1);
      expect(body.services[0].name).toBe('Saç kəsimi');
      expect(body.staff).toEqual([expect.objectContaining({ name: 'Aygun' })]);

      const enRes = await request(httpServer())
        .get(`/api/v1/public/businesses/${business.slug}`)
        .query({ locale: 'en' })
        .expect(200);
      const enBody = enRes.body as BusinessProfileResponseBody;
      expect(enBody.description).toBe('Hello');
      expect(enBody.services[0].name).toBe('Haircut');
    });

    it('READ_ONLY businesses are visible but acceptingBookings is false', async () => {
      const business = await seedBusiness({
        slug: uniqueSlug('profile-readonly'),
        status: 'READ_ONLY',
      });

      const res = await request(httpServer())
        .get(`/api/v1/public/businesses/${business.slug}`)
        .expect(200);
      expect((res.body as BusinessProfileResponseBody).acceptingBookings).toBe(
        false,
      );
    });

    it('DISABLED businesses 404', async () => {
      const business = await seedBusiness({
        slug: uniqueSlug('profile-disabled'),
        status: 'DISABLED',
      });

      await request(httpServer())
        .get(`/api/v1/public/businesses/${business.slug}`)
        .expect(404);
    });

    it('unknown slug 404s', async () => {
      await request(httpServer())
        .get('/api/v1/public/businesses/does-not-exist-slug')
        .expect(404);
    });
  });
});

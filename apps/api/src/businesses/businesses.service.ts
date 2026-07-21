import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Business } from '@prisma/client';
import type {
  BusinessRegistrationRequest,
  BusinessPublicDto,
} from '@rezerval/shared';
import { pickLocalized } from '@rezerval/shared';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../core/prisma.service';
import type {
  BusinessDirectoryQuery,
  BusinessSettingsUpdateRequest,
} from './businesses.schemas';
import { CLOCK, type Clock } from './clock';
import { slugify } from './slug.util';
import { computeSubscriptionWindow } from './subscription-window.util';

const DIRECTORY_PAGE_SIZE = 20;

type TxClient = Prisma.TransactionClient;

// --- Response shapes ---------------------------------------------------------
// These are local to this task (not added to @rezerval/shared, which is
// owned by parallel work) -- only BusinessPublicDto (the directory list) is
// a shared/frozen contract type.

export interface BusinessOwnerServiceDto {
  id: string;
  nameAz: string;
  nameRu: string | null;
  nameEn: string | null;
  durationMin: number;
  priceAzn: number;
  bufferMin: number;
  isActive: boolean;
}

export interface BusinessOwnerStaffDto {
  id: string;
  name: string;
  isActive: boolean;
  serviceIds: string[];
}

export interface BusinessOwnerWorkingHoursDto {
  id: string;
  staffId: string | null;
  weekday: number;
  startMin: number;
  endMin: number;
  breakStartMin: number | null;
  breakEndMin: number | null;
}

export interface BusinessOwnerSubscriptionDto {
  id: string;
  plan: string;
  pendingPlan: string | null;
  status: string;
  trialEndsAtIso: string;
  billingAnchorDay: number;
  discountPercent: number;
  currentPeriodEndIso: string;
}

export interface BusinessOwnerDto {
  id: string;
  slug: string;
  publicName: string;
  legalName: string;
  voen: string;
  legalForm: string;
  category: string;
  contactFullName: string;
  phone: string;
  email: string;
  city: string;
  street: string;
  lat: number | null;
  lng: number | null;
  logoPath: string | null;
  descriptionAz: string | null;
  descriptionRu: string | null;
  descriptionEn: string | null;
  requireCustomerFin: boolean;
  autoConfirmBookings: boolean;
  cancellationPolicyHours: number;
  status: string;
  isTestAccount: boolean;
  services: BusinessOwnerServiceDto[];
  staff: BusinessOwnerStaffDto[];
  workingHours: BusinessOwnerWorkingHoursDto[];
  subscription: BusinessOwnerSubscriptionDto | null;
}

export interface BusinessProfileServiceDto {
  id: string;
  name: string;
  durationMin: number;
  priceAzn: number;
  bufferMin: number;
}

export interface BusinessProfileStaffDto {
  id: string;
  name: string;
}

export interface BusinessProfileDto {
  id: string;
  slug: string;
  publicName: string;
  category: string;
  city: string;
  street: string;
  lat: number | null;
  lng: number | null;
  logoPath: string | null;
  description: string;
  services: BusinessProfileServiceDto[];
  staff: BusinessProfileStaffDto[];
  acceptingBookings: boolean;
}

/** Finds a free slug: `base`, then `base-2`, `base-3`, ... on collision. */
async function uniqueSlug(tx: TxClient, base: string): Promise<string> {
  let candidate = base;
  let suffix = 2;

  // lookup depends on the previous candidate having collided.
  while (await tx.business.findUnique({ where: { slug: candidate } })) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function toOwnerServiceDto(service: {
  id: string;
  nameAz: string;
  nameRu: string | null;
  nameEn: string | null;
  durationMin: number;
  priceAzn: Prisma.Decimal;
  bufferMin: number;
  isActive: boolean;
}): BusinessOwnerServiceDto {
  return {
    id: service.id,
    nameAz: service.nameAz,
    nameRu: service.nameRu,
    nameEn: service.nameEn,
    durationMin: service.durationMin,
    priceAzn: service.priceAzn.toNumber(),
    bufferMin: service.bufferMin,
    isActive: service.isActive,
  };
}

@Injectable()
export class BusinessesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * `POST /businesses` (Task 2.1 contract): one atomic transaction creating
   * the Business + its Services + StaffMembers/StaffService links +
   * WorkingHours + Subscription, plus granting the `BUSINESS_OWNER` role.
   * Any failure (including the out-of-range `staff[].serviceIndexes` check
   * below) rolls back everything -- nothing is left behind.
   */
  async register(
    userId: string,
    dto: BusinessRegistrationRequest,
    ip: string,
  ): Promise<{ business: { id: string; slug: string } }> {
    const alreadyOwns = await this.prisma.business.findFirst({
      where: { ownerId: userId },
    });
    if (alreadyOwns) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: 'This user already owns a business',
      });
    }

    const baseSlug = slugify(dto.publicName);
    if (!baseSlug) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: 'publicName must contain at least one alphanumeric character',
      });
    }

    const now = this.clock.now();
    const { trialEndsAt, currentPeriodEnd, billingAnchorDay } =
      computeSubscriptionWindow(now);

    const business = await this.prisma.$transaction(async (tx) => {
      const slug = await uniqueSlug(tx, baseSlug);

      const created = await tx.business.create({
        data: {
          ownerId: userId,
          slug,
          publicName: dto.publicName,
          legalName: dto.legalName,
          voen: dto.voen,
          legalForm: dto.legalForm,
          category: dto.category,
          contactFullName: dto.contactFullName,
          phone: dto.phone,
          email: dto.email,
          city: dto.city,
          street: dto.street,
          lat: dto.lat,
          lng: dto.lng,
          logoPath: dto.logoPath,
          descriptionAz: dto.descriptionAz,
          descriptionRu: dto.descriptionRu,
          descriptionEn: dto.descriptionEn,
          requireCustomerFin: dto.requireCustomerFin,
          autoConfirmBookings: dto.autoConfirmBookings,
          cancellationPolicyHours: dto.cancellationPolicyHours,
        },
      });

      const createdServices = [];
      for (const service of dto.services) {
        // services must exist before staff can reference them by index.
        const createdService = await tx.service.create({
          data: {
            businessId: created.id,
            nameAz: service.nameAz,
            nameRu: service.nameRu,
            nameEn: service.nameEn,
            durationMin: service.durationMin,
            priceAzn: service.priceAzn,
            bufferMin: service.bufferMin,
          },
        });
        createdServices.push(createdService);
      }

      if (dto.staff) {
        // Validate every serviceIndex is in range *before* writing any staff
        // row -- an out-of-range index must roll back the whole transaction
        // (Business + Services already written above included), not just
        // skip the bad reference.
        for (const staffInput of dto.staff) {
          for (const index of staffInput.serviceIndexes) {
            if (index < 0 || index >= createdServices.length) {
              throw new BadRequestException({
                statusCode: 400,
                error: 'Bad Request',
                message: `staff serviceIndexes out of range: ${index}`,
                details: [
                  {
                    path: 'staff.serviceIndexes',
                    message: `index ${index} has no matching service`,
                  },
                ],
              });
            }
          }
        }

        for (const staffInput of dto.staff) {
          // inside a single interactive transaction.
          const staffMember = await tx.staffMember.create({
            data: { businessId: created.id, name: staffInput.name },
          });
          for (const index of staffInput.serviceIndexes) {
            await tx.staffService.create({
              data: {
                staffId: staffMember.id,
                serviceId: createdServices[index].id,
              },
            });
          }
        }
      }

      for (const hours of dto.workingHours) {
        await tx.workingHours.create({
          data: {
            businessId: created.id,
            staffId: null,
            weekday: hours.weekday,
            startMin: hours.startMin,
            endMin: hours.endMin,
            breakStartMin: hours.breakStartMin,
            breakEndMin: hours.breakEndMin,
          },
        });
      }

      await tx.subscription.create({
        data: {
          businessId: created.id,
          plan: dto.plan,
          status: 'TRIAL',
          trialEndsAt,
          billingAnchorDay,
          currentPeriodEnd,
        },
      });

      const owner = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (!owner.roles.includes('BUSINESS_OWNER')) {
        await tx.user.update({
          where: { id: userId },
          data: { roles: { push: 'BUSINESS_OWNER' } },
        });
      }

      return created;
    });

    await this.audit.log({
      actorId: userId,
      action: 'business.register',
      targetType: 'Business',
      targetId: business.id,
      metadata: { slug: business.slug, plan: dto.plan },
      ip,
    });

    return { business: { id: business.id, slug: business.slug } };
  }

  /** `GET /businesses/mine` -- full own business incl. relations. */
  async getOwnerDto(businessId: string): Promise<BusinessOwnerDto> {
    const business = await this.prisma.business.findUniqueOrThrow({
      where: { id: businessId },
      include: {
        services: true,
        staff: { include: { services: true } },
        workingHours: true,
        subscription: true,
      },
    });
    return this.toOwnerDto(business);
  }

  /** `PATCH /businesses/mine` -- update the editable settings subset only. */
  async updateSettings(
    businessId: string,
    dto: BusinessSettingsUpdateRequest,
  ): Promise<BusinessOwnerDto> {
    await this.prisma.business.update({
      where: { id: businessId },
      data: dto,
    });
    return this.getOwnerDto(businessId);
  }

  /**
   * `GET /public/businesses?category=&city=&query=&page=` -- ACTIVE only,
   * excludes `isTestAccount`, `query` matches `publicName` (substring,
   * case-insensitive), paginated at 20/page.
   */
  async listPublic(
    query: BusinessDirectoryQuery,
  ): Promise<BusinessPublicDto[]> {
    const where: Prisma.BusinessWhereInput = {
      status: 'ACTIVE',
      isTestAccount: false,
    };
    if (query.category) {
      where.category = query.category;
    }
    if (query.city) {
      where.city = { equals: query.city, mode: 'insensitive' };
    }
    if (query.query) {
      where.publicName = { contains: query.query, mode: 'insensitive' };
    }

    const page = query.page ?? 1;
    const businesses = await this.prisma.business.findMany({
      where,
      include: { services: { where: { isActive: true } } },
      orderBy: { createdAt: 'asc' },
      skip: (page - 1) * DIRECTORY_PAGE_SIZE,
      take: DIRECTORY_PAGE_SIZE,
    });

    return businesses.map((business) => ({
      id: business.id,
      slug: business.slug,
      publicName: business.publicName,
      category: business.category,
      city: business.city,
      street: business.street,
      lat: business.lat,
      lng: business.lng,
      logoPath: business.logoPath,
      descriptionAz: business.descriptionAz,
      descriptionRu: business.descriptionRu,
      descriptionEn: business.descriptionEn,
      services: business.services.map((service) => ({
        id: service.id,
        nameAz: service.nameAz,
        nameRu: service.nameRu,
        nameEn: service.nameEn,
        durationMin: service.durationMin,
        priceAzn: service.priceAzn.toNumber(),
        bufferMin: service.bufferMin,
      })),
    }));
  }

  /**
   * `GET /public/businesses/:slug` -- public profile. DISABLED businesses
   * 404 (as if they don't exist); READ_ONLY businesses are visible but flag
   * `acceptingBookings: false`; ACTIVE is visible with `acceptingBookings:
   * true`. `isTestAccount` is not filtered here (only the directory list
   * excludes it) -- a direct link to a known slug still resolves.
   */
  async getPublicBySlug(
    slug: string,
    locale: 'az' | 'ru' | 'en',
  ): Promise<BusinessProfileDto> {
    const business = await this.prisma.business.findUnique({
      where: { slug },
      include: {
        services: { where: { isActive: true } },
        staff: { where: { isActive: true } },
      },
    });

    if (!business || business.status === 'DISABLED') {
      throw new NotFoundException({
        statusCode: 404,
        error: 'Not Found',
        message: 'Business not found',
      });
    }

    return {
      id: business.id,
      slug: business.slug,
      publicName: business.publicName,
      category: business.category,
      city: business.city,
      street: business.street,
      lat: business.lat,
      lng: business.lng,
      logoPath: business.logoPath,
      description: pickLocalized(
        {
          az: business.descriptionAz ?? '',
          ru: business.descriptionRu,
          en: business.descriptionEn,
        },
        locale,
      ),
      services: business.services.map((service) => ({
        id: service.id,
        name: pickLocalized(
          { az: service.nameAz, ru: service.nameRu, en: service.nameEn },
          locale,
        ),
        durationMin: service.durationMin,
        priceAzn: service.priceAzn.toNumber(),
        bufferMin: service.bufferMin,
      })),
      staff: business.staff.map((staff) => ({
        id: staff.id,
        name: staff.name,
      })),
      acceptingBookings: business.status === 'ACTIVE',
    };
  }

  private toOwnerDto(
    business: Business & {
      services: Array<{
        id: string;
        nameAz: string;
        nameRu: string | null;
        nameEn: string | null;
        durationMin: number;
        priceAzn: Prisma.Decimal;
        bufferMin: number;
        isActive: boolean;
      }>;
      staff: Array<{
        id: string;
        name: string;
        isActive: boolean;
        services: Array<{ serviceId: string }>;
      }>;
      workingHours: Array<{
        id: string;
        staffId: string | null;
        weekday: number;
        startMin: number;
        endMin: number;
        breakStartMin: number | null;
        breakEndMin: number | null;
      }>;
      subscription: {
        id: string;
        plan: string;
        pendingPlan: string | null;
        status: string;
        trialEndsAt: Date;
        billingAnchorDay: number;
        discountPercent: number;
        currentPeriodEnd: Date;
      } | null;
    },
  ): BusinessOwnerDto {
    return {
      id: business.id,
      slug: business.slug,
      publicName: business.publicName,
      legalName: business.legalName,
      voen: business.voen,
      legalForm: business.legalForm,
      category: business.category,
      contactFullName: business.contactFullName,
      phone: business.phone,
      email: business.email,
      city: business.city,
      street: business.street,
      lat: business.lat,
      lng: business.lng,
      logoPath: business.logoPath,
      descriptionAz: business.descriptionAz,
      descriptionRu: business.descriptionRu,
      descriptionEn: business.descriptionEn,
      requireCustomerFin: business.requireCustomerFin,
      autoConfirmBookings: business.autoConfirmBookings,
      cancellationPolicyHours: business.cancellationPolicyHours,
      status: business.status,
      isTestAccount: business.isTestAccount,
      services: business.services.map(toOwnerServiceDto),
      staff: business.staff.map((staff) => ({
        id: staff.id,
        name: staff.name,
        isActive: staff.isActive,
        serviceIds: staff.services.map((link) => link.serviceId),
      })),
      workingHours: business.workingHours.map((hours) => ({
        id: hours.id,
        staffId: hours.staffId,
        weekday: hours.weekday,
        startMin: hours.startMin,
        endMin: hours.endMin,
        breakStartMin: hours.breakStartMin,
        breakEndMin: hours.breakEndMin,
      })),
      subscription: business.subscription
        ? {
            id: business.subscription.id,
            plan: business.subscription.plan,
            pendingPlan: business.subscription.pendingPlan,
            status: business.subscription.status,
            trialEndsAtIso: business.subscription.trialEndsAt.toISOString(),
            billingAnchorDay: business.subscription.billingAnchorDay,
            discountPercent: business.subscription.discountPercent,
            currentPeriodEndIso:
              business.subscription.currentPeriodEnd.toISOString(),
          }
        : null,
    };
  }
}

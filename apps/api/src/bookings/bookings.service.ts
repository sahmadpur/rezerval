import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type { Booking, BookingStatus, Prisma } from '@prisma/client';
import { Prisma as PrismaNamespace } from '@prisma/client';
import { formatInTimeZone } from 'date-fns-tz';
import type { BookingCreateRequest } from '@rezerval/shared';
import { AuditService } from '../audit/audit.service';
import { CLOCK, type Clock } from '../businesses/clock';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { encryptAesGcm } from '../core/crypto.util';
import { PrismaService } from '../core/prisma.service';
import {
  BOOKING_NOTIFICATIONS,
  type BookingNotifications,
} from '../notifications/booking-notifications.service';
import {
  AvailabilityService,
  nextDateString,
} from '../scheduling/availability.service';
import type { Slot } from '../scheduling/slot-engine';
import type {
  AvailabilitySummaryQuery,
  BookingRescheduleRequest,
  BookingsMineQuery,
  OwnerCalendarQuery,
  SlotsQuery,
  WalkInCreateRequest,
} from './bookings.schemas';

const TIME_ZONE = 'Asia/Baku';
const ACTIVE_STATUSES: BookingStatus[] = ['PENDING', 'CONFIRMED'];

type Tx = Prisma.TransactionClient;

// --- Response shapes ----------------------------------------------------------
// Local to this task (see `businesses.service.ts` for the same convention):
// only types re-exported from `@rezerval/shared` are a frozen cross-app
// contract; the shared `SlotDto`/`BookingDto` don't carry every field this
// task's contract needs (e.g. `endsAtIso`), so this module defines its own.

export interface AvailabilitySlotDto {
  startsAtIso: string;
  endsAtIso: string;
  staffId?: string;
}

export type SlotsResponse =
  AvailabilitySlotDto[] | { acceptingBookings: false; slots: [] };

export interface AvailabilityDaySummaryDto {
  date: string; // "yyyy-MM-dd"
  hasSlots: boolean;
}

export type AvailabilitySummaryResponse =
  AvailabilityDaySummaryDto[] | { acceptingBookings: false; days: [] };

export interface BookingResponseDto {
  id: string;
  businessId: string;
  serviceId: string;
  staffId: string | null;
  customerId: string | null;
  walkInName: string | null;
  walkInPhone: string | null;
  startsAtIso: string;
  endsAtIso: string;
  status: BookingStatus;
  priceAzn: number;
  createdAtIso: string;
}

export interface OwnerBookingDto extends BookingResponseDto {
  serviceNameAz: string;
  staffName: string | null;
  customerName: string | null;
  customerPhone: string | null;
}

/**
 * `GET /bookings/mine` item shape -- adds the joined business/service/staff
 * display fields the customer dashboard needs (business identity + policy,
 * all three service name locales so the client can localize, staff name).
 * Deliberately excludes FIN and any other sensitive user field.
 */
export interface CustomerBookingDto extends BookingResponseDto {
  businessPublicName: string;
  businessSlug: string;
  cancellationPolicyHours: number;
  serviceNameAz: string;
  serviceNameRu: string | null;
  serviceNameEn: string | null;
  staffName: string | null;
}

function toBookingDto(booking: Booking): BookingResponseDto {
  return {
    id: booking.id,
    businessId: booking.businessId,
    serviceId: booking.serviceId,
    staffId: booking.staffId,
    customerId: booking.customerId,
    walkInName: booking.walkInName,
    walkInPhone: booking.walkInPhone,
    startsAtIso: booking.startsAt.toISOString(),
    endsAtIso: booking.endsAt.toISOString(),
    status: booking.status,
    priceAzn: booking.priceAzn.toNumber(),
    createdAtIso: booking.createdAt.toISOString(),
  };
}

function toCustomerBookingDto(
  booking: Booking & {
    business: {
      publicName: string;
      slug: string;
      cancellationPolicyHours: number;
    };
    service: { nameAz: string; nameRu: string | null; nameEn: string | null };
    staffMember: { name: string } | null;
  },
): CustomerBookingDto {
  return {
    ...toBookingDto(booking),
    businessPublicName: booking.business.publicName,
    businessSlug: booking.business.slug,
    cancellationPolicyHours: booking.business.cancellationPolicyHours,
    serviceNameAz: booking.service.nameAz,
    serviceNameRu: booking.service.nameRu,
    serviceNameEn: booking.service.nameEn,
    staffName: booking.staffMember?.name ?? null,
  };
}

function toAvailabilitySlotDto(slot: Slot): AvailabilitySlotDto {
  const dto: AvailabilitySlotDto = {
    startsAtIso: slot.startsAt.toISOString(),
    endsAtIso: slot.endsAt.toISOString(),
  };
  if (slot.staffId) {
    dto.staffId = slot.staffId;
  }
  return dto;
}

function notFound(message: string): NotFoundException {
  return new NotFoundException({
    statusCode: 404,
    error: 'Not Found',
    message,
  });
}

function illegalTransition(
  message = 'Illegal booking status transition',
): ConflictException {
  return new ConflictException({ statusCode: 409, error: 'Conflict', message });
}

function slotTakenError(
  alternatives: AvailabilitySlotDto[],
): ConflictException {
  return new ConflictException({
    statusCode: 409,
    error: 'SLOT_TAKEN',
    message: 'The requested slot is no longer available',
    details: { alternatives },
  });
}

function policyWindowError(): ForbiddenException {
  return new ForbiddenException({
    statusCode: 403,
    error: 'POLICY_WINDOW',
    message: 'The cancellation window for this booking has passed',
  });
}

/**
 * Thrown (and caught) internally when a requested slot turns out to be
 * unavailable -- either the pre-insert recompute found no matching slot, or
 * the DB's `booking_no_overlap` exclusion constraint rejected the insert
 * (the race-safety backstop: see `reserveSlot`). Never escapes
 * `BookingsService` -- always translated to a 409 `SLOT_TAKEN` with
 * `details.alternatives` before reaching the controller.
 */
class SlotUnavailableSignal extends Error {
  constructor(readonly ctx: SlotContext) {
    super('slot unavailable');
  }
}

interface SlotContext {
  businessId: string;
  serviceId: string;
  service: { durationMin: number; bufferMin: number };
  date: string;
  staffId?: string;
  reference: Date;
}

/** True if `error` is a violation of the `booking_no_overlap` exclusion
 * constraint (Postgres error code `23P01`) -- the DB-level, race-safe final
 * guard against double-booking. Not a recognized Prisma error code (Prisma
 * only assigns `P20xx` codes to constraints it models, e.g. `@unique`), so
 * it surfaces as `PrismaClientUnknownRequestError` with the raw Postgres
 * message embedded. */
function isExclusionViolation(error: unknown): boolean {
  if (error instanceof PrismaNamespace.PrismaClientUnknownRequestError) {
    return (
      error.message.includes('23P01') ||
      error.message.includes('booking_no_overlap')
    );
  }
  return false;
}

@Injectable()
export class BookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly availability: AvailabilityService,
    private readonly audit: AuditService,
    @Inject(BOOKING_NOTIFICATIONS)
    private readonly notifications: BookingNotifications,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: EnvConfig,
  ) {}

  private finKey(): string {
    if (!this.config.FIN_ENCRYPTION_KEY) {
      throw new InternalServerErrorException({
        statusCode: 500,
        error: 'Internal Server Error',
        message:
          'FIN encryption is not configured (FIN_ENCRYPTION_KEY missing)',
      });
    }
    return this.config.FIN_ENCRYPTION_KEY;
  }

  // --- Public availability ------------------------------------------------

  async getSlots(slug: string, query: SlotsQuery): Promise<SlotsResponse> {
    const business = await this.prisma.business.findUnique({ where: { slug } });
    if (!business || business.status === 'DISABLED') {
      throw notFound('Business not found');
    }
    if (business.status !== 'ACTIVE') {
      return { acceptingBookings: false, slots: [] };
    }

    const service = await this.prisma.service.findUnique({
      where: { id: query.serviceId },
    });
    if (!service || service.businessId !== business.id || !service.isActive) {
      throw notFound('Service not found');
    }
    if (query.staffId) {
      await this.assertStaffPerformsService(
        this.prisma,
        business.id,
        query.staffId,
        service.id,
      );
    }

    const slots = await this.availability.computeSlotsFor({
      businessId: business.id,
      serviceId: service.id,
      service: {
        durationMin: service.durationMin,
        bufferMin: service.bufferMin,
      },
      date: query.date,
      staffId: query.staffId,
      now: this.clock.now(),
    });
    return slots.map(toAvailabilitySlotDto);
  }

  /** Per-day availability dots for the booking wizard's date strip (§ getSlots
   * above, but for a `from`/`to` range instead of one date). */
  async getAvailabilitySummary(
    slug: string,
    query: AvailabilitySummaryQuery,
  ): Promise<AvailabilitySummaryResponse> {
    const business = await this.prisma.business.findUnique({ where: { slug } });
    if (!business || business.status === 'DISABLED') {
      throw notFound('Business not found');
    }
    if (business.status !== 'ACTIVE') {
      return { acceptingBookings: false, days: [] };
    }

    const service = await this.prisma.service.findUnique({
      where: { id: query.serviceId },
    });
    if (!service || service.businessId !== business.id || !service.isActive) {
      throw notFound('Service not found');
    }
    if (query.staffId) {
      await this.assertStaffPerformsService(
        this.prisma,
        business.id,
        query.staffId,
        service.id,
      );
    }

    return this.availability.computeAvailabilitySummary({
      businessId: business.id,
      serviceId: service.id,
      service: {
        durationMin: service.durationMin,
        bufferMin: service.bufferMin,
      },
      from: query.from,
      to: query.to,
      staffId: query.staffId,
      now: this.clock.now(),
    });
  }

  // --- Shared helpers -------------------------------------------------------

  private async assertStaffPerformsService(
    db: PrismaService | Tx,
    businessId: string,
    staffId: string,
    serviceId: string,
  ): Promise<void> {
    const staff = await db.staffMember.findUnique({ where: { id: staffId } });
    if (!staff || staff.businessId !== businessId || !staff.isActive) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: 'staffId does not belong to this business',
      });
    }
    const link = await db.staffService.findUnique({
      where: { staffId_serviceId: { staffId, serviceId } },
    });
    if (!link) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: 'This staff member does not perform the requested service',
      });
    }
  }

  private findMatchingSlot(
    slots: Slot[],
    startsAt: Date,
    staffId?: string,
  ): Slot | undefined {
    return slots.find(
      (slot) =>
        slot.startsAt.getTime() === startsAt.getTime() &&
        (staffId === undefined || slot.staffId === staffId),
    );
  }

  /**
   * Recomputes availability inside `tx`, matches it against `ctx.reference`
   * (+`ctx.staffId` when pinned), and inserts via `buildData` on success.
   * This is the one place that recomputes-then-inserts for create/walk-in/
   * reschedule -- both failure modes (no matching slot on recompute, or the
   * DB exclusion constraint rejecting the insert because another request
   * won the race between our recompute and our insert) surface as the same
   * `SlotUnavailableSignal`, which the public methods below turn into a 409
   * `SLOT_TAKEN` with alternatives. The exclusion constraint (not this
   * recompute) is what actually makes this race-safe under concurrency --
   * Postgres serializes conflicting inserts against it via row-level
   * locking regardless of transaction isolation level, so a plain
   * (READ COMMITTED) transaction here is sufficient; the recompute is a
   * courtesy fast-path, not the source of correctness.
   */
  /**
   * Courtesy re-check, inside the same transaction as the slot reservation,
   * that the business is still ACTIVE and the service still active --
   * closes the (narrow) race where either flips between the pre-transaction
   * read in `create`/`reschedule` and the transaction actually committing.
   * Deliberately NOT called from `createWalkIn`: an owner recording a
   * walk-in operates their own business regardless of its public booking
   * status (READ_ONLY just means *customers* can't self-serve book; the
   * owner's calendar/walk-in flow stays usable -- see `createWalkIn`).
   */
  private async assertBookableInsideTx(
    tx: Tx,
    businessId: string,
    serviceId: string,
  ): Promise<void> {
    const business = await tx.business.findUniqueOrThrow({
      where: { id: businessId },
    });
    if (business.status !== 'ACTIVE') {
      throw new ConflictException({
        statusCode: 409,
        error: 'NOT_ACCEPTING',
        message: 'This business is not currently accepting bookings',
      });
    }
    const service = await tx.service.findUniqueOrThrow({
      where: { id: serviceId },
    });
    if (!service.isActive) {
      throw notFound('Service not found');
    }
  }

  private async reserveSlot(
    tx: Tx,
    ctx: SlotContext,
    buildData: (matched: Slot) => Prisma.BookingUncheckedCreateInput,
  ): Promise<Booking> {
    const slots = await this.availability.computeSlotsFor(
      {
        businessId: ctx.businessId,
        serviceId: ctx.serviceId,
        service: ctx.service,
        date: ctx.date,
        staffId: ctx.staffId,
        now: this.clock.now(),
      },
      tx,
    );
    const matched = this.findMatchingSlot(slots, ctx.reference, ctx.staffId);
    if (!matched) {
      throw new SlotUnavailableSignal(ctx);
    }
    try {
      return await tx.booking.create({ data: buildData(matched) });
    } catch (error) {
      if (isExclusionViolation(error)) {
        throw new SlotUnavailableSignal(ctx);
      }
      throw error;
    }
  }

  /** 3 nearest currently-free slots to `ctx.reference`, same day, or the
   * next day's first 3 (by proximity) if the same day has none left. */
  private async computeAlternatives(
    ctx: SlotContext,
  ): Promise<AvailabilitySlotDto[]> {
    const now = this.clock.now();
    const params = {
      businessId: ctx.businessId,
      serviceId: ctx.serviceId,
      service: ctx.service,
      staffId: ctx.staffId,
      now,
    };
    let slots = await this.availability.computeSlotsFor({
      ...params,
      date: ctx.date,
    });
    if (slots.length === 0) {
      slots = await this.availability.computeSlotsFor({
        ...params,
        date: nextDateString(ctx.date),
      });
    }
    const sorted = [...slots].sort(
      (a, b) =>
        Math.abs(a.startsAt.getTime() - ctx.reference.getTime()) -
        Math.abs(b.startsAt.getTime() - ctx.reference.getTime()),
    );
    return sorted.slice(0, 3).map(toAvailabilitySlotDto);
  }

  // --- Create -----------------------------------------------------------------

  async create(
    userId: string,
    dto: BookingCreateRequest,
    ip: string,
  ): Promise<BookingResponseDto> {
    const business = await this.prisma.business.findUnique({
      where: { slug: dto.businessSlug },
    });
    if (!business) {
      throw notFound('Business not found');
    }
    if (business.status !== 'ACTIVE') {
      throw new ConflictException({
        statusCode: 409,
        error: 'NOT_ACCEPTING',
        message: 'This business is not currently accepting bookings',
      });
    }

    const service = await this.prisma.service.findUnique({
      where: { id: dto.serviceId },
    });
    if (!service || service.businessId !== business.id || !service.isActive) {
      throw notFound('Service not found');
    }
    if (dto.staffId) {
      await this.assertStaffPerformsService(
        this.prisma,
        business.id,
        dto.staffId,
        service.id,
      );
    }

    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });
    if (business.requireCustomerFin && !user.finEncrypted && !dto.fin) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'FIN_REQUIRED',
        message: 'A FIN is required to book with this business',
      });
    }

    const startsAt = new Date(dto.startsAtIso);
    const date = formatInTimeZone(startsAt, TIME_ZONE, 'yyyy-MM-dd');
    const ctx: SlotContext = {
      businessId: business.id,
      serviceId: service.id,
      service: {
        durationMin: service.durationMin,
        bufferMin: service.bufferMin,
      },
      date,
      staffId: dto.staffId,
      reference: startsAt,
    };
    const status: BookingStatus = business.autoConfirmBookings
      ? 'CONFIRMED'
      : 'PENDING';

    let created: Booking;
    try {
      created = await this.prisma.$transaction(async (tx) => {
        await this.assertBookableInsideTx(tx, business.id, service.id);

        let finProvidedAt: Date | null = null;
        if (dto.fin) {
          const encrypted = encryptAesGcm(dto.fin, this.finKey());
          finProvidedAt = this.clock.now();
          await tx.user.update({
            where: { id: userId },
            data: { finEncrypted: encrypted },
          });
        }

        return this.reserveSlot(tx, ctx, (matched) => ({
          businessId: business.id,
          serviceId: service.id,
          staffId: matched.staffId,
          customerId: userId,
          startsAt: matched.startsAt,
          endsAt: matched.endsAt,
          status,
          priceAzn: service.priceAzn,
          finProvidedAt,
        }));
      });
    } catch (error) {
      if (error instanceof SlotUnavailableSignal) {
        const alternatives = await this.computeAlternatives(error.ctx);
        throw slotTakenError(alternatives);
      }
      throw error;
    }

    await this.audit.log({
      actorId: userId,
      action: 'booking.create',
      targetType: 'Booking',
      targetId: created.id,
      metadata: {
        businessId: business.id,
        serviceId: service.id,
        status: created.status,
      },
      ip,
    });
    await this.notifications.onCreated(created.id);
    return toBookingDto(created);
  }

  // --- Cancel -----------------------------------------------------------------

  async cancel(
    actorId: string,
    bookingId: string,
    ip: string,
  ): Promise<BookingResponseDto> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: { business: true },
    });
    if (!booking) {
      throw notFound('Booking not found');
    }
    if (!ACTIVE_STATUSES.includes(booking.status)) {
      throw illegalTransition('Booking is not in a cancellable state');
    }

    const isCustomer = booking.customerId === actorId;
    const isOwner = booking.business.ownerId === actorId;
    if (!isOwner && !isCustomer) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        message: 'Not your booking',
      });
    }

    let newStatus: BookingStatus;
    if (isOwner) {
      newStatus = 'CANCELLED_BY_BUSINESS';
    } else {
      this.assertWithinCancellationWindow(
        booking.startsAt,
        booking.business.cancellationPolicyHours,
      );
      newStatus = 'CANCELLED_BY_CUSTOMER';
    }

    // Compare-and-swap: the in-memory `booking.status` check above can be
    // stale by the time we write (another request -- a concurrent cancel,
    // confirm, complete, or reschedule -- may have already moved this
    // booking out of an active status). Guarding the write itself with the
    // same status predicate makes this atomic: at most one of two
    // concurrent cancels (or a cancel racing a status transition) can ever
    // match, so exactly one succeeds and the other gets a 409 here instead
    // of both "succeeding" and silently overwriting a terminal state.
    const result = await this.prisma.booking.updateMany({
      where: { id: booking.id, status: { in: ACTIVE_STATUSES } },
      data: { status: newStatus },
    });
    if (result.count === 0) {
      throw illegalTransition('Booking is not in a cancellable state');
    }
    const updated = await this.prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
    });

    await this.audit.log({
      actorId,
      action: 'booking.cancel',
      targetType: 'Booking',
      targetId: booking.id,
      metadata: { prevStatus: booking.status, newStatus },
      ip,
    });
    await this.notifications.onStatusChange(
      booking.id,
      booking.status,
      newStatus,
    );
    return toBookingDto(updated);
  }

  private assertWithinCancellationWindow(
    startsAt: Date,
    cancellationPolicyHours: number,
  ): void {
    const now = this.clock.now();
    const cutoff = new Date(
      startsAt.getTime() - cancellationPolicyHours * 60 * 60 * 1000,
    );
    if (!(now < cutoff)) {
      throw policyWindowError();
    }
  }

  // --- Reschedule ---------------------------------------------------------

  async reschedule(
    actorId: string,
    bookingId: string,
    dto: BookingRescheduleRequest,
    ip: string,
  ): Promise<BookingResponseDto> {
    let result: { old: Booking; created: Booking; cancelStatus: BookingStatus };
    try {
      result = await this.prisma.$transaction(async (tx) => {
        const old = await tx.booking.findUnique({
          where: { id: bookingId },
          include: { business: true, service: true },
        });
        if (!old) {
          throw notFound('Booking not found');
        }
        if (!ACTIVE_STATUSES.includes(old.status)) {
          throw illegalTransition('Booking is not in a reschedulable state');
        }

        const isCustomer = old.customerId === actorId;
        const isOwner = old.business.ownerId === actorId;
        if (!isOwner && !isCustomer) {
          throw new ForbiddenException({
            statusCode: 403,
            error: 'Forbidden',
            message: 'Not your booking',
          });
        }

        let cancelStatus: BookingStatus;
        if (isOwner) {
          cancelStatus = 'CANCELLED_BY_BUSINESS';
        } else {
          this.assertWithinCancellationWindow(
            old.startsAt,
            old.business.cancellationPolicyHours,
          );
          cancelStatus = 'CANCELLED_BY_CUSTOMER';
        }

        if (dto.staffId) {
          await this.assertStaffPerformsService(
            tx,
            old.businessId,
            dto.staffId,
            old.serviceId,
          );
        }

        await this.assertBookableInsideTx(tx, old.businessId, old.serviceId);

        const startsAt = new Date(dto.startsAtIso);
        const date = formatInTimeZone(startsAt, TIME_ZONE, 'yyyy-MM-dd');
        const ctx: SlotContext = {
          businessId: old.businessId,
          serviceId: old.serviceId,
          service: {
            durationMin: old.service.durationMin,
            bufferMin: old.service.bufferMin,
          },
          date,
          staffId: dto.staffId,
          reference: startsAt,
        };

        // Compare-and-swap: only flips `old` to cancelled if it's still in
        // an active status at write time. Guards the same race the DB
        // exclusion constraint guards for creation -- two concurrent
        // reschedules (or a reschedule racing a cancel/confirm/complete) on
        // this same booking must not both succeed. The loser's `count`
        // comes back 0, aborting this whole transaction (see the check
        // below) so the old booking is left completely untouched and no
        // orphaned new booking is created.
        const cancelResult = await tx.booking.updateMany({
          where: { id: old.id, status: { in: ACTIVE_STATUSES } },
          data: { status: cancelStatus },
        });
        if (cancelResult.count === 0) {
          throw illegalTransition('Booking is not in a reschedulable state');
        }

        const created = await this.reserveSlot(tx, ctx, (matched) => ({
          businessId: old.businessId,
          serviceId: old.serviceId,
          staffId: matched.staffId,
          customerId: old.customerId,
          walkInName: old.walkInName,
          walkInPhone: old.walkInPhone,
          startsAt: matched.startsAt,
          endsAt: matched.endsAt,
          status: old.status,
          priceAzn: old.priceAzn,
          finProvidedAt: old.finProvidedAt,
        }));

        return { old, created, cancelStatus };
      });
    } catch (error) {
      if (error instanceof SlotUnavailableSignal) {
        const alternatives = await this.computeAlternatives(error.ctx);
        throw slotTakenError(alternatives);
      }
      throw error;
    }

    await this.audit.log({
      actorId,
      action: 'booking.reschedule',
      targetType: 'Booking',
      targetId: result.old.id,
      metadata: {
        newBookingId: result.created.id,
        fromIso: result.old.startsAt.toISOString(),
        toIso: result.created.startsAt.toISOString(),
      },
      ip,
    });
    await this.notifications.onStatusChange(
      result.old.id,
      result.old.status,
      result.cancelStatus,
    );
    await this.notifications.onCreated(result.created.id);
    return toBookingDto(result.created);
  }

  // --- Customer: mine -------------------------------------------------------

  async getMine(
    userId: string,
    scope: BookingsMineQuery['scope'],
  ): Promise<CustomerBookingDto[]> {
    const now = this.clock.now();
    const where: Prisma.BookingWhereInput =
      scope === 'upcoming'
        ? {
            customerId: userId,
            startsAt: { gt: now },
            status: { in: ACTIVE_STATUSES },
          }
        : {
            customerId: userId,
            OR: [
              { startsAt: { lte: now } },
              { status: { notIn: ACTIVE_STATUSES } },
            ],
          };
    // Single query with joins (no N+1): business/service/staff display
    // fields are `select`ed narrowly so no FIN or other sensitive user
    // field can leak onto this customer-facing list.
    const rows = await this.prisma.booking.findMany({
      where,
      include: {
        business: {
          select: {
            publicName: true,
            slug: true,
            cancellationPolicyHours: true,
          },
        },
        service: { select: { nameAz: true, nameRu: true, nameEn: true } },
        staffMember: { select: { name: true } },
      },
      orderBy: { startsAt: scope === 'upcoming' ? 'asc' : 'desc' },
    });
    return rows.map(toCustomerBookingDto);
  }

  // --- Owner: calendar + walk-ins + status transitions -----------------------

  async getOwnerCalendar(
    businessId: string,
    query: OwnerCalendarQuery,
  ): Promise<OwnerBookingDto[]> {
    const rows = await this.prisma.booking.findMany({
      where: {
        businessId,
        startsAt: { gte: new Date(query.from), lt: new Date(query.to) },
      },
      include: { service: true, staffMember: true, customer: true },
      orderBy: { startsAt: 'asc' },
    });
    return rows.map((booking) => ({
      ...toBookingDto(booking),
      serviceNameAz: booking.service.nameAz,
      staffName: booking.staffMember?.name ?? null,
      customerName: booking.customer?.fullName ?? booking.walkInName ?? null,
      customerPhone: booking.customer?.phone ?? booking.walkInPhone ?? null,
    }));
  }

  /**
   * Deliberately does NOT check `business.status` (unlike `create`, which
   * 409s `NOT_ACCEPTING` for a non-ACTIVE business): a walk-in is the owner
   * operating their own calendar directly, not a customer self-service
   * booking. READ_ONLY means "customers can't book themselves" -- the
   * owner's calendar stays visible/operable regardless (matches the
   * businesses-module contract: READ_ONLY businesses are still visible,
   * just not customer-bookable). A DISABLED business's owner can still walk
   * this in too; nothing in this task's contract says otherwise, and
   * DISABLED enforcement (if any is wanted for the owner surface) belongs
   * to `businesses`/`admin`, not here.
   */
  async createWalkIn(
    businessId: string,
    actorId: string,
    dto: WalkInCreateRequest,
    ip: string,
  ): Promise<BookingResponseDto> {
    const service = await this.prisma.service.findUnique({
      where: { id: dto.serviceId },
    });
    if (!service || service.businessId !== businessId || !service.isActive) {
      throw notFound('Service not found');
    }
    if (dto.staffId) {
      await this.assertStaffPerformsService(
        this.prisma,
        businessId,
        dto.staffId,
        service.id,
      );
    }

    const startsAt = new Date(dto.startsAtIso);
    const date = formatInTimeZone(startsAt, TIME_ZONE, 'yyyy-MM-dd');
    const ctx: SlotContext = {
      businessId,
      serviceId: service.id,
      service: {
        durationMin: service.durationMin,
        bufferMin: service.bufferMin,
      },
      date,
      staffId: dto.staffId,
      reference: startsAt,
    };

    let created: Booking;
    try {
      created = await this.prisma.$transaction((tx) =>
        this.reserveSlot(tx, ctx, (matched) => ({
          businessId,
          serviceId: service.id,
          staffId: matched.staffId,
          walkInName: dto.walkInName,
          walkInPhone: dto.walkInPhone,
          startsAt: matched.startsAt,
          endsAt: matched.endsAt,
          // Walk-ins are always CONFIRMED regardless of
          // `autoConfirmBookings` -- a walk-in customer is physically
          // present, there is nothing left to confirm (controller
          // decision, see task brief).
          status: 'CONFIRMED',
          priceAzn: service.priceAzn,
        })),
      );
    } catch (error) {
      if (error instanceof SlotUnavailableSignal) {
        const alternatives = await this.computeAlternatives(error.ctx);
        throw slotTakenError(alternatives);
      }
      throw error;
    }

    await this.audit.log({
      actorId,
      action: 'booking.create',
      targetType: 'Booking',
      targetId: created.id,
      metadata: { walkIn: true, serviceId: service.id },
      ip,
    });
    await this.notifications.onCreated(created.id);
    return toBookingDto(created);
  }

  private async findOwnedBooking(
    businessId: string,
    bookingId: string,
  ): Promise<Booking> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
    });
    if (!booking || booking.businessId !== businessId) {
      throw notFound('Booking not found');
    }
    return booking;
  }

  async confirm(
    businessId: string,
    bookingId: string,
    actorId: string,
    ip: string,
  ): Promise<BookingResponseDto> {
    const booking = await this.findOwnedBooking(businessId, bookingId);
    if (booking.status !== 'PENDING') {
      throw illegalTransition();
    }
    return this.applyStatusChange(
      booking,
      ['PENDING'],
      'CONFIRMED',
      actorId,
      ip,
    );
  }

  async complete(
    businessId: string,
    bookingId: string,
    actorId: string,
    ip: string,
  ): Promise<BookingResponseDto> {
    const booking = await this.findOwnedBooking(businessId, bookingId);
    if (booking.status !== 'CONFIRMED') {
      throw illegalTransition();
    }
    if (!(this.clock.now() >= booking.startsAt)) {
      throw illegalTransition(
        'Cannot complete a booking before its start time',
      );
    }
    return this.applyStatusChange(
      booking,
      ['CONFIRMED'],
      'COMPLETED',
      actorId,
      ip,
    );
  }

  async noShow(
    businessId: string,
    bookingId: string,
    actorId: string,
    ip: string,
  ): Promise<BookingResponseDto> {
    const booking = await this.findOwnedBooking(businessId, bookingId);
    if (booking.status !== 'CONFIRMED') {
      throw illegalTransition();
    }
    if (!(this.clock.now() >= booking.startsAt)) {
      throw illegalTransition(
        'Cannot mark a booking no-show before its start time',
      );
    }
    return this.applyStatusChange(
      booking,
      ['CONFIRMED'],
      'NO_SHOW',
      actorId,
      ip,
    );
  }

  /**
   * Compare-and-swap status transition: `legalFrom` is always a singleton
   * in this service's current callers (confirm/complete/no-show each have
   * exactly one legal predecessor status), which lets us know the "from"
   * status for audit/notification purposes without trusting the earlier
   * (possibly stale, race-prone) in-memory read -- the `updateMany`'s
   * `count` is the actual source of truth for whether the transition
   * happened at all. `count === 0` means another request (a concurrent
   * cancel, or a duplicate confirm/complete/no-show) already moved this
   * booking out of `legalFrom` first; that request wins, this one 409s
   * rather than silently overwriting whatever the winner set.
   */
  private async applyStatusChange(
    booking: Booking,
    legalFrom: BookingStatus[],
    next: BookingStatus,
    actorId: string,
    ip: string,
  ): Promise<BookingResponseDto> {
    const result = await this.prisma.booking.updateMany({
      where: { id: booking.id, status: { in: legalFrom } },
      data: { status: next },
    });
    if (result.count === 0) {
      throw illegalTransition();
    }
    const updated = await this.prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
    });

    const from = legalFrom.length === 1 ? legalFrom[0] : booking.status;
    await this.audit.log({
      actorId,
      action: 'booking.status_change',
      targetType: 'Booking',
      targetId: booking.id,
      metadata: { from, to: next },
      ip,
    });
    await this.notifications.onStatusChange(booking.id, from, next);
    return toBookingDto(updated);
  }
}

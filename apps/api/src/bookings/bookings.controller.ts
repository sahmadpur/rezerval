import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { bookingCreateSchema } from '@rezerval/shared';
import type { BookingCreateRequest } from '@rezerval/shared';
import { SessionGuard } from '../auth/guards/session.guard';
import { clientIp } from '../auth/util/client-ip';
import { OwnerGuard } from '../businesses/guards/owner.guard';
import { ZodValidationPipe } from '../core/zod-validation.pipe';
import type {
  AvailabilitySummaryResponse,
  BookingResponseDto,
  CustomerBookingDto,
  OwnerBookingDto,
  SlotsResponse,
} from './bookings.service';
import { BookingsService } from './bookings.service';
import {
  PublicStatsService,
  type OpenSlotsTodayDto,
} from './public-stats.service';
import {
  availabilitySummaryQuerySchema,
  bookingRescheduleSchema,
  bookingsMineQuerySchema,
  ownerCalendarQuerySchema,
  slotsQuerySchema,
  walkInCreateSchema,
} from './bookings.schemas';
import type {
  AvailabilitySummaryQuery,
  BookingRescheduleRequest,
  BookingsMineQuery,
  OwnerCalendarQuery,
  SlotsQuery,
  WalkInCreateRequest,
} from './bookings.schemas';

/** `GET /public/businesses/:slug/slots` -- unauthenticated. */
@Controller('public/businesses')
export class PublicSlotsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get(':slug/slots')
  async slots(
    @Param('slug') slug: string,
    @Query(new ZodValidationPipe(slotsQuerySchema)) query: SlotsQuery,
  ): Promise<SlotsResponse> {
    return this.bookings.getSlots(slug, query);
  }

  /** Per-day availability dots for the booking wizard's date strip. */
  @Get(':slug/slots/availability-summary')
  async availabilitySummary(
    @Param('slug') slug: string,
    @Query(new ZodValidationPipe(availabilitySummaryQuerySchema))
    query: AvailabilitySummaryQuery,
  ): Promise<AvailabilitySummaryResponse> {
    return this.bookings.getAvailabilitySummary(slug, query);
  }
}

/** `GET /public/stats/today-availability` -- unauthenticated. Powers the
 * landing hero + auth panel's real "open slots today" line (see
 * `PublicStatsService`'s doc comment for why this exists instead of a
 * per-business "next available" line on those two surfaces). */
@Controller('public/stats')
export class PublicStatsController {
  constructor(private readonly stats: PublicStatsService) {}

  @Get('today-availability')
  async todayAvailability(): Promise<OpenSlotsTodayDto> {
    return { openSlots: await this.stats.getOpenSlotsToday() };
  }
}

/** Customer-facing booking actions -- session-only (no business ownership required). */
@Controller('bookings')
@UseGuards(SessionGuard)
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body(new ZodValidationPipe(bookingCreateSchema)) dto: BookingCreateRequest,
    @Req() req: Request,
  ): Promise<BookingResponseDto> {
    // `req.user` is always set here: SessionGuard throws (401) otherwise.
    return this.bookings.create(req.user!.id, dto, clientIp(req));
  }

  @Get('mine')
  async mine(
    @Query(new ZodValidationPipe(bookingsMineQuerySchema))
    query: BookingsMineQuery,
    @Req() req: Request,
  ): Promise<CustomerBookingDto[]> {
    return this.bookings.getMine(req.user!.id, query.scope);
  }

  @Post(':id/cancel')
  async cancel(
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<BookingResponseDto> {
    return this.bookings.cancel(req.user!.id, id, clientIp(req));
  }

  @Post(':id/reschedule')
  async reschedule(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(bookingRescheduleSchema))
    dto: BookingRescheduleRequest,
    @Req() req: Request,
  ): Promise<BookingResponseDto> {
    return this.bookings.reschedule(req.user!.id, id, dto, clientIp(req));
  }
}

/**
 * Owner-only booking status transitions. Deliberately separate from
 * `BookingsController` above (same `bookings/:id/...` path family, but this
 * one needs `OwnerGuard` and the other must stay reachable by any
 * authenticated customer) -- mirrors the two-controllers-one-prefix split
 * `businesses.controller.ts` uses for `businesses`/`public/businesses`.
 */
@Controller('bookings')
@UseGuards(SessionGuard, OwnerGuard)
export class OwnerBookingStatusController {
  constructor(private readonly bookings: BookingsService) {}

  @Post(':id/confirm')
  async confirm(
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<BookingResponseDto> {
    return this.bookings.confirm(
      req.business!.id,
      id,
      req.user!.id,
      clientIp(req),
    );
  }

  @Post(':id/complete')
  async complete(
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<BookingResponseDto> {
    return this.bookings.complete(
      req.business!.id,
      id,
      req.user!.id,
      clientIp(req),
    );
  }

  @Post(':id/no-show')
  async noShow(
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<BookingResponseDto> {
    return this.bookings.noShow(
      req.business!.id,
      id,
      req.user!.id,
      clientIp(req),
    );
  }
}

/** Owner calendar feed + walk-in creation. */
@Controller('business/bookings')
@UseGuards(SessionGuard, OwnerGuard)
export class BusinessBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  async calendar(
    @Query(new ZodValidationPipe(ownerCalendarQuerySchema))
    query: OwnerCalendarQuery,
    @Req() req: Request,
  ): Promise<OwnerBookingDto[]> {
    return this.bookings.getOwnerCalendar(req.business!.id, query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async walkIn(
    @Body(new ZodValidationPipe(walkInCreateSchema)) dto: WalkInCreateRequest,
    @Req() req: Request,
  ): Promise<BookingResponseDto> {
    return this.bookings.createWalkIn(
      req.business!.id,
      req.user!.id,
      dto,
      clientIp(req),
    );
  }
}

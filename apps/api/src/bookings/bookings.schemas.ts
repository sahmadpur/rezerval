import { z } from 'zod';
import { phoneAzSchema } from '@rezerval/shared';

/** `GET /public/businesses/:slug/slots` query params. */
export const slotsQuerySchema = z.object({
  serviceId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD'),
  staffId: z.string().min(1).optional(),
});
export type SlotsQuery = z.infer<typeof slotsQuerySchema>;

/** `POST /bookings/:id/reschedule` body. */
export const bookingRescheduleSchema = z.object({
  startsAtIso: z.string().datetime(),
  staffId: z.string().min(1).optional(),
});
export type BookingRescheduleRequest = z.infer<typeof bookingRescheduleSchema>;

/** `POST /business/bookings` (owner walk-in) body. */
export const walkInCreateSchema = z.object({
  serviceId: z.string().min(1),
  staffId: z.string().min(1).optional(),
  startsAtIso: z.string().datetime(),
  walkInName: z.string().min(1, 'walkInName is required'),
  walkInPhone: phoneAzSchema,
});
export type WalkInCreateRequest = z.infer<typeof walkInCreateSchema>;

/** `GET /business/bookings?from=&to=` query params -- ISO datetimes, exclusive `to`. */
export const ownerCalendarQuerySchema = z.object({
  from: z.string().datetime(),
  to: z.string().datetime(),
});
export type OwnerCalendarQuery = z.infer<typeof ownerCalendarQuerySchema>;

/** `GET /bookings/mine?scope=upcoming|past` query params. */
export const bookingsMineQuerySchema = z.object({
  scope: z.enum(['upcoming', 'past']),
});
export type BookingsMineQuery = z.infer<typeof bookingsMineQuerySchema>;

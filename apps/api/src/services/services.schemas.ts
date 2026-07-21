import { z } from 'zod';
import { serviceSchema } from '@rezerval/shared';

/** `POST /services` body: identical to the wizard's per-service shape. */
export const serviceCreateSchema = serviceSchema;
export type ServiceCreateRequest = z.infer<typeof serviceCreateSchema>;

/**
 * `PATCH /services/:id` body: every field optional, `.strict()` so an
 * attempt to smuggle a non-schema field (e.g. `isActive`, which is only
 * ever changed via `DELETE`) is a 400, not a silently-ignored no-op.
 */
export const serviceUpdateSchema = serviceSchema.partial().strict();
export type ServiceUpdateRequest = z.infer<typeof serviceUpdateSchema>;

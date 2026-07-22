import { z } from 'zod';

/**
 * `GET /admin/stats?month=YYYY-MM` -- `month` is optional (defaults to the
 * current Asia/Baku calendar month, resolved by `AdminStatsService`).
 */
export const statsQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'month must be in YYYY-MM format')
    .optional(),
});
export type StatsQuery = z.infer<typeof statsQuerySchema>;

/** `GET /admin/audit?page=&actor=&action=` -- all params optional. */
export const listAuditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  /** Matches an audit row's `action` by prefix, e.g. `"admin.invoice"`. */
  action: z.string().trim().min(1).optional(),
  /** Matches the actor's email/fullName (substring) or raw user id (exact). */
  actor: z.string().trim().min(1).optional(),
});
export type ListAuditQuery = z.infer<typeof listAuditQuerySchema>;

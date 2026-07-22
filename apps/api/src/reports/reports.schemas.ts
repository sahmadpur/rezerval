import { z } from 'zod';

const ymd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'must be in YYYY-MM-DD format');

/** `POST /reports/excel` and `POST /reports/pdf` -- an inclusive Asia/Baku
 * calendar-date range (see `report-math.ts`'s `bakuRangeUtc`). */
export const reportRangeSchema = z
  .object({ from: ymd, to: ymd })
  .refine((v) => v.from <= v.to, {
    message: '"from" must be on or before "to"',
    path: ['to'],
  });
export type ReportRangeRequest = z.infer<typeof reportRangeSchema>;

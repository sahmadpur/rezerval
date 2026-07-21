import { z } from 'zod';
import { workingHoursSchema } from '@rezerval/shared';

/**
 * `PUT /working-hours` body (Task 2.2 contract). Each row is validated by
 * the shared `workingHoursSchema` (weekday range, `startMin < endMin`,
 * break-inside-window) -- an invalid row anywhere in the payload fails the
 * whole `safeParse` in `ZodValidationPipe`, so the handler never runs and no
 * DB write happens (satisfies "nothing changed" without needing its own
 * rollback path for schema-level errors).
 */
export const workingHoursReplaceSchema = z.object({
  businessHours: z.array(workingHoursSchema),
  staffOverrides: z
    .array(
      z.object({
        staffId: z.string().min(1),
        hours: z.array(workingHoursSchema),
      }),
    )
    .default([]),
});
export type WorkingHoursReplaceRequest = z.infer<
  typeof workingHoursReplaceSchema
>;

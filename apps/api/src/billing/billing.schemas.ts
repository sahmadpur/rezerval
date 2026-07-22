import { z } from 'zod';
import { planSchema } from '@rezerval/shared';

/** `POST /billing/change-plan` -- owner requests a plan change, applied at the next billing cycle. */
export const changePlanSchema = z.object({
  plan: planSchema,
});
export type ChangePlanRequest = z.infer<typeof changePlanSchema>;

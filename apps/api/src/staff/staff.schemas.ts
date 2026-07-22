import { z } from 'zod';

/** `POST /staff` body (Task 2.2 contract). */
export const staffCreateSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  serviceIds: z.array(z.string().min(1)),
});
export type StaffCreateRequest = z.infer<typeof staffCreateSchema>;

/**
 * `PATCH /staff/:id` body: both fields optional, but `serviceIds` -- when
 * present at all, including `[]` -- means "replace the links with exactly
 * this set" (full replace, not a merge).
 */
export const staffUpdateSchema = z.object({
  name: z.string().min(1, 'Name is required').optional(),
  serviceIds: z.array(z.string().min(1)).optional(),
});
export type StaffUpdateRequest = z.infer<typeof staffUpdateSchema>;

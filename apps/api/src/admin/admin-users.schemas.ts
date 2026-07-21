import { z } from 'zod';
import { Role } from '@prisma/client';
import {
  emailSchema,
  localeSchema,
  passwordSchema,
  phoneAzSchema,
} from '@rezerval/shared';

const roleSchema = z.nativeEnum(Role);

/**
 * `POST /admin/users`: the ONLY path that can create a user with the
 * `ADMIN` role -- there is no self-registration route for it (Task 1.8
 * contract). `password` is optional: an admin-created user with no password
 * must sign in via OTP login instead (existing `/auth/login/otp/*`, Task 1.6).
 */
export const createAdminUserSchema = z.object({
  email: emailSchema,
  fullName: z.string().min(1, 'Full name is required'),
  roles: z.array(roleSchema).min(1, 'At least one role is required'),
  password: passwordSchema.optional(),
  phone: phoneAzSchema.optional(),
  preferredLanguage: localeSchema.optional(),
});
export type CreateAdminUserRequest = z.infer<typeof createAdminUserSchema>;

/**
 * `PATCH /admin/users/:id`: every field optional (a partial update), but at
 * least one must be present -- an empty body is almost certainly a client
 * bug, not a no-op the caller intended.
 */
export const updateAdminUserSchema = z
  .object({
    fullName: z.string().min(1, 'Full name is required').optional(),
    phone: phoneAzSchema.optional(),
    roles: z
      .array(roleSchema)
      .min(1, 'At least one role is required')
      .optional(),
    preferredLanguage: localeSchema.optional(),
    isDisabled: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });
export type UpdateAdminUserRequest = z.infer<typeof updateAdminUserSchema>;

/** `GET /admin/users?query=&role=&page=` -- all query params are optional. */
export const listAdminUsersQuerySchema = z.object({
  query: z.string().trim().min(1).optional(),
  role: roleSchema.optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
});
export type ListAdminUsersQuery = z.infer<typeof listAdminUsersQuerySchema>;

import { z } from 'zod';
import { emailSchema, otpCodeSchema } from '@rezerval/shared';

/**
 * `POST /auth/login/admin-otp` request body. `rememberMe` is deliberately
 * NOT part of this schema -- Task 1.8's contract is that an admin session is
 * always 24h; a client sending an extra `rememberMe` field is silently
 * dropped by zod's default (non-strict) object parsing rather than rejected,
 * which is what "no rememberMe param honored" means in practice.
 */
export const adminOtpLoginSchema = z.object({
  email: emailSchema,
  code: otpCodeSchema,
});
export type AdminOtpLoginRequest = z.infer<typeof adminOtpLoginSchema>;

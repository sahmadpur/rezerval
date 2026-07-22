import { z } from 'zod';
import {
  emailSchema,
  localeSchema,
  loginPasswordSchema,
  otpCodeSchema,
  passwordSchema,
  phoneAzSchema,
  registerCompleteSchema,
  registerStartSchema,
  registerVerifySchema,
} from '@rezerval/shared';

// Re-exported for a single import point in `auth.controller.ts`.
export {
  loginPasswordSchema,
  registerCompleteSchema,
  registerStartSchema,
  registerVerifySchema,
};

// `@rezerval/shared` (packages/shared) is owned by a parallel task in this
// build and must not be touched here. These four schemas cover endpoints
// this task adds that aren't yet part of the shared web-form contract;
// defined locally to keep the same zod-schema-per-request-body pattern.

export const loginOtpStartSchema = z.object({
  email: emailSchema,
});
export type LoginOtpStartRequest = z.infer<typeof loginOtpStartSchema>;

export const loginOtpCompleteSchema = z.object({
  email: emailSchema,
  code: otpCodeSchema,
  rememberMe: z.boolean().optional(),
});
export type LoginOtpCompleteRequest = z.infer<typeof loginOtpCompleteSchema>;

export const passwordResetStartSchema = z.object({
  email: emailSchema,
});
export type PasswordResetStartRequest = z.infer<
  typeof passwordResetStartSchema
>;

export const passwordResetCompleteSchema = z.object({
  email: emailSchema,
  code: otpCodeSchema,
  newPassword: passwordSchema,
});
export type PasswordResetCompleteRequest = z.infer<
  typeof passwordResetCompleteSchema
>;

/** `POST /auth/complete-profile` (Task 1.7, Google OAuth follow-up form). */
export const completeProfileSchema = z.object({
  phone: phoneAzSchema,
  preferredLanguage: localeSchema,
  fullName: z.string().min(1).optional(),
  dateOfBirth: z.string().date().optional(),
  gender: z.string().optional(),
});
export type CompleteProfileRequest = z.infer<typeof completeProfileSchema>;

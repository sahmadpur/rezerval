/**
 * Trims and lowercases an email address. Primary normalization happens in
 * `ZodValidationPipe` (before schema validation, so surrounding whitespace
 * doesn't fail `z.string().email()`); this is the defense-in-depth copy
 * used by `AuthService` so every lookup/OTP call is normalized even if a
 * future caller bypasses the pipe (e.g. an internal service call).
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

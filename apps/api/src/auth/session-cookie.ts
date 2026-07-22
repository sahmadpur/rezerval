import type { CookieOptions } from 'express';

/** Name of the session cookie (Global Constraints). */
export const SESSION_COOKIE_NAME = 'rezerval_session';

/**
 * Shared cookie options for both issuing (`res.cookie`) and clearing
 * (`res.clearCookie`) the session cookie, so the two never drift apart --
 * a browser only clears a cookie when `path`/`domain`/`secure`/`sameSite`
 * match the cookie that was originally set.
 *
 * `secure` is only `true` when `NODE_ENV=production` (Global Constraints:
 * "Secure (prod)"); this lets local dev/test (plain HTTP) still receive
 * and read the cookie back.
 *
 * Pass `expiresAt` when issuing a new cookie; omit it when clearing one.
 */
export function sessionCookieOptions(expiresAt?: Date): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    ...(expiresAt ? { expires: expiresAt } : {}),
  };
}

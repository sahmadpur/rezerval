import createMiddleware from "next-intl/middleware";
import { NextRequest, NextResponse } from "next/server";

import { routing } from "@/i18n/routing";

const intlMiddleware = createMiddleware(routing);

/** Route segments (after the locale prefix) that require an active session. */
const PROTECTED_SEGMENTS = new Set(["dashboard"]);

const SESSION_COOKIE = "rezerval_session";

export default function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const segments = pathname.split("/").filter(Boolean);
  const [maybeLocale, maybeRoute] = segments;
  const isLocale = (routing.locales as readonly string[]).includes(maybeLocale);
  const routeSegment = isLocale ? maybeRoute : maybeLocale;
  const locale = isLocale ? maybeLocale : routing.defaultLocale;

  // Cheap, cookie-presence-only auth gate. The page itself still validates
  // the session against `GET /auth/me` server-side (cookie could be stale).
  if (routeSegment && PROTECTED_SEGMENTS.has(routeSegment)) {
    const hasSession = request.cookies.has(SESSION_COOKIE);
    if (!hasSession) {
      const url = request.nextUrl.clone();
      url.pathname = `/${locale}/login`;
      return NextResponse.redirect(url);
    }
  }

  return intlMiddleware(request);
}

export const config = {
  matcher: ["/((?!api|_next|_vercel|.*\\..*).*)"],
};

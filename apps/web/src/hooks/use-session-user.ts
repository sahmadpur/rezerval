"use client";

import type { SessionUser } from "@rezerval/shared";
import { useEffect, useState } from "react";

import { ApiError, apiFetch } from "@/lib/api";

export type SessionState =
  | { status: "loading"; user: null }
  | { status: "authenticated"; user: SessionUser }
  | { status: "unauthenticated"; user: null };

/**
 * Client-side session lookup against `GET /auth/me`. Intended for
 * Client Components that need to know whether the visitor is signed in
 * (e.g. the header nav, the language switcher's profile-sync behavior).
 * Server Components should prefer `getSessionUser` from `@/lib/session`.
 */
export function useSessionUser(): SessionState {
  const [state, setState] = useState<SessionState>({ status: "loading", user: null });

  useEffect(() => {
    let cancelled = false;

    apiFetch<{ user: SessionUser }>("/auth/me")
      .then((res) => {
        if (!cancelled) setState({ status: "authenticated", user: res.user });
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.statusCode === 401) {
          setState({ status: "unauthenticated", user: null });
        } else {
          // Network/API errors are treated as "not signed in" for nav purposes.
          setState({ status: "unauthenticated", user: null });
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}

import "server-only";

import type { SessionUser } from "@rezerval/shared";

import { ApiError, apiFetchServer } from "@/lib/api";

export interface MeResponse {
  user: SessionUser;
  impersonatedBy?: string;
}

/**
 * Server-side session lookup against `GET /auth/me`. Returns `null` when the
 * caller is unauthenticated (401) instead of throwing, since "no session" is
 * an expected state for most pages.
 */
export async function getSessionUser(): Promise<MeResponse | null> {
  try {
    return await apiFetchServer<MeResponse>("/auth/me");
  } catch (error) {
    if (error instanceof ApiError && error.statusCode === 401) {
      return null;
    }
    throw error;
  }
}

/**
 * Typed fetch wrapper around the RezervAl API.
 *
 * `apiFetch` is for use in Client Components / event handlers: the browser
 * sends the `rezerval_session` cookie automatically via `credentials: "include"`.
 *
 * `apiFetchServer` is for use in Server Components / route handlers: it
 * forwards the incoming request's `cookie` header explicitly, since the
 * Next.js server has no browser cookie jar of its own.
 */

export const API_ORIGIN =
  process.env.NEXT_PUBLIC_API_ORIGIN ?? "http://localhost:3001";

export const API_BASE_URL = `${API_ORIGIN}/api/v1`;

/**
 * Origin the Next.js SERVER uses to reach the API. Inside docker compose the
 * public origin (`localhost:3001`) points at the web container itself, so
 * server-side fetches must go through the compose-internal hostname instead
 * (`API_INTERNAL_ORIGIN=http://api:3001`). Falls back to the public origin
 * for host-side `pnpm dev`, where localhost is correct for both.
 * Read lazily at request time — not baked into the build.
 */
function internalApiBaseUrl(): string {
  const origin = process.env.API_INTERNAL_ORIGIN ?? API_ORIGIN;
  return `${origin}/api/v1`;
}

export interface ApiErrorBody {
  statusCode: number;
  error: string;
  message: string;
  details?: unknown;
}

export class ApiError extends Error {
  readonly statusCode: number;
  readonly error: string;
  readonly details?: unknown;

  constructor(body: ApiErrorBody) {
    super(body.message);
    this.name = "ApiError";
    this.statusCode = body.statusCode;
    this.error = body.error;
    this.details = body.details;
  }
}

async function parseBody(res: Response): Promise<unknown> {
  if (res.status === 204) return undefined;
  const text = await res.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function handleResponse<T>(res: Response): Promise<T> {
  const body = await parseBody(res);
  if (!res.ok) {
    const errorBody =
      body && typeof body === "object"
        ? (body as Partial<ApiErrorBody>)
        : {};
    throw new ApiError({
      statusCode: errorBody.statusCode ?? res.status,
      error: errorBody.error ?? res.statusText,
      message: errorBody.message ?? res.statusText,
      details: errorBody.details,
    });
  }
  return body as T;
}

/** Client-side fetch wrapper. Relies on the browser's cookie jar. */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
  return handleResponse<T>(res);
}

/**
 * Server-side fetch wrapper. Forwards the incoming request's session cookie
 * so Server Components can call cookie-authenticated endpoints (e.g. `/auth/me`).
 */
export async function apiFetchServer<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const { cookies } = await import("next/headers");
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");

  const res = await fetch(`${internalApiBaseUrl()}${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(cookieHeader ? { cookie: cookieHeader } : {}),
      ...init.headers,
    },
  });
  return handleResponse<T>(res);
}

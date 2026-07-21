import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, apiFetch } from "./api";

function jsonResponse(status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("apiFetch", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = vi.fn();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("returns parsed JSON on a 2xx response", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(
      jsonResponse(200, { user: { id: "1" } }),
    );

    const result = await apiFetch<{ user: { id: string } }>("/auth/me");

    expect(result).toEqual({ user: { id: "1" } });
  });

  it("returns undefined for a 204 No Content response", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(jsonResponse(204));

    const result = await apiFetch<void>("/auth/logout", { method: "POST" });

    expect(result).toBeUndefined();
  });

  it("always sends credentials: include", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(jsonResponse(200, {}));

    await apiFetch("/auth/me");

    const [, init] = vi.mocked(globalThis.fetch).mock.calls[0];
    expect(init).toMatchObject({ credentials: "include" });
  });

  it("throws an ApiError with the parsed error body on a non-2xx response", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(
      jsonResponse(401, {
        statusCode: 401,
        error: "Unauthorized",
        message: "Invalid credentials",
      }),
    );

    const promise = apiFetch("/auth/login", { method: "POST" });

    await expect(promise).rejects.toBeInstanceOf(ApiError);
    await expect(promise).rejects.toMatchObject({
      statusCode: 401,
      error: "Unauthorized",
      message: "Invalid credentials",
    });
  });
});

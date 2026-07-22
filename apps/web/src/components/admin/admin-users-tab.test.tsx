import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";

import { AdminUsersTab } from "./admin-users-tab";
import type { AdminUserDto, AdminUserListResponse } from "./types";

function jsonResponse(status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const u = messages.admin.users;

const activeUser: AdminUserDto = {
  id: "user_1",
  email: "owner@rezerval.az",
  fullName: "Demo Owner",
  roles: ["BUSINESS_OWNER"],
  preferredLanguage: "az",
  profileComplete: true,
  phone: null,
  isDisabled: false,
  createdAt: "2026-01-05T00:00:00.000Z",
};

function renderTab(initialUsers: AdminUserListResponse) {
  render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <AdminUsersTab initialUsers={initialUsers} />
    </NextIntlClientProvider>,
  );
}

describe("AdminUsersTab", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("clicking Disable on an active user PATCHes isDisabled:true for that user", async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi.fn().mockResolvedValue(
      jsonResponse(200, { user: { ...activeUser, isDisabled: true } }),
    );

    renderTab({ items: [activeUser], page: 1, pageSize: 20, total: 1 });

    await user.click(screen.getByRole("button", { name: u.disable }));

    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(1));
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0];
    expect(String(url)).toContain("/admin/users/user_1");
    expect(init).toMatchObject({ method: "PATCH" });
    expect(JSON.parse(init!.body as string)).toEqual({ isDisabled: true });

    // Optimistic UI flips the row to show "Enable" once the request succeeds.
    expect(await screen.findByRole("button", { name: u.enable })).toBeInTheDocument();
  });

  it("clicking Enable on a disabled user PATCHes isDisabled:false", async () => {
    const user = userEvent.setup();
    const disabledUser = { ...activeUser, isDisabled: true };
    globalThis.fetch = vi.fn().mockResolvedValue(
      jsonResponse(200, { user: { ...disabledUser, isDisabled: false } }),
    );

    renderTab({ items: [disabledUser], page: 1, pageSize: 20, total: 1 });

    await user.click(screen.getByRole("button", { name: u.enable }));

    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(1));
    const [, init] = vi.mocked(globalThis.fetch).mock.calls[0];
    expect(JSON.parse(init!.body as string)).toEqual({ isDisabled: false });
  });

  it("renders the empty state when there are no users", () => {
    renderTab({ items: [], page: 1, pageSize: 20, total: 0 });
    expect(screen.getByText(u.empty)).toBeInTheDocument();
  });
});

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";
import { formatDdMmFromDateString } from "@/lib/format";
import type { BusinessProfile } from "@/lib/public-types";

import { BookingWizard } from "./booking-wizard";
import { nextBakuDates } from "./date-strip";

// next-intl's client-side `useRouter`/`Link` delegate to next/navigation,
// which requires an app-router context that plain RTL rendering doesn't
// provide. Stub the pieces next-intl's navigation actually calls (mirrors
// `login-form.test.tsx` / `business-register-wizard.test.tsx`).
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => "/az/b/test-salon/book",
  redirect: vi.fn(),
  permanentRedirect: vi.fn(),
}));

// Mock only `apiFetch` -- keep the real `ApiError` class since the wizard
// does `err instanceof ApiError` / `err.statusCode` / `err.error` checks.
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, apiFetch: vi.fn() };
});

const SLUG = "test-salon";

const business: BusinessProfile = {
  id: "biz_1",
  slug: SLUG,
  publicName: "Test Salon",
  category: "BARBER",
  city: "Baku",
  street: "Main St 1",
  lat: null,
  lng: null,
  logoPath: null,
  description: "A test salon",
  services: [{ id: "svc_1", name: "Haircut", durationMin: 30, priceAzn: 20, bufferMin: 5 }],
  staff: [{ id: "staff_1", name: "Ali" }],
  acceptingBookings: true,
};

const SLOT_STARTS_AT = "2026-07-25T06:00:00.000Z"; // 10:00 Asia/Baku
const SLOT_ENDS_AT = "2026-07-25T06:30:00.000Z";

function renderWizard(initialServiceId?: string) {
  render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <BookingWizard slug={SLUG} business={business} initialServiceId={initialServiceId} />
    </NextIntlClientProvider>,
  );
}

/** Drives the wizard from a blank state up to a selected slot on the confirm step. */
async function advanceToConfirm(user: ReturnType<typeof userEvent.setup>) {
  const m = messages.public.booking;
  await user.click(screen.getByRole("button", { name: messages.common.continue }));
  await user.click(screen.getByRole("button", { name: m.anyStaff }));
  await user.click(await screen.findByRole("button", { name: "10:00" }));
  expect(screen.getByText(m.stepConfirmTitle)).toBeInTheDocument();
}

describe("BookingWizard", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  it("restores a previously-selected slot from sessionStorage on mount (auth-modal round trip)", () => {
    window.sessionStorage.setItem(
      `rezerval:booking:${SLUG}`,
      JSON.stringify({
        serviceId: "svc_1",
        anyStaff: true,
        date: "2026-07-25",
        startsAtIso: SLOT_STARTS_AT,
        endsAtIso: SLOT_ENDS_AT,
      }),
    );

    renderWizard();

    // Jumps straight to the confirm step -- no service/staff/date/slot
    // interaction needed -- with the restored slot's date/time shown (in
    // both the Caspian summary rail and the confirm card, hence getAll*).
    expect(screen.getByText(messages.public.booking.stepConfirmTitle)).toBeInTheDocument();
    expect(screen.getAllByText("25.07.2026").length).toBeGreaterThan(0);
    expect(screen.getAllByText("10:00").length).toBeGreaterThan(0);
  });

  it("shows the FIN input only after the API returns 400 FIN_REQUIRED, then resubmits with it", async () => {
    const { apiFetch, ApiError } = await import("@/lib/api");
    const mockApiFetch = vi.mocked(apiFetch);
    let bookingCalls = 0;

    mockApiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.includes("/availability-summary")) {
        return [];
      }
      if (path.includes("/slots")) {
        return [{ startsAtIso: SLOT_STARTS_AT, endsAtIso: SLOT_ENDS_AT }];
      }
      if (path === "/bookings" && init?.method === "POST") {
        bookingCalls += 1;
        if (bookingCalls === 1) {
          throw new ApiError({
            statusCode: 400,
            error: "FIN_REQUIRED",
            message: "A FIN is required to book with this business",
          });
        }
        return {
          id: "booking_1",
          businessId: "biz_1",
          serviceId: "svc_1",
          staffId: null,
          customerId: "cust_1",
          walkInName: null,
          walkInPhone: null,
          startsAtIso: SLOT_STARTS_AT,
          endsAtIso: SLOT_ENDS_AT,
          status: "PENDING",
          priceAzn: 20,
          createdAtIso: SLOT_STARTS_AT,
        };
      }
      throw new Error(`unexpected apiFetch call: ${path}`);
    });

    const user = userEvent.setup();
    renderWizard();
    await advanceToConfirm(user);

    expect(screen.queryByLabelText(messages.public.booking.finLabel)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: messages.public.booking.confirmCta }));

    const finInput = await screen.findByLabelText(messages.public.booking.finLabel);
    expect(finInput).toBeInTheDocument();

    await user.type(finInput, "AB12345");
    await user.click(screen.getByRole("button", { name: messages.public.booking.confirmCta }));

    expect(await screen.findByText(messages.public.booking.successTitle)).toBeInTheDocument();
    expect(bookingCalls).toBe(2);
    const secondCallBody = JSON.parse(
      (mockApiFetch.mock.calls[mockApiFetch.mock.calls.length - 1][1] as RequestInit).body as string,
    );
    expect(secondCallBody.fin).toBe("AB12345");
  });

  it("renders 409 SLOT_TAKEN alternatives inline and lets the customer pick one", async () => {
    const { apiFetch, ApiError } = await import("@/lib/api");
    const mockApiFetch = vi.mocked(apiFetch);
    const alternativeStartsAt = "2026-07-25T07:00:00.000Z"; // 11:00 Asia/Baku

    mockApiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.includes("/availability-summary")) {
        return [];
      }
      if (path.includes("/slots")) {
        return [{ startsAtIso: SLOT_STARTS_AT, endsAtIso: SLOT_ENDS_AT }];
      }
      if (path === "/bookings" && init?.method === "POST") {
        throw new ApiError({
          statusCode: 409,
          error: "SLOT_TAKEN",
          message: "The requested slot is no longer available",
          details: {
            alternatives: [
              { startsAtIso: alternativeStartsAt, endsAtIso: "2026-07-25T07:30:00.000Z" },
            ],
          },
        });
      }
      throw new Error(`unexpected apiFetch call: ${path}`);
    });

    const user = userEvent.setup();
    renderWizard();
    await advanceToConfirm(user);

    await user.click(screen.getByRole("button", { name: messages.public.booking.confirmCta }));

    expect(await screen.findByText(messages.public.booking.alternativesTitle)).toBeInTheDocument();
    const altButton = screen.getByRole("button", { name: "11:00" });
    expect(altButton).toBeInTheDocument();

    await user.click(altButton);

    // Picking the alternative clears the list and adopts it as the new
    // selection (shown in both the summary rail and the confirm card).
    expect(screen.queryByText(messages.public.booking.alternativesTitle)).not.toBeInTheDocument();
    expect(screen.getAllByText("11:00").length).toBeGreaterThan(0);
  });

  it("offers a 'jump to next available date' CTA when the pre-selected date has no slots, and jumping loads that date's slots", async () => {
    const { apiFetch } = await import("@/lib/api");
    const mockApiFetch = vi.mocked(apiFetch);
    const dates = nextBakuDates();
    const nextAvailable = dates[2];

    mockApiFetch.mockImplementation(async (path: string) => {
      if (path.includes("/availability-summary")) {
        return dates.map((date) => ({ date, hasSlots: date === nextAvailable }));
      }
      if (path.includes("/slots")) {
        const requestedDate = new URL(path, "http://test.local").searchParams.get("date");
        return requestedDate === nextAvailable
          ? [{ startsAtIso: SLOT_STARTS_AT, endsAtIso: SLOT_ENDS_AT }]
          : [];
      }
      throw new Error(`unexpected apiFetch call: ${path}`);
    });

    const user = userEvent.setup();
    renderWizard();
    await user.click(screen.getByRole("button", { name: messages.common.continue }));
    await user.click(screen.getByRole("button", { name: messages.public.booking.anyStaff }));

    // Lands on `today` (no slots, per the mock above) -- the empty state
    // offers a saffron-marked jump straight to the next available date
    // instead of leaving the customer to probe blindly.
    await screen.findByText(messages.public.booking.noSlots);
    const ctaName = messages.public.booking.goToNextAvailableCta.replace(
      "{date}",
      formatDdMmFromDateString(nextAvailable),
    );
    const cta = screen.getByRole("button", { name: ctaName });

    await user.click(cta);

    expect(await screen.findByRole("button", { name: "10:00" })).toBeInTheDocument();
  });
});

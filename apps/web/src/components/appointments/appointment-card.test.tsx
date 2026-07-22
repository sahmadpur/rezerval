import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";

import { AppointmentCard } from "./appointment-card";
import type { DisplayBooking } from "./types";

// next-intl's client-side `Link` delegates to next/navigation, which
// requires an app-router context that plain RTL rendering doesn't provide
// (same pattern as trial-banner.test.tsx / login-form.test.tsx).
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => "/az/appointments",
  redirect: vi.fn(),
  permanentRedirect: vi.fn(),
}));

const a = messages.appointments;

const baseBooking: DisplayBooking = {
  id: "bkg_1",
  businessId: "biz_1",
  businessName: "Barber Studio",
  businessSlug: "barber-studio",
  serviceId: "svc_1",
  serviceName: "Haircut",
  staffId: "staff_1",
  staffName: "Vüqar",
  startsAtIso: "2026-08-01T10:00:00.000Z",
  endsAtIso: "2026-08-01T10:30:00.000Z",
  status: "CONFIRMED",
  priceAzn: 20,
  cancellationPolicyHours: 2,
};

function renderCard(booking: DisplayBooking, onCancelled = vi.fn(), onRescheduled = vi.fn()) {
  render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <AppointmentCard booking={booking} onCancelled={onCancelled} onRescheduled={onRescheduled} />
    </NextIntlClientProvider>,
  );
}

describe("AppointmentCard", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("disables the cancel (and reschedule) button once the cancellation window has passed", () => {
    // Booking starts at 10:00, policy is 2h -> cutoff is 08:00. "Now" is
    // 08:30, i.e. past the cutoff.
    vi.setSystemTime(new Date("2026-08-01T08:30:00.000Z"));

    renderCard(baseBooking);

    expect(screen.getByRole("button", { name: a.cancelAction })).toBeDisabled();
    expect(screen.getByRole("button", { name: a.rescheduleAction })).toBeDisabled();
    expect(screen.getByText(a.cancellationWindowPassed)).toBeInTheDocument();
  });

  it("enables the cancel button while still within the cancellation window", () => {
    // "Now" is 06:00, well before the 08:00 cutoff.
    vi.setSystemTime(new Date("2026-08-01T06:00:00.000Z"));

    renderCard(baseBooking);

    expect(screen.getByRole("button", { name: a.cancelAction })).toBeEnabled();
    expect(screen.getByRole("button", { name: a.rescheduleAction })).toBeEnabled();
    expect(
      screen.getByText(a.cancellableUntil.replace("{date}", "01.08.2026 12:00")),
    ).toBeInTheDocument();
  });

  it("never gates the button client-side when cancellationPolicyHours is unknown (server remains authority)", () => {
    vi.setSystemTime(new Date("2026-08-01T09:59:00.000Z"));

    renderCard({ ...baseBooking, cancellationPolicyHours: null });

    expect(screen.getByRole("button", { name: a.cancelAction })).toBeEnabled();
  });

  it("hides cancel/reschedule actions once the booking is no longer active (e.g. COMPLETED)", () => {
    vi.setSystemTime(new Date("2026-08-01T06:00:00.000Z"));

    renderCard({ ...baseBooking, status: "COMPLETED" });

    expect(screen.queryByRole("button", { name: a.cancelAction })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: a.rescheduleAction })).not.toBeInTheDocument();
  });

  it("shows a 'reschedule unavailable' note instead of a button when the business slug is unknown", () => {
    vi.setSystemTime(new Date("2026-08-01T06:00:00.000Z"));

    renderCard({ ...baseBooking, businessSlug: null });

    expect(screen.queryByRole("button", { name: a.rescheduleAction })).not.toBeInTheDocument();
    expect(screen.getByText(a.rescheduleUnavailable)).toBeInTheDocument();
  });

  it("falls back to translated placeholders when business/service names are unavailable", () => {
    vi.setSystemTime(new Date("2026-08-01T06:00:00.000Z"));

    renderCard({ ...baseBooking, businessName: null, serviceName: null, businessSlug: null });

    expect(screen.getByText(a.unknownBusiness)).toBeInTheDocument();
    expect(screen.getByText(a.unknownService)).toBeInTheDocument();
  });
});

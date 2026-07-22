import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";
import type { SubscriptionDto } from "@rezerval/shared";

import { TrialBanner } from "./trial-banner";

// next-intl's client-side `Link` delegates to next/navigation, which
// requires an app-router context that plain RTL rendering doesn't provide.
// Stub the pieces next-intl's navigation actually calls (same pattern as
// login-form.test.tsx).
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => "/az/dashboard",
  redirect: vi.fn(),
  permanentRedirect: vi.fn(),
}));

const b = messages.billing.trialBanner;

const baseSubscription: SubscriptionDto = {
  id: "sub_1",
  businessId: "biz_1",
  plan: "STANDARD",
  pendingPlan: null,
  trialEndsAtIso: "2026-09-21T00:00:00.000Z",
  billingAnchorDay: 21,
  status: "TRIAL",
  discountPercent: 0,
  currentPeriodEndIso: "2026-08-21T00:00:00.000Z",
  freeMonthsLeft: null,
  firstPaymentDate: null,
  firstPaymentAmount: null,
};

function renderBanner(subscription: SubscriptionDto, billingHref?: string) {
  render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <TrialBanner subscription={subscription} billingHref={billingHref} />
    </NextIntlClientProvider>,
  );
}

describe("TrialBanner", () => {
  it("renders the trial variant with interpolated months/amount/date", () => {
    renderBanner({
      ...baseSubscription,
      status: "TRIAL",
      freeMonthsLeft: 2,
      firstPaymentDate: "21.09.2026",
      firstPaymentAmount: "30.00 AZN",
    });

    // The message wraps the countdown number in `<n>…</n>` rich-text tags
    // (rendered as the saffron span) -- strip them for the plain-text check.
    const expected = b.trial
      .replace("{months}", "2")
      .replace("{amount}", "30.00 AZN")
      .replace("{date}", "21.09.2026")
      .replace(/<\/?n>/g, "");
    expect(screen.getByRole("status")).toHaveTextContent(expected);
  });

  it("renders nothing for TRIAL when the trial banner fields are null (elapsed, batch not caught up)", () => {
    const { container } = render(
      <NextIntlClientProvider locale="az" messages={messages}>
        <TrialBanner subscription={{ ...baseSubscription, status: "TRIAL" }} />
      </NextIntlClientProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("renders the grace variant with a pay CTA when billingHref is given", () => {
    renderBanner({ ...baseSubscription, status: "GRACE" }, "/business/billing");

    expect(screen.getByRole("alert")).toHaveTextContent(b.grace);
    expect(screen.getByRole("link", { name: b.graceCta })).toHaveAttribute(
      "href",
      "/az/business/billing",
    );
  });

  it("renders the locked variant prominently with reactivation info", () => {
    renderBanner({ ...baseSubscription, status: "LOCKED" }, "/business/billing");

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(b.locked);
    expect(screen.getByRole("link", { name: b.lockedCta })).toBeInTheDocument();
  });

  it("renders nothing for ACTIVE", () => {
    const { container } = render(
      <NextIntlClientProvider locale="az" messages={messages}>
        <TrialBanner subscription={{ ...baseSubscription, status: "ACTIVE" }} />
      </NextIntlClientProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

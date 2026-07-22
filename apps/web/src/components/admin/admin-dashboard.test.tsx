import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";

import messages from "@/messages/az.json";

import { AdminDashboard } from "./admin-dashboard";
import type { AdminAuditListItem, AdminStatsDto } from "./types";

// Every numeric field below is deliberately distinct (1..11) so each can be
// asserted with a plain, unambiguous `getByText`.
const fixture: AdminStatsDto = {
  month: "2026-07",
  businessesByStatus: { ACTIVE: 11, READ_ONLY: 2, DISABLED: 1 },
  businessesByPlan: { STANDARD: 9, PREMIUM: 6 },
  mrr: "435.50",
  invoiceStatusBreakdown: { PAID: 8, FREE_PERIOD: 4, UNPAID: 5, OVERDUE: 7, VOID: 10 },
  churn: 3,
};

const activityFixture: AdminAuditListItem[] = [
  {
    id: "audit_1",
    createdAt: "2026-07-21T10:30:00.000Z",
    actorId: "user_9",
    actorEmail: "admin@rezerval.az",
    action: "user.disable",
    targetType: "User",
    targetId: "user_2",
    ip: "10.0.0.1",
  },
  {
    id: "audit_2",
    createdAt: "2026-07-21T09:00:00.000Z",
    actorId: null,
    actorEmail: null,
    action: "invoice.overdue",
    targetType: "Invoice",
    targetId: "inv_1",
    ip: null,
  },
];

function renderDashboard(
  stats: AdminStatsDto = fixture,
  recentActivity: AdminAuditListItem[] = activityFixture,
) {
  render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <AdminDashboard initialStats={stats} recentActivity={recentActivity} />
    </NextIntlClientProvider>,
  );
}

describe("AdminDashboard", () => {
  it("renders stat cards from the fixture DTO", () => {
    renderDashboard();

    expect(screen.getByText("435.50 AZN")).toBeInTheDocument(); // mrr
    expect(screen.getByText("3")).toBeInTheDocument(); // churn
    expect(screen.getByText("11")).toBeInTheDocument(); // ACTIVE businesses
    expect(screen.getByText("2026-07")).toBeInTheDocument(); // month
  });

  it("renders every business-status and plan bucket", () => {
    renderDashboard();

    expect(screen.getByText("2")).toBeInTheDocument(); // READ_ONLY
    expect(screen.getByText("1")).toBeInTheDocument(); // DISABLED
    expect(screen.getByText("9")).toBeInTheDocument(); // STANDARD
    expect(screen.getByText("6")).toBeInTheDocument(); // PREMIUM
  });

  it("renders the invoice status breakdown", () => {
    renderDashboard();

    expect(screen.getByText("8")).toBeInTheDocument(); // PAID
    expect(screen.getByText("4")).toBeInTheDocument(); // FREE_PERIOD
    expect(screen.getByText("5")).toBeInTheDocument(); // UNPAID
    expect(screen.getByText("7")).toBeInTheDocument(); // OVERDUE
    expect(screen.getByText("10")).toBeInTheDocument(); // VOID
  });

  it("renders zero-count buckets too, not just non-zero ones", () => {
    renderDashboard({
      ...fixture,
      businessesByStatus: { ACTIVE: 0, READ_ONLY: 5, DISABLED: 1 },
    });

    expect(screen.getByText("0")).toBeInTheDocument();
  });

  it("renders the recent activity feed with actor, action, and system fallback", () => {
    renderDashboard();

    expect(screen.getByText(messages.admin.dashboard.recentActivityTitle)).toBeInTheDocument();
    expect(screen.getByText("admin@rezerval.az")).toBeInTheDocument();
    expect(screen.getByText("user.disable")).toBeInTheDocument();
    // Entry without an actor falls back to the localized "System" label.
    expect(screen.getByText(messages.admin.audit.systemActor)).toBeInTheDocument();
    expect(screen.getByText("invoice.overdue")).toBeInTheDocument();
  });

  it("renders the empty state when there is no recent activity", () => {
    renderDashboard(fixture, []);

    expect(screen.getByText(messages.admin.dashboard.recentActivityEmpty)).toBeInTheDocument();
  });
});

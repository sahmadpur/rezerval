"use client";

import type { BookingStatus } from "@rezerval/shared";
import { useTranslations } from "next-intl";

import { displayName } from "@/components/calendar/adapter";
import { isoToBakuMinutes, minutesToLabel } from "@/components/calendar/time";
import type { CalendarBooking } from "@/components/calendar/types";
import { useNowBaku } from "@/components/calendar/use-now";
import { Link } from "@/i18n/navigation";

/** Status -> timeline dot color, using the semantic status tokens. */
const STATUS_DOT: Record<BookingStatus, string> = {
  PENDING: "bg-status-pending",
  CONFIRMED: "bg-status-confirmed",
  COMPLETED: "bg-status-completed",
  NO_SHOW: "bg-muted-foreground",
  CANCELLED_BY_CUSTOMER: "bg-muted-foreground",
  CANCELLED_BY_BUSINESS: "bg-muted-foreground",
};

function TimelineRow({ booking, past }: { booking: CalendarBooking; past: boolean }) {
  const startMin = isoToBakuMinutes(booking.startsAtIso);
  const endMin = isoToBakuMinutes(booking.endsAtIso);
  const name = displayName(booking);

  return (
    <li className={past ? "opacity-60" : undefined}>
      <div className="flex items-center gap-3 py-2.5">
        <span className="tnum w-12 shrink-0 text-right font-heading text-sm font-medium">
          {minutesToLabel(startMin)}
        </span>
        <span
          className={`size-2 shrink-0 rounded-full ${STATUS_DOT[booking.status]}`}
          aria-hidden
        />
        <span className="min-w-0 flex-1 truncate text-sm">
          {name ? <span className="font-medium">{name}</span> : null}
          {name ? <span className="text-muted-foreground"> · </span> : null}
          <span className="text-muted-foreground">{booking.serviceNameAz}</span>
        </span>
        <span className="tnum hidden shrink-0 text-xs text-muted-foreground sm:inline">
          {minutesToLabel(startMin)}–{minutesToLabel(endMin)}
        </span>
      </div>
    </li>
  );
}

/**
 * Dashboard signature (§4.8 / §3): a vertical day rail of today's bookings
 * with the saffron now-line sitting between what's already happened and
 * what's next. The line is the platform's one reserved saffron use on this
 * page (plus the trial banner countdown); the dot pulses gently and goes
 * static under `prefers-reduced-motion` (handled globally in globals.css).
 */
export function TodayTimeline({
  bookings,
  businessSlug,
}: {
  /** Today's bookings, already sorted by start time, cancelled excluded. */
  bookings: CalendarBooking[];
  /** Public booking-page slug for the empty state's share CTA; null when unknown. */
  businessSlug: string | null;
}) {
  const t = useTranslations("dashboard.timeline");
  const nowMinutes = useNowBaku()?.minutes ?? null;

  const past =
    nowMinutes === null
      ? []
      : bookings.filter((b) => isoToBakuMinutes(b.startsAtIso) <= nowMinutes);
  const future = bookings.slice(past.length);

  const nowLine =
    nowMinutes === null ? null : (
      <li aria-hidden className="flex items-center gap-2 py-1">
        <span className="tnum w-12 shrink-0 text-right font-heading text-xs font-semibold text-saffron">
          {minutesToLabel(nowMinutes)}
        </span>
        <span className="relative size-2 shrink-0">
          <span className="absolute inset-0 animate-saffron-pulse rounded-full bg-saffron" />
        </span>
        <span className="h-[1.5px] flex-1 rounded-full bg-saffron" />
      </li>
    );

  return (
    <section className="rounded-lg border bg-card p-4 shadow-xs sm:p-5">
      <h2 className="font-heading text-lg font-semibold tracking-tight">{t("title")}</h2>

      {bookings.length === 0 ? (
        <div className="flex flex-col items-start gap-2 py-6">
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
          {businessSlug && (
            <Link
              href={`/b/${businessSlug}`}
              className="text-sm font-medium text-primary hover:underline"
            >
              {t("shareCta")}
            </Link>
          )}
        </div>
      ) : (
        <ol className="mt-2 divide-y divide-border/60">
          {past.map((booking) => (
            <TimelineRow key={booking.id} booking={booking} past />
          ))}
          {nowLine}
          {future.map((booking) => (
            <TimelineRow key={booking.id} booking={booking} past={false} />
          ))}
        </ol>
      )}
    </section>
  );
}

import { cn } from "@/lib/utils";

/*
 * Caspian signature motif: a stylized day of bookable slots, CSS only.
 * A horizontal strip of slot ticks where exactly one — the "next available"
 * moment — is saffron and pulses gently (static under prefers-reduced-motion,
 * handled globally in globals.css). Purely decorative: aria-hidden.
 *
 * Used by the landing hero (under the search control) and the auth brand
 * panel; both consume it as-is and only pass layout classes.
 */
export function DayRail({
  ticks = 14,
  activeIndex = 4,
  className,
}: {
  /** Total number of slot ticks in the strip. */
  ticks?: number;
  /** Zero-based index of the saffron "next available" tick. */
  activeIndex?: number;
  className?: string;
}) {
  return (
    <div className={cn("flex items-end gap-2", className)} aria-hidden>
      {Array.from({ length: ticks }, (_, i) =>
        i === activeIndex ? (
          <span
            key={i}
            className="h-5 w-1 shrink-0 animate-saffron-pulse rounded-full bg-saffron"
          />
        ) : (
          <span key={i} className="h-3.5 w-1 shrink-0 rounded-full bg-border" />
        ),
      )}
    </div>
  );
}

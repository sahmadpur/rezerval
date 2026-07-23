import { apiFetchServer } from "@/lib/api";
import type { OpenSlotsTodayResponse } from "@/lib/public-types";

/**
 * Real, platform-wide "open slots today" count -- the landing hero and auth
 * brand panel's stand-in for the per-business "next available" signature
 * (§3): neither surface has a single business in context, so a live
 * aggregate takes its place instead of picking one business arbitrarily.
 * Never faked: `null` on any fetch failure so callers omit the line
 * entirely rather than showing a stale or zeroed placeholder.
 */
export async function getOpenSlotsToday(): Promise<number | null> {
  try {
    const res = await apiFetchServer<OpenSlotsTodayResponse>("/public/stats/today-availability");
    return res.openSlots;
  } catch {
    return null;
  }
}

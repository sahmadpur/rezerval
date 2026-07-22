/**
 * Persists the in-progress booking selection (service/staff/date/slot) to
 * `sessionStorage`, keyed per business slug. This is what lets the booking
 * wizard survive a remount without losing the customer's picks -- notably
 * the inline auth modal's round trip (closes and reopens the same page) and,
 * best-effort, a full-page Google OAuth redirect (the API always lands the
 * browser on `/dashboard` after Google sign-in with no return-to support, so
 * this only helps if the customer navigates back to the booking page
 * themselves -- `sessionStorage` survives that regardless).
 */
export interface BookingSelection {
  serviceId?: string;
  /** Undefined together with `anyStaff: true` means "any staff member" was explicitly chosen. */
  staffId?: string;
  anyStaff?: boolean;
  date?: string;
  startsAtIso?: string;
  endsAtIso?: string;
}

function storageKey(slug: string): string {
  return `rezerval:booking:${slug}`;
}

function hasSessionStorage(): boolean {
  return typeof window !== "undefined" && typeof window.sessionStorage !== "undefined";
}

export function saveBookingSelection(slug: string, selection: BookingSelection): void {
  if (!hasSessionStorage()) return;
  try {
    window.sessionStorage.setItem(storageKey(slug), JSON.stringify(selection));
  } catch {
    // Storage full/disabled (private browsing, etc.) -- the selection just
    // won't survive a remount. Not worth surfacing to the customer.
  }
}

export function loadBookingSelection(slug: string): BookingSelection | null {
  if (!hasSessionStorage()) return null;
  try {
    const raw = window.sessionStorage.getItem(storageKey(slug));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as BookingSelection;
  } catch {
    return null;
  }
}

export function clearBookingSelection(slug: string): void {
  if (!hasSessionStorage()) return;
  try {
    window.sessionStorage.removeItem(storageKey(slug));
  } catch {
    // Ignore -- best-effort cleanup.
  }
}

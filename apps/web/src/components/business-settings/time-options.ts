/** Formats minutes-from-midnight as `HH:mm`, e.g. `600` -> `"10:00"`, `1440` -> `"24:00"`. */
export function formatMinutes(min: number): string {
  const hours = Math.floor(min / 60);
  const minutes = min % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** 15-minute-step options from `00:00` (0) up to and including `24:00` (1440). */
export const TIME_OPTIONS_MIN: number[] = Array.from({ length: 97 }, (_, i) => i * 15);

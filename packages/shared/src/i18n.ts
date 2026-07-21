/**
 * User-authored, multi-locale text. `az` is the source locale and is always
 * required; `ru`/`en` are optional translations that may be missing or empty.
 */
export type LocalizedText = {
  az: string;
  ru?: string | null;
  en?: string | null;
};

/**
 * Resolve a `LocalizedText` to a single string for display.
 *
 * Returns the requested locale's text if it is non-empty. Otherwise falls
 * back in spec order az -> ru -> en, skipping empty/null values. Because
 * `az` is mandatory on `LocalizedText`, this always returns a string.
 */
export function pickLocalized(t: LocalizedText, locale: "az" | "ru" | "en"): string {
  const order: Array<"az" | "ru" | "en"> = [locale, "az", "ru", "en"];
  for (const key of order) {
    const value = t[key];
    if (value) return value;
  }
  return t.az;
}

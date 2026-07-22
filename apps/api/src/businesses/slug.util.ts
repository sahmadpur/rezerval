/**
 * Azerbaijani-specific letters -> ASCII, per Global Constraints: single-letter
 * mapping (no digraphs) -- ə→e ı→i ş→s ç→c ğ→g ö→o ü→u. Both the dotless
 * capital `I` (ASCII 0x49, Azerbaijani's uppercase `ı`) and the dotted
 * capital `İ` (U+0130, uppercase `i`) fold to `i`; plain lowercase `i` needs
 * no entry since it's already ASCII.
 */
const AZ_CHAR_MAP: Record<string, string> = {
  ə: 'e',
  Ə: 'e',
  ı: 'i',
  I: 'i',
  İ: 'i',
  ş: 's',
  Ş: 's',
  ç: 'c',
  Ç: 'c',
  ğ: 'g',
  Ğ: 'g',
  ö: 'o',
  Ö: 'o',
  ü: 'u',
  Ü: 'u',
};

/**
 * Slugifies a business's public-facing name: transliterates Azerbaijani
 * characters to ASCII (per `AZ_CHAR_MAP`), lowercases, and collapses any run
 * of non-alphanumeric characters into a single hyphen (leading/trailing
 * hyphens trimmed). Collision suffixing (`-2`, `-3`, ...) is the caller's
 * responsibility (see `BusinessesService`) since it requires a DB lookup.
 */
export function slugify(input: string): string {
  const transliterated = Array.from(input)
    .map((char) => AZ_CHAR_MAP[char] ?? char)
    .join('');

  return transliterated
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

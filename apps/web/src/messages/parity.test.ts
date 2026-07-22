import { describe, expect, it } from "vitest";

import az from "./az.json";
import en from "./en.json";
import ru from "./ru.json";

/**
 * Guards translation-key parity across the three locale message files.
 *
 * `az` is the source locale (Global Constraints: user-content fallback order
 * az -> ru -> en), but the UI message catalogs themselves must always be
 * complete in all three locales -- next-intl does not fall back between
 * message files, so a key missing from `ru.json`/`en.json` renders as a
 * raw key string (or throws in strict mode) for that locale's users.
 *
 * This test recursively collects every leaf key path from each catalog and
 * asserts the three sets are identical, and that no leaf value is an empty
 * string (an empty translation is very likely an accidental placeholder).
 */

type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

function collectLeafPaths(
  value: JsonValue,
  prefix: string,
  paths: Map<string, JsonValue>,
): void {
  if (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  ) {
    for (const [key, child] of Object.entries(value)) {
      collectLeafPaths(child, prefix ? `${prefix}.${key}` : key, paths);
    }
    return;
  }
  paths.set(prefix, value);
}

function leafPathsOf(catalog: JsonValue): Map<string, JsonValue> {
  const paths = new Map<string, JsonValue>();
  collectLeafPaths(catalog, "", paths);
  return paths;
}

const catalogs: Record<string, JsonValue> = {
  az: az as JsonValue,
  ru: ru as JsonValue,
  en: en as JsonValue,
};

const leafPaths: Record<string, Map<string, JsonValue>> = Object.fromEntries(
  Object.entries(catalogs).map(([locale, catalog]) => [
    locale,
    leafPathsOf(catalog),
  ]),
);

describe("message catalog parity (az / ru / en)", () => {
  it("az and ru declare exactly the same set of keys", () => {
    const azKeys = new Set(leafPaths.az.keys());
    const ruKeys = new Set(leafPaths.ru.keys());

    const missingFromRu = [...azKeys].filter((k) => !ruKeys.has(k));
    const extraInRu = [...ruKeys].filter((k) => !azKeys.has(k));

    expect(missingFromRu, `keys missing from ru.json: ${missingFromRu.join(", ")}`).toEqual(
      [],
    );
    expect(extraInRu, `keys present only in ru.json: ${extraInRu.join(", ")}`).toEqual(
      [],
    );
  });

  it("az and en declare exactly the same set of keys", () => {
    const azKeys = new Set(leafPaths.az.keys());
    const enKeys = new Set(leafPaths.en.keys());

    const missingFromEn = [...azKeys].filter((k) => !enKeys.has(k));
    const extraInEn = [...enKeys].filter((k) => !azKeys.has(k));

    expect(missingFromEn, `keys missing from en.json: ${missingFromEn.join(", ")}`).toEqual(
      [],
    );
    expect(extraInEn, `keys present only in en.json: ${extraInEn.join(", ")}`).toEqual(
      [],
    );
  });

  it.each(["az", "ru", "en"] as const)(
    "%s.json has no empty-string leaf values",
    (locale) => {
      const empties = [...leafPaths[locale].entries()]
        .filter(([, v]) => typeof v === "string" && v.trim() === "")
        .map(([k]) => k);

      expect(empties, `empty string values in ${locale}.json: ${empties.join(", ")}`).toEqual(
        [],
      );
    },
  );
});

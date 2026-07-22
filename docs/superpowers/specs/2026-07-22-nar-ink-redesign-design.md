# RezervAl "Nar & Ink" — Full UI Redesign Spec

**Date:** 2026-07-22 · **Scope:** `apps/web` (all 18 routes) · **Status:** approved by user (direction + design), pending spec review

## Context

RezervAl v1 is functionally complete (auth, booking, business management, billing, admin, az/ru/en i18n, 128 web unit tests + 5 Playwright specs) but visually templated: an all-grayscale shadcn theme with no brand color, no logo, mis-wired fonts (`--font-sans` never resolves, app renders in system sans), and dark-mode tokens that are never activated. The user wants a ground-up **full redesign of every page**: new design system + rethought layouts where weak, flows and features unchanged.

**User-confirmed direction:** Sleek & premium · full redesign · light + dark from day one · all surfaces equal priority · aesthetic "Nar & Ink" · landing stays directory-first with an elevated editorial treatment.

## Concept

RezervAl makes small Azerbaijani service businesses look upscale. The identity draws on Azerbaijan's own premium symbol — the pomegranate (nar) — and on the product's material: appointment time. Deep garnet on warm porcelain and graphite ink, a rare brass hairline, and time set like a fine ledger.

## 1. Design tokens

All tokens live in `apps/web/src/app/globals.css` (Tailwind v4 `@theme inline`, OKLCH). Every existing shadcn semantic name is kept so `components/ui/*` re-theme automatically. Hex values below are the design anchors; implement as OKLCH conversions.

### Light (`:root`)

| Token | Value | Notes |
|---|---|---|
| `--background` | `#FAF9F7` porcelain | warm off-white, not cream |
| `--foreground` | `#1C1B1A` graphite | warm near-black |
| `--card` / `--popover` | `#FFFFFF` | white lifts off porcelain; keep `ring-1 ring-foreground/10` idiom |
| `--primary` | `#8E2A35` garnet | primary actions, links, selection |
| `--primary-foreground` | `#FAF9F7` | |
| `--secondary` / `--muted` / `--accent` | `#F1EFEB` | warm light gray |
| `--muted-foreground` | `#8A8782` stone | |
| `--border` / `--input` | `#E5E2DC` | |
| `--ring` | garnet at ~40% | focus ring picks up brand |
| `--destructive` | `#C2402A` orange-red | shifted warmer so it never reads as brand garnet |
| `--accent-brass` (new) | `#B08D57` | ONLY hairline dividers, active keylines, wordmark underline |

### Dark (`.dark`)

| Token | Value |
|---|---|
| `--background` | `#141312` espresso |
| `--foreground` | `#F1EFEB` |
| `--card` / `--popover` | `#1D1B1A` |
| `--primary` | `#C4515D` lifted garnet |
| `--secondary`/`--muted`/`--accent` | `#262322` |
| `--muted-foreground` | `#9C9892` |
| `--border`/`--input` | `#302D2B` |
| `--accent-brass` | `#8F7346` dimmed |

### Status colors → tokens

Booking/appointment statuses are currently hardcoded Tailwind palette classes in `appointment-card.tsx` and `booking-card.tsx`. Introduce semantic tokens with light+dark values, keeping conventional hues: `--status-pending` (amber), `--status-confirmed` (green), `--status-completed` (blue), `--status-cancelled` (stone + line-through stays). Chart tokens `--chart-1..5`: garnet → brass → stone ramp.

### Radii

Base `--radius: 0.5rem` (was 0.625rem). Derived scale unchanged in structure.

## 2. Typography

- **Display: Literata** (`next/font/google`), used for page titles, section headings, business names, card titles (`--font-heading`), and all numerals in the time ledger (enable oldstyle figures via `font-feature-settings: "onum"` where used in the ledger; lining elsewhere in tables).
- **Body/UI: Inter** (`--font-sans`), deliberately quiet — forms, tables, buttons, nav.
- **Mono:** keep Geist Mono for codes (OTP inputs, invoice numbers).
- **Coverage requirement (hard):** both faces must render Azerbaijani `ə` (U+0259) and Cyrillic. Inter: confirmed. Literata: verify at implementation by rendering `Biznesləri kəşf edin · Найдите бизнес` and screenshotting; fallback chain `Literata, "Noto Serif", Georgia, serif`. If Literata lacks `ə`, substitute Noto Serif as display and note it.
- **Fix the wiring bug:** `@theme` currently declares `--font-sans: var(--font-sans)` (self-referential). Map `--font-sans → var(--font-inter)`, `--font-heading → var(--font-literata)` and apply the next/font variables in `src/app/[locale]/layout.tsx`.
- Type scale: display sizes step up (page title ~2rem–2.5rem Literata 500), body stays 14–16px Inter; letter-spacing slightly negative on display, normal on body.

## 3. Signature — the time ledger

One device, used everywhere time appears, on both surfaces:

- **Booking wizard date strip + slot grid** (`booking/booking-wizard.tsx`): dates and `HH:MM` slots set in Literata oldstyle figures on ruled hairlines (border-b stone at low alpha); the selected slot fills solid garnet with porcelain numerals — "wax seal". Slot buttons stay real `<button>`s matching `/^\d{2}:\d{2}$/` text (e2e contract).
- **Owner calendar** (`calendar/calendar-shell.tsx`, `booking-card.tsx`): hour gutter and booking-card times in Literata figures; day/week grid lines as the same ruled hairlines; `data-testid="booking-card-${id}"` untouched.
- **Appointment cards** (`appointments/appointment-card.tsx`): date/time block rendered as a small ledger stub — serif figures, hairline rule, status token dot.

Everything around the signature stays quiet: no gradients, no decorative motion. Micro-interactions limited to fades/soft transforms on hover and a single page-title reveal; `prefers-reduced-motion` respected.

## 4. Chrome & layout

- **Header** (`src/components/header.tsx`): wordmark "RezervAl" set in Literata with a 2px brass underline on the "Al"; right side: language switcher (existing roles/labels preserved), theme toggle (new), session link/buttons. Sticky, porcelain/espresso with blur, hairline bottom border.
- **Footer** (new, in root layout): slim single row — wordmark, locale-aware links (none new required; reuse existing routes), muted copy from a new i18n namespace `footer` added to all three locales.
- **Containers:** keep the existing rhythm deliberately — `max-w-5xl` public/dashboard/admin, `max-w-2xl` focused forms/wizards — extracted into a small shared `PageShell`/`PageTitle` component (`src/components/layout/`) so every page gets the same title treatment (Literata + garnet keyline) instead of ad-hoc headings. Headings keep their existing text and heading roles.
- **Landing / directory** (`directory/directory-page.tsx`, `business-card.tsx`): elevated editorial header — large Literata title (existing `public.directory.title` string), garnet keyline, integrated search + city bar as one composed control, category filters as refined chip toggles (keep `role="group"` + aria-label + button semantics). Business cards: white card, Literata business name, category as small-caps stone label, hover lifts ring to garnet.
- **Business profile & wizard** (`b/[slug]`, `book`): service cards as ledger rows (name — duration — AZN price in serif figures — garnet "Book" link).
- **Dashboard**: role cards restyled; welcome header in Literata; trial banner in brass-tinted surface (not yellow).
- **Business settings / billing / admin**: tabs restyled as ink tab bar with garnet active indicator; tables get Literata numerals in numeric columns, hairline row rules, stone header row. Admin nav strip becomes the same quiet ink tab bar.
- **Auth forms**: centered `max-w-2xl` cards with Literata card titles; OTP inputs in mono.

## 5. Theming (dark mode)

Wire the already-installed `next-themes`: `ThemeProvider` (attribute="class", system default, no flash) in `src/app/[locale]/layout.tsx`, toggle in header (accessible name from new i18n keys in all three locales). Existing `.dark` token block replaced with the espresso palette above. `sonner.tsx` already follows `useTheme`.

## 6. Constraints — must not break

1. **e2e text contract:** Playwright selects by role + visible i18n text (`apps/web/e2e/*.spec.ts`). No existing string in `src/messages/{az,en,ru}.json` changes. New strings (footer, theme toggle) are additive to all three files — `parity.test.ts` enforces this.
2. **Semantics:** headings stay headings, buttons `<button>`, links `<a>`, label/`htmlFor` associations, `role="group"` on category filter, combobox/option in language switcher, `getByTestId("booking-card-…")`.
3. **Focus & a11y:** keep `focus-visible:ring` on all interactive primitives (ring now garnet); WCAG AA contrast in both themes (garnet on porcelain ≈ 7:1; verify lifted garnet on espresso ≥ 4.5:1); responsive to 360px; `prefers-reduced-motion`.
4. **No feature/flow/route changes.** No API changes.

## 7. Out of scope

Logo/favicon design beyond a simple wordmark treatment; marketing hero or split landing; RTL; email template styling; PDF invoice styling (API-side).

## 8. Verification

- `pnpm` web unit suite (128 tests) + `parity.test.ts` green.
- Playwright e2e (5 specs) green against the redesigned UI.
- Screenshot pass of all 18 routes × {light, dark} × {desktop 1280, mobile 390} via Playwright/Chrome DevTools MCP; visual self-critique pass per the frontend-design skill (including the `ə`/Cyrillic render check).
- Manual keyboard-only walkthrough of booking wizard + one admin table.

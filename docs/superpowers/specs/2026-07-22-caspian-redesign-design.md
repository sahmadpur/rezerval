# RezervAl "Caspian" — Full UI/UX Redesign Spec (v2)

**Date:** 2026-07-22 · **Scope:** `apps/web` (all 18 routes, full restructure) · **Status:** approved direction (modern premium SaaS, full restructure, all surfaces equal) — supersedes `2026-07-22-nar-ink-redesign-design.md`

## Context

The Nar & Ink pass (commits 60a9311…abff576) re-themed tokens and fonts but kept every page's original structure: a single public header over `max-w-5xl` stacked cards for *everything*, including the owner dashboard, calendar, and admin. The user's verdict: "very elementary." This redesign changes **page architecture**, not just skin. Flows and features stay identical; markup, layout, and tests change.

**User-confirmed:** modern premium SaaS aesthetic (Linear/Stripe register, serif-ledger concept dropped) · full restructure allowed (tests updated as needed) · public and authenticated surfaces equal priority · light + dark both first-class.

## Concept — "Caspian"

RezervAl sells one thing: the next open slot. The system is built around that. Cool, confident product design — ink-blue graphite neutrals like the Caspian at dusk, a decisive cobalt for action, and a single reserved **saffron** signal (Azerbaijan's most prized export) that marks exactly one kind of thing: **the next actionable moment in time**. Everything else stays disciplined and quiet.

## 1. Design tokens

All in `apps/web/src/app/globals.css` (Tailwind v4 `@theme inline`, OKLCH). Keep every existing shadcn semantic name so `components/ui/*` re-theme automatically. Hex anchors below; implement as OKLCH.

### Light (`:root`)

| Token | Anchor | Notes |
|---|---|---|
| `--background` | `#F7F8FA` | cool paper (drop the warm porcelain) |
| `--foreground` | `#10141B` | ink, blue-black |
| `--card` / `--popover` | `#FFFFFF` | |
| `--primary` | `#2E52E6` cobalt | actions, links, selection, active nav |
| `--primary-foreground` | `#F7F8FA` | |
| `--secondary` / `--muted` / `--accent` | `#EEF0F4` | cool light gray |
| `--muted-foreground` | `#5C6472` slate | |
| `--border` / `--input` | `#E2E5EB` | |
| `--ring` | cobalt at ~40% | |
| `--destructive` | `#D43A3A` | clean red — no longer conflicts with primary |
| `--accent-saffron` (replaces `--accent-brass`) | `#D98E1F` | **RESERVED**: next-available markers, calendar now-line, live/attention dots, trial countdown. Never decorative, never a button background. |

### Dark (`.dark`) — "Caspian night"

| Token | Anchor |
|---|---|
| `--background` | `#0C0F15` |
| `--card` / `--popover` | `#12161F` |
| `--foreground` | `#EDEFF4` |
| `--primary` | `#6E8CFF` lifted cobalt |
| `--secondary`/`--muted`/`--accent` | `#1B2029` |
| `--muted-foreground` | `#98A0AD` |
| `--border`/`--input` | `#242B38` |
| `--accent-saffron` | `#E9A94A` |
| `--destructive` | `#E85B5B` |

### Sidebar tokens

`--sidebar*` tokens get real values now (shell exists): light sidebar `#FFFFFF` with `#E2E5EB` border; dark `#101420`. Active item: cobalt text + `--secondary` fill; hover: `--secondary` at 60%.

### Status tokens (keep names, retune hues)

`--status-pending` amber `#B97F10`/dark `#E0A83C` · `--status-confirmed` green `#1F8A4C`/`#4CC38A` · `--status-completed` desaturated blue-slate `#5B6B94`/`#8B9AC0` (must NOT read as primary cobalt) · cancelled stays stone + line-through. Charts `--chart-1..5`: cobalt → saffron → slate ramp.

### Radii & depth

`--radius: 0.625rem` (back up from 0.5 — modern SaaS softness). Cards: `border` + `shadow-xs` at rest, `shadow-md` + cobalt ring on interactive hover. No gradients anywhere except the auth brand panel (flat deep Caspian, subtle radial vignette only).

## 2. Typography

- **Display: Onest** (`next/font/google`, weights 500–800, subsets `latin, latin-ext, cyrillic`), tracking `-0.02em`. Page titles, section headings, business names, stat numbers, wordmark.
- **Body/UI: Inter** (keep, `--font-sans`).
- **Mono: Geist Mono** (keep) — OTP inputs, invoice numbers.
- **Time & money are typographic objects:** every `HH:MM`, price, and count renders with `font-variant-numeric: tabular-nums` (utility class `.tnum`), weight 500+. Times in the wizard/calendar use the display face.
- **Coverage gate (hard):** all faces must render `Biznesləri kəşf edin · Найдите бизнес` (Azerbaijani `ə` U+0259 + Cyrillic). Inter: confirmed. **Onest: verify at implementation by rendering that string and screenshotting; if `ə` fails, substitute Inter Tight as display and note it in the commit.** Fallback chain: `Onest, "Inter Tight", Inter, system-ui, sans-serif`.
- Replace Literata wiring entirely: `--font-heading → var(--font-onest)`. Remove Literata import.
- Scale: page title 1.75–2rem/650, section 1.125rem/600, body 0.875–0.9375rem/400, caption 0.75rem/500 uppercase tracking-wide for eyebrows/labels only where the label is genuinely a category (small-caps stone category labels stay).

## 3. Signature — the "next available" system

One idea everywhere time appears; saffron marks it. This is product truth, not decoration — the platform's job is getting people to the next open slot.

- **Landing hero:** a stylized **day rail** — a horizontal strip of slot ticks (CSS only, no library) with one saffron tick pulsing gently (`prefers-reduced-motion`: static). Sits under/behind the search control as the hero's visual object.
- **Business profile:** "Next available" line — saffron dot + `HH:MM today/date` in display-face tabular figures — in the profile header, when slot data is fetchable cheaply; otherwise omit (never fake it).
- **Booking wizard slot grid:** the earliest open slot gets a saffron outline + tiny dot before selection. Selected slot: solid cobalt with white numerals. Slots grouped **Morning / Afternoon / Evening** (localized headings, new i18n keys).
- **Owner calendar:** current-time line in saffron across day/week views (thin 1.5px rule + left dot), subtle pulse on the dot.
- **Owner dashboard:** "Today" timeline opens the page — a vertical day rail of today's bookings with the now-line in saffron.
- **Trial banner:** countdown number set in saffron (replaces generic styling).

Nothing else may use saffron.

## 4. Page architecture (the restructure)

### 4.1 App shell — `src/components/layout/app-shell.tsx` (new)

Used by **business** (`/dashboard`, `/business/calendar`, `/business/settings`, `/business/billing`) and **admin** (`/admin/*`) via two new route-group layouts (or a shared client shell component consumed by each layout — implementer's choice, but authenticated business/admin pages must no longer render the public header/footer).

- **Desktop (≥1024px):** fixed left sidebar 248px: wordmark top; business name (or "Admin") as context label; nav items with icon + label (lucide icons, already available via shadcn deps — verify, else inline SVG); bottom cluster: theme toggle, language switcher, user email + logout. Content column: sticky topbar (h-14, page title in display face, right-side contextual actions slot) + content `max-w-[1200px] px-6 py-6`, denser than public.
- **Nav (business):** Dashboard, Calendar, Settings, Billing. **Nav (admin):** Overview, Users, Billing, Audit — replaces `admin-nav.tsx` tabs.
- **Mobile:** h-14 topbar with wordmark + hamburger → sheet (existing shadcn dialog/sheet primitives) with the same nav; content `px-4`.
- Active state: cobalt text + secondary fill + 2px cobalt left rail on the item.
- New i18n namespace `nav` (az/ru/en) for item labels; reuse existing strings where identical labels already exist.

### 4.2 Public shell

- **Header** (`header.tsx` rework): transparent over the landing hero (solid on scroll), solid elsewhere; wordmark (Onest 700, cobalt tick over the "Al" replacing brass underline); right: theme, language, login / register (register = solid cobalt button now).
- **Footer** (`footer.tsx` rework): 3 columns on desktop — wordmark + one-line description; product links (existing routes only: directory, register business, login); locale switcher repeat + muted legal line. Single stacked column on mobile. Keep `footer` i18n namespace, add keys as needed in all three locales.

### 4.3 Landing / directory (`(public)/page.tsx`, `directory-page.tsx`, `business-card.tsx`)

Search-first hero (the directory IS the product — no invented marketing sections, no fake stats):
- Hero: display headline (existing `public.directory.title` + subtitle strings), **integrated search control** — one composed bar: query input + city select + submit, single bordered container, cobalt focus ring. Day rail signature beneath.
- Category chips row (keep `role="group"` + aria-label + button semantics), refined: pill chips, selected = cobalt fill.
- Business grid: 3-col ≥1024, 2-col ≥640, 1-col mobile. Card: white/card bg, business name in Onest 600, category as small-caps stone label, city + meta row, hover: shadow-md + cobalt ring, whole card clickable (existing link semantics preserved).
- Empty state: direction, not mood ("No businesses match — clear filters" pattern, localized existing/new keys).

### 4.4 Business profile (`b/[slug]/page.tsx`)

- Header block: name (Onest, 2rem), category chip + city + today's-hours line; "Next available" signature line if cheap to compute (existing slot API for first service; else omit).
- Services: bookable rows (not cards): name + duration left, price (tnum) + "Book" cobalt button right, hairline separators; hover row tint. Mobile: sticky bottom "Book" CTA scrolling to services.
- About/hours: two-column side panel on desktop (hours table with today highlighted), stacked on mobile.

### 4.5 Booking wizard (`b/[slug]/book`, `booking-wizard.tsx`, `date-strip.tsx`, `slot-grid.tsx`)

Desktop two-pane: left summary rail (business name, selected service/staff/time accumulating as chosen, running price, tnum), right active step. Mobile: single column, summary collapses to a top strip.
- Steps genuinely are a sequence → numbered progress (1 Service, 2 Staff, 3 Time, 4 Confirm) with localized labels; current = cobalt, done = check.
- Date strip: horizontal scroll of day cells (weekday cap, day number in display face), selected = cobalt.
- Slot grid: grouped Morning/Afternoon/Evening; slot buttons stay real `<button>`s whose accessible text matches `/^\d{2}:\d{2}$/` (**hard e2e contract**); next-available saffron treatment per §3.
- Confirm step: clean summary card + policy line + confirm cobalt button.

### 4.6 Auth (`(auth)/*`)

Split layout, new `auth-shell.tsx`: left panel (hidden < 1024px) — flat deep Caspian night surface, wordmark, one localized tagline line, day-rail motif; right — centered form `max-w-sm`, minimal. All four auth pages adopt it. Keep every existing form behavior, tab structure (`login-otp-tab` / `login-password-tab`), roles, and testids.

### 4.7 Customer account (`(customer)/appointments`, `(customer)/profile`)

Public header stays; below it an account bar: display-face page title + horizontal tabs (Appointments / Profile) as underline tabs (cobalt active underline). Appointment cards: ledger-stub concept dropped → clean row cards: left status rail (4px, status token color), date/time block in display tnum, service + business, actions right. Keep `appointments-tabs` semantics and testids.

### 4.8 Owner dashboard (`dashboard/page.tsx`)

Real dashboard inside the app shell:
- Stat row (only real data already fetched/fetchable: today's bookings count, upcoming this week, pending count): Onest numbers 1.75rem tnum, small slate labels. No invented metrics.
- **Today timeline** (signature): vertical rail of today's bookings (time + customer + service), saffron now-line between past and future; empty state invites action ("No bookings today — share your booking page").
- Quick links: Calendar, Settings, Billing as compact cards.

### 4.9 Calendar (`business/calendar`, `calendar-*` components)

- Toolbar: segmented Day/Week control (existing semantics), date nav arrows + "Today", walk-in CTA as primary cobalt button, all in the shell topbar's action slot or a slim toolbar row.
- Grid: hour gutter tnum slate; hairline rules `--border`; saffron now-line per §3; booking cards: card bg + 3px status left rail, time in tnum 500, `data-testid="booking-card-${id}"` **untouched**.
- Action sheet / dialogs restyle only.

### 4.10 Settings (`business/settings`, `business-settings/*`)

Replace top tabs with a **left tab rail** on desktop (Profile, Services, Staff, Hours, Policies — vertical list, cobalt active rail) / horizontal scroll tabs on mobile. Keep the existing tab components' internals and test contracts; only the switcher chrome changes. Forms: 2-col field grids where fields are short (city/phone), full-width otherwise; section cards with header + description.

### 4.11 Billing (`business/billing`, `billing/*`)

Plan cards: current plan card with cobalt border + "Current" chip; change-plan dialog restyle. Invoice table: denser, tnum amounts right-aligned, status badges use status tokens. Trial banner: saffron countdown per §3.

### 4.12 Business registration (`business/register`, `business/*` steps)

Same numbered-progress language as booking wizard (it is also a real sequence); narrow focused column (max-w-2xl) inside public shell (owner isn't onboarded to app shell yet); step transitions keep existing logic/tests.

### 4.13 Admin (`admin/*`)

App shell with admin nav (§4.1). Overview: stat row + recent activity. Tables (`users`, `billing`, `audit`): denser rows (h-11), sticky header row, tnum numerics, right-aligned actions; filters as compact toolbar above table. Keep all existing testids/roles.

## 5. Motion

- Landing hero: single orchestrated load reveal (headline → search → rail, 300ms stagger). Nothing else animates on load.
- Hovers: 150ms color/shadow transitions. Dialogs/sheets: shadcn defaults.
- Saffron pulses (hero tick, now-line dot): 2.5s gentle opacity loop, disabled under `prefers-reduced-motion` (all motion is).

## 6. Contracts & quality floor (hard requirements)

1. Slot buttons: real `<button>`, accessible text `/^\d{2}:\d{2}$/`.
2. `data-testid="booking-card-${id}"` and all existing `data-testid`s preserved.
3. Category filter: `role="group"` + aria-label + buttons. Language switcher roles/labels unchanged.
4. All headings keep existing text (i18n keys) and heading roles; e2e selects on them.
5. i18n: any new UI string exists in **az, ru, en** — no hardcoded copy. New namespaces: `nav`, wizard step labels, daypart labels, dashboard/empty-state strings.
6. Font coverage gate (§2) screenshot-verified.
7. Responsive to 360px; visible keyboard focus (`--ring`) everywhere; reduced motion respected.
8. All web unit tests + Playwright specs pass — update tests to match new structure where structure legitimately changed; never delete assertions to go green.
9. Docker build must remain green (`apps/web` standalone output unaffected).

## 7. Execution stages

- **F — Foundation:** tokens, fonts (+coverage gate), wordmark, `.tnum` utility, app-shell + auth-shell + public header/footer + PageShell v2, `nav` i18n keys. Everything else depends on this.
- **A — Public:** landing/directory, business profile, booking wizard (§4.3–4.5).
- **B — Auth + customer:** §4.6–4.7.
- **C — Business:** dashboard, calendar, settings, billing, registration wizard (§4.8–4.12).
- **D — Admin:** §4.13.

A–D run parallel after F. Each stage leaves its own tests green.

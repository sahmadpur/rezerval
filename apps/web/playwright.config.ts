import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright E2E config. Lives in `apps/web` (not the repo root) because
 * the suite is fundamentally a web-app test surface -- specs drive the
 * Next.js UI almost exclusively, and the api is only a `webServer`
 * dependency it needs booted alongside it. Run from `apps/web` via
 * `pnpm test:e2e`, or from the repo root via `pnpm --filter @rezerval/web
 * test:e2e`.
 *
 * `webServer` boots both processes docker-compose's Postgres/Redis are
 * expected to already be up (`docker compose up -d` at the repo root) and
 * `apps/api/.env` complete -- see the root README's quickstart. The api is
 * started with `ENABLE_TEST_SUPPORT=1` so `TestSupportModule`'s `/test/*`
 * routes (OTP/mail inspection, billing time-travel -- see
 * `apps/api/src/test-support/`) are reachable; this is the one env
 * difference from a normal `pnpm dev`.
 *
 * Both processes run via their normal `dev` scripts (`nest start --watch`,
 * `next dev`) rather than a production build -- simpler to boot from a
 * fresh checkout with no extra build step, and fine for E2E purposes since
 * these specs test behavior, not bundle output. `reuseExistingServer:
 * true` always (not just outside CI) so a developer can `pnpm dev` once
 * and re-run specs against it repeatedly without a slow reboot each time.
 */
const API_PORT = 3001;
const WEB_PORT = 3000;

export default defineConfig({
  testDir: "./e2e",
  // Flaky-proof by construction: one worker, no parallelism. Specs share
  // one seeded Postgres/Redis (no per-test DB reset), so running them
  // concurrently would race on the same demo business/booking data.
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: "retain-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    {
      command: "pnpm --filter @rezerval/api start:dev",
      cwd: "../..",
      url: `http://localhost:${API_PORT}/api/v1/health`,
      timeout: 120_000,
      reuseExistingServer: true,
      env: {
        // The one delta from a normal `pnpm dev` boot: mounts
        // TestSupportModule's `/test/*` routes. See the module's doc
        // comment for why this is safe (absent entirely otherwise).
        ENABLE_TEST_SUPPORT: "1",
      },
      stdout: "pipe",
      stderr: "pipe",
    },
    {
      command: "pnpm --filter @rezerval/web dev",
      cwd: "../..",
      url: `http://localhost:${WEB_PORT}`,
      timeout: 120_000,
      reuseExistingServer: true,
      stdout: "pipe",
      stderr: "pipe",
    },
  ],
});

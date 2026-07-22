/**
 * Decides whether the test-only `/api/v1/test/*` surface (`TestSupportModule`)
 * should be mounted into `AppModule`. Kept as a pure function (rather than
 * inlined env reads in `app.module.ts`) so it can be unit-tested directly
 * without booting Nest, and so `app.module.ts` reads as a one-liner.
 *
 * Enabled when either:
 *  - `NODE_ENV=test` (all Jest runs, unit and e2e), or
 *  - `ENABLE_TEST_SUPPORT=1` (explicit opt-in, e.g. for a Playwright run
 *    against a `nest start`-booted server where `NODE_ENV` is not `test`).
 *
 * Never true by accident in a real deployment: neither condition is set by
 * default, and `ENABLE_TEST_SUPPORT` is documented in `.env.example` as
 * "leave unset outside test environments".
 */
export function isTestSupportEnabled(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): boolean {
  return env.NODE_ENV === 'test' || env.ENABLE_TEST_SUPPORT === '1';
}

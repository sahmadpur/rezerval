import { Global, Module } from '@nestjs/common';
import { z } from 'zod';

/**
 * Env vars arrive as strings (or are simply absent). An unset var and an
 * empty/whitespace-only string should behave identically ("not provided"),
 * but `z.coerce.number()` turns `''` into `0` before `.optional()`/`.default()`
 * ever see it -- `Number('') === 0`, not `NaN`/`undefined`. This preprocesses
 * blank strings to `undefined` first so optional/default numeric fields
 * actually treat `FOO=` the same as `FOO` being unset.
 */
const optionalNumber = () =>
  z.preprocess(
    (value) =>
      typeof value === 'string' && value.trim() === '' ? undefined : value,
    z.coerce.number().int().positive().optional(),
  );

/** Same blank-string-to-undefined treatment as {@link optionalNumber}, but
 * allows zero (for env vars like `VAT_PERCENT` whose default is 0). */
const optionalNonNegativeNumber = () =>
  z.preprocess(
    (value) =>
      typeof value === 'string' && value.trim() === '' ? undefined : value,
    z.coerce.number().int().nonnegative().optional(),
  );

/** Same blank-string-to-undefined treatment as {@link optionalNumber}, for a
 * string field that -- when present at all -- must match `pattern`. */
const optionalPatternString = (pattern: RegExp, message: string) =>
  z.preprocess(
    (value) =>
      typeof value === 'string' && value.trim() === '' ? undefined : value,
    z.string().regex(pattern, message).optional(),
  );

/**
 * Zod-validated environment schema for the API process. Validated once at
 * boot (see `bootstrap()` in `main.ts` and `ConfigModule` below) so that a
 * missing/invalid variable fails fast instead of surfacing as a confusing
 * runtime error deep inside a request.
 *
 * SMTP_* are optional: an empty/missing `SMTP_HOST` selects the log-only
 * mail transport (see `notifications/mailer.service.ts`), which is what
 * tests and local dev use by default.
 */
export const envSchema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),
  API_PORT: optionalNumber().default(3001),
  WEB_ORIGIN: z.string().min(1, 'WEB_ORIGIN is required'),
  API_ORIGIN: z.string().min(1, 'API_ORIGIN is required'),

  // SMTP (Nodemailer). Empty SMTP_HOST -> log-only transport.
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: optionalNumber(),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().optional().default(''),

  // Google OAuth (Task 1.7). Empty -> `GET /auth/google` still builds a
  // (non-functional) consent URL; only real credentials let the token
  // exchange against Google succeed.
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
  // VAT rate applied to invoices, as a whole-number percent (e.g. 18 for
  // 18%). Defaults to 0 -- RezervAl does not charge VAT unless configured.
  VAT_PERCENT: optionalNonNegativeNumber().default(0),

  // Base directory (relative to the API process's cwd, or absolute) that
  // generated files (currently: invoice PDFs, under `<STORAGE_DIR>/invoices/`)
  // are written under. Defaults to `./storage` so a bare checkout works with
  // no configuration.
  STORAGE_DIR: z.string().optional().default('./storage'),
  // AzBank payment gateway credential (Task 4.3). Empty/unset ->
  // `PlaceholderAzBankProvider` throws `PaymentProviderNotConfiguredError`
  // on every call, and `POST /billing/invoices/:id/pay` answers `503
  // PAYMENT_NOT_AVAILABLE`. There is no real AzBank integration yet -- see
  // the header comment on `placeholder-azbank.provider.ts` for what this
  // key will need to become once one exists.
  AZBANK_API_KEY: z.string().optional().default(''),

  // AES-256-GCM key (32-byte hex = 64 hex chars) used to encrypt
  // `User.finEncrypted` at rest (Global Constraints). Optional at boot --
  // most businesses never set `requireCustomerFin`, so most deployments
  // never touch this -- but `core/crypto.util.ts` throws the moment an
  // actual encrypt/decrypt is attempted without it, so a misconfigured prod
  // deployment fails on first real use rather than silently, and dev/test
  // just needs the fixed key documented in `.env.example`.
  FIN_ENCRYPTION_KEY: optionalPatternString(
    /^[0-9a-fA-F]{64}$/,
    'FIN_ENCRYPTION_KEY must be a 32-byte hex string (64 hex chars)',
  ),
});

export type EnvConfig = z.infer<typeof envSchema>;

/**
 * Parse and validate `source` (defaults to `process.env`) against
 * `envSchema`. Throws a descriptive `Error` on the first invalid/missing
 * variable so misconfiguration is caught at boot, not at first use.
 */
export function loadConfig(
  source: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): EnvConfig {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}

/** DI token for the validated `EnvConfig`. */
export const APP_CONFIG = Symbol('APP_CONFIG');

/**
 * Global module exposing the validated environment config via `APP_CONFIG`.
 * Validation runs eagerly in the factory, so a misconfigured environment
 * throws during Nest's module initialization (fail fast at boot).
 */
@Global()
@Module({
  providers: [{ provide: APP_CONFIG, useFactory: () => loadConfig() }],
  exports: [APP_CONFIG],
})
export class ConfigModule {}

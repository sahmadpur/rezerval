/**
 * DI token + shape for an optional "record the last rendered mail" hook,
 * consumed by `MailerService` and implemented by `TestSupportModule` (see
 * `test-support/redis-test-mail-recorder.service.ts`).
 *
 * This file lives in `notifications/` (not `test-support/`) so
 * `mailer.service.ts` never has to import anything from the test-only
 * module -- it only knows about this token/interface. `TestSupportModule`
 * is the one that depends on `notifications/`, not the other way around;
 * when it isn't imported into `AppModule` (the default outside tests), no
 * provider for `TEST_MAIL_RECORDER` exists anywhere, `@Optional()`
 * resolves it to `undefined` in `MailerService`, and the recording branch
 * is a no-op -- production mail delivery is completely unaffected.
 */
export const TEST_MAIL_RECORDER = 'TEST_MAIL_RECORDER';

export type RecordedMail = {
  /** Notification template type, e.g. `"otp_code"`, `"booking_confirmed"`. */
  type: string;
  /** Locale the mail was rendered in. */
  locale: string;
  /** Rendered subject line. */
  subject: string;
  /** The exact params passed to `MailerService.send` (e.g. `{ code, purpose }` for OTP mail). */
  params: Record<string, unknown>;
  /** ISO timestamp of when the mail was rendered. */
  recordedAt: string;
};

export interface TestMailRecorder {
  record(to: string, mail: RecordedMail): Promise<void>;
}

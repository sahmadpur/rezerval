import { Global, Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { TEST_MAIL_RECORDER } from '../notifications/test-mail-recorder.token';
import { RedisTestMailRecorder } from './redis-test-mail-recorder.service';
import { TestSupportController } from './test-support.controller';

/**
 * Test-only module: OTP/mail inspection + billing time-travel for the
 * Playwright E2E suite. Conditionally imported into `AppModule` only when
 * `isTestSupportEnabled()` is true (see `app.module.ts` and
 * `is-test-support-enabled.util.ts`) -- in any other environment this
 * module (and therefore `TestSupportController`'s routes) is simply absent
 * from the Nest module graph, so `GET/POST /api/v1/test/*` 404s.
 *
 * `@Global()` so the `TEST_MAIL_RECORDER` provider is visible to
 * `MailerService` (declared in `NotificationsModule`, which does not and
 * should not import this test-only module) purely via `@Optional()`
 * injection -- see `notifications/test-mail-recorder.token.ts`.
 */
@Global()
@Module({
  imports: [BillingModule],
  controllers: [TestSupportController],
  providers: [
    { provide: TEST_MAIL_RECORDER, useClass: RedisTestMailRecorder },
  ],
  // `@Global()` alone only waives the *import* requirement for consumers
  // elsewhere in the graph -- the provider still has to be explicitly
  // exported to be visible outside this module at all (Nest DI scoping
  // applies to global modules the same as any other).
  exports: [TEST_MAIL_RECORDER],
})
export class TestSupportModule {}

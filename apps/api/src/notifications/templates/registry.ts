import type { Locale } from '@prisma/client';
import { accountLockedTemplate } from './account-locked';
import { accountReactivatedTemplate } from './account-reactivated';
import { invoiceIssuedTemplate } from './invoice-issued';
import { otpCodeTemplate } from './otp-code';
import { paymentWarningTemplate } from './payment-warning';
import { bookingConfirmedTemplate } from './booking-confirmed';
import { bookingRequestOwnerTemplate } from './booking-request-owner';
import { bookingReminderTemplate } from './booking-reminder';
import { bookingCancelledCustomerTemplate } from './booking-cancelled-customer';
import { bookingCancelledBusinessTemplate } from './booking-cancelled-business';
import type {
  LocalizedTemplate,
  RenderedTemplate,
  TemplateParams,
} from './types';

/**
 * Registry of all known notification template types. Add new template
 * types here (each requiring az/ru/en renderers) as later tasks introduce
 * them (booking confirmations, reminders, invoices, ...).
 *
 * `payment_warning_1` and `payment_warning_4` both point at the same
 * `paymentWarningTemplate` renderer (its `day` param drives the "1st
 * reminder"/"2nd reminder" copy) -- they're registered under two distinct
 * keys purely so `MailerService.send`'s `type` argument (which doubles as
 * the `Notification.type` dedupe key) can tell the day-1 and day-4 warning
 * apart, per `DunningService`'s dedupe contract.
 */

export const templates: Record<string, LocalizedTemplate<any>> = {
  otp_code: otpCodeTemplate,
  invoice_issued: invoiceIssuedTemplate,
  payment_warning_1: paymentWarningTemplate,
  payment_warning_4: paymentWarningTemplate,
  account_locked: accountLockedTemplate,
  account_reactivated: accountReactivatedTemplate,
  booking_confirmed: bookingConfirmedTemplate,
  booking_request_owner: bookingRequestOwnerTemplate,
  booking_reminder: bookingReminderTemplate,
  booking_cancelled_customer: bookingCancelledCustomerTemplate,
  booking_cancelled_business: bookingCancelledBusinessTemplate,
};

/**
 * Render a template's subject + HTML for a given locale. Throws if
 * `templateName` is not registered.
 */
export function render(
  templateName: string,
  locale: Locale,
  params: TemplateParams,
): RenderedTemplate {
  const template = templates[templateName];
  if (!template) {
    throw new Error(`Unknown notification template type: "${templateName}"`);
  }

  const renderer = template[locale];
  return {
    subject: renderer.subject(params),
    html: renderer.html(params),
  };
}

import type { Locale } from '@prisma/client';
import { invoiceIssuedTemplate } from './invoice-issued';
import { otpCodeTemplate } from './otp-code';
import type {
  LocalizedTemplate,
  RenderedTemplate,
  TemplateParams,
} from './types';

/**
 * Registry of all known notification template types. Add new template
 * types here (each requiring az/ru/en renderers) as later tasks introduce
 * them (booking confirmations, reminders, invoices, ...).
 */

const templates: Record<string, LocalizedTemplate<any>> = {
  otp_code: otpCodeTemplate,
  invoice_issued: invoiceIssuedTemplate,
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

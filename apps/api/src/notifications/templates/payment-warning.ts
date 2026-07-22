import { Locale } from '@prisma/client';
import { BRAND_NAME } from '@rezerval/shared';
import { baseLayout } from './base-layout';
import type { LocalizedTemplate } from './types';

export type PaymentWarningParams = {
  invoiceNumber: string;
  /** Already formatted, e.g. `"30.00 AZN"`. */
  amount: string;
  /** `dd.MM.yyyy`, Asia/Baku -- the invoice's original due date. */
  dueDate: string;
  /** Days left before the account is locked (day 7), floored at 0. */
  daysRemaining: number;
  /** Which dunning milestone triggered this email -- 1st or 2nd reminder. */
  day: 1 | 4;
};

/**
 * A single template shared by both `payment_warning_1` and
 * `payment_warning_4` registry entries (see `registry.ts`) -- the copy is
 * identical modulo the `day` param's "1st reminder"/"2nd reminder" framing;
 * the registry keys themselves (not this file) are what give the two
 * emails distinct `Notification.type` dedupe strings.
 */
export const paymentWarningTemplate: LocalizedTemplate<PaymentWarningParams> = {
  [Locale.az]: {
    subject: ({ invoiceNumber }) => `Ödəniş xatırlatması: ${invoiceNumber}`,
    html: ({ invoiceNumber, amount, dueDate, daysRemaining, day }) =>
      baseLayout(
        `<p>Salam,</p><p>${BRAND_NAME} hesabınızın <b>${invoiceNumber}</b> nömrəli hesab-fakturası hələ ödənilməyib (${day === 1 ? 'birinci' : 'ikinci'} xatırlatma).</p><ul><li>Məbləğ: <b>${amount}</b></li><li>Son ödəniş tarixi: ${dueDate}</li></ul><p>Ödəniş ${daysRemaining} gün ərzində edilmədikdə hesabınız məhdudlaşdırılacaq (yalnız oxumaq üçün rejim). Gecikmənin qarşısını almaq üçün indi ödəyin.</p>`,
      ),
  },
  [Locale.ru]: {
    subject: ({ invoiceNumber }) => `Напоминание об оплате: ${invoiceNumber}`,
    html: ({ invoiceNumber, amount, dueDate, daysRemaining, day }) =>
      baseLayout(
        `<p>Здравствуйте,</p><p>Счёт <b>${invoiceNumber}</b> для вашего аккаунта ${BRAND_NAME} всё ещё не оплачен (${day === 1 ? 'первое' : 'второе'} напоминание).</p><ul><li>Сумма: <b>${amount}</b></li><li>Срок оплаты: ${dueDate}</li></ul><p>Если оплата не поступит в течение ${daysRemaining} дн., доступ к аккаунту будет ограничен (режим только для чтения). Оплатите сейчас, чтобы избежать блокировки.</p>`,
      ),
  },
  [Locale.en]: {
    subject: ({ invoiceNumber }) => `Payment reminder: ${invoiceNumber}`,
    html: ({ invoiceNumber, amount, dueDate, daysRemaining, day }) =>
      baseLayout(
        `<p>Hello,</p><p>Invoice <b>${invoiceNumber}</b> for your ${BRAND_NAME} account is still unpaid (${day === 1 ? '1st' : '2nd'} reminder).</p><ul><li>Amount: <b>${amount}</b></li><li>Due date: ${dueDate}</li></ul><p>If payment isn't received within ${daysRemaining} day(s), your account will be restricted to read-only access. Please pay now to avoid a lockout.</p>`,
      ),
  },
};

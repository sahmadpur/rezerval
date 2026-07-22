import { Locale } from '@prisma/client';
import { BRAND_NAME } from '@rezerval/shared';
import { baseLayout } from './base-layout';
import type { LocalizedTemplate } from './types';

export type InvoiceIssuedParams = {
  invoiceNumber: string;
  /** `dd.MM.yyyy`, Asia/Baku. */
  periodStart: string;
  /** `dd.MM.yyyy`, Asia/Baku. */
  periodEnd: string;
  /** Raw `Plan` enum value, e.g. "STANDARD" | "PREMIUM". */
  plan: string;
  /** Already formatted, e.g. `"30.00 AZN"`. */
  amount: string;
  /** Raw `InvoiceStatus` enum value, e.g. "UNPAID" | "FREE_PERIOD". */
  status: string;
};

const statusLabel: Record<Locale, Record<string, string>> = {
  [Locale.az]: {
    PAID: 'ödənilib',
    FREE_PERIOD: 'pulsuz dövr',
    UNPAID: 'ödənilməyib',
    OVERDUE: 'gecikmiş',
    VOID: 'ləğv edilib',
  },
  [Locale.ru]: {
    PAID: 'оплачено',
    FREE_PERIOD: 'бесплатный период',
    UNPAID: 'не оплачено',
    OVERDUE: 'просрочено',
    VOID: 'аннулировано',
  },
  [Locale.en]: {
    PAID: 'paid',
    FREE_PERIOD: 'free period',
    UNPAID: 'unpaid',
    OVERDUE: 'overdue',
    VOID: 'void',
  },
};

function label(locale: Locale, status: string): string {
  return statusLabel[locale][status] ?? status;
}

export const invoiceIssuedTemplate: LocalizedTemplate<InvoiceIssuedParams> = {
  [Locale.az]: {
    subject: ({ invoiceNumber }) => `Yeni hesab-faktura: ${invoiceNumber}`,
    html: ({ invoiceNumber, periodStart, periodEnd, plan, amount, status }) =>
      baseLayout(
        `<p>Salam,</p><p>${BRAND_NAME} hesabınız üçün yeni hesab-faktura yaradıldı:</p><ul><li>Hesab-faktura N: <b>${invoiceNumber}</b></li><li>Dövr: ${periodStart} – ${periodEnd}</li><li>Tarif: ${plan}</li><li>Məbləğ: <b>${amount}</b></li><li>Status: ${label(Locale.az, status)}</li></ul><p>Hesab-fakturanı hesabınızdan (Ödənişlər bölməsi) PDF formatında yükləyə bilərsiniz.</p>`,
      ),
  },
  [Locale.ru]: {
    subject: ({ invoiceNumber }) => `Новый счёт-фактура: ${invoiceNumber}`,
    html: ({ invoiceNumber, periodStart, periodEnd, plan, amount, status }) =>
      baseLayout(
        `<p>Здравствуйте,</p><p>Для вашего аккаунта ${BRAND_NAME} создан новый счёт-фактура:</p><ul><li>Счёт №: <b>${invoiceNumber}</b></li><li>Период: ${periodStart} – ${periodEnd}</li><li>Тариф: ${plan}</li><li>Сумма: <b>${amount}</b></li><li>Статус: ${label(Locale.ru, status)}</li></ul><p>Счёт в формате PDF можно скачать в личном кабинете, в разделе «Оплаты».</p>`,
      ),
  },
  [Locale.en]: {
    subject: ({ invoiceNumber }) => `New invoice: ${invoiceNumber}`,
    html: ({ invoiceNumber, periodStart, periodEnd, plan, amount, status }) =>
      baseLayout(
        `<p>Hello,</p><p>A new invoice has been issued for your ${BRAND_NAME} account:</p><ul><li>Invoice No.: <b>${invoiceNumber}</b></li><li>Period: ${periodStart} – ${periodEnd}</li><li>Plan: ${plan}</li><li>Amount: <b>${amount}</b></li><li>Status: ${label(Locale.en, status)}</li></ul><p>You can download the PDF invoice from your account's Billing section.</p>`,
      ),
  },
};

import { InvoiceStatus, Locale, Plan } from '@prisma/client';
import { BRAND_DOMAIN, BRAND_NAME } from '@rezerval/shared';
import { bakuDateOf } from '../billing-math';

/**
 * Present only on a `FREE_PERIOD` invoice: which trial month (1..3) this
 * invoice's period falls in, and the date the first paid period begins
 * (the subscription's `trialEndsAt`, anchored to its billing day).
 */
export interface InvoiceTrialNote {
  monthNumber: number;
  firstPaymentDate: Date;
}

/**
 * Everything `buildInvoiceHtml` needs to render one invoice, already
 * resolved from the DB (no Prisma types leak in here beyond the enums --
 * this stays a pure function of plain data so it's testable without a
 * database or Playwright).
 */
export interface InvoiceHtmlData {
  invoiceNumber: string;
  businessLegalName: string;
  businessVoen: string;
  periodStart: Date;
  periodEnd: Date;
  plan: Plan;
  /** Already formatted 2dp, e.g. `"30.00"` (no currency suffix). */
  amountAzn: string;
  vatPercent: number;
  /** Already formatted 2dp, e.g. `"5.40"` (no currency suffix). */
  vatAmountAzn: string;
  status: InvoiceStatus;
  issuedAt: Date;
  dueAt?: Date | null;
  trial?: InvoiceTrialNote | null;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Escapes the five HTML-significant characters. This module's output is fed
 * to a headless Chromium page (`page.setContent`) that's shared
 * process-wide across *every* tenant's invoice render (see
 * `InvoicePdfService`) -- any free-text, tenant-controlled field
 * (business legal name, VÖEN, ...) MUST go through this before
 * interpolation, or one business's own invoice content becomes an HTML/JS
 * injection into the shared renderer. System-generated values (invoice
 * number, dates, Decimal amounts, enum-driven locale labels) never need
 * this -- they don't originate from tenant-supplied free text.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** `dd.MM.yyyy` in Asia/Baku -- the platform-wide date display format. */
export function formatDdMmYyyyBaku(date: Date): string {
  const { y, m, d } = bakuDateOf(date);
  return `${pad2(d)}.${pad2(m)}.${y}`;
}

const LABELS: Record<Locale, Record<string, string>> = {
  [Locale.az]: {
    title: 'Hesab-faktura',
    invoiceNumber: 'Hesab-faktura N',
    issuedAt: 'Tarix',
    business: 'Müştəri',
    voen: 'VÖEN',
    period: 'Dövr',
    plan: 'Tarif',
    amount: 'Məbləğ',
    vat: 'ƏDV',
    status: 'Status',
    dueAt: 'Son ödəniş tarixi',
  },
  [Locale.ru]: {
    title: 'Счёт-фактура',
    invoiceNumber: 'Счёт №',
    issuedAt: 'Дата',
    business: 'Клиент',
    voen: 'ИНН (VÖEN)',
    period: 'Период',
    plan: 'Тариф',
    amount: 'Сумма',
    vat: 'НДС',
    status: 'Статус',
    dueAt: 'Срок оплаты',
  },
  [Locale.en]: {
    title: 'Invoice',
    invoiceNumber: 'Invoice No.',
    issuedAt: 'Date',
    business: 'Customer',
    voen: 'Tax ID (VÖEN)',
    period: 'Period',
    plan: 'Plan',
    amount: 'Amount',
    vat: 'VAT',
    status: 'Status',
    dueAt: 'Due date',
  },
};

const STATUS_LABELS: Record<Locale, Record<InvoiceStatus, string>> = {
  [Locale.az]: {
    PAID: 'Ödənilib',
    FREE_PERIOD: 'Pulsuz dövr',
    UNPAID: 'Ödənilməyib',
    OVERDUE: 'Gecikmiş',
    VOID: 'Ləğv edilib',
  },
  [Locale.ru]: {
    PAID: 'Оплачено',
    FREE_PERIOD: 'Бесплатный период',
    UNPAID: 'Не оплачено',
    OVERDUE: 'Просрочено',
    VOID: 'Аннулировано',
  },
  [Locale.en]: {
    PAID: 'Paid',
    FREE_PERIOD: 'Free period',
    UNPAID: 'Unpaid',
    OVERDUE: 'Overdue',
    VOID: 'Void',
  },
};

/**
 * Localized trial-note copy. `az` is the source string dictated by the
 * task brief verbatim; `ru`/`en` are faithful equivalents. Keep the same
 * "{n}-th month / 3, paid period starts {date}" shape across all three.
 */
function trialNoteText(
  locale: Locale,
  monthNumber: number,
  firstPaymentDateText: string,
): string {
  switch (locale) {
    case Locale.az:
      return `Pulsuz sınaq müddəti — ${monthNumber}-ci ay / 3. Ödənişli dövr ${firstPaymentDateText} tarixindən başlayır.`;
    case Locale.ru:
      return `Бесплатный пробный период — ${monthNumber}-й месяц из 3. Платный период начинается с ${firstPaymentDateText}.`;
    case Locale.en:
      return `Free trial period — month ${monthNumber} of 3. The paid period starts on ${firstPaymentDateText}.`;
  }
}

/**
 * Pure HTML-generation function: no I/O, no Playwright. `InvoicePdfService`
 * feeds this HTML string to a headless Chromium page to produce the PDF;
 * kept separate so template content (localization, VAT line, trial note)
 * is unit-testable without launching a browser.
 */
export function buildInvoiceHtml(
  data: InvoiceHtmlData,
  locale: Locale,
): string {
  const l = LABELS[locale];
  const statusText = STATUS_LABELS[locale][data.status];
  const periodText = `${formatDdMmYyyyBaku(data.periodStart)} – ${formatDdMmYyyyBaku(data.periodEnd)}`;

  const trialHtml = data.trial
    ? `<p class="trial-note">${trialNoteText(locale, data.trial.monthNumber, formatDdMmYyyyBaku(data.trial.firstPaymentDate))}</p>`
    : '';

  const dueRow = data.dueAt
    ? `<tr><td>${l.dueAt}</td><td>${formatDdMmYyyyBaku(data.dueAt)}</td></tr>`
    : '';

  return `<!doctype html>
<html lang="${locale}">
  <head>
    <meta charset="utf-8" />
    <title>${l.title} ${data.invoiceNumber}</title>
    <style>
      body { font-family: Arial, Helvetica, sans-serif; color: #18181b; padding: 32px; }
      h1 { font-size: 20px; margin: 0 0 4px; }
      .brand { color: #71717a; font-size: 12px; margin-bottom: 24px; }
      table { width: 100%; border-collapse: collapse; margin-top: 16px; }
      td { padding: 6px 0; font-size: 13px; border-bottom: 1px solid #e4e4e7; }
      td:first-child { color: #52525b; width: 40%; }
      .trial-note { margin-top: 24px; padding: 12px; background: #f4f4f5; border-radius: 6px; font-size: 13px; }
    </style>
  </head>
  <body>
    <h1>${BRAND_NAME} — ${l.title} ${data.invoiceNumber}</h1>
    <div class="brand">${BRAND_NAME} · ${BRAND_DOMAIN}</div>
    <table>
      <tr><td>${l.invoiceNumber}</td><td>${data.invoiceNumber}</td></tr>
      <tr><td>${l.issuedAt}</td><td>${formatDdMmYyyyBaku(data.issuedAt)}</td></tr>
      <tr><td>${l.business}</td><td>${escapeHtml(data.businessLegalName)}</td></tr>
      <tr><td>${l.voen}</td><td>${escapeHtml(data.businessVoen)}</td></tr>
      <tr><td>${l.period}</td><td>${periodText}</td></tr>
      <tr><td>${l.plan}</td><td>${data.plan}</td></tr>
      <tr><td>${l.amount}</td><td>${data.amountAzn} AZN</td></tr>
      <tr><td>${l.vat} (${data.vatPercent}%)</td><td>${data.vatAmountAzn} AZN</td></tr>
      <tr><td>${l.status}</td><td>${statusText}</td></tr>
      ${dueRow}
    </table>
    ${trialHtml}
  </body>
</html>`;
}

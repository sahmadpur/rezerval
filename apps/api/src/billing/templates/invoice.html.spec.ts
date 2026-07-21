import { Locale } from '@prisma/client';
import { BRAND_DOMAIN, BRAND_NAME } from '@rezerval/shared';
import { billingDateForMonth } from '../billing-math';
import {
  buildInvoiceHtml,
  escapeHtml,
  formatDdMmYyyyBaku,
  type InvoiceHtmlData,
} from './invoice.html';

describe('formatDdMmYyyyBaku', () => {
  it('formats an Asia/Baku calendar date as dd.MM.yyyy', () => {
    const date = billingDateForMonth(17, 2026, 6); // July 17, 2026
    expect(formatDdMmYyyyBaku(date)).toBe('17.07.2026');
  });

  it('zero-pads single-digit day and month', () => {
    const date = billingDateForMonth(3, 2026, 0); // January 3, 2026
    expect(formatDdMmYyyyBaku(date)).toBe('03.01.2026');
  });
});

describe('buildInvoiceHtml', () => {
  const baseData: InvoiceHtmlData = {
    invoiceNumber: 'INV-2026-000042',
    businessLegalName: 'Demo Barbershop MMC',
    businessVoen: '1234567890',
    periodStart: billingDateForMonth(17, 2026, 6), // July 17, 2026
    periodEnd: billingDateForMonth(17, 2026, 7), // August 17, 2026
    plan: 'STANDARD',
    amountAzn: '30.00',
    vatPercent: 18,
    vatAmountAzn: '5.40',
    status: 'UNPAID',
    issuedAt: billingDateForMonth(17, 2026, 6),
    dueAt: billingDateForMonth(24, 2026, 6),
    trial: null,
  };

  it('includes the platform brand name and domain (never hardcoded)', () => {
    const html = buildInvoiceHtml(baseData, Locale.az);
    expect(html).toContain(BRAND_NAME);
    expect(html).toContain(BRAND_DOMAIN);
  });

  it('includes the business legal name and VÖEN', () => {
    const html = buildInvoiceHtml(baseData, Locale.az);
    expect(html).toContain('Demo Barbershop MMC');
    expect(html).toContain('1234567890');
  });

  it('formats the period as dd.MM.yyyy-dd.MM.yyyy', () => {
    const html = buildInvoiceHtml(baseData, Locale.az);
    expect(html).toContain('17.07.2026');
    expect(html).toContain('17.08.2026');
  });

  it('formats the amount as "XX.XX AZN"', () => {
    const html = buildInvoiceHtml(baseData, Locale.az);
    expect(html).toContain('30.00 AZN');
  });

  it('shows the VAT percent and computed VAT amount', () => {
    const html = buildInvoiceHtml(baseData, Locale.az);
    expect(html).toContain('18%');
    expect(html).toContain('5.40 AZN');
  });

  it('shows the due date when present', () => {
    const html = buildInvoiceHtml(baseData, Locale.az);
    expect(html).toContain('24.07.2026');
  });

  it('omits a due-date row when dueAt is absent', () => {
    const html = buildInvoiceHtml({ ...baseData, dueAt: null }, Locale.az);
    expect(html).not.toContain('Son ödəniş tarixi');
  });

  it('shows the localized status label per locale', () => {
    expect(
      buildInvoiceHtml({ ...baseData, status: 'PAID' }, Locale.az),
    ).toContain('Ödənilib');
    expect(
      buildInvoiceHtml({ ...baseData, status: 'PAID' }, Locale.ru),
    ).toContain('Оплачено');
    expect(
      buildInvoiceHtml({ ...baseData, status: 'PAID' }, Locale.en),
    ).toContain('Paid');
  });

  describe('HTML injection from tenant-controlled free text', () => {
    it('escapeHtml escapes all five HTML-significant characters', () => {
      expect(escapeHtml(`<script>alert('x')</script> & "quoted"`)).toBe(
        '&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt; &amp; &quot;quoted&quot;',
      );
    });

    it('escapes a <script> tag injected via businessLegalName', () => {
      const malicious = '<script>alert(1)</script>';
      const html = buildInvoiceHtml(
        { ...baseData, businessLegalName: malicious },
        Locale.az,
      );
      expect(html).not.toContain('<script');
      expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    });

    it('escapes a <script> tag injected via businessVoen (defense in depth)', () => {
      const malicious = '<script>alert(1)</script>';
      const html = buildInvoiceHtml(
        { ...baseData, businessVoen: malicious },
        Locale.az,
      );
      expect(html).not.toContain('<script');
      expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    });

    it('escapes an inline event-handler injection attempt (no raw tag/quote breakout)', () => {
      const malicious = `"><img src=x onerror=alert(1)>`;
      const html = buildInvoiceHtml(
        { ...baseData, businessLegalName: malicious },
        Locale.az,
      );
      // The dangerous parts are the unescaped `"`, `<`, `>` that would let
      // this break out of the `<td>...</td>` text node and become a real
      // `<img>` tag -- once those are escaped, "onerror=alert(1)" surviving
      // as inert text content is harmless (it's never parsed as markup).
      expect(html).not.toContain('<img');
      expect(html).not.toContain('"><img');
      expect(html).toContain('&quot;&gt;&lt;img src=x onerror=alert(1)&gt;');
    });
  });

  describe('FREE_PERIOD trial note', () => {
    const trialData: InvoiceHtmlData = {
      ...baseData,
      status: 'FREE_PERIOD',
      amountAzn: '0.00',
      vatAmountAzn: '0.00',
      dueAt: null,
      trial: {
        monthNumber: 2,
        firstPaymentDate: billingDateForMonth(17, 2026, 9), // October 17, 2026
      },
    };

    it('renders the exact az source trial note string', () => {
      const html = buildInvoiceHtml(trialData, Locale.az);
      expect(html).toContain(
        'Pulsuz sınaq müddəti — 2-ci ay / 3. Ödənişli dövr 17.10.2026 tarixindən başlayır.',
      );
    });

    it('renders a ru equivalent with the same month number and date', () => {
      const html = buildInvoiceHtml(trialData, Locale.ru);
      expect(html).toContain('2-й месяц из 3');
      expect(html).toContain('17.10.2026');
      expect(html.toLowerCase()).toContain('бесплатный пробный период');
    });

    it('renders an en equivalent with the same month number and date', () => {
      const html = buildInvoiceHtml(trialData, Locale.en);
      expect(html).toContain('month 2 of 3');
      expect(html).toContain('17.10.2026');
      expect(html.toLowerCase()).toContain('free trial period');
    });

    it('omits the trial note paragraph entirely when trial is null', () => {
      const html = buildInvoiceHtml(baseData, Locale.az);
      expect(html).not.toContain('<p class="trial-note">');
    });
  });
});

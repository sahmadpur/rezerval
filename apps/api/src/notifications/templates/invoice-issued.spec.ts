import { Locale } from '@prisma/client';
import { BRAND_NAME } from '@rezerval/shared';
import { render } from './registry';
import type { InvoiceIssuedParams } from './invoice-issued';

describe('invoice_issued template', () => {
  const params: InvoiceIssuedParams = {
    invoiceNumber: 'INV-2026-000042',
    periodStart: '17.07.2026',
    periodEnd: '17.08.2026',
    plan: 'STANDARD',
    amount: '30.00 AZN',
    status: 'UNPAID',
  };

  it('is registered and renders for all three locales', () => {
    for (const locale of [Locale.az, Locale.ru, Locale.en]) {
      const rendered = render('invoice_issued', locale, params);
      expect(rendered.subject).toContain('INV-2026-000042');
      expect(rendered.html).toContain('INV-2026-000042');
      expect(rendered.html).toContain('17.07.2026');
      expect(rendered.html).toContain('17.08.2026');
      expect(rendered.html).toContain('30.00 AZN');
      expect(rendered.html).toContain(BRAND_NAME);
    }
  });

  it('uses az-specific copy', () => {
    const rendered = render('invoice_issued', Locale.az, params);
    expect(rendered.subject).toContain('Yeni hesab-faktura');
  });

  it('uses ru-specific copy', () => {
    const rendered = render('invoice_issued', Locale.ru, params);
    expect(rendered.subject).toContain('Новый счёт-фактура');
  });

  it('uses en-specific copy', () => {
    const rendered = render('invoice_issued', Locale.en, params);
    expect(rendered.subject).toContain('New invoice');
  });
});

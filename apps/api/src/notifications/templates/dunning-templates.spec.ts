import { Locale } from '@prisma/client';
import { BRAND_NAME } from '@rezerval/shared';
import { render } from './registry';
import type { PaymentWarningParams } from './payment-warning';
import type { AccountLockedParams } from './account-locked';
import type { AccountReactivatedParams } from './account-reactivated';

const LOCALES = [Locale.az, Locale.ru, Locale.en];

describe('payment_warning_1 / payment_warning_4 templates', () => {
  const baseParams: PaymentWarningParams = {
    invoiceNumber: 'INV-2026-000042',
    amount: '30.00 AZN',
    dueDate: '22.07.2026',
    daysRemaining: 6,
    day: 1,
  };

  it('renders payment_warning_1 for all three locales with the invoice details', () => {
    for (const locale of LOCALES) {
      const rendered = render('payment_warning_1', locale, baseParams);
      expect(rendered.subject).toContain('INV-2026-000042');
      expect(rendered.html).toContain('INV-2026-000042');
      expect(rendered.html).toContain('30.00 AZN');
      expect(rendered.html).toContain('22.07.2026');
      expect(rendered.html).toContain(BRAND_NAME);
    }
  });

  it('renders payment_warning_4 with 2nd-reminder framing, distinct from payment_warning_1', () => {
    const day4Params: PaymentWarningParams = {
      ...baseParams,
      daysRemaining: 3,
      day: 4,
    };
    for (const locale of LOCALES) {
      const warning1 = render('payment_warning_1', locale, baseParams);
      const warning4 = render('payment_warning_4', locale, day4Params);
      expect(warning4.html).not.toBe(warning1.html);
      expect(warning4.html).toContain('INV-2026-000042');
    }
  });

  it('uses az-specific copy', () => {
    const rendered = render('payment_warning_1', Locale.az, baseParams);
    expect(rendered.subject).toContain('Ödəniş xatırlatması');
  });

  it('uses ru-specific copy', () => {
    const rendered = render('payment_warning_1', Locale.ru, baseParams);
    expect(rendered.subject).toContain('Напоминание');
  });

  it('uses en-specific copy', () => {
    const rendered = render('payment_warning_1', Locale.en, baseParams);
    expect(rendered.subject).toContain('Payment reminder');
  });
});

describe('account_locked template', () => {
  const params: AccountLockedParams = {
    invoiceNumber: 'INV-2026-000042',
    amount: '30.00 AZN',
    dueDate: '22.07.2026',
  };

  it('renders for all three locales, including the due date', () => {
    for (const locale of LOCALES) {
      const rendered = render('account_locked', locale, params);
      expect(rendered.html).toContain('INV-2026-000042');
      expect(rendered.html).toContain('30.00 AZN');
      expect(rendered.html).toContain('22.07.2026');
      expect(rendered.html).toContain(BRAND_NAME);
    }
  });

  it('uses az-specific copy', () => {
    const rendered = render('account_locked', Locale.az, params);
    expect(rendered.subject).toContain('məhdudlaşdırıldı');
  });

  it('uses ru-specific copy', () => {
    const rendered = render('account_locked', Locale.ru, params);
    expect(rendered.subject).toContain('ограничен');
  });

  it('uses en-specific copy', () => {
    const rendered = render('account_locked', Locale.en, params);
    expect(rendered.subject).toContain('restricted');
  });
});

describe('account_reactivated template', () => {
  const params: AccountReactivatedParams = {
    invoiceNumber: 'INV-2026-000042',
    amount: '30.00 AZN',
  };

  it('renders for all three locales', () => {
    for (const locale of LOCALES) {
      const rendered = render('account_reactivated', locale, params);
      expect(rendered.html).toContain('INV-2026-000042');
      expect(rendered.html).toContain('30.00 AZN');
      expect(rendered.html).toContain(BRAND_NAME);
    }
  });

  it('uses az-specific copy', () => {
    const rendered = render('account_reactivated', Locale.az, params);
    expect(rendered.subject).toContain('aktivləşdirildi');
  });

  it('uses ru-specific copy', () => {
    const rendered = render('account_reactivated', Locale.ru, params);
    expect(rendered.subject).toContain('активен');
  });

  it('uses en-specific copy', () => {
    const rendered = render('account_reactivated', Locale.en, params);
    expect(rendered.subject).toContain('active again');
  });
});

import { Locale } from '@prisma/client';
import { BRAND_NAME } from '@rezerval/shared';
import { baseLayout } from './base-layout';
import type { LocalizedTemplate } from './types';

export type AccountReactivatedParams = {
  invoiceNumber: string;
  /** Already formatted, e.g. `"30.00 AZN"`. */
  amount: string;
};

export const accountReactivatedTemplate: LocalizedTemplate<AccountReactivatedParams> =
  {
    [Locale.az]: {
      subject: () => `${BRAND_NAME} hesabınız yenidən aktivləşdirildi`,
      html: ({ invoiceNumber, amount }) =>
        baseLayout(
          `<p>Salam,</p><p><b>${invoiceNumber}</b> nömrəli hesab-faktura (${amount}) üzrə ödənişiniz təsdiqləndi. ${BRAND_NAME} hesabınız dərhal yenidən aktivləşdirildi -- rezervasiyaların qəbulu bərpa olundu.</p><p>Dəstəyiniz üçün təşəkkür edirik!</p>`,
        ),
    },
    [Locale.ru]: {
      subject: () => `Ваш аккаунт ${BRAND_NAME} снова активен`,
      html: ({ invoiceNumber, amount }) =>
        baseLayout(
          `<p>Здравствуйте,</p><p>Оплата счёта <b>${invoiceNumber}</b> (${amount}) подтверждена. Ваш аккаунт ${BRAND_NAME} немедленно реактивирован -- приём новых бронирований возобновлён.</p><p>Спасибо, что вы с нами!</p>`,
        ),
    },
    [Locale.en]: {
      subject: () => `Your ${BRAND_NAME} account is active again`,
      html: ({ invoiceNumber, amount }) =>
        baseLayout(
          `<p>Hello,</p><p>Payment for invoice <b>${invoiceNumber}</b> (${amount}) has been confirmed. Your ${BRAND_NAME} account has been reactivated immediately -- new bookings are accepted again.</p><p>Thank you for your business!</p>`,
        ),
    },
  };

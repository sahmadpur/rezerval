import { Locale } from '@prisma/client';
import { BRAND_NAME } from '@rezerval/shared';
import { baseLayout } from './base-layout';
import type { LocalizedTemplate } from './types';

export type AccountLockedParams = {
  invoiceNumber: string;
  /** Already formatted, e.g. `"30.00 AZN"`. */
  amount: string;
  /** `dd.MM.yyyy`, Asia/Baku -- the invoice's original due date. */
  dueDate: string;
};

export const accountLockedTemplate: LocalizedTemplate<AccountLockedParams> = {
  [Locale.az]: {
    subject: () => `${BRAND_NAME} hesabınız məhdudlaşdırıldı`,
    html: ({ invoiceNumber, amount, dueDate }) =>
      baseLayout(
        `<p>Salam,</p><p><b>${invoiceNumber}</b> nömrəli hesab-faktura (${amount}, son ödəniş tarixi ${dueDate}) 7 gündən artıqdır ödənilmədiyi üçün ${BRAND_NAME} hesabınız <b>yalnız oxumaq üçün</b> rejimə keçirildi -- yeni rezervasiyalar qəbul edilmir, mövcud məlumatlar isə əlçatandır.</p><p>Hesabınızı yenidən aktivləşdirmək üçün gecikmiş ödənişi indi edin -- ödəniş təsdiqləndikdən dərhal sonra hesabınız avtomatik bərpa olunacaq.</p>`,
      ),
  },
  [Locale.ru]: {
    subject: () => `Ваш аккаунт ${BRAND_NAME} ограничен`,
    html: ({ invoiceNumber, amount, dueDate }) =>
      baseLayout(
        `<p>Здравствуйте,</p><p>Счёт <b>${invoiceNumber}</b> (${amount}, срок оплаты ${dueDate}) не оплачен более 7 дней, поэтому ваш аккаунт ${BRAND_NAME} переведён в режим <b>только для чтения</b> -- новые бронирования не принимаются, существующие данные остаются доступны.</p><p>Чтобы восстановить полный доступ, оплатите просроченный счёт сейчас -- аккаунт будет автоматически реактивирован сразу после подтверждения оплаты.</p>`,
      ),
  },
  [Locale.en]: {
    subject: () => `Your ${BRAND_NAME} account has been restricted`,
    html: ({ invoiceNumber, amount, dueDate }) =>
      baseLayout(
        `<p>Hello,</p><p>Invoice <b>${invoiceNumber}</b> (${amount}, due ${dueDate}) has been unpaid for more than 7 days, so your ${BRAND_NAME} account has been switched to <b>read-only</b> mode -- no new bookings are accepted, and existing data remains accessible.</p><p>To restore full access, pay the overdue invoice now -- your account will be reactivated automatically as soon as the payment is confirmed.</p>`,
      ),
  },
};

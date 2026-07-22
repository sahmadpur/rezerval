import { Locale } from '@prisma/client';
import { BRAND_NAME } from '@rezerval/shared';
import { baseLayout } from './base-layout';
import type { LocalizedTemplate } from './types';
import type { BookingEmailParams } from '../booking-email-params.util';

/** Owner-facing templates additionally carry the customer's (or walk-in's)
 * display name -- there is no dedicated recipient page for the owner to
 * look this up on, unlike the customer-facing templates where "who booked"
 * is obviously the reader themselves. */
export type BookingOwnerEmailParams = BookingEmailParams & {
  customerName: string;
};

function staffLine(locale: Locale, staffName: string | undefined): string {
  if (!staffName) return '';
  const label = {
    [Locale.az]: 'İşçi',
    [Locale.ru]: 'Специалист',
    [Locale.en]: 'Staff',
  }[locale];
  return `<li>${label}: ${staffName}</li>`;
}

/** Sent to the business owner when a new booking needs manual confirmation
 * (`autoConfirmBookings: false` -> booking created `PENDING`). */
export const bookingRequestOwnerTemplate: LocalizedTemplate<BookingOwnerEmailParams> =
  {
    [Locale.az]: {
      subject: ({ customerName }) =>
        `Yeni rezervasiya sorğusu -- ${customerName}`,
      html: ({ customerName, serviceName, date, time, staffName }) =>
        baseLayout(
          `<p>Salam,</p><p>${BRAND_NAME} üzərindən yeni bir rezervasiya sorğusu daxil oldu:</p><ul><li>Müştəri: <b>${customerName}</b></li><li>Xidmət: <b>${serviceName}</b></li><li>Tarix: ${date}</li><li>Vaxt: ${time}</li>${staffLine(Locale.az, staffName)}</ul><p>Rezervasiyanı təsdiqləmək və ya rədd etmək üçün idarəetmə panelinə daxil olun.</p>`,
        ),
    },
    [Locale.ru]: {
      subject: ({ customerName }) =>
        `Новый запрос на бронирование -- ${customerName}`,
      html: ({ customerName, serviceName, date, time, staffName }) =>
        baseLayout(
          `<p>Здравствуйте,</p><p>Через ${BRAND_NAME} поступил новый запрос на бронирование:</p><ul><li>Клиент: <b>${customerName}</b></li><li>Услуга: <b>${serviceName}</b></li><li>Дата: ${date}</li><li>Время: ${time}</li>${staffLine(Locale.ru, staffName)}</ul><p>Подтвердите или отклоните запись в панели управления.</p>`,
        ),
    },
    [Locale.en]: {
      subject: ({ customerName }) => `New booking request -- ${customerName}`,
      html: ({ customerName, serviceName, date, time, staffName }) =>
        baseLayout(
          `<p>Hello,</p><p>A new booking request came in via ${BRAND_NAME}:</p><ul><li>Customer: <b>${customerName}</b></li><li>Service: <b>${serviceName}</b></li><li>Date: ${date}</li><li>Time: ${time}</li>${staffLine(Locale.en, staffName)}</ul><p>Confirm or decline it from your dashboard.</p>`,
        ),
    },
  };

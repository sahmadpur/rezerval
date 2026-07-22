import { Locale } from '@prisma/client';
import { BRAND_NAME } from '@rezerval/shared';
import { baseLayout } from './base-layout';
import type { LocalizedTemplate } from './types';
import type { BookingEmailParams } from '../booking-email-params.util';

/** Sent to the customer when the *business* cancels their booking. */
export const bookingCancelledCustomerTemplate: LocalizedTemplate<BookingEmailParams> =
  {
    [Locale.az]: {
      subject: ({ businessName }) =>
        `Rezervasiyanız ləğv edildi -- ${businessName}`,
      html: ({ businessName, serviceName, date, time }) =>
        baseLayout(
          `<p>Salam,</p><p><b>${businessName}</b> aşağıdakı rezervasiyanı ləğv etdi:</p><ul><li>Xidmət: <b>${serviceName}</b></li><li>Tarix: ${date}</li><li>Vaxt: ${time}</li></ul><p>Narahatçılıq üçün üzr istəyirik. ${BRAND_NAME} üzərindən yeni bir vaxt seçə bilərsiniz.</p>`,
        ),
    },
    [Locale.ru]: {
      subject: ({ businessName }) => `Ваша запись отменена -- ${businessName}`,
      html: ({ businessName, serviceName, date, time }) =>
        baseLayout(
          `<p>Здравствуйте,</p><p><b>${businessName}</b> отменил(а) следующую запись:</p><ul><li>Услуга: <b>${serviceName}</b></li><li>Дата: ${date}</li><li>Время: ${time}</li></ul><p>Приносим извинения за неудобства. Вы можете выбрать новое время через ${BRAND_NAME}.</p>`,
        ),
    },
    [Locale.en]: {
      subject: ({ businessName }) =>
        `Your booking was cancelled -- ${businessName}`,
      html: ({ businessName, serviceName, date, time }) =>
        baseLayout(
          `<p>Hello,</p><p><b>${businessName}</b> cancelled the following booking:</p><ul><li>Service: <b>${serviceName}</b></li><li>Date: ${date}</li><li>Time: ${time}</li></ul><p>We apologize for the inconvenience. You can pick a new time via ${BRAND_NAME}.</p>`,
        ),
    },
  };

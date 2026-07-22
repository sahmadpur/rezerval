import { Locale } from '@prisma/client';
import { BRAND_NAME } from '@rezerval/shared';
import { baseLayout } from './base-layout';
import type { LocalizedTemplate } from './types';
import type { BookingOwnerEmailParams } from './booking-request-owner';

/** Sent to the business owner when the *customer* cancels their booking. */
export const bookingCancelledBusinessTemplate: LocalizedTemplate<BookingOwnerEmailParams> =
  {
    [Locale.az]: {
      subject: ({ customerName }) =>
        `Rezervasiya ləğv edildi -- ${customerName}`,
      html: ({ customerName, serviceName, date, time }) =>
        baseLayout(
          `<p>Salam,</p><p><b>${customerName}</b> aşağıdakı rezervasiyanı ləğv etdi:</p><ul><li>Xidmət: <b>${serviceName}</b></li><li>Tarix: ${date}</li><li>Vaxt: ${time}</li></ul><p>Bu vaxt aralığı ${BRAND_NAME} təqvimində yenidən boş olaraq görünəcək.</p>`,
        ),
    },
    [Locale.ru]: {
      subject: ({ customerName }) => `Запись отменена -- ${customerName}`,
      html: ({ customerName, serviceName, date, time }) =>
        baseLayout(
          `<p>Здравствуйте,</p><p><b>${customerName}</b> отменил(а) следующую запись:</p><ul><li>Услуга: <b>${serviceName}</b></li><li>Дата: ${date}</li><li>Время: ${time}</li></ul><p>Этот временной слот снова станет свободным в календаре ${BRAND_NAME}.</p>`,
        ),
    },
    [Locale.en]: {
      subject: ({ customerName }) => `Booking cancelled -- ${customerName}`,
      html: ({ customerName, serviceName, date, time }) =>
        baseLayout(
          `<p>Hello,</p><p><b>${customerName}</b> cancelled the following booking:</p><ul><li>Service: <b>${serviceName}</b></li><li>Date: ${date}</li><li>Time: ${time}</li></ul><p>This time slot will show as free again on your ${BRAND_NAME} calendar.</p>`,
        ),
    },
  };

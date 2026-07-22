import { Locale } from '@prisma/client';
import { BRAND_NAME } from '@rezerval/shared';
import { baseLayout } from './base-layout';
import type { LocalizedTemplate } from './types';
import type { BookingEmailParams } from '../booking-email-params.util';

function staffLine(locale: Locale, staffName: string | undefined): string {
  if (!staffName) return '';
  const label = {
    [Locale.az]: 'İşçi',
    [Locale.ru]: 'Специалист',
    [Locale.en]: 'Staff',
  }[locale];
  return `<li>${label}: ${staffName}</li>`;
}

export const bookingReminderTemplate: LocalizedTemplate<BookingEmailParams> = {
  [Locale.az]: {
    subject: ({ businessName }) =>
      `Xatırlatma: sabahkı rezervasiyanız -- ${businessName}`,
    html: ({ businessName, serviceName, date, time, staffName }) =>
      baseLayout(
        `<p>Salam,</p><p>${BRAND_NAME} üzərindən <b>${businessName}</b> ilə rezervasiyanızı xatırladırıq (24 saat qalıb):</p><ul><li>Xidmət: <b>${serviceName}</b></li><li>Tarix: ${date}</li><li>Vaxt: ${time}</li>${staffLine(Locale.az, staffName)}</ul><p>Görüşənədək!</p>`,
      ),
  },
  [Locale.ru]: {
    subject: ({ businessName }) =>
      `Напоминание о записи завтра -- ${businessName}`,
    html: ({ businessName, serviceName, date, time, staffName }) =>
      baseLayout(
        `<p>Здравствуйте,</p><p>Напоминаем о вашей записи в <b>${businessName}</b> через ${BRAND_NAME} (осталось 24 часа):</p><ul><li>Услуга: <b>${serviceName}</b></li><li>Дата: ${date}</li><li>Время: ${time}</li>${staffLine(Locale.ru, staffName)}</ul><p>До встречи!</p>`,
      ),
  },
  [Locale.en]: {
    subject: ({ businessName }) =>
      `Reminder: your booking tomorrow -- ${businessName}`,
    html: ({ businessName, serviceName, date, time, staffName }) =>
      baseLayout(
        `<p>Hello,</p><p>This is a reminder of your upcoming booking with <b>${businessName}</b> via ${BRAND_NAME} (24 hours away):</p><ul><li>Service: <b>${serviceName}</b></li><li>Date: ${date}</li><li>Time: ${time}</li>${staffLine(Locale.en, staffName)}</ul><p>See you then!</p>`,
      ),
  },
};

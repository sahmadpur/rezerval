import { Locale } from '@prisma/client';
import { baseLayout } from './base-layout';
import type { LocalizedTemplate } from './types';

export type OtpCodeParams = {
  code: string;
  /** Raw `OtpPurpose` enum value, e.g. "REGISTER" | "LOGIN" | "RESET" | "ADMIN_2FA". */
  purpose: string;
};

const purposeLabel: Record<Locale, Record<string, string>> = {
  [Locale.az]: {
    REGISTER: 'qeydiyyat',
    LOGIN: 'daxil olma',
    RESET: 'şifrənin sıfırlanması',
    ADMIN_2FA: 'admin təsdiqi',
  },
  [Locale.ru]: {
    REGISTER: 'регистрации',
    LOGIN: 'входа',
    RESET: 'сброса пароля',
    ADMIN_2FA: 'подтверждения администратора',
  },
  [Locale.en]: {
    REGISTER: 'registration',
    LOGIN: 'login',
    RESET: 'password reset',
    ADMIN_2FA: 'admin verification',
  },
};

function label(locale: Locale, purpose: string): string {
  return purposeLabel[locale][purpose] ?? purpose;
}

export const otpCodeTemplate: LocalizedTemplate<OtpCodeParams> = {
  [Locale.az]: {
    subject: ({ code }) => `Təsdiq kodunuz: ${code}`,
    html: ({ code, purpose }) =>
      baseLayout(
        `<p>Salam,</p><p>${label(Locale.az, purpose)} üçün təsdiq kodunuz:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px;">${code}</p><p>Kod 10 dəqiqə ərzində etibarlıdır. Əgər bu tələbi siz göndərməmisinizsə, bu e-poçtu nəzərə almayın.</p>`,
      ),
  },
  [Locale.ru]: {
    subject: ({ code }) => `Ваш код подтверждения: ${code}`,
    html: ({ code, purpose }) =>
      baseLayout(
        `<p>Здравствуйте,</p><p>Ваш код подтверждения для ${label(Locale.ru, purpose)}:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px;">${code}</p><p>Код действителен в течение 10 минут. Если вы не запрашивали его, просто проигнорируйте это письмо.</p>`,
      ),
  },
  [Locale.en]: {
    subject: ({ code }) => `Your confirmation code: ${code}`,
    html: ({ code, purpose }) =>
      baseLayout(
        `<p>Hello,</p><p>Your confirmation code for ${label(Locale.en, purpose)}:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px;">${code}</p><p>This code is valid for 10 minutes. If you didn't request it, you can safely ignore this email.</p>`,
      ),
  },
};

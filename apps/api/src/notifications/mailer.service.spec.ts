jest.mock('nodemailer');

import nodemailer from 'nodemailer';
import { Test, TestingModule } from '@nestjs/testing';
import { Locale, NotificationStatus } from '@prisma/client';
import { PrismaService } from '../core/prisma.service';
import { APP_CONFIG, EnvConfig } from '../core/config';
import { MailerService } from './mailer.service';

const baseConfig: EnvConfig = {
  DATABASE_URL: process.env.DATABASE_URL ?? '',
  REDIS_URL: process.env.REDIS_URL ?? '',
  API_PORT: 3001,
  WEB_ORIGIN: 'http://localhost:3000',
  API_ORIGIN: 'http://localhost:3001',
  SMTP_HOST: '',
  SMTP_PORT: undefined,
  SMTP_USER: '',
  SMTP_PASS: '',
  SMTP_FROM: '',
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
  VAT_PERCENT: 0,
  STORAGE_DIR: './storage',
  AZBANK_API_KEY: '',
};

describe('MailerService (log-only transport, SMTP_HOST empty)', () => {
  let service: MailerService;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        MailerService,
        PrismaService,
        { provide: APP_CONFIG, useValue: baseConfig },
      ],
    }).compile();

    service = moduleRef.get(MailerService);
    prisma = moduleRef.get(PrismaService);
    await prisma.$connect();
  });

  afterEach(async () => {
    await prisma.notification.deleteMany({
      where: { recipientEmail: { contains: 'mailer-test' } },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('creates a Notification row and marks it SENT', async () => {
    const to = 'mailer-test-1@rezerval.az';

    await service.send(to, 'otp_code', Locale.az, {
      code: '123456',
      purpose: 'REGISTER',
    });

    const rows = await prisma.notification.findMany({
      where: { recipientEmail: to },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      recipientEmail: to,
      type: 'otp_code',
      language: Locale.az,
      channel: 'EMAIL',
      status: NotificationStatus.SENT,
    });
  });

  it('stores related booking/invoice ids when provided', async () => {
    const to = 'mailer-test-2@rezerval.az';

    await service.send(
      to,
      'otp_code',
      Locale.ru,
      { code: '654321', purpose: 'LOGIN' },
      { bookingId: 'booking_1', invoiceId: 'invoice_1' },
    );

    const rows = await prisma.notification.findMany({
      where: { recipientEmail: to },
    });
    expect(rows[0].relatedBookingId).toBe('booking_1');
    expect(rows[0].relatedInvoiceId).toBe('invoice_1');
  });

  it('throws for an unknown template type and does not create a Notification row', async () => {
    const to = 'mailer-test-3@rezerval.az';

    await expect(
      service.send(to, 'does_not_exist', Locale.en, {}),
    ).rejects.toThrow();

    const rows = await prisma.notification.findMany({
      where: { recipientEmail: to },
    });
    expect(rows).toHaveLength(0);
  });
});

describe('MailerService (SMTP transport configured)', () => {
  let service: MailerService;
  let prisma: PrismaService;
  const sendMail = jest.fn();

  beforeAll(async () => {
    (nodemailer.createTransport as jest.Mock).mockReturnValue({ sendMail });

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        MailerService,
        PrismaService,
        {
          provide: APP_CONFIG,
          useValue: {
            ...baseConfig,
            SMTP_HOST: 'smtp.test.local',
            SMTP_PORT: 587,
            SMTP_FROM: 'no-reply@rezerval.az',
          },
        },
      ],
    }).compile();

    service = moduleRef.get(MailerService);
    prisma = moduleRef.get(PrismaService);
    await prisma.$connect();
  });

  afterEach(async () => {
    sendMail.mockReset();
    await prisma.notification.deleteMany({
      where: { recipientEmail: { contains: 'mailer-smtp-test' } },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('marks the Notification SENT when the SMTP transport resolves', async () => {
    sendMail.mockResolvedValue({ messageId: 'abc' });
    const to = 'mailer-smtp-test-1@rezerval.az';

    await service.send(to, 'otp_code', Locale.en, {
      code: '111111',
      purpose: 'LOGIN',
    });

    expect(sendMail).toHaveBeenCalledTimes(1);
    const rows = await prisma.notification.findMany({
      where: { recipientEmail: to },
    });
    expect(rows[0].status).toBe(NotificationStatus.SENT);
  });

  it('marks the Notification FAILED and rethrows when the SMTP transport rejects', async () => {
    sendMail.mockRejectedValue(new Error('smtp down'));
    const to = 'mailer-smtp-test-2@rezerval.az';

    await expect(
      service.send(to, 'otp_code', Locale.en, {
        code: '222222',
        purpose: 'LOGIN',
      }),
    ).rejects.toThrow('smtp down');

    const rows = await prisma.notification.findMany({
      where: { recipientEmail: to },
    });
    expect(rows[0].status).toBe(NotificationStatus.FAILED);
  });
});

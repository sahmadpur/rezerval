import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { Locale, NotificationStatus } from '@prisma/client';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { PrismaService } from '../core/prisma.service';
import { render } from './templates';
import {
  TEST_MAIL_RECORDER,
  type TestMailRecorder,
} from './test-mail-recorder.token';

export type MailRelated = {
  bookingId?: string;
  invoiceId?: string;
};

/**
 * Sends localized transactional email. Every call creates a `Notification`
 * row first (status QUEUED), then attempts delivery and updates the row to
 * SENT or FAILED. When `SMTP_HOST` is empty (default in test/dev), no real
 * SMTP connection is made -- the rendered subject is logged and the
 * notification is marked SENT.
 */
@Injectable()
export class MailerService {
  private readonly logger = new Logger(MailerService.name);
  private transporter: Transporter | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: EnvConfig,
    // Provided only by `TestSupportModule` (see test-mail-recorder.token.ts's
    // doc comment); `undefined` in every real deployment.
    @Optional()
    @Inject(TEST_MAIL_RECORDER)
    private readonly testMailRecorder?: TestMailRecorder,
  ) {}

  async send(
    to: string,
    type: string,
    locale: Locale,
    params: Record<string, unknown>,
    related?: MailRelated,
  ): Promise<void> {
    // Render first: an unknown template type throws before anything is
    // persisted, so no orphan Notification row is created for a typo'd type.
    const rendered = render(type, locale, params);

    if (this.testMailRecorder) {
      try {
        await this.testMailRecorder.record(to, {
          type,
          locale,
          subject: rendered.subject,
          params,
          recordedAt: new Date().toISOString(),
        });
      } catch (error) {
        // Never let test-inspection plumbing break real mail delivery, even
        // when it's enabled (e.g. Redis hiccup during an e2e run).
        this.logger.warn(
          `Failed to record test mail for ${to}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    const notification = await this.prisma.notification.create({
      data: {
        recipientEmail: to,
        type,
        language: locale,
        relatedBookingId: related?.bookingId,
        relatedInvoiceId: related?.invoiceId,
      },
    });

    try {
      await this.deliver(to, rendered.subject, rendered.html);
      await this.prisma.notification.update({
        where: { id: notification.id },
        data: { status: NotificationStatus.SENT },
      });
    } catch (error) {
      await this.prisma.notification.update({
        where: { id: notification.id },
        data: { status: NotificationStatus.FAILED },
      });
      this.logger.error(
        `Failed to deliver notification ${notification.id} (type=${type}, to=${to}): ${
          error instanceof Error ? error.message : String(error)
        }`,
        error instanceof Error ? error.stack : undefined,
      );
      throw error;
    }
  }

  private async deliver(
    to: string,
    subject: string,
    html: string,
  ): Promise<void> {
    const transport = this.getTransport();
    if (!transport) {
      this.logger.log(`[log-only mail] to=${to} subject="${subject}"`);
      return;
    }

    await transport.sendMail({
      to,
      from: this.config.SMTP_FROM || undefined,
      subject,
      html,
    });
  }

  private getTransport(): Transporter | null {
    if (!this.config.SMTP_HOST) {
      return null;
    }

    if (!this.transporter) {
      this.transporter = nodemailer.createTransport({
        host: this.config.SMTP_HOST,
        port: this.config.SMTP_PORT ?? 587,
        secure: (this.config.SMTP_PORT ?? 587) === 465,
        auth: this.config.SMTP_USER
          ? { user: this.config.SMTP_USER, pass: this.config.SMTP_PASS }
          : undefined,
      });
    }

    return this.transporter;
  }
}

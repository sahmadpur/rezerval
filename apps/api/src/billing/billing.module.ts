import { Injectable, Logger, Module, OnModuleInit } from '@nestjs/common';
import { BullModule, InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { HtmlToPdfModule } from '../core/html-to-pdf.module';
import { PrismaModule } from '../core/prisma.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { DunningService } from './dunning.service';
import { InvoicePdfService } from './invoice-pdf.service';
import { InvoicesController } from './invoices.controller';
import { InvoicingServiceWithDelivery } from './invoicing-delivery.service';
import {
  BILLING_QUEUE,
  InvoicingProcessor,
  RUN_DAILY_JOB,
} from './invoicing.processor';
import { InvoicingService } from './invoicing.service';

/** Daily at 05:00, interpreted in Asia/Baku (per BullMQ's `tz` repeat option). */
const DAILY_5AM_BAKU_CRON = '0 5 * * *';

/**
 * Registers the `billing` queue's repeatable cron job on boot. A fixed
 * `jobId` makes this idempotent across restarts/redeploys -- BullMQ
 * dedupes repeatable jobs by name + jobId + repeat options, so calling
 * `add` again with identical options is a no-op rather than a duplicate.
 */
@Injectable()
class BillingScheduler implements OnModuleInit {
  private readonly logger = new Logger(BillingScheduler.name);

  constructor(@InjectQueue(BILLING_QUEUE) private readonly queue: Queue) {}

  async onModuleInit(): Promise<void> {
    await this.queue.add(
      RUN_DAILY_JOB,
      {},
      {
        jobId: RUN_DAILY_JOB,
        repeat: { pattern: DAILY_5AM_BAKU_CRON, tz: 'Asia/Baku' },
      },
    );
    this.logger.log(
      `Registered repeatable billing job: "${DAILY_5AM_BAKU_CRON}" (Asia/Baku)`,
    );
  }
}

@Module({
  imports: [
    PrismaModule,
    NotificationsModule,
    AuthModule,
    AuditModule,
    HtmlToPdfModule,
    BullModule.registerQueue({ name: BILLING_QUEUE }),
  ],
  controllers: [InvoicesController],
  providers: [
    // `InvoicingService` (Task 4.1) declares `onInvoiceCreated` as a no-op
    // integration point; `InvoicingServiceWithDelivery` (Task 4.2) is the
    // real implementation (render PDF + email the owner). Binding it under
    // the base class's own DI token means `InvoicingProcessor` (and
    // anything else injecting `InvoicingService`) transparently gets the
    // delivery-enabled version -- see invoicing-delivery.service.ts's doc
    // comment for why this is a subclass rather than an edit to 4.1's file.
    { provide: InvoicingService, useClass: InvoicingServiceWithDelivery },
    InvoicePdfService,
    DunningService,
    InvoicingProcessor,
    BillingScheduler,
  ],
  exports: [InvoicingService, InvoicePdfService, DunningService],
})
export class BillingModule {}

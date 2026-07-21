import { Injectable, Logger, Module, OnModuleInit } from '@nestjs/common';
import { BullModule, InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaModule } from '../core/prisma.service';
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
  imports: [PrismaModule, BullModule.registerQueue({ name: BILLING_QUEUE })],
  providers: [InvoicingService, InvoicingProcessor, BillingScheduler],
  exports: [InvoicingService],
})
export class BillingModule {}

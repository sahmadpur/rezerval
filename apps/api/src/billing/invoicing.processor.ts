import { Injectable, Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { InvoicingService } from './invoicing.service';

/** BullMQ queue name for all billing jobs. */
export const BILLING_QUEUE = 'billing';
/** Job name for the daily invoicing sweep. */
export const RUN_DAILY_JOB = 'run-daily';

/**
 * Thin BullMQ worker: all billing logic lives in `InvoicingService` so it
 * stays unit-testable without a queue. This processor's only job is to
 * invoke `runDaily(new Date())` when the repeatable cron job (registered
 * in `billing.module.ts`, `0 5 * * *` Asia/Baku) fires.
 */
@Injectable()
@Processor(BILLING_QUEUE)
export class InvoicingProcessor extends WorkerHost {
  private readonly logger = new Logger(InvoicingProcessor.name);

  constructor(private readonly invoicing: InvoicingService) {
    super();
  }

  async process(job: Job): Promise<{ created: number }> {
    const result = await this.invoicing.runDaily(new Date());
    this.logger.log(
      `Billing run complete (job ${job.id}): ${result.created} invoice(s) created`,
    );
    return result;
  }
}

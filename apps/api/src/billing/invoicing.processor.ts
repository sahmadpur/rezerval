import { Injectable, Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { DunningService } from './dunning.service';
import { InvoicingService } from './invoicing.service';

/** BullMQ queue name for all billing jobs. */
export const BILLING_QUEUE = 'billing';
/** Job name for the daily invoicing sweep. */
export const RUN_DAILY_JOB = 'run-daily';

/**
 * Thin BullMQ worker: all billing logic lives in `InvoicingService`
 * (invoice issuance) and `DunningService` (grace/lockout/dunning emails,
 * Task 4.4) so both stay unit-testable without a queue. This processor's
 * only job is to invoke them, in order, when the repeatable cron job
 * (registered in `billing.module.ts`, `0 5 * * *` Asia/Baku) fires.
 *
 * Order matters: `DunningService` runs *after* `InvoicingService` so that
 * an invoice issued by today's run (a subscription's own billing day) is
 * never dunned the same day it's created -- it's brand new (age 0), which
 * is below every dunning threshold anyway, but running invoicing first
 * keeps the two sweeps' "today" in sync rather than relying on that.
 */
@Injectable()
@Processor(BILLING_QUEUE)
export class InvoicingProcessor extends WorkerHost {
  private readonly logger = new Logger(InvoicingProcessor.name);

  constructor(
    private readonly invoicing: InvoicingService,
    private readonly dunning: DunningService,
  ) {
    super();
  }

  async process(job: Job): Promise<{ created: number }> {
    const now = new Date();
    const result = await this.invoicing.runDaily(now);
    this.logger.log(
      `Billing run complete (job ${job.id}): ${result.created} invoice(s) created`,
    );

    await this.dunning.runDaily(now);
    this.logger.log(`Dunning sweep complete (job ${job.id})`);

    return result;
  }
}

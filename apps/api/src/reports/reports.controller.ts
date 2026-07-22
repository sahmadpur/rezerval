import { createReadStream } from 'fs';
import { access } from 'fs/promises';
import * as path from 'path';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import type { Request } from 'express';
import { OwnerGuard } from '../businesses/guards/owner.guard';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { PrismaService } from '../core/prisma.service';
import { SessionGuard } from '../auth/guards/session.guard';
import { ZodValidationPipe } from '../core/zod-validation.pipe';
import { decodeFileId, isValidReportFilename } from './file-id';
import { PremiumGuard } from './plan.guard';
import { EXCEL_JOB, PDF_JOB, REPORTS_QUEUE } from './reports.processor';
import { reportRangeSchema, type ReportRangeRequest } from './reports.schemas';
import type { ReportGenerateResult, ReportJobData } from './report-job.types';

function jobNotFound(): NotFoundException {
  return new NotFoundException({
    statusCode: 404,
    error: 'Not Found',
    message: 'Report job not found',
  });
}

function fileNotFound(): NotFoundException {
  return new NotFoundException({
    statusCode: 404,
    error: 'Not Found',
    message: 'Report file not found',
  });
}

function forbiddenDownload(): ForbiddenException {
  return new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    message: 'Not authorized to download this report',
  });
}

interface EnqueueResponse {
  jobId: string;
}

type JobStatus = 'pending' | 'done' | 'failed';

interface JobStatusResponse {
  status: JobStatus;
  downloadUrl?: string;
}

/**
 * Premium reporting surface (Task 5.1 Excel export + Task 5.2 PDF report):
 * enqueue a report generation job for the caller's own business, poll its
 * status, and download the finished file.
 *
 * Every route here requires a session, an owned business (`OwnerGuard`),
 * *and* that business's subscription to be on the Premium plan
 * (`PremiumGuard`) -- applied at the controller level rather than per-route
 * so `jobs/:id` and `download/:fileId` are gated the same as the two enqueue
 * routes. A business that generated a report while Premium and later
 * downgraded would also lose the ability to re-download it; nothing in the
 * task brief specifies otherwise, and this keeps the enforcement rule
 * uniform/simple rather than special-casing "premium at generation time".
 *
 * `GET /reports/download/:fileId` authorization design: see the header
 * comment on `encodeFileId`/`decodeFileId` in `file-id.ts` -- `fileId` is
 * an opaque, self-contained `(businessId, filename)` pair, and the only
 * check that matters for "own business only" is comparing the *decoded*
 * businessId against `req.business.id`, not which directory happens to be
 * readable.
 */
@Controller('reports')
@UseGuards(SessionGuard, OwnerGuard, PremiumGuard)
export class ReportsController {
  constructor(
    @InjectQueue(REPORTS_QUEUE) private readonly queue: Queue<ReportJobData>,
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: EnvConfig,
  ) {}

  @Post('excel')
  @HttpCode(HttpStatus.OK)
  async excel(
    @Body(new ZodValidationPipe(reportRangeSchema)) dto: ReportRangeRequest,
    @Req() req: Request,
  ): Promise<EnqueueResponse> {
    return this.enqueue(EXCEL_JOB, req, dto);
  }

  @Post('pdf')
  @HttpCode(HttpStatus.OK)
  async pdf(
    @Body(new ZodValidationPipe(reportRangeSchema)) dto: ReportRangeRequest,
    @Req() req: Request,
  ): Promise<EnqueueResponse> {
    return this.enqueue(PDF_JOB, req, dto);
  }

  private async enqueue(
    jobName: typeof EXCEL_JOB | typeof PDF_JOB,
    req: Request,
    dto: ReportRangeRequest,
  ): Promise<EnqueueResponse> {
    const business = req.business!;
    // Owner language captured now (rather than looked up again in the
    // processor): cheap here (single row, already need the owner id), and
    // it's exactly what the PDF template needs to localize -- see
    // `report-job.types.ts`.
    const owner = await this.prisma.user.findUniqueOrThrow({
      where: { id: business.ownerId },
    });

    const data: ReportJobData = {
      businessId: business.id,
      from: dto.from,
      to: dto.to,
      locale: owner.preferredLanguage,
    };
    const job = await this.queue.add(jobName, data);
    return { jobId: String(job.id) };
  }

  @Get('jobs/:id')
  async jobStatus(
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<JobStatusResponse> {
    const business = req.business!;
    const job = await this.queue.getJob(id);
    if (!job || job.data.businessId !== business.id) {
      throw jobNotFound();
    }

    const state = await job.getState();
    if (state === 'completed') {
      const result = job.returnvalue as ReportGenerateResult;
      return {
        status: 'done',
        downloadUrl: `/api/v1/reports/download/${result.fileId}`,
      };
    }
    if (state === 'failed') {
      return { status: 'failed' };
    }
    // waiting / active / delayed / paused / unknown -> still in progress
    // from the caller's point of view.
    return { status: 'pending' };
  }

  @Get('download/:fileId')
  async download(
    @Param('fileId') fileId: string,
    @Req() req: Request,
  ): Promise<StreamableFile> {
    const business = req.business!;
    const decoded = decodeFileId(fileId);
    if (!decoded || !isValidReportFilename(decoded.filename)) {
      throw fileNotFound();
    }
    if (decoded.businessId !== business.id) {
      throw forbiddenDownload();
    }

    const filePath = path.join(
      this.config.STORAGE_DIR || './storage',
      'reports',
      decoded.businessId,
      decoded.filename,
    );
    if (!(await this.fileExists(filePath))) {
      throw fileNotFound();
    }

    const isPdf = decoded.filename.endsWith('.pdf');
    const stream = createReadStream(filePath);
    return new StreamableFile(stream, {
      type: isPdf
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="${decoded.filename}"`,
    });
  }

  private async fileExists(filePath: string): Promise<boolean> {
    try {
      await access(filePath);
      return true;
    } catch {
      return false;
    }
  }
}

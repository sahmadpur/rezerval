import { access } from 'fs/promises';
import { createReadStream } from 'fs';
import {
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Business, Invoice, Subscription } from '@prisma/client';
import type { InvoiceDto, SubscriptionDto } from '@rezerval/shared';
import { SessionGuard } from '../auth/guards/session.guard';
import { PrismaService } from '../core/prisma.service';
import { invoiceAmount, trialMonthNumber } from './billing-math';
import { InvoicePdfService } from './invoice-pdf.service';
import { formatDdMmYyyyBaku } from './templates/invoice.html';

function forbidden(message: string): ForbiddenException {
  return new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    message,
  });
}

function invoiceNotFound(): NotFoundException {
  return new NotFoundException({
    statusCode: 404,
    error: 'Not Found',
    message: 'Invoice not found',
  });
}

function toInvoiceDto(invoice: Invoice): InvoiceDto {
  return {
    id: invoice.id,
    number: invoice.number,
    subscriptionId: invoice.subscriptionId,
    periodStartIso: invoice.periodStart.toISOString(),
    periodEndIso: invoice.periodEnd.toISOString(),
    plan: invoice.plan,
    // Display-only conversion (JSON has no Decimal type) -- no further math
    // is ever performed on this value; every amount was computed upstream
    // via `billing-math.ts`'s `Prisma.Decimal` arithmetic.
    amountAzn: Number(invoice.amountAzn),
    vatPercent: invoice.vatPercent,
    status: invoice.status,
    pdfPath: invoice.pdfPath,
    issuedAtIso: invoice.issuedAt.toISOString(),
    dueAtIso: invoice.dueAt ? invoice.dueAt.toISOString() : null,
    paidAtIso: invoice.paidAt ? invoice.paidAt.toISOString() : null,
  };
}

/**
 * `SubscriptionDto` plus the trial banner fields, populated only while the
 * subscription is in `TRIAL` -- `null` otherwise. `now` is passed in
 * explicitly (rather than read from `Date.now()` here) purely so tests can
 * pin it; the real controller always passes the current time.
 */
function toSubscriptionDto(
  subscription: Subscription,
  now: Date,
): SubscriptionDto {
  const base: SubscriptionDto = {
    id: subscription.id,
    businessId: subscription.businessId,
    plan: subscription.plan,
    pendingPlan: subscription.pendingPlan,
    trialEndsAtIso: subscription.trialEndsAt.toISOString(),
    billingAnchorDay: subscription.billingAnchorDay,
    status: subscription.status,
    discountPercent: subscription.discountPercent,
    currentPeriodEndIso: subscription.currentPeriodEnd.toISOString(),
    freeMonthsLeft: null,
    firstPaymentDate: null,
    firstPaymentAmount: null,
  };

  if (subscription.status !== 'TRIAL') return base;

  // `subscription.createdAt` doubles as the "registration-like anchor" --
  // this platform creates exactly one Subscription row per Business, at
  // registration, so its creation instant *is* the trial's start.
  const currentMonth = trialMonthNumber(
    subscription.trialEndsAt,
    now,
    subscription.createdAt,
  );
  if (currentMonth === null) return base; // trial has technically elapsed already

  const effectivePlan = subscription.pendingPlan ?? subscription.plan;
  const amount = invoiceAmount(
    effectivePlan,
    subscription.discountPercent,
    false,
  );

  return {
    ...base,
    freeMonthsLeft: Math.max(0, 3 - currentMonth),
    firstPaymentDate: formatDdMmYyyyBaku(subscription.trialEndsAt),
    firstPaymentAmount: `${amount.toFixed(2)} AZN`,
  };
}

/**
 * Owner-facing billing surface: invoice list/download + the subscription
 * summary (incl. trial banner). Every route requires a session; ownership
 * of *which* business is resolved inline (see `ownedBusiness` below)
 * rather than via `OwnerGuard` -- that guard lives in `src/businesses/`
 * (Task 2.1), which is being fixed in parallel and isn't in this worktree.
 *
 * TODO(controller): swap to OwnerGuard once businesses module merges.
 */
@Controller('billing')
@UseGuards(SessionGuard)
export class InvoicesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pdf: InvoicePdfService,
  ) {}

  @Get('invoices')
  async listInvoices(@Req() req: Request): Promise<InvoiceDto[]> {
    const business = await this.ownedBusiness(req.user!.id);
    const invoices = await this.prisma.invoice.findMany({
      where: { subscription: { businessId: business.id } },
      orderBy: { issuedAt: 'desc' },
    });
    return invoices.map(toInvoiceDto);
  }

  @Get('subscription')
  async getSubscription(@Req() req: Request): Promise<SubscriptionDto> {
    const business = await this.ownedBusiness(req.user!.id);
    const subscription = await this.prisma.subscription.findUniqueOrThrow({
      where: { businessId: business.id },
    });
    return toSubscriptionDto(subscription, new Date());
  }

  /**
   * Owner of the invoice's business, or an admin, may download it. Renders
   * on demand (falls back to `InvoicePdfService.render`) if `pdfPath` is
   * missing or the file has gone missing from disk, so this endpoint is
   * self-healing even if the post-commit `onInvoiceCreated` delivery hook
   * (Task 4.2) failed to render it earlier.
   */
  @Get('invoices/:id/pdf')
  async downloadPdf(
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<StreamableFile> {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: { subscription: { include: { business: true } } },
    });
    if (!invoice) throw invoiceNotFound();

    this.assertCanDownload(invoice.subscription.business, req);

    let filePath = invoice.pdfPath;
    if (!filePath || !(await this.fileExists(filePath))) {
      filePath = await this.pdf.render(invoice.id);
    }

    const stream = createReadStream(filePath);
    return new StreamableFile(stream, {
      type: 'application/pdf',
      disposition: `attachment; filename="${invoice.number}.pdf"`,
    });
  }

  private assertCanDownload(business: Business, req: Request): void {
    const isAdmin = req.user!.roles.includes('ADMIN');
    const isOwner = business.ownerId === req.user!.id;
    if (!isAdmin && !isOwner) {
      throw forbidden('Not authorized to download this invoice');
    }
  }

  private async fileExists(filePath: string): Promise<boolean> {
    try {
      await access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  // TODO(controller): swap to OwnerGuard once businesses module merges
  private async ownedBusiness(userId: string): Promise<Business> {
    const business = await this.prisma.business.findFirst({
      where: { ownerId: userId },
    });
    if (!business) {
      throw forbidden('No business owned by this account');
    }
    return business;
  }
}

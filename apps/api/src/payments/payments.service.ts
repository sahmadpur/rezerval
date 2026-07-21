import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  InvoiceStatus,
  PaymentProviderKind,
  PaymentStatus,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../core/prisma.service';
import { BillingReactivationService } from './billing-reactivation.service';
import {
  PAYMENT_PROVIDER,
  PaymentProviderNotConfiguredError,
  type PaymentProvider,
} from './payment-provider.interface';

const PAYABLE_STATUSES: InvoiceStatus[] = [
  InvoiceStatus.UNPAID,
  InvoiceStatus.OVERDUE,
];

/** Exact 503 body the API contract promises while the provider is unconfigured. */
function paymentNotAvailable(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    statusCode: 503,
    error: 'ServiceUnavailable',
    message: 'PAYMENT_NOT_AVAILABLE',
  });
}

/**
 * Business logic behind `POST /billing/invoices/:id/pay` (an authenticated
 * business owner starting a payment) and `POST /payments/callback/azbank`
 * (the provider's public webhook). Both routes go through the injected
 * `PaymentProvider` (Task 4.3: always `PlaceholderAzBankProvider`) --
 * nothing here is provider-specific.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly reactivation: BillingReactivationService,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
  ) {}

  /**
   * Starts a payment attempt for `invoiceId` on behalf of `userId`, who
   * must own the business the invoice's subscription belongs to.
   *
   * NOTE: ownership is resolved here from the invoice's own
   * subscription -> business chain (no `businesses/` module exists in this
   * branch yet -- Task 2.1 is unmerged). Once an `OwnerGuard` exists, this
   * check should move there; keeping it inline for now.
   */
  async payInvoice(
    invoiceId: string,
    userId: string,
  ): Promise<{ redirectUrl: string }> {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: { subscription: { include: { business: true } } },
    });
    if (!invoice) {
      throw new NotFoundException({
        statusCode: 404,
        error: 'Not Found',
        message: 'Invoice not found',
      });
    }

    const business = invoice.subscription.business;
    if (business.ownerId !== userId) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        message: 'You do not own this invoice',
      });
    }

    if (!PAYABLE_STATUSES.includes(invoice.status)) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: `Invoice is not payable in status ${invoice.status}`,
      });
    }

    let session: { redirectUrl: string; externalRef: string };
    try {
      session = await this.provider.createPaymentSession(invoice);
    } catch (error) {
      if (error instanceof PaymentProviderNotConfiguredError) {
        throw paymentNotAvailable();
      }
      throw error;
    }

    await this.prisma.payment.create({
      data: {
        invoiceId: invoice.id,
        provider: PaymentProviderKind.PLACEHOLDER_AZBANK,
        externalRef: session.externalRef,
        status: PaymentStatus.INITIATED,
      },
    });

    return { redirectUrl: session.redirectUrl };
  }

  /**
   * Public webhook: `POST /payments/callback/azbank`. Verifies the payload
   * via the provider, then applies the outcome to the matching `Payment`
   * row (matched by `externalRef` -- created by `payInvoice` above).
   *
   * `SUCCEEDED` marks the payment + invoice `PAID` and runs
   * `BillingReactivationService.onInvoicePaid` outside the transaction (so
   * a reactivation hiccup can never roll back the payment being recorded).
   * `FAILED` marks only the payment; the invoice is left untouched so the
   * owner can retry.
   *
   * Idempotent: a payment already resolved (not `INITIATED`) is a no-op --
   * a duplicate/retried webhook delivery must not double-apply
   * reactivation or double-audit.
   */
  async handleAzBankCallback(
    payload: unknown,
    signatureHeader: string | undefined,
    ip: string,
  ): Promise<{ received: true }> {
    let verified: { externalRef: string; status: 'SUCCEEDED' | 'FAILED' };
    try {
      verified = await this.provider.verifyCallback(payload, signatureHeader);
    } catch (error) {
      if (error instanceof PaymentProviderNotConfiguredError) {
        throw paymentNotAvailable();
      }
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Invalid payment callback payload',
      });
    }

    const payment = await this.prisma.payment.findFirst({
      where: {
        externalRef: verified.externalRef,
        provider: PaymentProviderKind.PLACEHOLDER_AZBANK,
      },
    });
    if (!payment) {
      throw new NotFoundException({
        statusCode: 404,
        error: 'Not Found',
        message: 'No matching payment for this callback',
      });
    }

    if (payment.status !== PaymentStatus.INITIATED) {
      return { received: true }; // Already resolved -- idempotent no-op.
    }

    const rawPayload = payload as object;

    if (verified.status === 'SUCCEEDED') {
      await this.prisma.$transaction([
        this.prisma.payment.update({
          where: { id: payment.id },
          data: { status: PaymentStatus.SUCCEEDED, rawPayload },
        }),
        this.prisma.invoice.update({
          where: { id: payment.invoiceId },
          data: { status: InvoiceStatus.PAID, paidAt: new Date() },
        }),
      ]);

      await this.reactivation.onInvoicePaid(payment.invoiceId);
    } else {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: { status: PaymentStatus.FAILED, rawPayload },
      });
    }

    await this.audit.log({
      action: 'payment.callback',
      targetType: 'Payment',
      targetId: payment.id,
      metadata: { status: verified.status, invoiceId: payment.invoiceId },
      ip,
    });

    return { received: true };
  }
}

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
   * Every status transition here is check-*and*-act, not check-then-act:
   * both the `Payment` INITIATED->{SUCCEEDED,FAILED} step and the `Invoice`
   * ->PAID step are `updateMany` calls filtered on the expected prior
   * status, so two concurrent/duplicate webhook deliveries for the same
   * payment can't both "win" (only one ever sees `count === 1`), and a
   * SUCCEEDED callback arriving after the invoice has already moved on
   * (e.g. an admin voided it while the payment was in flight) can never
   * resurrect it back to PAID.
   *
   * `SUCCEEDED`: claims the payment first, then attempts to flip the
   * invoice PAID *only if it is still in a payable status*. If the invoice
   * moved on in the meantime, the tentative SUCCEEDED is corrected back to
   * FAILED (the money didn't get applied -- this callback must not read as
   * "this invoice is paid") and reactivation never runs.
   * `FAILED`: claims the payment straight to FAILED; the invoice is never
   * touched.
   *
   * Audited once per callback that actually changes state (never for a
   * pure duplicate no-op), and always *before* `onInvoicePaid` so a
   * reactivation failure can never suppress the audit trail of what the
   * payment itself did.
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

    const rawPayload = payload as object;

    if (verified.status === 'FAILED') {
      const claimed = await this.prisma.payment.updateMany({
        where: { id: payment.id, status: PaymentStatus.INITIATED },
        data: { status: PaymentStatus.FAILED, rawPayload },
      });
      if (claimed.count === 0) {
        return { received: true }; // Already resolved -- idempotent no-op.
      }

      await this.audit.log({
        action: 'payment.callback',
        targetType: 'Payment',
        targetId: payment.id,
        metadata: { status: 'FAILED', invoiceId: payment.invoiceId },
        ip,
      });
      return { received: true };
    }

    // SUCCEEDED: claim the payment and (if still payable) flip the invoice
    // as one interactive transaction -- a crash/error between the two
    // writes must never be observable as "Payment SUCCEEDED, invoice still
    // UNPAID" with nothing to self-heal it on retry. Guard semantics and
    // zero-count handling are unchanged from the non-transactional version;
    // only the atomicity boundary moved.
    const outcome = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.payment.updateMany({
        where: { id: payment.id, status: PaymentStatus.INITIATED },
        data: { status: PaymentStatus.SUCCEEDED, rawPayload },
      });
      if (claimed.count === 0) {
        return 'duplicate' as const;
      }

      // Only flip the invoice if it's still payable -- an admin void (or a
      // prior callback, impossible here since we just won the claim above)
      // may have moved it on already.
      const invoiceUpdate = await tx.invoice.updateMany({
        where: { id: payment.invoiceId, status: { in: PAYABLE_STATUSES } },
        data: { status: InvoiceStatus.PAID, paidAt: new Date() },
      });
      if (invoiceUpdate.count === 0) {
        // The payment "succeeded" at the provider, but the invoice it was
        // for is no longer payable (voided, or already paid another way) --
        // correct the tentative SUCCEEDED back to FAILED, atomically with
        // the check above, so this Payment row never misrepresents "this
        // invoice is paid", and skip reactivation.
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: PaymentStatus.FAILED },
        });
        return 'not_payable' as const;
      }

      return 'applied' as const;
    });

    if (outcome === 'duplicate') {
      return { received: true }; // Already resolved -- idempotent no-op.
    }

    if (outcome === 'not_payable') {
      await this.audit.log({
        action: 'payment.callback',
        targetType: 'Payment',
        targetId: payment.id,
        metadata: {
          status: 'FAILED',
          invoiceId: payment.invoiceId,
          reason: 'invoice_not_payable',
        },
        ip,
      });
      return { received: true };
    }

    await this.audit.log({
      action: 'payment.callback',
      targetType: 'Payment',
      targetId: payment.id,
      metadata: { status: 'SUCCEEDED', invoiceId: payment.invoiceId },
      ip,
    });

    await this.reactivation.onInvoicePaid(payment.invoiceId);

    return { received: true };
  }
}

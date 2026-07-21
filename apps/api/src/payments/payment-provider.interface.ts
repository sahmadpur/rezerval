import type { Invoice, Payment } from '@prisma/client';

/**
 * Abstraction over a payment gateway integration. `PlaceholderAzBankProvider`
 * (Task 4.3) is the only implementation today -- a deliberately
 * non-functional stub until RezervAl integrates a real bank/PSP API. Every
 * method signature here is a verbatim contract (Task 4.3 brief): do not
 * change shapes without updating every caller (`PaymentsService`,
 * `AdminBillingService`).
 */
export interface PaymentProvider {
  /**
   * Starts a hosted payment session for `invoice`. Resolves with the URL to
   * redirect the payer to, plus the provider-side reference
   * (`externalRef`) that later ties a webhook callback back to this
   * attempt.
   */
  createPaymentSession(
    invoice: Invoice,
  ): Promise<{ redirectUrl: string; externalRef: string }>;

  /**
   * Validates + interprets an inbound webhook callback. `payload` is the
   * raw (parsed JSON) request body; `signatureHeader` is whatever
   * header the provider uses to authenticate the callback (e.g.
   * `X-AzBank-Signature`), when present. Throws if the payload cannot be
   * trusted/parsed; otherwise resolves the provider's own reference plus
   * the outcome.
   */
  verifyCallback(
    payload: unknown,
    signatureHeader?: string,
  ): Promise<{ externalRef: string; status: 'SUCCEEDED' | 'FAILED' }>;

  /** Refunds a previously `SUCCEEDED` payment. */
  refund(payment: Payment): Promise<{ status: 'REFUNDED' }>;
}

/** DI token for the active {@link PaymentProvider} implementation. */
export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

/**
 * Thrown by every {@link PaymentProvider} method while the underlying
 * integration has no real credentials configured (today: always, for
 * `PlaceholderAzBankProvider`, unless `AZBANK_API_KEY` is set). Callers
 * (`PaymentsService.payInvoice`) translate this into the `503
 * PAYMENT_NOT_AVAILABLE` response the API contract promises.
 */
export class PaymentProviderNotConfiguredError extends Error {
  constructor(message = 'Payment provider is not configured') {
    super(message);
    this.name = 'PaymentProviderNotConfiguredError';
  }
}

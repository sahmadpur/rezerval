import { randomBytes } from 'crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Invoice, Payment } from '@prisma/client';
import { APP_CONFIG, type EnvConfig } from '../../core/config';
import {
  PAYMENT_PROVIDER,
  PaymentProvider,
  PaymentProviderNotConfiguredError,
} from '../payment-provider.interface';

/**
 * ============================================================================
 * PLACEHOLDER -- AzBank is not integrated yet.
 * ============================================================================
 *
 * RezervAl's real payment method is bank transfer / "contact us", handled
 * manually today (see `AdminBillingService.markInvoicePaid`). This class
 * exists so the rest of the app (the `/billing/invoices/:id/pay` route, the
 * webhook route, the `PaymentProvider` DI slot) already has its final shape
 * -- swapping in a real AzBank integration later should only mean rewriting
 * the bodies of the three methods below, not touching any caller.
 *
 * Every method throws {@link PaymentProviderNotConfiguredError} unless the
 * `AZBANK_API_KEY` env var is set (see `core/config.ts`). Even when it *is*
 * set, everything below is still a stub that fabricates plausible-looking
 * responses -- it never makes a network call. Setting `AZBANK_API_KEY` in
 * a test only exists to exercise the "configured" branch of
 * `PaymentsService`/callers; it does not make this a working integration.
 *
 * When the real AzBank API is available, plug in here:
 *
 *  - `createPaymentSession(invoice)`:
 *      - Endpoint: AzBank's "create payment order" / hosted-checkout-session
 *        endpoint (exact URL + auth scheme TBD from AzBank's merchant docs).
 *      - Send: order id (use `invoice.id` or `invoice.number`), amount
 *        (`invoice.amountAzn`, AZN, 2dp), currency "AZN", a callback/return
 *        URL pointing at `${API_ORIGIN}/api/v1/payments/callback/azbank`,
 *        and a redirect-back URL for the payer's browser.
 *      - Credentials: `AZBANK_API_KEY` (merchant/API key) -- likely also a
 *        merchant ID and a shared secret for signing, once AzBank documents
 *        them; add those as further `AZBANK_*` env vars in `core/config.ts`.
 *      - Receive: a hosted-checkout `redirectUrl` and AzBank's own
 *        transaction/order reference -- return that as `externalRef`.
 *
 *  - `verifyCallback(payload, signatureHeader)`:
 *      - AzBank will POST a webhook to `/payments/callback/azbank` on
 *        payment completion (or send the payer back with query params on
 *        the return URL -- confirm which once their docs are available).
 *      - Signature verification: AzBank webhooks are expected to be signed
 *        (e.g. HMAC-SHA256 over the raw body using the shared secret,
 *        delivered in a header such as `X-AzBank-Signature`). This MUST be
 *        verified here before trusting `payload` -- reject
 *        (throw) on a missing/invalid signature so a forged callback can
 *        never mark an invoice paid.
 *      - Map AzBank's own status codes/strings onto this interface's
 *        `"SUCCEEDED" | "FAILED"`, and pull AzBank's transaction reference
 *        out of `payload` as `externalRef` (must match the `externalRef`
 *        recorded on the `Payment` row by `createPaymentSession`).
 *
 *  - `refund(payment)`:
 *      - Endpoint: AzBank's refund endpoint, keyed by `payment.externalRef`.
 *      - Full refund only unless/until partial refunds are a requirement.
 *
 * Until then: `createPaymentSession` fabricates a fake `redirectUrl` +
 * random `externalRef`; `verifyCallback` trusts `payload` verbatim (no
 * signature check -- there is no secret to check it against yet) as long as
 * it has the shape `{ externalRef: string; status: "SUCCEEDED" | "FAILED" }`;
 * `refund` fabricates a `REFUNDED` result. None of these talk to a real bank.
 * ============================================================================
 */
@Injectable()
export class PlaceholderAzBankProvider implements PaymentProvider {
  constructor(@Inject(APP_CONFIG) private readonly config: EnvConfig) {}

  async createPaymentSession(
    invoice: Invoice,
  ): Promise<{ redirectUrl: string; externalRef: string }> {
    this.assertConfigured();
    const externalRef = `azbank_${invoice.id}_${randomBytes(6).toString('hex')}`;
    // Stub URL only -- no such AzBank checkout page exists.
    const redirectUrl = `https://checkout.azbank.example/session/${externalRef}`;
    return Promise.resolve({ redirectUrl, externalRef });
  }

  async verifyCallback(
    payload: unknown,
    signatureHeader?: string,
  ): Promise<{ externalRef: string; status: 'SUCCEEDED' | 'FAILED' }> {
    this.assertConfigured();
    void signatureHeader; // No real signature scheme to check against yet -- see header comment.

    if (
      typeof payload !== 'object' ||
      payload === null ||
      !('externalRef' in payload) ||
      !('status' in payload) ||
      typeof (payload as { externalRef: unknown }).externalRef !== 'string' ||
      ((payload as { status: unknown }).status !== 'SUCCEEDED' &&
        (payload as { status: unknown }).status !== 'FAILED')
    ) {
      throw new Error('Malformed AzBank callback payload');
    }

    const typed = payload as {
      externalRef: string;
      status: 'SUCCEEDED' | 'FAILED';
    };
    return Promise.resolve({
      externalRef: typed.externalRef,
      status: typed.status,
    });
  }

  async refund(payment: Payment): Promise<{ status: 'REFUNDED' }> {
    this.assertConfigured();
    void payment;
    return Promise.resolve({ status: 'REFUNDED' });
  }

  private assertConfigured(): void {
    if (!this.config.AZBANK_API_KEY) {
      throw new PaymentProviderNotConfiguredError();
    }
  }
}

/** Nest provider registration: binds {@link PAYMENT_PROVIDER} to this class. */
export const placeholderAzBankProviderRegistration = {
  provide: PAYMENT_PROVIDER,
  useClass: PlaceholderAzBankProvider,
};

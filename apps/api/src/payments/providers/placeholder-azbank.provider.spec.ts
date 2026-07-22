import type { Invoice, Payment } from '@prisma/client';
import type { EnvConfig } from '../../core/config';
import { PaymentProviderNotConfiguredError } from '../payment-provider.interface';
import { PlaceholderAzBankProvider } from './placeholder-azbank.provider';

function makeConfig(azbankApiKey: string): EnvConfig {
  return {
    DATABASE_URL: '',
    REDIS_URL: '',
    API_PORT: 3001,
    WEB_ORIGIN: '',
    API_ORIGIN: '',
    SMTP_HOST: '',
    SMTP_PORT: undefined,
    SMTP_USER: '',
    SMTP_PASS: '',
    SMTP_FROM: '',
    GOOGLE_CLIENT_ID: '',
    GOOGLE_CLIENT_SECRET: '',
    VAT_PERCENT: 0,
    AZBANK_API_KEY: azbankApiKey,
  };
}

const fakeInvoice = { id: 'inv_1' } as Invoice;
const fakePayment = { id: 'pay_1', externalRef: 'azbank_x' } as Payment;

describe('PlaceholderAzBankProvider', () => {
  describe('when AZBANK_API_KEY is unset', () => {
    const provider = new PlaceholderAzBankProvider(makeConfig(''));

    it('createPaymentSession throws PaymentProviderNotConfiguredError', async () => {
      await expect(provider.createPaymentSession(fakeInvoice)).rejects.toThrow(
        PaymentProviderNotConfiguredError,
      );
    });

    it('verifyCallback throws PaymentProviderNotConfiguredError', async () => {
      await expect(
        provider.verifyCallback({ externalRef: 'x', status: 'SUCCEEDED' }),
      ).rejects.toThrow(PaymentProviderNotConfiguredError);
    });

    it('refund throws PaymentProviderNotConfiguredError', async () => {
      await expect(provider.refund(fakePayment)).rejects.toThrow(
        PaymentProviderNotConfiguredError,
      );
    });
  });

  describe('when AZBANK_API_KEY is set', () => {
    const provider = new PlaceholderAzBankProvider(makeConfig('test-key'));

    it('createPaymentSession returns a redirectUrl + externalRef', async () => {
      const result = await provider.createPaymentSession(fakeInvoice);
      expect(result.redirectUrl).toContain('http');
      expect(result.externalRef).toContain(fakeInvoice.id);
    });

    it('verifyCallback returns the parsed externalRef/status for a well-formed payload', async () => {
      const result = await provider.verifyCallback({
        externalRef: 'azbank_abc',
        status: 'SUCCEEDED',
      });
      expect(result).toEqual({
        externalRef: 'azbank_abc',
        status: 'SUCCEEDED',
      });
    });

    it('verifyCallback rejects a malformed payload', async () => {
      await expect(provider.verifyCallback({ foo: 'bar' })).rejects.toThrow();
    });

    it('refund resolves REFUNDED', async () => {
      await expect(provider.refund(fakePayment)).resolves.toEqual({
        status: 'REFUNDED',
      });
    });
  });
});

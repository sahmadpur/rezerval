import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { SessionGuard } from '../auth/guards/session.guard';
import { clientIp } from '../auth/util/client-ip';
import { PaymentsService } from './payments.service';

/** AzBank's (future) webhook signature header -- see the header comment on `PlaceholderAzBankProvider`. */
const AZBANK_SIGNATURE_HEADER = 'x-azbank-signature';

@Controller()
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /**
   * Owner-only: starts a payment attempt for one of their business's
   * invoices. Lives here (not on an `invoices.controller.ts`, owned by a
   * parallel task) because this endpoint is entirely about payment
   * provider orchestration.
   */
  @Post('billing/invoices/:id/pay')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionGuard)
  async payInvoice(@Param('id') id: string, @Req() req: Request) {
    return this.payments.payInvoice(id, req.user!.id);
  }

  /** Public webhook -- no session. Authenticity comes from `verifyCallback`. */
  @Post('payments/callback/azbank')
  @HttpCode(HttpStatus.OK)
  async azBankCallback(@Body() payload: unknown, @Req() req: Request) {
    const signatureHeader = req.headers[AZBANK_SIGNATURE_HEADER] as
      string | undefined;
    return this.payments.handleAzBankCallback(
      payload,
      signatureHeader,
      clientIp(req),
    );
  }
}

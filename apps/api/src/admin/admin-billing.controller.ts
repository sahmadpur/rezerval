import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { Roles } from '../auth/guards/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { SessionGuard } from '../auth/guards/session.guard';
import { clientIp } from '../auth/util/client-ip';
import { ZodValidationPipe } from '../core/zod-validation.pipe';
import { AdminBillingService } from './admin-billing.service';
import type {
  CreateAdminBusinessRequest,
  DiscountRequest,
  ExtendTrialRequest,
  ListAdminInvoicesQuery,
} from './admin-billing.schemas';
import {
  createAdminBusinessSchema,
  discountSchema,
  extendTrialSchema,
  listAdminInvoicesQuerySchema,
} from './admin-billing.schemas';
import { DenyImpersonatedGuard } from './guards/deny-impersonated.guard';

/** Same guard stack as `AdminUsersController` -- see its doc comment. */
const ADMIN_GUARDS = [SessionGuard, RolesGuard, DenyImpersonatedGuard] as const;

/**
 * Manual-payment + admin billing powers (Task 4.3): marking invoices paid
 * off-platform, voiding them, extending a trial, applying a discount, and
 * creating a business by hand (test/manual accounts, sales-assisted
 * onboarding). Every route is `SessionGuard` + `RolesGuard`/`@Roles('ADMIN')`
 * + `DenyImpersonatedGuard`, and every mutation is audit-logged by
 * `AdminBillingService`.
 */
@Controller('admin')
@UseGuards(...ADMIN_GUARDS)
@Roles('ADMIN')
export class AdminBillingController {
  constructor(private readonly adminBilling: AdminBillingService) {}

  @Post('invoices/:id/mark-paid')
  @HttpCode(HttpStatus.OK)
  async markInvoicePaid(@Param('id') id: string, @Req() req: Request) {
    return this.adminBilling.markInvoicePaid(id, req.user!.id, clientIp(req));
  }

  @Post('invoices/:id/void')
  @HttpCode(HttpStatus.OK)
  async voidInvoice(@Param('id') id: string, @Req() req: Request) {
    return this.adminBilling.voidInvoice(id, req.user!.id, clientIp(req));
  }

  @Get('invoices')
  @HttpCode(HttpStatus.OK)
  async listInvoices(
    @Query(new ZodValidationPipe(listAdminInvoicesQuerySchema))
    query: ListAdminInvoicesQuery,
  ) {
    return this.adminBilling.listInvoices(query);
  }

  @Post('subscriptions/:id/extend-trial')
  @HttpCode(HttpStatus.OK)
  async extendTrial(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(extendTrialSchema)) dto: ExtendTrialRequest,
    @Req() req: Request,
  ) {
    return this.adminBilling.extendTrial(id, dto, req.user!.id, clientIp(req));
  }

  @Post('subscriptions/:id/discount')
  @HttpCode(HttpStatus.OK)
  async discount(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(discountSchema)) dto: DiscountRequest,
    @Req() req: Request,
  ) {
    return this.adminBilling.setDiscount(id, dto, req.user!.id, clientIp(req));
  }

  @Post('businesses')
  @HttpCode(HttpStatus.CREATED)
  async createBusiness(
    @Body(new ZodValidationPipe(createAdminBusinessSchema))
    dto: CreateAdminBusinessRequest,
    @Req() req: Request,
  ) {
    return this.adminBilling.createBusiness(dto, req.user!.id, clientIp(req));
  }
}

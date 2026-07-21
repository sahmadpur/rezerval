import { randomBytes } from 'crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { addMonths } from 'date-fns';
import {
  BusinessStatus,
  InvoiceStatus,
  Locale,
  PaymentProviderKind,
  PaymentStatus,
  Role,
  SubscriptionStatus,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { bakuDateOf } from '../billing/billing-math';
import { BillingReactivationService } from '../payments/billing-reactivation.service';
import { PrismaService } from '../core/prisma.service';
import { normalizeEmail } from '../auth/util/normalize-email';
import type {
  CreateAdminBusinessRequest,
  DiscountRequest,
  ExtendTrialRequest,
  ListAdminInvoicesQuery,
} from './admin-billing.schemas';

const PAGE_SIZE = 20;
/** Invoice statuses an owner (or admin, on their behalf) can still settle. */
const PAYABLE_STATUSES: InvoiceStatus[] = [
  InvoiceStatus.UNPAID,
  InvoiceStatus.OVERDUE,
];
/** Trial length for an admin-created business's own subscription (Global Constraints: "Trial = 3 calendar months"). */
const TRIAL_MONTHS = 3;

export type AdminInvoiceListItem = {
  id: string;
  number: string;
  status: InvoiceStatus;
  amountAzn: string;
  issuedAt: string;
  dueAt: string | null;
  paidAt: string | null;
  businessPublicName: string;
};

function invoiceNotFoundError(): NotFoundException {
  return new NotFoundException({
    statusCode: 404,
    error: 'Not Found',
    message: 'Invoice not found',
  });
}

function subscriptionNotFoundError(): NotFoundException {
  return new NotFoundException({
    statusCode: 404,
    error: 'Not Found',
    message: 'Subscription not found',
  });
}

/**
 * Turns an arbitrary string into a URL-safe slug base. Not guaranteed
 * unique on its own -- callers append a random suffix (see
 * `AdminBillingService.createBusiness`) rather than looping on collisions,
 * since a fully-deterministic slug isn't a requirement for an
 * admin-created placeholder business.
 */
function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-+|-+$)/g, '');
  return base.length > 0 ? base : 'business';
}

/**
 * Business logic behind `/admin/invoices/*`, `/admin/subscriptions/*`, and
 * `POST /admin/businesses` (Task 4.3). Manual counterpart to the
 * placeholder `PaymentProvider`: everything here is how RezervAl actually
 * gets paid today (bank transfer handled off-platform, an admin then marks
 * the invoice paid) and how staff set up test/manual accounts.
 */
@Injectable()
export class AdminBillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly reactivation: BillingReactivationService,
  ) {}

  /**
   * Records an off-platform payment (bank transfer, cash, etc.) as a
   * `MANUAL` `Payment`, marks the invoice `PAID`, and runs the same
   * reactivation hook the AzBank webhook uses.
   */
  async markInvoicePaid(
    invoiceId: string,
    adminId: string,
    ip: string,
  ): Promise<{ invoiceId: string }> {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id: invoiceId },
    });
    if (!invoice) {
      throw invoiceNotFoundError();
    }
    if (!PAYABLE_STATUSES.includes(invoice.status)) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: `Invoice is not payable in status ${invoice.status}`,
      });
    }

    const paidAt = new Date();
    await this.prisma.$transaction([
      this.prisma.payment.create({
        data: {
          invoiceId: invoice.id,
          provider: PaymentProviderKind.MANUAL,
          status: PaymentStatus.SUCCEEDED,
        },
      }),
      this.prisma.invoice.update({
        where: { id: invoice.id },
        data: {
          status: InvoiceStatus.PAID,
          paidAt,
          markedPaidByAdminId: adminId,
        },
      }),
    ]);

    await this.reactivation.onInvoicePaid(invoice.id);

    await this.audit.log({
      actorId: adminId,
      action: 'admin.invoice.mark_paid',
      targetType: 'Invoice',
      targetId: invoice.id,
      ip,
    });

    return { invoiceId: invoice.id };
  }

  /** Voids an invoice that was never (and now never will be) paid. */
  async voidInvoice(
    invoiceId: string,
    adminId: string,
    ip: string,
  ): Promise<{ invoiceId: string }> {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id: invoiceId },
    });
    if (!invoice) {
      throw invoiceNotFoundError();
    }
    if (!PAYABLE_STATUSES.includes(invoice.status)) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: `Invoice in status ${invoice.status} cannot be voided`,
      });
    }

    await this.prisma.invoice.update({
      where: { id: invoice.id },
      data: { status: InvoiceStatus.VOID },
    });

    await this.audit.log({
      actorId: adminId,
      action: 'admin.invoice.void',
      targetType: 'Invoice',
      targetId: invoice.id,
      ip,
    });

    return { invoiceId: invoice.id };
  }

  /**
   * Pushes `trialEndsAt` forward by `dto.months` calendar months. If the
   * new `trialEndsAt` is still in the future, the subscription is put (or
   * kept) in `TRIAL` -- e.g. reviving a subscription that had already
   * lapsed into `GRACE`/`LOCKED`/`ACTIVE`.
   */
  async extendTrial(
    subscriptionId: string,
    dto: ExtendTrialRequest,
    adminId: string,
    ip: string,
  ): Promise<{
    subscriptionId: string;
    trialEndsAt: string;
    status: SubscriptionStatus;
  }> {
    const subscription = await this.prisma.subscription.findUnique({
      where: { id: subscriptionId },
    });
    if (!subscription) {
      throw subscriptionNotFoundError();
    }

    const trialEndsAt = addMonths(subscription.trialEndsAt, dto.months);
    const status =
      trialEndsAt.getTime() > Date.now()
        ? SubscriptionStatus.TRIAL
        : subscription.status;

    const updated = await this.prisma.subscription.update({
      where: { id: subscription.id },
      data: { trialEndsAt, status },
    });

    await this.audit.log({
      actorId: adminId,
      action: 'admin.subscription.extend_trial',
      targetType: 'Subscription',
      targetId: subscription.id,
      metadata: { months: dto.months },
      ip,
    });

    return {
      subscriptionId: updated.id,
      trialEndsAt: updated.trialEndsAt.toISOString(),
      status: updated.status,
    };
  }

  /** Sets a subscription's standing discount (0..100%, applied by `billing-math.ts#invoiceAmount`). */
  async setDiscount(
    subscriptionId: string,
    dto: DiscountRequest,
    adminId: string,
    ip: string,
  ): Promise<{ subscriptionId: string; discountPercent: number }> {
    const subscription = await this.prisma.subscription.findUnique({
      where: { id: subscriptionId },
    });
    if (!subscription) {
      throw subscriptionNotFoundError();
    }

    const updated = await this.prisma.subscription.update({
      where: { id: subscription.id },
      data: { discountPercent: dto.percent },
    });

    await this.audit.log({
      actorId: adminId,
      action: 'admin.subscription.discount',
      targetType: 'Subscription',
      targetId: subscription.id,
      metadata: { percent: dto.percent },
      ip,
    });

    return {
      subscriptionId: updated.id,
      discountPercent: updated.discountPercent,
    };
  }

  /**
   * Minimal admin-created business: no services/staff/working hours (the
   * self-serve wizard's job), just enough to exist and have a billable
   * subscription. Creates the owner `User` (no password -- OTP login only)
   * when `ownerEmail` isn't already registered; reuses the existing user
   * otherwise, granting them `BUSINESS_OWNER` if they don't already have it.
   *
   * Subscription anchors on *today* (Asia/Baku calendar day):
   * `withTrial` -> `TRIAL`, `trialEndsAt` = now + 3 calendar months;
   * otherwise `ACTIVE`, `trialEndsAt` = now (already elapsed, so the very
   * next billing run invoices it for real). `currentPeriodEnd` = now + 1
   * calendar month either way, matching `InvoicingService`'s own
   * `currentPeriodEnd` semantics.
   */
  async createBusiness(
    dto: CreateAdminBusinessRequest,
    adminId: string,
    ip: string,
  ): Promise<{
    businessId: string;
    subscriptionId: string;
    ownerId: string;
    ownerCreated: boolean;
  }> {
    const email = normalizeEmail(dto.ownerEmail);
    const now = new Date();

    const result = await this.prisma.$transaction(async (tx) => {
      let owner = await tx.user.findUnique({ where: { email } });
      let ownerCreated = false;

      if (!owner) {
        owner = await tx.user.create({
          data: {
            email,
            fullName: email.split('@')[0],
            roles: [Role.BUSINESS_OWNER],
            preferredLanguage: Locale.az,
            profileComplete: true,
          },
        });
        ownerCreated = true;
      } else if (!owner.roles.includes(Role.BUSINESS_OWNER)) {
        owner = await tx.user.update({
          where: { id: owner.id },
          data: { roles: [...owner.roles, Role.BUSINESS_OWNER] },
        });
      }

      const slug = `${slugify(dto.publicName)}-${randomBytes(4).toString('hex')}`;
      const business = await tx.business.create({
        data: {
          ownerId: owner.id,
          slug,
          publicName: dto.publicName,
          legalName: dto.legalName,
          voen: dto.voen,
          legalForm: dto.legalForm,
          category: dto.category,
          contactFullName: owner.fullName,
          phone: '',
          email,
          city: '',
          street: '',
          status: BusinessStatus.ACTIVE,
          isTestAccount: dto.isTestAccount,
        },
      });

      const trialEndsAt = dto.withTrial ? addMonths(now, TRIAL_MONTHS) : now;
      const subscription = await tx.subscription.create({
        data: {
          businessId: business.id,
          plan: dto.plan,
          trialEndsAt,
          billingAnchorDay: bakuDateOf(now).d,
          status: dto.withTrial
            ? SubscriptionStatus.TRIAL
            : SubscriptionStatus.ACTIVE,
          currentPeriodEnd: addMonths(now, 1),
        },
      });

      return { owner, business, subscription, ownerCreated };
    });

    await this.audit.log({
      actorId: adminId,
      action: 'admin.business.create',
      targetType: 'Business',
      targetId: result.business.id,
      metadata: {
        ownerEmail: email,
        plan: dto.plan,
        withTrial: dto.withTrial,
        isTestAccount: dto.isTestAccount,
      },
      ip,
    });

    return {
      businessId: result.business.id,
      subscriptionId: result.subscription.id,
      ownerId: result.owner.id,
      ownerCreated: result.ownerCreated,
    };
  }

  /** Paginated (20/page) invoice listing across every business, optionally filtered by status. */
  async listInvoices(query: ListAdminInvoicesQuery): Promise<{
    items: AdminInvoiceListItem[];
    page: number;
    pageSize: number;
    total: number;
  }> {
    const where = query.status ? { status: query.status } : {};
    const page = query.page ?? 1;

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.invoice.findMany({
        where,
        orderBy: { issuedAt: 'desc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        include: { subscription: { include: { business: true } } },
      }),
      this.prisma.invoice.count({ where }),
    ]);

    return {
      items: rows.map((invoice) => ({
        id: invoice.id,
        number: invoice.number,
        status: invoice.status,
        amountAzn: invoice.amountAzn.toFixed(2),
        issuedAt: invoice.issuedAt.toISOString(),
        dueAt: invoice.dueAt?.toISOString() ?? null,
        paidAt: invoice.paidAt?.toISOString() ?? null,
        businessPublicName: invoice.subscription.business.publicName,
      })),
      page,
      pageSize: PAGE_SIZE,
      total,
    };
  }
}

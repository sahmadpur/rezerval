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
  Prisma,
  PaymentProviderKind,
  PaymentStatus,
  Role,
  SubscriptionStatus,
} from '@prisma/client';
import type { Business, Subscription, User } from '@prisma/client';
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
   *
   * The invoice transition is check-*and*-act: `updateMany` filtered on
   * `status IN PAYABLE_STATUSES` is the only thing that decides whether
   * this call "wins". A double-submit (two sequential mark-paid requests
   * for the same invoice) has its second call see `count === 0` and get a
   * 409 -- exactly one `Payment` row is ever created.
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

    const paidAt = new Date();
    // Invoice-flip + Payment-create stay atomic together (as before this
    // fix); the *status guard* on the flip is what's new -- only one
    // concurrent/duplicate call ever observes `transitioned !== null`.
    const payment = await this.prisma.$transaction(async (tx) => {
      const transitioned = await tx.invoice.updateMany({
        where: { id: invoiceId, status: { in: PAYABLE_STATUSES } },
        data: {
          status: InvoiceStatus.PAID,
          paidAt,
          markedPaidByAdminId: adminId,
        },
      });
      if (transitioned.count === 0) {
        return null;
      }

      return tx.payment.create({
        data: {
          invoiceId: invoice.id,
          provider: PaymentProviderKind.MANUAL,
          status: PaymentStatus.SUCCEEDED,
        },
      });
    });
    if (!payment) {
      throw await this.notPayableConflict(
        invoiceId,
        'is not payable in status',
      );
    }

    await this.audit.log({
      actorId: adminId,
      action: 'admin.invoice.mark_paid',
      targetType: 'Invoice',
      targetId: invoice.id,
      metadata: { priorStatus: invoice.status, paymentId: payment.id },
      ip,
    });

    // Outside the transition above -- a reactivation hiccup must never
    // un-do (or hide the audit trail of) the payment already recorded.
    await this.reactivation.onInvoicePaid(invoice.id);

    return { invoiceId: invoice.id };
  }

  /**
   * Voids an invoice that was never (and now never will be) paid.
   * Same check-*and*-act shape as `markInvoicePaid`: only an
   * `updateMany` filtered on `status IN PAYABLE_STATUSES` decides whether
   * the void applies, so a race against a concurrent mark-paid/webhook
   * can't un-PAID an invoice that just got paid out from under it.
   */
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

    const transitioned = await this.prisma.invoice.updateMany({
      where: { id: invoiceId, status: { in: PAYABLE_STATUSES } },
      data: { status: InvoiceStatus.VOID },
    });
    if (transitioned.count === 0) {
      throw await this.notPayableConflict(
        invoiceId,
        'cannot be voided from status',
      );
    }

    await this.audit.log({
      actorId: adminId,
      action: 'admin.invoice.void',
      targetType: 'Invoice',
      targetId: invoice.id,
      metadata: { priorStatus: invoice.status },
      ip,
    });

    return { invoiceId: invoice.id };
  }

  /**
   * Builds the 409 thrown when a status-guarded `updateMany` matches zero
   * rows -- i.e. the invoice existed at the initial read but is no longer
   * in a payable status by the time the guarded write ran (a concurrent
   * mark-paid/void/webhook won the race, or it was never payable to begin
   * with). Re-reads the invoice for an accurate *current* status in the
   * message rather than trusting the (possibly now-stale) first read.
   */
  private async notPayableConflict(
    invoiceId: string,
    reason: string,
  ): Promise<ConflictException> {
    const current = await this.prisma.invoice.findUnique({
      where: { id: invoiceId },
    });
    return new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      message: `Invoice ${reason} ${current?.status ?? 'UNKNOWN'}`,
    });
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

    let result: {
      owner: User;
      business: Business;
      subscription: Subscription;
      ownerCreated: boolean;
    };
    try {
      result = await this.prisma.$transaction(async (tx) => {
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

        // Explicit pre-check for one-business-per-owner, not just reliance
        // on the DB-level unique constraint on `Business.ownerId`: the
        // shared dev DB already has it (applied by Task 2.1's fix, via the
        // shared Postgres instance), but this worktree's own
        // `schema.prisma`/Prisma Client (Task 2.1 is unmerged in source
        // here) doesn't know about it -- so the P2002 catch below is real
        // defense-in-depth, not merely theoretical, and this pre-check is
        // what gives a clean intentional 409 either way. Without it, a
        // double-submit or a deliberately-reused `ownerEmail` would either
        // 500 (P2002 uncaught) or silently create a second business for the
        // same owner, depending on whether the constraint happens to be
        // present.
        const existingBusiness = await tx.business.findFirst({
          where: { ownerId: owner.id },
        });
        if (existingBusiness) {
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            message: 'This user already owns a business',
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
    } catch (error) {
      if (error instanceof ConflictException) {
        throw error;
      }
      // Defense-in-depth: a concurrent request racing the pre-check above
      // would surface here as P2002 rather than a 500 -- the shared dev DB
      // already enforces this at the DB level (Task 2.1's migration), even
      // though this worktree's own `schema.prisma` doesn't declare it.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          message: 'This user already owns a business',
        });
      }
      throw error;
    }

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

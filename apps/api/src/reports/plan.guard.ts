import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../core/prisma.service';

function premiumRequired(): ForbiddenException {
  return new ForbiddenException({
    statusCode: 403,
    error: 'PREMIUM_REQUIRED',
    message: 'This feature requires the Premium plan',
  });
}

/**
 * Gates premium-only features (reports: Task 5.1 Excel export, Task 5.2 PDF
 * report) on the caller's own business having `Subscription.plan ===
 * 'PREMIUM'`. Must run after `OwnerGuard` (reads `req.business`, attached
 * there).
 *
 * Deliberately keyed on `plan` alone, not `status`: a business that signed
 * up for PREMIUM has `plan === 'PREMIUM'` from day one regardless of
 * whether it's currently on `TRIAL` -- the trial doesn't change *which*
 * plan is recorded, only whether it's being billed yet (see
 * `billing-math.ts`'s `invoiceAmount`, which returns `0.00` while
 * `inTrial` regardless of plan). So:
 *   - `plan: PREMIUM`, any status (incl. TRIAL) -> allowed (this is the
 *     "trial-with-premium unlocks premium features" product decision).
 *   - `plan: STANDARD`, any status (incl. TRIAL) -> 403 `PREMIUM_REQUIRED`.
 * No subscription row at all (shouldn't happen for a real business, but
 * defensively) also 403s rather than throwing.
 */
@Injectable()
export class PremiumGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const business = req.business;
    if (!business) {
      throw premiumRequired();
    }

    const subscription = await this.prisma.subscription.findUnique({
      where: { businessId: business.id },
    });
    if (!subscription || subscription.plan !== 'PREMIUM') {
      throw premiumRequired();
    }

    return true;
  }
}

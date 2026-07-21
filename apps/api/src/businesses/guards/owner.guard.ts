import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../../core/prisma.service';

/**
 * Resolves the calling user's own business onto `req.business`. Must run
 * after `SessionGuard` (reads `req.user`, attached there).
 *
 * A user owns at most one business (Task 2.1: "one business per owner"), so
 * a simple `findFirst` by `ownerId` is enough -- no business at all is a 403
 * (not a 404: the route itself always exists, the caller just isn't
 * authorized to act as a business owner yet).
 */
@Injectable()
export class OwnerGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    if (!req.user) {
      throw new ForbiddenException('Not authenticated');
    }

    const business = await this.prisma.business.findFirst({
      where: { ownerId: req.user.id },
    });
    if (!business) {
      throw new ForbiddenException('No business owned by this user');
    }

    req.business = business;
    return true;
  }
}

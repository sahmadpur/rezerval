import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';

/**
 * Belt-and-braces rejection of any `/admin/*` request made from an
 * impersonated session (`req.session.impersonatedByAdminId` set).
 *
 * In practice `RolesGuard` already blocks most impersonated sessions here
 * (impersonation targets are never `ADMIN`, since `AdminUsersService`
 * refuses to impersonate one -- see `admin-users.service.ts`). This guard
 * exists for the case that check is ever bypassed or a session is otherwise
 * left with both `impersonatedByAdminId` set AND an `ADMIN`-rolled user:
 * it must still be denied. Must run after `SessionGuard` (needs
 * `req.session`), and is intentionally NOT applied to
 * `POST /admin/impersonate/exit` -- that route is the one legitimate
 * `/admin/*` action an impersonated session is allowed to take.
 */
@Injectable()
export class DenyImpersonatedGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (req.session?.impersonatedByAdminId) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        message: 'Impersonated sessions cannot access admin routes',
      });
    }
    return true;
  }
}

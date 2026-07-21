import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { SESSION_COOKIE_NAME } from '../session-cookie';
import { SessionService } from '../session.service';
import { toSessionUser } from '../session-user.mapper';

/**
 * Reads the `rezerval_session` cookie, loads the matching `Session`+`User`,
 * and rejects (401) when: the cookie is missing, the session doesn't
 * exist, it has expired, or the user has since been disabled. On success,
 * attaches `req.user` (the public `SessionUser` shape) and `req.session`
 * (the full `Session` row, incl. `impersonatedByAdminId`) for downstream
 * handlers/guards (see `RolesGuard`).
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const token = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;

    if (!token) {
      throw new UnauthorizedException('Not authenticated');
    }

    const session = await this.sessions.findValid(token);
    if (!session || session.user.isDisabled) {
      throw new UnauthorizedException('Not authenticated');
    }

    req.user = toSessionUser(session.user);
    req.session = session;
    return true;
  }
}

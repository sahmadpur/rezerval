import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Roles } from '../auth/guards/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { SessionGuard } from '../auth/guards/session.guard';
import {
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
} from '../auth/session-cookie';
import { ZodValidationPipe } from '../core/zod-validation.pipe';
import { AdminUsersService } from './admin-users.service';
import type {
  CreateAdminUserRequest,
  ListAdminUsersQuery,
  UpdateAdminUserRequest,
} from './admin-users.schemas';
import {
  createAdminUserSchema,
  listAdminUsersQuerySchema,
  updateAdminUserSchema,
} from './admin-users.schemas';
import { DenyImpersonatedGuard } from './guards/deny-impersonated.guard';

/** `req.ip` is `''`/`undefined` only in contrived test setups; never real traffic. */
function clientIp(req: Request): string {
  return req.ip ?? '';
}

/**
 * All routes but `impersonate/exit` require `SessionGuard` (a valid
 * session) + `RolesGuard`/`@Roles('ADMIN')` (an admin) + `DenyImpersonatedGuard`
 * (not currently impersonating someone). `impersonate/exit` deliberately
 * only needs `SessionGuard` -- see its handler doc for why.
 */
const ADMIN_GUARDS = [SessionGuard, RolesGuard, DenyImpersonatedGuard] as const;

@Controller('admin')
export class AdminUsersController {
  constructor(private readonly adminUsers: AdminUsersService) {}

  @Post('users')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(...ADMIN_GUARDS)
  @Roles('ADMIN')
  async createUser(
    @Body(new ZodValidationPipe(createAdminUserSchema))
    dto: CreateAdminUserRequest,
    @Req() req: Request,
  ) {
    return this.adminUsers.createUser(dto, req.user!.id, clientIp(req));
  }

  @Patch('users/:id')
  @HttpCode(HttpStatus.OK)
  @UseGuards(...ADMIN_GUARDS)
  @Roles('ADMIN')
  async updateUser(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateAdminUserSchema))
    dto: UpdateAdminUserRequest,
    @Req() req: Request,
  ) {
    return this.adminUsers.updateUser(id, dto, req.user!.id, clientIp(req));
  }

  @Get('users')
  @HttpCode(HttpStatus.OK)
  @UseGuards(...ADMIN_GUARDS)
  @Roles('ADMIN')
  async listUsers(
    @Query(new ZodValidationPipe(listAdminUsersQuerySchema))
    query: ListAdminUsersQuery,
  ) {
    return this.adminUsers.listUsers(query);
  }

  // Registered before `impersonate/:userId` -- Nest/Express matches routes
  // in declaration order, and this literal path must win over the dynamic
  // one for the same method+prefix.
  @Post('impersonate/exit')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionGuard)
  async exitImpersonation(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const impersonatedByAdminId = req.session?.impersonatedByAdminId;
    if (!impersonatedByAdminId) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Current session is not impersonated',
      });
    }
    const currentToken = req.cookies?.[SESSION_COOKIE_NAME] as
      string | undefined;
    // Unreachable in practice -- SessionGuard requires this cookie to have
    // resolved a session in the first place -- but keeps this well-typed.
    if (!currentToken) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Current session is not impersonated',
      });
    }

    const result = await this.adminUsers.exitImpersonation(
      currentToken,
      impersonatedByAdminId,
      clientIp(req),
    );

    res.cookie(
      SESSION_COOKIE_NAME,
      result.token,
      sessionCookieOptions(result.expiresAt),
    );
    return { user: result.user };
  }

  @Post('impersonate/:userId')
  @HttpCode(HttpStatus.OK)
  @UseGuards(...ADMIN_GUARDS)
  @Roles('ADMIN')
  async impersonate(
    @Param('userId') userId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.adminUsers.impersonate(
      userId,
      req.user!,
      clientIp(req),
    );

    res.cookie(
      SESSION_COOKIE_NAME,
      result.token,
      sessionCookieOptions(result.expiresAt),
    );
    return { user: result.user, impersonatedBy: result.impersonatedBy };
  }
}

import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type {
  LoginPasswordRequest,
  RegisterCompleteRequest,
  RegisterStartRequest,
  RegisterVerifyRequest,
} from '@rezerval/shared';
import { ZodValidationPipe } from '../core/zod-validation.pipe';
import { AuthService } from './auth.service';
import type {
  LoginOtpCompleteRequest,
  LoginOtpStartRequest,
  PasswordResetCompleteRequest,
  PasswordResetStartRequest,
} from './auth.schemas';
import {
  loginOtpCompleteSchema,
  loginOtpStartSchema,
  loginPasswordSchema,
  passwordResetCompleteSchema,
  passwordResetStartSchema,
  registerCompleteSchema,
  registerStartSchema,
  registerVerifySchema,
} from './auth.schemas';
import { SessionGuard } from './guards/session.guard';
import { SESSION_COOKIE_NAME, sessionCookieOptions } from './session-cookie';

/** `req.ip` is `''`/`undefined` only in contrived test setups; never real traffic. */
function clientIp(req: Request): string {
  return req.ip ?? '';
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register/start')
  @HttpCode(HttpStatus.NO_CONTENT)
  async registerStart(
    @Body(new ZodValidationPipe(registerStartSchema)) dto: RegisterStartRequest,
    @Req() req: Request,
  ): Promise<void> {
    await this.auth.registerStart(dto.email, clientIp(req));
  }

  @Post('register/verify')
  @HttpCode(HttpStatus.OK)
  async registerVerify(
    @Body(new ZodValidationPipe(registerVerifySchema))
    dto: RegisterVerifyRequest,
  ): Promise<{ verified: true }> {
    return this.auth.registerVerify(dto.email, dto.code);
  }

  @Post('register/complete')
  @HttpCode(HttpStatus.OK)
  async registerComplete(
    @Body(new ZodValidationPipe(registerCompleteSchema))
    dto: RegisterCompleteRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.registerComplete(dto, clientIp(req));
    res.cookie(
      SESSION_COOKIE_NAME,
      result.token,
      sessionCookieOptions(result.expiresAt),
    );
    return { user: result.user };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(loginPasswordSchema)) dto: LoginPasswordRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.login(dto, clientIp(req));
    if ('requiresOtp' in result) {
      return result;
    }
    res.cookie(
      SESSION_COOKIE_NAME,
      result.token,
      sessionCookieOptions(result.expiresAt),
    );
    return { user: result.user };
  }

  @Post('login/otp/start')
  @HttpCode(HttpStatus.NO_CONTENT)
  async loginOtpStart(
    @Body(new ZodValidationPipe(loginOtpStartSchema)) dto: LoginOtpStartRequest,
    @Req() req: Request,
  ): Promise<void> {
    await this.auth.loginOtpStart(dto.email, clientIp(req));
  }

  @Post('login/otp/complete')
  @HttpCode(HttpStatus.OK)
  async loginOtpComplete(
    @Body(new ZodValidationPipe(loginOtpCompleteSchema))
    dto: LoginOtpCompleteRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.loginOtpComplete(
      dto.email,
      dto.code,
      dto.rememberMe ?? false,
      clientIp(req),
    );
    res.cookie(
      SESSION_COOKIE_NAME,
      result.token,
      sessionCookieOptions(result.expiresAt),
    );
    return { user: result.user };
  }

  @Post('password-reset/start')
  @HttpCode(HttpStatus.NO_CONTENT)
  async passwordResetStart(
    @Body(new ZodValidationPipe(passwordResetStartSchema))
    dto: PasswordResetStartRequest,
    @Req() req: Request,
  ): Promise<void> {
    await this.auth.passwordResetStart(dto.email, clientIp(req));
  }

  @Post('password-reset/complete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async passwordResetComplete(
    @Body(new ZodValidationPipe(passwordResetCompleteSchema))
    dto: PasswordResetCompleteRequest,
  ): Promise<void> {
    await this.auth.passwordResetComplete(dto.email, dto.code, dto.newPassword);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(SessionGuard)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const token = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (token && req.user) {
      await this.auth.logout(token, req.user.id, clientIp(req));
    }
    res.clearCookie(SESSION_COOKIE_NAME, sessionCookieOptions());
  }

  @Get('me')
  @UseGuards(SessionGuard)
  me(@Req() req: Request) {
    if (!req.user || !req.session) {
      // Unreachable in practice -- SessionGuard throws first -- but keeps
      // this handler well-typed without a non-null assertion.
      throw new UnauthorizedException();
    }
    // `SessionUser` (from `@rezerval/shared`) is frozen to this task, so it
    // can't gain `phone`/`dateOfBirth`/`gender` fields yet -- the shared-type
    // update is deferred to a later pass. In the meantime these extra
    // fields are appended additively onto the plain response object (not
    // onto a `SessionUser`-typed value), which is non-breaking JSON for any
    // client reading the frozen shape. `req.session.user` is the full
    // Prisma `User` row (see `SessionWithUser`), already loaded by
    // `SessionGuard` -- no extra query needed here.
    const fullUser = req.session.user;
    return {
      user: {
        ...req.user,
        phone: fullUser.phone,
        dateOfBirth: fullUser.dateOfBirth
          ? fullUser.dateOfBirth.toISOString().slice(0, 10)
          : null,
        gender: fullUser.gender,
      },
      impersonatedBy: req.session?.impersonatedByAdminId ?? undefined,
    };
  }
}

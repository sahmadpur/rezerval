import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { SessionGuard } from '../auth/guards/session.guard';
import { PrismaService } from '../core/prisma.service';
import { ZodValidationPipe } from '../core/zod-validation.pipe';
import type { UpdateLanguageRequest } from './users.schemas';
import { updateLanguageSchema } from './users.schemas';

/**
 * Minimal `/users` surface for this task: just the self-service language
 * preference the web app's account settings page calls (Task 1.9). Every
 * route here is `SessionGuard`-protected -- there is no "other user" lookup.
 */
@Controller('users')
@UseGuards(SessionGuard)
export class UsersController {
  constructor(private readonly prisma: PrismaService) {}

  @Patch('me/language')
  @HttpCode(HttpStatus.NO_CONTENT)
  async updateLanguage(
    @Body(new ZodValidationPipe(updateLanguageSchema))
    dto: UpdateLanguageRequest,
    @Req() req: Request,
  ): Promise<void> {
    // `req.user` is always set here: SessionGuard throws (401) before this
    // handler runs otherwise.
    await this.prisma.user.update({
      where: { id: req.user!.id },
      data: { preferredLanguage: dto.preferredLanguage },
    });
  }
}

import { Module } from '@nestjs/common';
import { PrismaModule } from '../core/prisma.service';
import { MailerService } from './mailer.service';

@Module({
  imports: [PrismaModule],
  providers: [MailerService],
  exports: [MailerService],
})
export class NotificationsModule {}

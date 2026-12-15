import { Module } from '@nestjs/common';
import { EmailService } from './email.service';
import { AuthEmailOutboxService } from './auth-email-outbox.service';

@Module({ providers: [EmailService, AuthEmailOutboxService], exports: [EmailService, AuthEmailOutboxService] })
export class EmailModule {}

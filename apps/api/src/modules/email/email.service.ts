import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';

export class EmailDeliveryError extends Error {
  constructor(readonly retryable: boolean, message = 'Email delivery failed') { super(message); }
}

@Injectable()
export class EmailService {
  constructor(private readonly config: ConfigService) {}

  assertConfigured(): void {
    if (!this.config.get<string>('RESEND_API_KEY')?.trim() || !this.config.get<string>('RESEND_FROM')?.trim()) {
      throw new EmailDeliveryError(false, 'Email not configured');
    }
  }

  async send(to: string, subject: string, html: string, idempotencyKey: string = randomUUID()): Promise<void> {
    this.assertConfigured();
    const key = this.config.get<string>('RESEND_API_KEY')!;
    const from = this.config.get<string>('RESEND_FROM')!;
    const payload = { from, to, subject, html };
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const { data, error } = await new Resend(key).emails.send(payload, { idempotencyKey: `auth-email/${idempotencyKey}`, signal: AbortSignal.timeout(8000) });
        if (!error && data?.id) return;
        if (error && error.statusCode && error.statusCode >= 400 && error.statusCode < 500 && ![408, 429].includes(error.statusCode)) throw new EmailDeliveryError(false);
      } catch (failure) {
        if (failure instanceof EmailDeliveryError) throw failure;
        // Network uncertainty is safe to retry only with the same idempotency key.
      }
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
    }
    throw new EmailDeliveryError(true);
  }
}

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailDeliveryError, EmailService } from './email.service';

@Injectable()
export class AuthEmailOutboxService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private readonly logger = new Logger(AuthEmailOutboxService.name);
  constructor(private readonly prisma: PrismaService, private readonly email: EmailService) {}

  private key(): Buffer {
    const value = process.env.AUTH_EMAIL_ENCRYPTION_KEY;
    if (!value || !/^[a-f0-9]{64}$/i.test(value)) throw new Error('AUTH_EMAIL_ENCRYPTION_KEY must be independently supplied as 32 hex bytes');
    return Buffer.from(value, 'hex');
  }

  encrypt(token: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
  }

  private decrypt(value: string): string {
    const bytes = Buffer.from(value, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', this.key(), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
  }

  async onModuleInit() {
    if (!process.env.AUTH_PUBLIC_ORIGIN) return;
    this.key(); // Fail closed: no plaintext fallback or stranded jobs after restart.
    this.timer = setInterval(() => { void this.drain(); }, 1000);
    this.timer.unref();
    void this.drain();
  }

  async onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      // ponytail: DB locks order provider acceptance, not inbox arrival; add provider-specific
      // delivery receipts if inbox ordering ever becomes a requirement.
      // Lock the user first: issuance/redemption and delivery share one lock order.
      for (let n = 0; n < 20; n++) {
        const processed = await this.prisma.$transaction(async tx => {
          const candidates = await tx.$queryRaw<{ id: number; user_id: number }[]>`
            SELECT pending."id", u."id" AS "user_id" FROM "usuarios" u
            JOIN LATERAL (
              SELECT "id", "next_attempt_at" FROM "auth_email_outbox"
              WHERE "user_id" = u."id" AND "delivered_at" IS NULL AND "failed_at" IS NULL
              ORDER BY "id" LIMIT 1
            ) pending ON (pending."next_attempt_at" IS NULL OR pending."next_attempt_at" <= NOW())
            ORDER BY pending."id" LIMIT 1 FOR UPDATE OF u SKIP LOCKED`;
          const candidate = candidates[0];
          if (!candidate) return false;
          const rows = await tx.$queryRaw<{ id: number }[]>`
            SELECT "id" FROM "auth_email_outbox" WHERE "id" = ${candidate.id} AND "delivered_at" IS NULL AND "failed_at" IS NULL
            AND ("next_attempt_at" IS NULL OR "next_attempt_at" <= NOW()) FOR UPDATE SKIP LOCKED`;
          if (!rows[0]) return true;
          const job = await tx.authEmailOutbox.findUniqueOrThrow({ where: { id: candidate.id }, include: { token: true, user: true } });
          const token = job.token;
          if (!job.user.ativo || token.consumedAt || token.expiresAt <= new Date() || job.user.credentialVersion !== token.credentialVersion ||
              (token.purpose === 'EMAIL_VERIFY' && (!job.user.emailVerificationRequired || job.user.emailVerifiedAt || job.user.email !== token.email)) ||
              (token.purpose === 'RESET' && (!job.user.aprovado || job.user.email !== token.email)) ||
              (token.purpose === 'EMAIL_CHANGE' && !job.user.aprovado)) {
            await tx.authEmailOutbox.delete({ where: { id: job.id } });
            return true;
          }
          const raw = this.decrypt(job.ciphertext);
          const url = `${job.origin}${job.path}?token=${encodeURIComponent(raw)}`;
          try {
            const registration = token.purpose === 'EMAIL_VERIFY' && job.subject === 'Confirme seu e-mail no Gestão Kaizen';
            const subject = registration ? 'Confirme seu e-mail no Gestão Kaizen' : job.subject;
            const html = registration
              ? `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#172033;line-height:1.5"><h1 style="font-size:24px">Gestão Kaizen</h1><p>Seu cadastro no Gestão Kaizen está quase pronto. Confirme seu e-mail para continuar.</p><p><a href="${url}" style="display:inline-block;background:#153e75;color:#fff;padding:14px 20px;border-radius:6px;text-decoration:none;font-weight:bold">Confirmar meu e-mail</a></p><p><a href="${url}">Abrir confirmação no navegador</a></p><p>Se o link expirar, solicite outro na página de cadastro.</p><p>Se você não solicitou este cadastro, pode ignorar esta mensagem.</p></div>`
              : `<p>Use este link para confirmar sua solicitação:</p><p><a href="${url}">${url}</a></p>`;
            await this.email.send(job.address, subject, html, `credential-${job.id}`);
          } catch (failure) {
            const attempts = job.attempts + 1;
            if ((failure instanceof EmailDeliveryError && !failure.retryable) || attempts >= 5) {
              await tx.authEmailOutbox.update({ where: { id: job.id }, data: { attempts, failedAt: new Date(), ciphertext: '' } });
              this.logger.warn('Account email delivery stopped');
            } else {
              await tx.authEmailOutbox.update({ where: { id: job.id }, data: { attempts, nextAttemptAt: new Date(Date.now() + 5000 * 2 ** (attempts - 1)) } });
              this.logger.warn('Account email delivery pending retry');
            }
            return true;
          }
          await tx.authEmailOutbox.update({ where: { id: job.id }, data: { deliveredAt: new Date(), ciphertext: '' } });
          return true;
        }, { timeout: 45000 });
        if (!processed) break;
      }
    } catch {
      // Retry after restart or next poll; never log the provider error, address, link, or token.
      this.logger.warn('Account email delivery pending retry');
    } finally { this.running = false; }
  }
}

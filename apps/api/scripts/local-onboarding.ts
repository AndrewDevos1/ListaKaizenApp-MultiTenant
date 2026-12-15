// Synthetic local-only mail capture for manual onboarding homologation.
import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { EmailService } from '../src/modules/email/email.service';

async function main() {
  const url = new URL(process.env.DATABASE_URL || 'postgresql://invalid/');
  if (url.hostname !== '127.0.0.1' || url.port !== '55492' || url.pathname !== '/kaizen_onboarding_local' || url.username !== 'postgres' || url.search) {
    throw new Error('Only disposable local PostgreSQL 127.0.0.1:55492/kaizen_onboarding_local is permitted');
  }
  process.env.AUTH_PUBLIC_ORIGIN = 'https://synthetic.example.invalid';
  process.env.AUTH_EMAIL_ENCRYPTION_KEY = randomBytes(32).toString('hex');
  process.env.JWT_SECRET = randomBytes(48).toString('hex');
  const apiPort = process.env.ONBOARDING_API_PORT === '3003' ? 3003 : 3001;
  const webPort = apiPort === 3003 ? 3004 : 3000;
  const messages: { to: string; link: string }[] = [];
  const mail = {
    assertConfigured: () => undefined,
    send: async (to: string, _subject: string, html: string) => {
      if (!to.toLowerCase().endsWith('@example.invalid')) throw new Error('Only synthetic recipients permitted');
      const link = html.match(/https:\/\/synthetic\.example\.invalid\/verify-email\?token=[a-f0-9]{64}/)?.[0];
      if (!link) throw new Error('Unexpected synthetic email');
      messages.push({ to, link: link.replace('https://synthetic.example.invalid', `http://127.0.0.1:${webPort}`) });
    },
  };
  const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(EmailService).useValue(mail).compile();
  const app = module.createNestApplication({ logger: ['error', 'warn'] });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.enableCors({ origin: [`http://localhost:${webPort}`, `http://127.0.0.1:${webPort}`], credentials: true });
  app.getHttpAdapter().getInstance().get('/__test/mail', (_req: unknown, res: { json: (body: unknown) => void }) => res.json(messages));
  await app.listen(apiPort, '127.0.0.1');
  console.log(`Synthetic API on http://127.0.0.1:${apiPort}; mailbox /__test/mail`);
}

void main().catch(error => { console.error('Synthetic API failed:', error.message); process.exitCode = 1; });

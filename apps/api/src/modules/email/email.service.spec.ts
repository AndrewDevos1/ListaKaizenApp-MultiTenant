import { ConfigService } from '@nestjs/config';
import { EmailDeliveryError, EmailService } from './email.service';
import { AuthEmailOutboxService } from './auth-email-outbox.service';
import { PrismaService } from '../../prisma/prisma.service';
import { isDisposableTestDatabaseUrl } from '../../../test/disposable-test-db';

// Run only against an explicitly named disposable local database.
const dbTest = isDisposableTestDatabaseUrl(process.env.TEST_DATABASE_URL) ? test : test.skip;
dbTest('PostgreSQL skips a locked user without overtaking its earlier pending job', async () => {
  const { Client } = require('pg') as { Client: new (options: { connectionString: string }) => any };
  const first = new Client({ connectionString: process.env.TEST_DATABASE_URL! });
  const second = new Client({ connectionString: process.env.TEST_DATABASE_URL! });
  const schema = `outbox_lock_${process.pid}_${Date.now()}`;
  await first.connect();
  await second.connect();
  try {
    await first.query(`CREATE SCHEMA "${schema}"`);
    await first.query(`CREATE TABLE "${schema}".usuarios (id integer PRIMARY KEY)`);
    await first.query(`CREATE TABLE "${schema}".auth_email_outbox (id integer PRIMARY KEY, user_id integer REFERENCES "${schema}".usuarios(id), delivered_at timestamp, failed_at timestamp, next_attempt_at timestamp)`);
    await first.query(`INSERT INTO "${schema}".usuarios VALUES (1),(2)`);
    await first.query(`INSERT INTO "${schema}".auth_email_outbox (id,user_id) VALUES (1,1),(2,1),(3,2)`);
    const { service, tx } = outboxHarness(new EmailDeliveryError(false));
    await service.drain();
    const selection = tx.$queryRaw.mock.calls[0][0].join(' ');
    await first.query('BEGIN');
    await first.query(`SET LOCAL search_path TO "${schema}"`);
    await first.query('SELECT id FROM usuarios WHERE id = 1 FOR UPDATE');
    await second.query('BEGIN');
    await second.query(`SET LOCAL search_path TO "${schema}"`);
    await second.query("SET LOCAL lock_timeout = '750ms'");
    expect((await second.query(selection)).rows).toEqual([{ id: 3, user_id: 2 }]);
    await second.query('ROLLBACK');
    await first.query('ROLLBACK');
    await first.query(`UPDATE "${schema}".auth_email_outbox SET next_attempt_at = NOW() + INTERVAL '1 hour' WHERE id = 1`);
    await second.query('BEGIN');
    await second.query(`SET LOCAL search_path TO "${schema}"`);
    expect((await second.query(selection)).rows).toEqual([{ id: 3, user_id: 2 }]);
    await second.query('ROLLBACK');
  } finally {
    await second.query('ROLLBACK').catch(() => undefined);
    await first.query('ROLLBACK').catch(() => undefined);
    await first.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await Promise.all([first.end(), second.end()]);
  }
});

const job = () => ({ id: 1, userId: 2, ciphertext: 'encrypted', address: 'test@example.org', subject: 'Test', origin: 'https://example.org', path: '/verify', attempts: 0,
  user: { ativo: true, aprovado: true, credentialVersion: 0, emailVerificationRequired: true, emailVerifiedAt: null, email: 'test@example.org' },
  token: { purpose: 'EMAIL_VERIFY', consumedAt: null, expiresAt: new Date(Date.now() + 60000), credentialVersion: 0, email: 'test@example.org' } });
const outboxHarness = (failure: Error, attempts = 0) => {
  const update = jest.fn().mockResolvedValue(undefined);
  const tx = { $queryRaw: jest.fn().mockResolvedValueOnce([{ id: 1, user_id: 2 }]).mockResolvedValueOnce([{ id: 1 }]),
    authEmailOutbox: { findUniqueOrThrow: jest.fn().mockResolvedValue({ ...job(), attempts }), update, delete: jest.fn() } };
  const prisma = { $transaction: jest.fn(async (callback: (tx: unknown) => Promise<unknown>, _options?: { timeout: number }) => callback(tx)) };
  const sender = { send: jest.fn().mockRejectedValue(failure) };
  const service = new AuthEmailOutboxService(prisma as unknown as PrismaService, sender as unknown as EmailService);
  // Stub only decryption; the transactional dispatch and provider result remain exercised.
  (service as any).decrypt = () => 'synthetic-token';
  return { service, update, prisma, sender, tx };
};

test('outbox skips locked users before choosing the oldest pending job per user', async () => {
  const { service, tx, sender } = outboxHarness(new EmailDeliveryError(false));
  await service.drain();
  const selection = tx.$queryRaw.mock.calls[0][0].join(' ');
  expect(selection).toMatch(/FOR UPDATE OF u SKIP LOCKED/i);
  expect(selection).toMatch(/JOIN LATERAL[\s\S]*ORDER BY "id" LIMIT 1/i);
  expect(selection).toMatch(/ORDER BY pending\."id" LIMIT 1/i);
  expect(selection.indexOf('"next_attempt_at" <= NOW()')).toBeGreaterThan(selection.indexOf('ORDER BY "id" LIMIT 1'));
  expect(tx.$queryRaw.mock.calls).toHaveLength(3); // Next poll; no blocking user-lock statement.
  expect(sender.send).toHaveBeenCalledTimes(1);
});

test.each(['Confirme seu e-mail no Gestão Kaizen', 'Confirme seu e-mail'])('EMAIL_VERIFY uses one button template regardless of old subject: %s', async oldSubject => {
  const { service, tx, sender } = outboxHarness(new EmailDeliveryError(false));
  tx.authEmailOutbox.findUniqueOrThrow.mockResolvedValue({ ...job(), subject: oldSubject });
  await service.drain();
  expect(sender.send).toHaveBeenCalledTimes(1);
  const [address, subject, html] = sender.send.mock.calls[0];
  expect(address).toBe('test@example.org');
  expect(subject).toBe('Confirme seu e-mail no Gestão Kaizen');
  expect(html).toContain('Confirme seu e-mail para continuar no Gestão Kaizen.');
  expect(html).toContain('Confirmar meu e-mail');
  expect(html).toContain('Abrir confirmação no navegador');
  expect(html).toContain('href="https://example.org/verify?token=synthetic-token"');
  expect(html).not.toContain('>https://example.org/verify?token=');
});

test.each(['RESET', 'EMAIL_CHANGE'])('%s preserves its subject and generic link', async purpose => {
  const { service, tx, sender } = outboxHarness(new EmailDeliveryError(false));
  tx.authEmailOutbox.findUniqueOrThrow.mockResolvedValue({ ...job(), subject: 'Other purpose', token: { ...job().token, purpose } });
  await service.drain();
  expect(sender.send).toHaveBeenCalledWith('test@example.org', 'Other purpose', expect.stringContaining('>https://example.org/verify?token=synthetic-token</a>'), 'credential-1');
  expect(sender.send.mock.calls[0][2]).not.toContain('Confirmar meu e-mail');
});

test('outbox permanently rejects provider failure, clearing encrypted token', async () => {
  const { service, update, sender } = outboxHarness(new EmailDeliveryError(false));
  await service.drain();
  expect(sender.send).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenCalledWith({ where: { id: 1 }, data: expect.objectContaining({ failedAt: expect.any(Date), ciphertext: '' }) });
});

test('outbox bounds transient attempts and backs off', async () => {
  const { service, update } = outboxHarness(new EmailDeliveryError(true), 4);
  await service.drain();
  expect(update).toHaveBeenCalledWith({ where: { id: 1 }, data: expect.objectContaining({ attempts: 5, failedAt: expect.any(Date), ciphertext: '' }) });
});

test('outbox reserves enough transaction time for all provider attempts', async () => {
  const { service, prisma } = outboxHarness(new EmailDeliveryError(true));
  await service.drain();
  expect(prisma.$transaction.mock.calls[0][1]!.timeout).toBeGreaterThan(24750);
  expect(prisma.$transaction.mock.calls[0][1]!.timeout).toBeGreaterThan(30000);
});

test('outbox retries transient failures with exponential delay', async () => {
  const { service, update } = outboxHarness(new EmailDeliveryError(true), 2);
  const before = Date.now();
  await service.drain();
  expect(update).toHaveBeenCalledWith({ where: { id: 1 }, data: expect.objectContaining({ attempts: 3, nextAttemptAt: expect.any(Date) }) });
  expect(update.mock.calls[0][0].data.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(before + 20000);
});

test('provider permanent failure is distinguishable without exposing provider details', async () => {
  send.mockResolvedValue({ data: null, error: { statusCode: 400, message: 'synthetic-secret' } });
  await expect(new EmailService(config(settings)).send('recipient@example.org', 'Assunto', '<p>Link</p>'))
    .rejects.toMatchObject({ retryable: false, message: 'Email delivery failed' });
});

test('unknown provider status retries instead of treating uncertain response as definitive', async () => {
  send.mockResolvedValueOnce({ data: null, error: { message: 'unknown' } })
    .mockResolvedValueOnce({ data: { id: 'email-123' }, error: null });
  await new EmailService(config(settings)).send('recipient@example.org', 'Assunto', '<p>Link</p>');
  expect(send).toHaveBeenCalledTimes(2);
});

test('provider 408 retries with the same idempotency key', async () => {
  jest.useFakeTimers();
  try {
    send.mockResolvedValueOnce({ data: null, error: { statusCode: 408 } })
      .mockResolvedValueOnce({ data: { id: 'email-123' }, error: null });
    const operation = new EmailService(config(settings)).send('recipient@example.org', 'Assunto', '<p>Link</p>');
    await jest.runAllTimersAsync();
    await expect(operation).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][1].idempotencyKey).toEqual(send.mock.calls[1][1].idempotencyKey);
  } finally { jest.useRealTimers(); }
});

test('provider 501 retries as server-side failure', async () => {
  send.mockResolvedValueOnce({ data: null, error: { statusCode: 501 } })
    .mockResolvedValueOnce({ data: { id: 'email-123' }, error: null });
  await new EmailService(config(settings)).send('recipient@example.org', 'Assunto', '<p>Link</p>');
  expect(send).toHaveBeenCalledTimes(2);
});

test('provider transient exhaustion remains retryable', async () => {
  jest.useFakeTimers();
  try {
    send.mockResolvedValue({ data: null, error: { statusCode: 503 } });
    const operation = new EmailService(config(settings)).send('recipient@example.org', 'Assunto', '<p>Link</p>');
    const assertion = expect(operation).rejects.toMatchObject({ retryable: true });
    await jest.runAllTimersAsync();
    await assertion;
    expect(send).toHaveBeenCalledTimes(3);
  } finally { jest.useRealTimers(); }
});


const send = jest.fn();
jest.mock('resend', () => ({ Resend: jest.fn().mockImplementation(() => ({ emails: { send } })) }));

const config = (values: Record<string, string>) => ({
  get: (name: string) => values[name],
}) as ConfigService;
const settings = { RESEND_API_KEY: 'test-key', RESEND_FROM: 'Kaizen <mail@example.org>' };

beforeEach(() => send.mockReset());

test('send uses configured sender, checks provider ID, and omits credential content from results', async () => {
  send.mockResolvedValue({ data: { id: 'email-123' }, error: null });
  const service = new EmailService(config(settings));
  await expect(service.send('recipient@example.org', 'Recuperação', '<p>Link</p>')).resolves.toBeUndefined();
  expect(send).toHaveBeenCalledWith({
    from: settings.RESEND_FROM,
    to: 'recipient@example.org',
    subject: 'Recuperação',
    html: '<p>Link</p>',
  }, expect.objectContaining({ idempotencyKey: expect.stringMatching(/^auth-email\//), signal: expect.any(AbortSignal) }));
});

test('send never silently succeeds on provider rejection', async () => {
  send.mockResolvedValue({ data: null, error: { statusCode: 400, message: 'Invalid sender' } });
  await expect(new EmailService(config(settings)).send('recipient@example.org', 'Assunto', '<p>Link</p>'))
    .rejects.toThrow('Email delivery failed');
  expect(send).toHaveBeenCalledTimes(1);
});

test('send retries a transient provider error with the same idempotency key', async () => {
  jest.useFakeTimers();
  try {
    send.mockResolvedValueOnce({ data: null, error: { statusCode: 429 } })
      .mockResolvedValueOnce({ data: { id: 'email-123' }, error: null });
    const operation = new EmailService(config(settings)).send('recipient@example.org', 'Assunto', '<p>Link</p>');
    await jest.runAllTimersAsync();
    await expect(operation).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][1].idempotencyKey).toEqual(send.mock.calls[1][1].idempotencyKey);
    expect(send.mock.calls[0][1].idempotencyKey).toMatch(/^auth-email\//);
  } finally { jest.useRealTimers(); }
});

test('send refuses missing credentials before any network request', async () => {
  await expect(new EmailService(config({ RESEND_FROM: settings.RESEND_FROM }))
    .send('recipient@example.org', 'Assunto', '<p>Link</p>')).rejects.toThrow('Email not configured');
  expect(send).not.toHaveBeenCalled();
});

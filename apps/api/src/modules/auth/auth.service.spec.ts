import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthService } from './auth.service';
import { EmailService } from '../email/email.service';
import { ConfigService } from '@nestjs/config';

it.each(['RESEND_API_KEY', 'RESEND_FROM'])('does not consume invite or create account when %s is missing', async missing => {
  const config = { RESEND_API_KEY: 'synthetic-key', RESEND_FROM: 'Kaizen <mail@example.invalid>' };
  delete (config as Record<string, string | undefined>)[missing];
  const email = new EmailService({ get: (name: string) => (config as Record<string, string | undefined>)[name] } as ConfigService);
  const prisma = { $transaction: jest.fn() } as any;
  const service = new AuthService(prisma, {} as any, email, outbox() as any);
  const previous = process.env.AUTH_PUBLIC_ORIGIN;
  process.env.AUTH_PUBLIC_ORIGIN = 'https://synthetic.example.invalid';
  try {
    await expect(service.register({ nome: 'Ana', email: 'ana@example.invalid', senha: 'password123', conviteToken: 'single-use-invite' }))
      .rejects.toEqual(new BadRequestException('Envio de credenciais indisponível'));
    expect(prisma.$transaction).not.toHaveBeenCalled();
  } finally { if (previous === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = previous; }
});

it('keeps recovery response neutral and does not issue tokens without mail configuration', async () => {
  const email = new EmailService({ get: () => undefined } as unknown as ConfigService);
  const user = { id: 2, email: 'a@test.local', credentialVersion: 0, ativo: true, aprovado: true };
  const prisma = { $executeRaw: jest.fn(), $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]), usuario: { findMany: jest.fn().mockResolvedValue([user]) }, $transaction: jest.fn() } as any;
  const previous = process.env.AUTH_PUBLIC_ORIGIN;
  process.env.AUTH_PUBLIC_ORIGIN = 'https://synthetic.example.invalid';
  try {
    await expect(new AuthService(prisma, {} as any, email, outbox() as any).forgotPassword(user.email, '192.0.2.1'))
      .resolves.toEqual({ message: 'Se a conta existir, enviaremos instruções.' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  } finally { if (previous === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = previous; }
});


const outbox = (drain = jest.fn().mockResolvedValue(undefined)) => ({ encrypt: jest.fn().mockReturnValue('encrypted-token'), drain });

describe('AuthService', () => {
  it('rejects direct profile email changes', async () => {
    const prisma = { usuario: { findUnique: jest.fn().mockResolvedValue({ id: 2, email: 'old@test.local' }), update: jest.fn() } } as any;
    const service = new AuthService(prisma, {} as any);
    await expect(service.updateProfile(2, { nome: 'A', email: 'new@test.local' })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.usuario.update).not.toHaveBeenCalled();
  });

  it('does not allow profile username to shadow another account email', async () => {
    const tx = { $executeRaw: jest.fn(), usuario: {
      findFirst: jest.fn().mockResolvedValue({ id: 3, email: 'owner@example.invalid' }), update: jest.fn(),
    } };
    const prisma = { usuario: {
      findUnique: jest.fn().mockResolvedValue({ id: 2, email: 'own@example.invalid', username: null }),
    }, $transaction: jest.fn(async callback => callback(tx)) } as any;
    await expect(new AuthService(prisma, {} as any).updateProfile(2, { nome: 'A', email: 'own@example.invalid', username: 'OWNER@example.invalid' }))
      .rejects.toThrow('Username já em uso');
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.usuario.update).not.toHaveBeenCalled();
  });

  it('rejects impersonated password changes and rotates credentials atomically', async () => {
    const tx = { usuario: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) }, credentialToken: { updateMany: jest.fn() }, impersonationSession: { updateMany: jest.fn() } };
    const prisma = { usuario: { findUnique: jest.fn().mockResolvedValue({ id: 2, email: 'a@test.local', senha: await require('bcrypt').hash('oldpassword', 4), credentialVersion: 3 }) }, $transaction: jest.fn(async cb => cb(tx)) } as any;
    const service = new AuthService(prisma, {} as any);
    await expect(service.changePassword(2, { senhaAtual: 'oldpassword', novaSenha: 'newpassword' }, true)).rejects.toThrow();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    await service.changePassword(2, { senhaAtual: 'oldpassword', novaSenha: 'newpassword' });
    expect(tx.usuario.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: 2, credentialVersion: 3 }), data: expect.objectContaining({ credentialVersion: { increment: 1 } }) }));
    expect(tx.credentialToken.updateMany).toHaveBeenCalled();
    expect(tx.impersonationSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ OR: [{ operatorId: 2 }, { targetUserId: 2 }] }) }));
  });

  it('rejects login when an exact username conflicts with a case-insensitive email', async () => {
    const prisma = { usuario: { findMany: jest.fn().mockResolvedValue([{ id: 1 }, { id: 2 }]) } } as any;
    await expect(new AuthService(prisma, {} as any).login({ email: 'Ana@example.invalid', senha: 'synthetic' }))
      .rejects.toThrow('Credenciais inválidas');
    expect(prisma.usuario.findMany).toHaveBeenCalledWith({
      where: { OR: [{ email: { equals: 'Ana@example.invalid', mode: 'insensitive' } }, { username: 'Ana@example.invalid' }] },
      take: 2,
    });
  });

  it('blocks login for newly registered unverified users, not legacy accounts', async () => {
    const user = { id: 2, email: 'a@test.local', senha: await require('bcrypt').hash('password123', 4), ativo: true, aprovado: true, role: 'COLLABORATOR', emailVerificationRequired: true, emailVerifiedAt: null };
    const prisma = { usuario: { findMany: jest.fn().mockResolvedValue([user]) } } as any;
    const service = new AuthService(prisma, { sign: jest.fn().mockReturnValue('jwt') } as any);
    await expect(service.login({ email: user.email, senha: 'password123' })).rejects.toThrow();
    user.emailVerificationRequired = false;
    jest.spyOn(service.sessions, 'open').mockResolvedValue({ id: 'synthetic' } as any);
    await expect(service.login({ email: user.email, senha: 'password123' })).resolves.toHaveProperty('accessToken', 'jwt');
  });

  it('returns email verification state in profile', async () => {
    const verified = new Date('2026-12-11T12:00:00Z');
    const prisma = { usuario: { findUnique: jest.fn().mockResolvedValue({ id: 2, email: 'a@test.local', emailVerifiedAt: verified, emailVerificationRequired: true, ativo: true, aprovado: true, role: 'COLLABORATOR', restaurante: null }) } } as any;
    await expect(new AuthService(prisma, {} as any).getProfile(2)).resolves.toMatchObject({ emailVerifiedAt: verified, emailVerificationRequired: true });
    prisma.usuario.findUnique.mockResolvedValue({ id: 2, email: 'a@test.local', emailVerifiedAt: null, emailVerificationRequired: false, ativo: true, aprovado: true, role: 'COLLABORATOR', restaurante: null });
    await expect(new AuthService(prisma, {} as any).getProfile(2)).resolves.toMatchObject({ emailVerifiedAt: null, emailVerificationRequired: false });
  });

  it('rejects insecure local recovery origins', async () => {
    const previous = process.env.AUTH_PUBLIC_ORIGIN;
    process.env.AUTH_PUBLIC_ORIGIN = 'http://localhost:3000';
    const prisma = { usuario: { findUnique: jest.fn().mockResolvedValue({ id: 2, email: 'a@test.local', ativo: true, credentialVersion: 0, emailVerifiedAt: null }) }, $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]), $transaction: jest.fn() } as any;
    try {
      await new AuthService(prisma, {} as any, { send: jest.fn() } as any).requestVerification('a@test.local', '192.0.2.1');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    } finally { if (previous === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = previous; }
  });

  it('does not issue recovery for ambiguous case-insensitive emails', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]), $executeRaw: jest.fn(), usuario: { findMany: jest.fn().mockResolvedValue([{ id: 2 }, { id: 3 }]) }, $transaction: jest.fn() } as any;
    const response = await new AuthService(prisma, {} as any).forgotPassword('Ana@example.invalid', '192.0.2.1');
    expect(response).toEqual({ message: 'Se a conta existir, enviaremos instruções.' });
    expect(prisma.usuario.findMany).toHaveBeenCalledWith({ where: { OR: [{ email: { equals: 'Ana@example.invalid', mode: 'insensitive' } }, { username: 'Ana@example.invalid' }] }, take: 2 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('returns generic recovery response without sending to unknown accounts', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]), usuario: { findMany: jest.fn().mockResolvedValue([]) } } as any;
    const email = { send: jest.fn() };
    const service = new AuthService(prisma, {} as any, email as any);
    await expect(service.forgotPassword('unknown@test.local', '192.0.2.1')).resolves.toEqual({ message: 'Se a conta existir, enviaremos instruções.' });
    expect(email.send).not.toHaveBeenCalled();
  });

  it('does not wait for mail provider before returning forgot-password response', async () => {
    const previous = process.env.AUTH_PUBLIC_ORIGIN;
    process.env.AUTH_PUBLIC_ORIGIN = 'https://example.test';
    const drain = jest.fn(() => new Promise<void>(() => {}));
    const tx = { $queryRaw: jest.fn(), usuario: { findUnique: jest.fn().mockResolvedValue({ id: 2, email: 'a@test.local', ativo: true, aprovado: true, credentialVersion: 0 }) }, credentialToken: { create: jest.fn().mockResolvedValue({ id: 12 }) }, authEmailOutbox: { create: jest.fn() } };
    const prisma = { $executeRaw: jest.fn().mockResolvedValue(0), $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]), usuario: { findMany: jest.fn().mockResolvedValue([{ id: 2, email: 'a@test.local', ativo: true, aprovado: true, credentialVersion: 0 }]) }, $transaction: jest.fn(async cb => cb(tx)) } as any;
    try {
      await expect(Promise.race([new AuthService(prisma, {} as any, {} as any, outbox(drain) as any).forgotPassword('a@test.local', '192.0.2.1'), new Promise(resolve => setTimeout(() => resolve('timed out'), 900))]))
        .resolves.toEqual({ message: 'Se a conta existir, enviaremos instruções.' });
      expect(tx.authEmailOutbox.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tokenId: 12, ciphertext: 'encrypted-token' }) }));
      expect(drain).toHaveBeenCalledTimes(1);
    } finally { if (previous === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = previous; }
  });

  it('does not spend global recovery quota when this IP is blocked', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ count: 11 }]), $executeRaw: jest.fn().mockResolvedValue(0), usuario: { findUnique: jest.fn() } } as any;
    await new AuthService(prisma, {} as any).forgotPassword('a@test.local', '192.0.2.1');
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw.mock.calls[0][1]).toMatch(/^forgot:ip:/);
    expect(prisma.usuario.findUnique).not.toHaveBeenCalled();
  });

  it('does not spend verification global quota when this IP is blocked', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ count: 11 }]), $executeRaw: jest.fn().mockResolvedValue(0), usuario: { findUnique: jest.fn() } } as any;
    await new AuthService(prisma, {} as any).requestVerification('a@test.local', '192.0.2.1');
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw.mock.calls[0][1]).toMatch(/^verify-request:ip:/);
    expect(prisma.usuario.findUnique).not.toHaveBeenCalled();
  });

  it('queues verification without consuming prior links or logging token', async () => {
    const previous = process.env.AUTH_PUBLIC_ORIGIN;
    process.env.AUTH_PUBLIC_ORIGIN = 'https://example.test';
    const tx = { $queryRaw: jest.fn(), usuario: { findUnique: jest.fn().mockResolvedValue({ id: 2, email: 'a@test.local', credentialVersion: 0, ativo: true, emailVerificationRequired: true, emailVerifiedAt: null }) }, credentialToken: { updateMany: jest.fn(), create: jest.fn().mockResolvedValue({ id: 12 }) }, authEmailOutbox: { create: jest.fn() } };
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]), usuario: { findUnique: jest.fn().mockResolvedValue({ id: 2, email: 'a@test.local', credentialVersion: 0, ativo: true, emailVerificationRequired: true, emailVerifiedAt: null }) }, credentialToken: { updateMany: jest.fn() }, $transaction: jest.fn(async cb => cb(tx)) } as any;
    const drain = jest.fn().mockResolvedValue(undefined);
    const warn = jest.spyOn(require('@nestjs/common').Logger, 'warn').mockImplementation(() => {});
    try {
      await new AuthService(prisma, {} as any, {} as any, outbox(drain) as any).requestVerification('a@test.local', '192.0.2.1');
      await new Promise(resolve => setImmediate(resolve));
      expect(tx.credentialToken.updateMany).not.toHaveBeenCalled();
      expect(tx.credentialToken.create).toHaveBeenCalledTimes(1);
      expect(tx.authEmailOutbox.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tokenId: 12, ciphertext: 'encrypted-token' }) }));
      expect(drain).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls.flat().join(' ')).not.toMatch(/provider secret|a@test\.local|[a-f0-9]{64}/);
      expect(warn).not.toHaveBeenCalled();
    } finally { warn.mockRestore(); if (previous === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = previous; }
  });

  it('queues concurrent verification links without retiring previous tokens', async () => {
    const previous = process.env.AUTH_PUBLIC_ORIGIN;
    process.env.AUTH_PUBLIC_ORIGIN = 'https://example.test';
    const user = { id: 2, email: 'a@test.local', credentialVersion: 0, ativo: true, emailVerificationRequired: true, emailVerifiedAt: null };
    let nextId = 0;
    const tx = { $queryRaw: jest.fn(), usuario: { findUnique: jest.fn().mockResolvedValue(user) }, credentialToken: { create: jest.fn(async () => ({ id: ++nextId })), updateMany: jest.fn() }, authEmailOutbox: { create: jest.fn() } };
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]), usuario: { findUnique: jest.fn().mockResolvedValue(user) }, $transaction: jest.fn(async cb => cb(tx)) } as any;
    const queue = outbox();
    try {
      const service = new AuthService(prisma, {} as any, {} as any, queue as any);
      await service.requestVerification(user.email, '192.0.2.1');
      await service.requestVerification(user.email, '192.0.2.1');
      expect(tx.authEmailOutbox.create.mock.calls.map(([arg]: [{ data: { tokenId: number } }]) => arg.data.tokenId)).toEqual([1, 2]);
      expect(tx.credentialToken.updateMany).not.toHaveBeenCalled();
      expect(queue.drain).toHaveBeenCalledTimes(2);
    } finally { if (previous === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = previous; }
  });

  it('spends global quota only after address quota and account eligibility', async () => {
    const user = { id: 2, email: 'a@test.local', ativo: true, aprovado: true, credentialVersion: 0 };
    for (const [method, eligible] of [['forgotPassword', user], ['forgotPassword', null], ['requestVerification', { ...user, emailVerificationRequired: true, emailVerifiedAt: null }], ['requestVerification', { ...user, emailVerificationRequired: false, emailVerifiedAt: null }]] as const) {
      const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]), $executeRaw: jest.fn(), usuario: { findUnique: jest.fn().mockResolvedValue(eligible), findMany: jest.fn().mockResolvedValue(eligible ? [eligible] : []) }, $transaction: jest.fn().mockRejectedValue(new Error('stop after quotas')) } as any;
      const service = new AuthService(prisma, {} as any);
      await service[method](user.email, '192.0.2.1');
      const keys = prisma.$queryRaw.mock.calls.map((call: unknown[]) => call[1]);
      expect(keys.slice(0, 2)).toEqual([expect.stringMatching(/:ip:/), expect.stringMatching(/:address:/)]);
      expect(keys.filter((key: string) => key.endsWith(':global'))).toHaveLength(eligible && (method === 'forgotPassword' || eligible.emailVerificationRequired) ? 1 : 0);
      prisma.$queryRaw.mockClear();
      prisma.$queryRaw.mockResolvedValueOnce([{ count: 1 }]).mockResolvedValueOnce([{ count: 4 }]);
      await service[method](user.email, '192.0.2.1');
      expect(prisma.$queryRaw.mock.calls.map((call: unknown[]) => call[1])).toEqual([expect.stringMatching(/:ip:/), expect.stringMatching(/:address:/)]);
    }
  });

  it('commits token and outbox row under issuance lock before draining', async () => {
    const previous = process.env.AUTH_PUBLIC_ORIGIN;
    process.env.AUTH_PUBLIC_ORIGIN = 'https://example.test';
    const tx = { $queryRaw: jest.fn(), usuario: { findUnique: jest.fn().mockResolvedValue({ id: 2, email: 'a@test.local', credentialVersion: 0, ativo: true, emailVerificationRequired: true, emailVerifiedAt: null }) }, credentialToken: { updateMany: jest.fn(), create: jest.fn().mockResolvedValue({ id: 12 }) }, authEmailOutbox: { create: jest.fn() } };
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]), usuario: { findUnique: jest.fn().mockResolvedValue({ id: 2, email: 'a@test.local', credentialVersion: 0, ativo: true, emailVerificationRequired: true, emailVerifiedAt: null }) }, $transaction: jest.fn(async cb => cb(tx)) } as any;
    const queue = outbox();
    try {
      await new AuthService(prisma, {} as any, {} as any, queue as any).requestVerification('a@test.local', '192.0.2.1');
      expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.credentialToken.create.mock.invocationCallOrder[0]);
      expect(tx.credentialToken.create.mock.invocationCallOrder[0]).toBeLessThan(tx.authEmailOutbox.create.mock.invocationCallOrder[0]);
      expect(tx.authEmailOutbox.create.mock.invocationCallOrder[0]).toBeLessThan(queue.drain.mock.invocationCallOrder[0]);
      await new Promise(resolve => setImmediate(resolve));
      expect(tx.credentialToken.updateMany).not.toHaveBeenCalled();
    } finally { if (previous === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = previous; }
  });

  it('does not prune on blocked per-address quota', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ count: 4 }]), $executeRaw: jest.fn().mockResolvedValue(0) } as any;
    await new AuthService(prisma, {} as any).forgotPassword('a@test.local', '192.0.2.1');
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    const keys: string[] = prisma.$queryRaw.mock.calls.map((call: unknown[]) => call[1] as string);
    expect(keys).toContain('forgot:address:' + require('crypto').createHash('sha256').update('a@test.local').digest('hex'));
  });

  it('keeps forgot-password generic when rate-limit storage fails', async () => {
    const prisma = { $queryRaw: jest.fn().mockRejectedValue(new Error('storage unavailable')), usuario: { findUnique: jest.fn() } } as any;
    await expect(new AuthService(prisma, {} as any).forgotPassword('someone@test.local', '192.0.2.1'))
      .resolves.toEqual({ message: 'Se a conta existir, enviaremos instruções.' });
    expect(prisma.usuario.findUnique).not.toHaveBeenCalled();
  });

  it('requests verification only for active pending accounts with persistent quotas and neutral response', async () => {
    const previous = process.env.AUTH_PUBLIC_ORIGIN;
    process.env.AUTH_PUBLIC_ORIGIN = 'https://example.test';
    const user = { id: 4, email: 'pending@test.local', ativo: true, aprovado: false, emailVerificationRequired: true, emailVerifiedAt: null, credentialVersion: 0 };
    const tx = { $queryRaw: jest.fn(), usuario: { findUnique: jest.fn().mockImplementation(async () => user) }, credentialToken: { updateMany: jest.fn(), create: jest.fn().mockResolvedValue({ id: 12 }) }, authEmailOutbox: { create: jest.fn() } };
    const prisma = { $executeRaw: jest.fn().mockResolvedValue(0), $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]), usuario: { findUnique: jest.fn().mockImplementation(async () => user) }, $transaction: jest.fn(async cb => cb(tx)) } as any;
    const queue = outbox();
    try {
      const service = new AuthService(prisma, {} as any, {} as any, queue as any);
      const response = await service.requestVerification(user.email, '192.0.2.1');
      expect(response).toEqual({ message: 'Se a confirmação estiver pendente, enviaremos instruções.' });
      expect(queue.drain).toHaveBeenCalledTimes(1);
      expect(tx.authEmailOutbox.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ subject: 'Confirme seu e-mail no Gestão Kaizen' }) }));
      expect(prisma.$queryRaw.mock.calls.map((call: unknown[]) => call[1])).toEqual([
          'verify-request:ip:' + require('crypto').createHash('sha256').update('192.0.2.1').digest('hex'),
          'verify-request:address:' + require('crypto').createHash('sha256').update(user.email).digest('hex'),
          'verify-request:global',
        ]);
      for (const change of [null, { ativo: false }, { emailVerificationRequired: false }, { emailVerifiedAt: new Date() }]) {
        prisma.usuario.findUnique.mockResolvedValueOnce(change === null ? null : { ...user, ...change });
        await expect(service.requestVerification(user.email, '192.0.2.1')).resolves.toEqual(response);
      }
      expect(queue.drain).toHaveBeenCalledTimes(1);
    } finally { if (previous === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = previous; }
  });

  it('queues branded verification resend without consulting prior outbox', async () => {
    const previous = process.env.AUTH_PUBLIC_ORIGIN;
    process.env.AUTH_PUBLIC_ORIGIN = 'https://example.test';
    const user = { id: 4, email: 'owner@example.invalid', ativo: true, emailVerificationRequired: true, emailVerifiedAt: null, credentialVersion: 0 };
    const tx = { $queryRaw: jest.fn(), usuario: { findUnique: jest.fn().mockResolvedValue(user) }, credentialToken: { create: jest.fn().mockResolvedValue({ id: 12 }) }, authEmailOutbox: { create: jest.fn() } };
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]), usuario: { findUnique: jest.fn().mockResolvedValue(user) }, $transaction: jest.fn(async cb => cb(tx)) } as any;
    try {
      await new AuthService(prisma, {} as any, {} as any, outbox() as any).requestVerification(user.email, '192.0.2.1');
      // Classification survives deletion or expiry of the first outbox row.
      expect(tx.authEmailOutbox.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ subject: 'Confirme seu e-mail no Gestão Kaizen', origin: 'https://example.test', path: '/verify-email' }) }));
    } finally { if (previous === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = previous; }
  });

  it('does not issue after verification completes between lookup and transaction', async () => {
    const previous = process.env.AUTH_PUBLIC_ORIGIN;
    process.env.AUTH_PUBLIC_ORIGIN = 'https://example.test';
    const pending = { id: 4, email: 'pending@test.local', ativo: true, emailVerificationRequired: true, emailVerifiedAt: null, credentialVersion: 0 };
    const tx = { $queryRaw: jest.fn(), usuario: { findUnique: jest.fn().mockResolvedValue({ ...pending, emailVerifiedAt: new Date() }) }, credentialToken: { updateMany: jest.fn(), create: jest.fn().mockResolvedValue({ id: 12 }) }, authEmailOutbox: { create: jest.fn() } };
    const prisma = { $executeRaw: jest.fn().mockResolvedValue(0), $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]), usuario: { findUnique: jest.fn().mockResolvedValue(pending) }, $transaction: jest.fn(async cb => cb(tx)) } as any;
    const send = jest.fn();
    try {
      await expect(new AuthService(prisma, {} as any, { send } as any).requestVerification(pending.email, '192.0.2.1'))
        .resolves.toEqual({ message: 'Se a confirmação estiver pendente, enviaremos instruções.' });
      expect(tx.credentialToken.updateMany).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    } finally { if (previous === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = previous; }
  });

  it('does not reveal blocked quotas, invalid input, or storage failures', async () => {
    const prisma = { $executeRaw: jest.fn().mockResolvedValue(0), $queryRaw: jest.fn().mockResolvedValue([{ count: 81 }]), usuario: { findUnique: jest.fn() } } as any;
    const service = new AuthService(prisma, {} as any);
    const response = { message: 'Se a confirmação estiver pendente, enviaremos instruções.' };
    await expect(service.requestVerification('a@test.local', '192.0.2.1')).resolves.toEqual(response);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prisma.usuario.findUnique).not.toHaveBeenCalled();
    await expect(service.requestVerification(null as any, '192.0.2.1')).resolves.toEqual(response);
    prisma.$queryRaw.mockRejectedValue(new Error('unavailable'));
    await expect(service.requestVerification('a@test.local', '192.0.2.1')).resolves.toEqual(response);
    expect(prisma.usuario.findUnique).not.toHaveBeenCalled();
  });

  it('requires reauthentication before requesting email change', async () => {
    const prisma = { usuario: { findUnique: jest.fn().mockResolvedValue({ id: 2, email: 'old@test.local', senha: await require('bcrypt').hash('correct', 4), ativo: true, credentialVersion: 0 }) }, $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]) } as any;
    const service = new AuthService(prisma, {} as any);
    await expect(service.requestEmailChange(2, 'new@test.local', 'wrong')).rejects.toThrow();
    await expect(service.requestEmailChange(2, 'new@test.local', 'correct', true)).rejects.toThrow();
  });

  it('consumes reset atomically, rotates version, revokes operator and target sessions', async () => {
    const token = 'a'.repeat(64);
    const tx = { $queryRaw: jest.fn(), credentialToken: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) }, usuario: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) }, impersonationSession: { updateMany: jest.fn() } };
    const prisma = { credentialToken: { findUnique: jest.fn().mockResolvedValue({ id: 1, userId: 2, purpose: 'RESET', email: 'test@local.test', credentialVersion: 0, consumedAt: null, expiresAt: new Date(Date.now() + 60000) }) }, $transaction: jest.fn(async callback => callback(tx)) } as any;
    const service = new AuthService(prisma, {} as any);
    await expect(service.resetPassword(token, 'newpassword')).resolves.toHaveProperty('message');
    expect(tx.usuario.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: 2, email: 'test@local.test', credentialVersion: 0, ativo: true, aprovado: true }) }));
    expect(tx.impersonationSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ OR: [{ operatorId: 2 }, { targetUserId: 2 }] }) }));
  });

  it('rejects expired, consumed and mismatched-purpose tokens', async () => {
    const row = { id: 1, userId: 2, purpose: 'RESET', email: 'test@local.test', credentialVersion: 0, consumedAt: null, expiresAt: new Date(Date.now() - 1000) };
    const prisma = { credentialToken: { findUnique: jest.fn().mockResolvedValue(row) }, $transaction: jest.fn() } as any;
    const service = new AuthService(prisma, {} as any);
    for (const change of [{}, { consumedAt: new Date(), expiresAt: new Date(Date.now() + 60000) }, { purpose: 'EMAIL_VERIFY', consumedAt: null }]) {
      Object.assign(row, change);
      await expect(service.resetPassword('a'.repeat(64), 'newpassword')).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects concurrent replay when atomic claim loses', async () => {
    const prisma = { credentialToken: { findUnique: jest.fn().mockResolvedValue({ id: 1, userId: 2, purpose: 'RESET', email: 'test@local.test', credentialVersion: 0, consumedAt: null, expiresAt: new Date(Date.now() + 60000) }) }, $transaction: jest.fn(async callback => callback({ $queryRaw: jest.fn(), credentialToken: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) } })) } as any;
    await expect(new AuthService(prisma, {} as any).resetPassword('a'.repeat(64), 'newpassword')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('confirms new email only after atomic claim; revokes sessions; alerts old address', async () => {
    const token = 'b'.repeat(64);
    const tx = { $queryRaw: jest.fn(), $executeRaw: jest.fn(), credentialToken: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) }, usuario: { findFirst: jest.fn().mockResolvedValue(null), findUnique: jest.fn().mockResolvedValue({ id: 2, email: 'old@test.local', credentialVersion: 1, ativo: true, aprovado: true }), updateMany: jest.fn().mockResolvedValue({ count: 1 }) }, impersonationSession: { updateMany: jest.fn() } };
    const prisma = { credentialToken: { findUnique: jest.fn().mockResolvedValue({ id: 1, userId: 2, email: 'new@test.local', purpose: 'EMAIL_CHANGE', credentialVersion: 1, consumedAt: null, expiresAt: new Date(Date.now() + 60000) }) }, $transaction: jest.fn(async callback => callback(tx)) } as any;
    const email = { send: jest.fn() };
    await expect(new AuthService(prisma, {} as any, email as any).verifyEmail(token)).resolves.toHaveProperty('message');
    expect(tx.usuario.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ email: 'new@test.local', credentialVersion: { increment: 1 } }) }));
    expect(tx.impersonationSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ OR: [{ operatorId: 2 }, { targetUserId: 2 }] }) }));
    expect(email.send).toHaveBeenCalledWith('old@test.local', expect.any(String), expect.any(String));
  });

  it('does not expose duplicate email on confirmation race', async () => {
    const prisma = { credentialToken: { findUnique: jest.fn().mockResolvedValue({ id: 1, userId: 2, email: 'taken@test.local', purpose: 'EMAIL_CHANGE', credentialVersion: 1, consumedAt: null, expiresAt: new Date(Date.now() + 60000) }) }, $transaction: jest.fn().mockRejectedValue(new Prisma.PrismaClientKnownRequestError('duplicate', { code: 'P2002', clientVersion: 'test' })) } as any;
    await expect(new AuthService(prisma, {} as any).verifyEmail('b'.repeat(64))).rejects.toEqual(new BadRequestException('Token inválido ou expirado'));
  });

  it('rejects invalid reset tokens without changing credentials', async () => {
    const prisma = { credentialToken: { findUnique: jest.fn().mockResolvedValue(null) }, $transaction: jest.fn() } as any;
    const service = new AuthService(prisma, {} as any);
    await expect(service.resetPassword('invalid', 'newpassword')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('serializes issuance before replacing a previous recovery token', async () => {
    const tx = { $queryRaw: jest.fn(), usuario: { findUnique: jest.fn().mockResolvedValue({ id: 2, email: 'a@test.local', credentialVersion: 0, ativo: true }) }, credentialToken: { updateMany: jest.fn(), create: jest.fn().mockResolvedValue({ id: 12 }) }, authEmailOutbox: { create: jest.fn() } };
    const prisma = { $executeRaw: jest.fn().mockResolvedValue(0), $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]), usuario: { findMany: jest.fn().mockResolvedValue([{ id: 2, email: 'a@test.local', credentialVersion: 0, ativo: true, aprovado: true }]) }, $transaction: jest.fn(async cb => cb(tx)) } as any;
    const previous = process.env.AUTH_PUBLIC_ORIGIN;
    process.env.AUTH_PUBLIC_ORIGIN = 'https://example.test';
    try {
      await new AuthService(prisma, {} as any, {} as any, outbox() as any).forgotPassword('a@test.local', '192.0.2.1');
      expect(tx.$queryRaw).toHaveBeenCalled();
      expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.credentialToken.create.mock.invocationCallOrder[0]);
    } finally { if (previous === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = previous; }
  });

  it('does not mint a recovery token when account changed before issuance', async () => {
    const tx = { $queryRaw: jest.fn(), usuario: { findUnique: jest.fn().mockResolvedValue({ id: 2, email: 'other@test.local', credentialVersion: 1, ativo: true, aprovado: true }) }, credentialToken: { updateMany: jest.fn(), create: jest.fn().mockResolvedValue({ id: 12 }) }, authEmailOutbox: { create: jest.fn() } };
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]), usuario: { findUnique: jest.fn().mockResolvedValue({ id: 2, email: 'a@test.local', credentialVersion: 0, ativo: true, aprovado: true }) }, $transaction: jest.fn(async cb => cb(tx)) } as any;
    const email = { send: jest.fn() };
    const previous = process.env.AUTH_PUBLIC_ORIGIN;
    process.env.AUTH_PUBLIC_ORIGIN = 'https://example.test';
    try {
      await new AuthService(prisma, {} as any, email as any).forgotPassword('a@test.local', '192.0.2.1');
      expect(tx.credentialToken.create).not.toHaveBeenCalled();
      expect(email.send).not.toHaveBeenCalled();
    } finally { if (previous === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = previous; }
  });

  it('verifies pending supplier email without granting approval', async () => {
    const tx = { $queryRaw: jest.fn(), credentialToken: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) }, usuario: { findUnique: jest.fn().mockResolvedValue({ id: 4, email: 'supplier@test.local', credentialVersion: 0, ativo: true, aprovado: false }), updateMany: jest.fn().mockResolvedValue({ count: 1 }) } };
    const prisma = { credentialToken: { findUnique: jest.fn().mockResolvedValue({ id: 1, userId: 4, email: 'supplier@test.local', purpose: 'EMAIL_VERIFY', credentialVersion: 0, consumedAt: null, expiresAt: new Date(Date.now() + 60000) }) }, $transaction: jest.fn(async cb => cb(tx)) } as any;
    await new AuthService(prisma, {} as any).verifyEmail('c'.repeat(64));
    expect(tx.usuario.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ emailVerifiedAt: expect.any(Date) }) }));
    expect(tx.usuario.updateMany.mock.calls[0][0].data).not.toHaveProperty('aprovado');
  });

  it('allows pending supplier account to request email verification publicly', async () => {
    const user = { id: 4, email: 'supplier@test.local', credentialVersion: 0, ativo: true, aprovado: false, emailVerificationRequired: true, emailVerifiedAt: null };
    const tx = { $queryRaw: jest.fn(), usuario: { findUnique: jest.fn().mockResolvedValue(user) }, credentialToken: { updateMany: jest.fn(), create: jest.fn().mockResolvedValue({ id: 12 }) }, authEmailOutbox: { create: jest.fn() } };
    const prisma = { usuario: { findUnique: jest.fn().mockResolvedValue(user) }, $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]), $transaction: jest.fn(async cb => cb(tx)) } as any;
    const queue = outbox();
    const previous = process.env.AUTH_PUBLIC_ORIGIN;
    process.env.AUTH_PUBLIC_ORIGIN = 'https://example.test';
    try {
      await new AuthService(prisma, {} as any, {} as any, queue as any).requestVerification(user.email, '192.0.2.2');
      expect(queue.drain).toHaveBeenCalledTimes(1);
    } finally { if (previous === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = previous; }
  });

  it('issues verification for newly registered accounts after invite commit', async () => {
    const tx = { $queryRaw: jest.fn(), $executeRaw: jest.fn(), conviteToken: { findUnique: jest.fn().mockResolvedValue({ id: 1, restauranteId: 2, role: 'COLLABORATOR', email: null, usado: false, expiresAt: new Date(Date.now() + 60000) }), updateMany: jest.fn().mockResolvedValue({ count: 1 }) }, usuario: { findUnique: jest.fn().mockResolvedValue(null), findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ id: 3, nome: 'Ana', email: 'ana@test.local', credentialVersion: 0 }) }, credentialToken: { updateMany: jest.fn(), create: jest.fn().mockResolvedValue({ id: 12 }) }, authEmailOutbox: { create: jest.fn() } };
    tx.usuario.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValue({ id: 3, email: 'ana@test.local', credentialVersion: 0, ativo: true, aprovado: true });
    const prisma = { $transaction: jest.fn(async callback => callback(tx)), usuario: { findUnique: jest.fn().mockResolvedValue({ id: 3, email: 'ana@test.local', ativo: true, aprovado: true, emailVerifiedAt: null, credentialVersion: 0 }) }, $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]) } as any;
    const queue = outbox();
    const service = new AuthService(prisma, {} as any, {} as any, queue as any);
    const previous = process.env.AUTH_PUBLIC_ORIGIN;
    process.env.AUTH_PUBLIC_ORIGIN = 'https://example.test';
    try {
      await service.register({ nome: 'Ana', email: 'ana@test.local', senha: 'password123', conviteToken: 'invite' });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.authEmailOutbox.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tokenId: 12, address: 'ana@test.local' }) }));
      expect(queue.drain).toHaveBeenCalledTimes(1);
    } finally { if (previous === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = previous; }
  });

  it('rejects passwords exceeding bcrypt 72-byte limit on registration', async () => {
    const prisma = { $transaction: jest.fn() } as any;
    await expect(new AuthService(prisma, {} as any).register({ nome: 'A', email: 'a@test.local', senha: 'é'.repeat(37), conviteToken: 'invite' })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('normaliza P2002 de cadastro concorrente para mensagem de convite não enumerativa', async () => {
    const prisma = {
      $transaction: jest.fn().mockRejectedValue(new Prisma.PrismaClientKnownRequestError('duplicate', { code: 'P2002', clientVersion: 'test' })),
    } as any;
    const service = new AuthService(prisma, {} as any, {} as any, outbox() as any);
    const previous = process.env.AUTH_PUBLIC_ORIGIN;
    process.env.AUTH_PUBLIC_ORIGIN = 'https://example.test';
    try {
      await expect(service.register({ nome: 'Supplier', email: 'supplier@x.test', senha: 'password123', conviteFornecedorToken: 'convite-valido' }))
        .rejects.toEqual(new BadRequestException('Cadastro requer convite válido'));
    } finally { if (previous === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = previous; }
  });

  it('consumes an email-free invite once and binds its tenant and role', async () => {
    const tx = {
      $executeRaw: jest.fn(),
      conviteToken: {
        findUnique: jest.fn().mockResolvedValue({ id: 9, restauranteId: 3, role: 'COLLABORATOR', email: null, usado: false, expiresAt: new Date(Date.now() + 60_000) }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      usuario: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 5, nome: 'Ana', email: 'ana@synthetic.test', credentialVersion: 0 }),
      },
      credentialToken: { create: jest.fn().mockResolvedValue({ id: 12 }) },
      authEmailOutbox: { create: jest.fn() },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) } as any;
    const service = new AuthService(prisma, {} as any, {} as any, outbox() as any);
    const previous = process.env.AUTH_PUBLIC_ORIGIN;
    process.env.AUTH_PUBLIC_ORIGIN = 'https://example.test';
    try {
      await expect(service.register({ nome: 'Ana', email: 'ana@synthetic.test', username: 'ana', senha: 'password123', conviteToken: 'single-use-link' }))
        .resolves.toMatchObject({ user: { id: 5, email: 'ana@synthetic.test' } });
    } finally { if (previous === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = previous; }
    expect(tx.usuario.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ restauranteId: 3, role: 'COLLABORATOR', aprovado: true, emailVerificationRequired: true }),
    }));
    expect(tx.conviteToken.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 9, usado: false }),
    }));
  });

  it('rejects an email-bound invite used by another address without consuming it', async () => {
    const tx = {
      conviteToken: {
        findUnique: jest.fn().mockResolvedValue({ id: 9, restauranteId: 3, role: 'COLLABORATOR', email: 'bound@synthetic.test', usado: false, expiresAt: new Date(Date.now() + 60_000) }),
        updateMany: jest.fn(),
      },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) } as any;
    const service = new AuthService(prisma, {} as any, {} as any, outbox() as any);
    const previous = process.env.AUTH_PUBLIC_ORIGIN;
    process.env.AUTH_PUBLIC_ORIGIN = 'https://example.test';
    try {
      await expect(service.register({ nome: 'Ana', email: 'other@synthetic.test', senha: 'password123', conviteToken: 'bound-link' }))
        .rejects.toEqual(new BadRequestException('Cadastro requer convite válido'));
    } finally { if (previous === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = previous; }
    expect(tx.conviteToken.updateMany).not.toHaveBeenCalled();
  });

  it('uses the exact persisted identifier contract without username case-folding', async () => {
    const prisma = {
      usuario: { findMany: jest.fn().mockResolvedValue([]) },
    } as any;
    const service = new AuthService(prisma, {} as any);

    await expect(service.login({ email: 'ANA@EXAMPLE.COM', senha: 'senha' })).rejects.toThrow('Credenciais inválidas');
    expect(prisma.usuario.findMany).toHaveBeenLastCalledWith({
      where: { OR: [{ email: { equals: 'ANA@EXAMPLE.COM', mode: 'insensitive' } }, { username: 'ANA@EXAMPLE.COM' }] },
      take: 2,
    });

    await expect(service.login({ email: 'Ana_01', senha: 'senha' })).rejects.toThrow('Credenciais inválidas');
    expect(prisma.usuario.findMany).toHaveBeenLastCalledWith({
      where: { OR: [{ email: { equals: 'Ana_01', mode: 'insensitive' } }, { username: 'Ana_01' }] },
      take: 2,
    });
  });

  it('retorna módulos atuais no perfil para renovar sessão persistida', async () => {
    const prisma = {
      usuario: {
        findUnique: jest.fn().mockResolvedValue({
          id: 7, nome: 'Ana', email: 'ana@example.com', username: null, role: 'COLLABORATOR',
          ativo: true, aprovado: true, avatarUrl: null, restauranteId: 3,
          restaurante: { id: 3, nome: 'Central', moduloPonto: true, moduloFuncionarios: false, moduloCatalogoFornecedor: false },
        }),
      },
    } as any;
    const service = new AuthService(prisma, {} as any);

    await expect(service.getProfile(7)).resolves.toMatchObject({
      restauranteId: 3,
      modulos: { moduloPonto: true, moduloFuncionarios: false, moduloCatalogoFornecedor: false },
    });
    await expect(service.getProfile(7, true, 21)).resolves.toMatchObject({ impersonating: true, impersonationSessionId: 21 });
    await expect(service.getProfile(7)).resolves.not.toHaveProperty('impersonationSessionId');
  });
});

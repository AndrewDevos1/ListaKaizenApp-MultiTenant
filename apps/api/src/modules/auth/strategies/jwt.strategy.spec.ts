import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../../prisma/prisma.service';
import { JwtStrategy } from './jwt.strategy';

describe('impersonation target revalidation', () => {
  const payload = { sub: 2, email: 'target@synthetic.local', role: 'ADMIN', restauranteId: 10, impersonationSessionId: 3, operatorId: 1 };
  let target: Record<string, unknown>;
  let operator: Record<string, unknown>;
  let prisma: any;
  let strategy: JwtStrategy;
  beforeEach(() => {
    target = { id: 2, role: 'ADMIN', restauranteId: 10, ativo: true, aprovado: true };
    operator = { id: 1, role: 'SUPER_ADMIN', ativo: true, aprovado: true };
    prisma = {
      usuario: { findUnique: jest.fn(async ({ where }) => where.id === 2 ? target : operator) },
      fornecedorAcesso: { findFirst: jest.fn(async () => ({ id: 1 })) },
      impersonationSession: { findFirst: jest.fn(async ({ where }) =>
        where.restauranteId === undefined || where.restauranteId === 10 ? { id: 3, operatorId: 1, restauranteId: 10 } : null) },
    };
    strategy = new JwtStrategy(new ConfigService({ JWT_SECRET: 'a55a4a955391621c35e673e6ef0e87b9929cf8651377cd68f307fd369a5deab1' }), prisma as PrismaService);
  });

  it.each([
    { role: 'SUPER_ADMIN' }, { role: 'SUPPLIER' }, { role: 'CONTADOR' },
    { restauranteId: null }, { restauranteId: undefined }, { restauranteId: 11 },
  ])('rejects changed target %j on next request', async change => {
    await expect(strategy.validate(payload)).resolves.toMatchObject({ impersonating: true, restauranteId: 10 });
    Object.assign(target, change);
    await expect(strategy.validate(payload)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it.each(['ADMIN', 'COLLABORATOR'])('accepts eligible %s with explicit tenant filter', async role => {
    target.role = role;
    await expect(strategy.validate(payload)).resolves.toMatchObject({ role, restauranteId: 10, impersonating: true });
    expect(prisma.impersonationSession.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ restauranteId: 10 }) }));
  });

  it.each([{ ativo: false }, { aprovado: false }, { role: 'ADMIN' }])('preserves operator revocation %j', async change => {
    Object.assign(operator, change);
    await expect(strategy.validate(payload)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects stale and legacy JWTs after credential rotation', async () => {
    target.credentialVersion = 2;
    await expect(strategy.validate({ ...payload, credentialVersion: 1 })).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(strategy.validate(payload)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(strategy.validate({ ...payload, credentialVersion: 2, operatorCredentialVersion: 1 })).rejects.toBeInstanceOf(UnauthorizedException);
    operator.credentialVersion = 2;
    await expect(strategy.validate({ ...payload, credentialVersion: 2, operatorCredentialVersion: 1 })).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(strategy.validate({ ...payload, credentialVersion: 2, operatorCredentialVersion: 2 })).resolves.toMatchObject({ impersonating: true });
  });

  it('rejects existing JWT for unverified new account; preserves legacy', async () => {
    target.emailVerificationRequired = true;
    target.emailVerifiedAt = null;
    await expect(strategy.validate(payload)).rejects.toBeInstanceOf(UnauthorizedException);
    target.emailVerificationRequired = false;
    await expect(strategy.validate(payload)).resolves.toMatchObject({ id: 2 });
  });

  it('preserves ordinary SUPER_ADMIN without tenant', async () => {
    Object.assign(target, { role: 'SUPER_ADMIN', restauranteId: null });
    await expect(strategy.validate({ ...payload, impersonationSessionId: undefined, operatorId: undefined })).resolves.toMatchObject({ role: 'SUPER_ADMIN', impersonating: false });
  });
});

import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthService } from './auth.service';

const direct = { id: 2, role: UserRole.COLLABORATOR, restauranteId: 10, impersonating: false };
const assisted = { ...direct, impersonating: true, operatorId: 1, impersonationSessionId: 9 };

function fixture() {
  const target = { id: 2, role: 'COLLABORATOR', restauranteId: 10, ativo: true, aprovado: true };
  const operator = { id: 1, role: 'SUPER_ADMIN', ativo: true, aprovado: true };
  const session: { id: number; targetUserId: number; operatorId: number; restauranteId: number; endedAt: Date | null; revokedAt: Date | null; expiresAt: Date } = { id: 9, targetUserId: 2, operatorId: 1, restauranteId: 10, endedAt: null, revokedAt: null, expiresAt: new Date(Date.now() + 60_000) };
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: 2 }]),
    usuario: { findUnique: jest.fn(async ({ where }: { where: { id: number } }) => where.id === 2 ? target : operator) },
    impersonationSession: { findFirst: jest.fn(async ({ where }: { where: { expiresAt: { gt: Date }; restauranteId: number; targetUserId: number; operatorId: number } }) => session.endedAt === null && session.revokedAt === null && session.expiresAt > where.expiresAt.gt && session.restauranteId === where.restauranteId && session.targetUserId === where.targetUserId && session.operatorId === where.operatorId ? session : null) },
    usuarioNavbarEstilo: { findUnique: jest.fn().mockResolvedValue({ style: 'current' }), upsert: jest.fn().mockResolvedValue({}) },
    appLog: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = { $transaction: jest.fn(async cb => cb(tx)) } as any;
  return { service: new AuthService(prisma, {} as any), prisma, tx, target, operator, session };
}

describe('navbar style scoped preference', () => {
  it('reads only the effective user, rejects invalid scope before reading', async () => {
    const { service, tx } = fixture();
    await expect(service.getNavbarStyle(assisted)).resolves.toEqual({ style: 'current' });
    expect(tx.usuarioNavbarEstilo.findUnique).toHaveBeenCalledWith({ where: { usuarioId: 2 }, select: { style: true } });
    expect(tx.impersonationSession.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: 9, targetUserId: 2, operatorId: 1, restauranteId: 10, endedAt: null, revokedAt: null }) }));
  });

  it.each(['current', 'next'] as const)('persists %s with direct authorship in one transaction', async style => {
    const { service, tx } = fixture();
    await expect(service.saveNavbarStyle(direct, { style })).resolves.toMatchObject({ style });
    expect(tx.usuarioNavbarEstilo.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { usuarioId: 2 }, update: { style } }));
    expect(tx.appLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ usuarioId: 2, restauranteId: 10, entidadeId: 2, detalhes: { campo: 'style' } }) });
  });

  it('records assisted authorship without writing operator preference', async () => {
    const { service, tx } = fixture();
    await service.saveNavbarStyle(assisted, { style: 'next' });
    expect(tx.usuarioNavbarEstilo.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { usuarioId: 2 } }));
    expect(tx.appLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ usuarioId: 2, operatorId: 1, impersonationSessionId: 9, restauranteId: 10 }) });
  });

  it('rejects invalid style without mutation', async () => {
    const { service, tx } = fixture();
    await expect(service.saveNavbarStyle(direct, { style: 'other' as any })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.usuarioNavbarEstilo.upsert).not.toHaveBeenCalled();
  });

  it.each(['endedAt', 'revokedAt', 'expiresAt'] as const)('rejects %s session before read and write', async field => {
    const { service, tx, session } = fixture();
    (session as any)[field] = field === 'expiresAt' ? new Date(Date.now() - 1000) : new Date();
    await expect(service.getNavbarStyle(assisted)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.saveNavbarStyle(assisted, { style: 'next' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.usuarioNavbarEstilo.findUnique).not.toHaveBeenCalled();
    expect(tx.usuarioNavbarEstilo.upsert).not.toHaveBeenCalled();
  });

  it('rejects a session bound to another restaurant before reading', async () => {
    const { service, tx, session } = fixture();
    session.restauranteId = 11;
    await expect(service.getNavbarStyle(assisted)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.usuarioNavbarEstilo.findUnique).not.toHaveBeenCalled();
  });

  it('rejects a disabled target before mutation', async () => {
    const { service, tx, target } = fixture();
    target.ativo = false;
    await expect(service.saveNavbarStyle(assisted, { style: 'next' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.usuarioNavbarEstilo.upsert).not.toHaveBeenCalled();
  });

  it('rejects cross-restaurant and non-super-admin operator', async () => {
    const { service, tx, target, operator } = fixture();
    target.restauranteId = 11;
    await expect(service.saveNavbarStyle(assisted, { style: 'next' })).rejects.toBeInstanceOf(ForbiddenException);
    target.restauranteId = 10;
    operator.role = 'ADMIN';
    await expect(service.getNavbarStyle(assisted)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.usuarioNavbarEstilo.upsert).not.toHaveBeenCalled();
  });

  it('propagates audit failure from same transaction', async () => {
    const { service, prisma, tx } = fixture();
    tx.appLog.create.mockRejectedValueOnce(new Error('audit unavailable'));
    await expect(service.saveNavbarStyle(direct, { style: 'next' })).rejects.toThrow('audit unavailable');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.usuarioNavbarEstilo.upsert).toHaveBeenCalledTimes(1);
  });
});

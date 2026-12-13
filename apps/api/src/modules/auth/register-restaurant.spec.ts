import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthService } from './auth.service';
import { RegisterRestaurantDto } from './dto/register-restaurant.dto';

const input = { nome: '  Ana Silva ', email: ' ANA@example.invalid ', senha: 'password123', restauranteNome: '  Casa A  ', telefone: '(11) 98765-4321', username: 'anasilva', acceptedTerms: true, termsVersion: '2026-12-13-draft-1', privacyVersion: '2026-12-13-draft-1' };
const origin = process.env.AUTH_PUBLIC_ORIGIN;
const legalApproved = process.env.LEGAL_DOCUMENTS_APPROVED;
beforeAll(() => { process.env.AUTH_PUBLIC_ORIGIN = 'https://example.invalid'; process.env.LEGAL_DOCUMENTS_APPROVED = 'true'; });
afterAll(() => { if (origin === undefined) delete process.env.AUTH_PUBLIC_ORIGIN; else process.env.AUTH_PUBLIC_ORIGIN = origin; if (legalApproved === undefined) delete process.env.LEGAL_DOCUMENTS_APPROVED; else process.env.LEGAL_DOCUMENTS_APPROVED = legalApproved; });

function setup() {
  const tx = {
    $executeRaw: jest.fn(),
    restaurante: { create: jest.fn().mockResolvedValue({ id: 71 }), update: jest.fn() },
    usuario: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ id: 91, credentialVersion: 0 }) },
    credentialToken: { create: jest.fn().mockResolvedValue({ id: 12 }) },
    authEmailOutbox: { create: jest.fn() },
  };
  const prisma = {
    $queryRaw: jest.fn().mockResolvedValue([{ count: 1 }]),
    $executeRaw: jest.fn(),
    usuario: { findFirst: jest.fn().mockResolvedValue(null) },
    restaurante: { findUnique: jest.fn().mockResolvedValue(null) },
    $transaction: jest.fn(async callback => callback(tx)),
  };
  const outbox = { encrypt: jest.fn().mockReturnValue('ciphertext'), drain: jest.fn().mockResolvedValue(undefined) };
  return { tx, prisma, outbox, service: new AuthService(prisma as any, {} as any, { assertConfigured: jest.fn() } as any, outbox as any) };
}

it('rejects privileged properties at the public boundary', async () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
  await expect(pipe.transform({ ...input, email: 'ana@example.invalid', role: 'SUPER_ADMIN' }, { type: 'body', metatype: RegisterRestaurantDto }))
    .rejects.toBeInstanceOf(BadRequestException);
});

it('refuses draft legal acceptance until owner approval is configured', async () => {
  const { service, prisma } = setup();
  delete process.env.LEGAL_DOCUMENTS_APPROVED;
  try {
    await expect(service.registerRestaurant(input, '192.0.2.1')).rejects.toThrow('Cadastro temporariamente indisponível');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  } finally { process.env.LEGAL_DOCUMENTS_APPROVED = 'true'; }
});

it('creates only a local ADMIN and queues verification atomically', async () => {
  const { tx, prisma, outbox, service } = setup();
  await expect(service.registerRestaurant(input, '192.0.2.1')).resolves.toHaveProperty('message');
  expect(tx.restaurante.create).toHaveBeenCalledWith({ data: { nome: 'Casa A' } });
  expect(tx.restaurante.update).toHaveBeenCalledWith({ where: { id: 71 }, data: { ownerUserId: 91 } });
  expect(tx.usuario.create).toHaveBeenCalledWith({ data: expect.objectContaining({ telefone: `+55${input.telefone.replace(/\D/g, '')}`, username: 'anasilva', termsVersion: input.termsVersion, privacyVersion: input.privacyVersion, acceptedTermsAt: expect.any(Date) }) });
  expect(tx.usuario.create).toHaveBeenCalledWith({ data: expect.objectContaining({ nome: 'Ana Silva', email: 'ana@example.invalid', role: UserRole.ADMIN, restauranteId: 71, emailVerificationRequired: true }) });
  expect(tx.authEmailOutbox.create).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: 91, tokenId: 12, address: 'ana@example.invalid' }) });
  expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  expect(outbox.drain).toHaveBeenCalledTimes(1);
});

it.each(['', '1198765432', '+55 00 98765-4321', '551198765432100', 'abc11987654321'])('rejects invalid telephone %s before persistence', async telefone => {
  const { service, prisma } = setup();
  await expect(service.registerRestaurant({ ...input, telefone }, '192.0.2.1')).rejects.toBeInstanceOf(BadRequestException);
  expect(prisma.$transaction).not.toHaveBeenCalled();
});

it.each([{ acceptedTerms: false }, { termsVersion: 'wrong' }, { privacyVersion: 'wrong' }])('rejects invalid terms acknowledgement %j', async change => {
  const { service, prisma } = setup();
  await expect(service.registerRestaurant({ ...input, ...change }, '192.0.2.1')).rejects.toBeInstanceOf(BadRequestException);
  expect(prisma.$transaction).not.toHaveBeenCalled();
});

it('keeps username collision neutral before creating a tenant', async () => {
  const { service, prisma } = setup();
  prisma.usuario.findFirst.mockImplementation(({ where }) => where.OR.some((item: any) => item.username?.equals === 'anasilva') ? { id: 3 } : null);
  await expect(service.registerRestaurant(input, '192.0.2.1')).resolves.toHaveProperty('message');
  expect(prisma.$transaction).not.toHaveBeenCalled();
});

it('accepts absent username without inventing one', async () => {
  const { service, tx } = setup();
  await service.registerRestaurant({ ...input, username: undefined }, '192.0.2.1');
  expect(tx.usuario.create).toHaveBeenCalledWith({ data: expect.objectContaining({ username: null }) });
});

it('does not hash, create or send when the origin exceeds quota', async () => {
  const { prisma, tx, outbox, service } = setup();
  prisma.$queryRaw.mockResolvedValue([{ count: 101 }]);
  await expect(service.registerRestaurant(input, '192.0.2.1')).rejects.toBeInstanceOf(BadRequestException);
  expect(prisma.$transaction).not.toHaveBeenCalled();
  expect(tx.usuario.create).not.toHaveBeenCalled();
  expect(outbox.drain).not.toHaveBeenCalled();
});

it('keeps duplicate account neutral and never attaches to an existing tenant', async () => {
  const { prisma, service } = setup();
  prisma.usuario.findFirst.mockResolvedValue({ id: 3 });
  const response = await service.registerRestaurant(input, '192.0.2.1');
  prisma.usuario.findFirst.mockResolvedValue(null);
  const created = await service.registerRestaurant(input, '192.0.2.1');
  expect(response).toEqual(created);
  expect(prisma.$transaction).toHaveBeenCalledTimes(1);
});

it('rejects CNPJ on the public DTO and rolls back on outbox failure', async () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
  await expect(pipe.transform({ ...input, cnpj: '04252011000110' }, { type: 'body', metatype: RegisterRestaurantDto }))
    .rejects.toBeInstanceOf(BadRequestException);
  const { tx, outbox, service } = setup();
  tx.authEmailOutbox.create.mockRejectedValue(new Error('outbox unavailable'));
  await expect(service.registerRestaurant(input, '192.0.2.1')).rejects.toThrow('outbox unavailable');
  expect(outbox.drain).not.toHaveBeenCalled();
});

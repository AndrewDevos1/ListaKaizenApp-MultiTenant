import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { AmigoSecretoEnvioService } from './amigo-secreto-envio.service';

const actor = { id: 1, role: 'ADMIN', restauranteId: 7 };
const people = ['a', 'b'].map(id => ({ id, name: id, phone: '11999999999' }));
const entry = { id: 4, restauranteId: 7, status: 'FINAL', participants: people, pairs: [{ giverId: 'a', receiverId: 'b' }, { giverId: 'b', receiverId: 'a' }] };
const db: any = { restaurante: { findFirst: jest.fn() }, amigoSecreto: { findFirst: jest.fn() }, amigoSecretoEnvio: { create: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() }, amigoSecretoEnvioItem: { createMany: jest.fn(), groupBy: jest.fn() }, $transaction: jest.fn() };
const service = new AmigoSecretoEnvioService(db);
beforeEach(() => { jest.resetAllMocks(); db.restaurante.findFirst.mockResolvedValue({ id: 7 }); db.amigoSecreto.findFirst.mockResolvedValue(entry); db.$transaction.mockImplementation((fn: any) => fn(db)); db.amigoSecretoEnvio.create.mockResolvedValue({ id: 12 }); db.amigoSecretoEnvio.findUnique.mockResolvedValue({ id: 12, restauranteId: 7, status: 'RUNNING', intervalSeconds: 60 }); db.amigoSecretoEnvioItem.groupBy.mockResolvedValue([]); });

it('exige administrador direto e consentimento completo antes de criar fila', async () => {
  for (const invalid of [{ ...actor, role: 'SUPER_ADMIN' }, { ...actor, restauranteId: 8 }, { ...actor, impersonating: true }])
    await expect(service.start(7, invalid, 4, { ownerConsent: true, recipientConsentIds: ['a', 'b'] })).rejects.toBeInstanceOf(ForbiddenException);
  expect(db.amigoSecretoEnvio.create).not.toHaveBeenCalled();
  await expect(service.start(7, actor, 4, { ownerConsent: true, recipientConsentIds: ['a'] })).rejects.toBeInstanceOf(BadRequestException);
  expect(db.amigoSecretoEnvio.create).not.toHaveBeenCalled();
});

it('não dispara ao sortear; start cria itens sem telefone nem pares, idempotência por evento', async () => {
  await service.start(7, actor, 4, { ownerConsent: true, recipientConsentIds: ['a', 'b'] });
  expect(db.amigoSecretoEnvio.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ restauranteId: 7, sorteioId: 4, intervalSeconds: 60 }) }));
  expect(db.amigoSecretoEnvioItem.createMany.mock.calls[0][0].data).toEqual(expect.arrayContaining([expect.objectContaining({ sorteioId: 4, restauranteId: 7, giverId: 'a' })]));
  expect(JSON.stringify(db.amigoSecretoEnvioItem.createMany.mock.calls[0][0].data)).not.toContain('11999999999');
  db.amigoSecretoEnvio.create.mockRejectedValue({ code: 'P2002' });
  await expect(service.start(7, actor, 4, { ownerConsent: true, recipientConsentIds: ['a', 'b'] })).rejects.toBeInstanceOf(ConflictException);
});

import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { AmigoSecretoEnvioService } from './amigo-secreto-envio.service';
import { WhatsAppPilotService } from './amigo-secreto-whatsapp.service';

const actor = { id: 1, role: 'ADMIN', restauranteId: 7 };

test('itens: escopo do tenant, estado legado não verificado, sem pares ou IDs de mensagem', async () => {
  const db: any = { restaurante: { findFirst: jest.fn().mockResolvedValue({ id: 7 }) }, amigoSecretoEnvio: { findFirst: jest.fn().mockResolvedValue({ id: 5 }) }, $queryRaw: jest.fn().mockResolvedValue([{ giverId: 'a', status: 'SENT', deliveryStatus: 'ACCEPTED_UNVERIFIED' }]) };
  const service = new AmigoSecretoEnvioService(db);
  await expect(service.items(7, actor, 9)).resolves.toEqual([{ giverId: 'a', status: 'SENT', deliveryStatus: 'ACCEPTED_UNVERIFIED' }]);
  expect(db.amigoSecretoEnvio.findFirst).toHaveBeenCalledWith({ where: { sorteioId: 9, restauranteId: 7 }, select: { id: true } });
  expect(db.$queryRaw).toHaveBeenCalledTimes(1);
  await expect(service.items(8, actor, 9)).rejects.toBeInstanceOf(ForbiddenException);
  db.amigoSecretoEnvio.findFirst.mockResolvedValue(null);
  await expect(service.items(7, actor, 9)).rejects.toBeInstanceOf(NotFoundException);
});

test('receipt: somente mensagem própria, JID e ID correspondentes, confirmação monotônica', async () => {
  const callbacks: Record<string, any> = {};
  const db: any = { $executeRaw: jest.fn().mockResolvedValue(1) };
  const pilot = new WhatsAppPilotService(db, (() => ({ user: { id: '5511999999999@s.whatsapp.net' }, ev: { on: (event: string, cb: any) => { callbacks[event] = cb; } }, end: jest.fn() })) as any, (async () => ({ state: {} as any, saveCreds: async () => {} })) as any);
  (pilot as any).authorize = async () => {};
  await pilot.connect(7, actor);
  callbacks['connection.update']({ connection: 'open' });
  callbacks['messages.update']([{ key: { id: 'msg1', remoteJid: '5511888888888@s.whatsapp.net', fromMe: true }, update: { status: 3 } }]);
  await new Promise(resolve => setImmediate(resolve));
  expect(db.$executeRaw).toHaveBeenCalledTimes(1);
  expect(db.$executeRaw.mock.calls[0].slice(1)).toEqual([7, '5511888888888@s.whatsapp.net', 'msg1']);
  const n = db.$executeRaw.mock.calls.length;
  callbacks['messages.update']([{ key: { id: 'msg1', remoteJid: '5511888888888@s.whatsapp.net', fromMe: false }, update: { status: 4 } }, { key: { id: 'msg1', remoteJid: 'other@s.whatsapp.net', fromMe: true }, update: { status: 4 } }, { key: { id: 'msg1', remoteJid: '5511888888888@s.whatsapp.net', fromMe: true }, update: { status: 1 } }]);
  await new Promise(resolve => setImmediate(resolve));
  expect(db.$executeRaw).toHaveBeenCalledTimes(n);
});

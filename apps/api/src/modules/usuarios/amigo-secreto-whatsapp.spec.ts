import { ForbiddenException } from '@nestjs/common';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { EncryptedTenantAuth, WhatsAppPilotService } from './amigo-secreto-whatsapp.service';
import { normalizePhone } from './amigo-secreto.service';
import { AmigoSecretoController } from './amigo-secreto.controller';
import { UsuariosModule } from './usuarios.module';
import { MODULE_METADATA } from '@nestjs/common/constants';

const actor = { id: 10, role: 'ADMIN', restauranteId: 1 };

describe('piloto WhatsApp local', () => {
  it('timeout do envio encerra socket e não libera novo disparo', async () => {
    jest.useFakeTimers();
    try {
      const callbacks: Record<string, (data: any) => void> = {};
      const socket = { user: { id: '5511999999999@s.whatsapp.net' }, ev: { on: (name: string, cb: (data: any) => void) => { callbacks[name] = cb; } }, onWhatsApp: jest.fn().mockResolvedValue([{ jid: '5511888888888@s.whatsapp.net', exists: true }]), sendMessage: jest.fn(() => new Promise(() => {})), end: jest.fn() };
      const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any, (() => socket) as any, async () => ({ state: {} as any, saveCreds: async () => {} }));
      await pilot.connect(1, actor); callbacks['connection.update']({ connection: 'open' });
      const pending = pilot.send(1, '5511999999999', { phone: '11888888888' }, { receiverName: 'Teste' });
      const outcome = expect(pending).rejects.toThrow('incerto');
      await jest.advanceTimersByTimeAsync(30001);
      await outcome;
      expect(socket.end).toHaveBeenCalledTimes(1);
      await expect(pilot.send(1, '5511999999999', { phone: '11888888888' }, { receiverName: 'Teste' })).rejects.toThrow();
      expect(socket.sendMessage).toHaveBeenCalledTimes(1);
    } finally { jest.useRealTimers(); }
  });
  it('fila real usa JID registrado quando WhatsApp remove o nono dígito', async () => {
    const callbacks: Record<string, (data: any) => void> = {};
    const sendMessage = jest.fn(async (jid: string) => ({ key: { id: 'resolved-batch-id', remoteJid: jid, fromMe: true } }));
    const socket = { user: { id: '5511999999999@s.whatsapp.net' }, ev: { on: (name: string, cb: (data: any) => void) => { callbacks[name] = cb; } }, sendMessage, onWhatsApp: jest.fn(async () => [{ jid: '555399876543@s.whatsapp.net', exists: true }]), end: jest.fn() };
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any, (() => socket) as any, async () => ({ state: {} as any, saveCreds: async () => {} }));
    await pilot.connect(1, actor); callbacks['connection.update']({ connection: 'open' });
    await expect(pilot.send(1, '5511999999999', { phone: '53999876543' }, { receiverName: 'Teste' })).resolves.toMatchObject({ recipientJid: '555399876543@s.whatsapp.net' });
    expect(sendMessage).toHaveBeenCalledWith('555399876543@s.whatsapp.net', { text: 'Amigo secreto: você tirou Teste.' });
  });
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'wa-pilot-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it('isola e cifra credenciais por tenant; rejeita chave incorreta', async () => {
    const key = randomBytes(32).toString('hex');
    const first = new EncryptedTenantAuth(dir, key, 1);
    await first.write('creds', { secret: 'private-test-value' });
    expect(readFileSync(join(dir, '1', 'creds.enc'), 'utf8')).not.toContain('private-test-value');
    expect(await new EncryptedTenantAuth(dir, key, 1).read('creds')).toEqual({ secret: 'private-test-value' });
    expect(await new EncryptedTenantAuth(dir, key, 2).read('creds')).toBeNull();
    const { mkdirSync, copyFileSync } = require('node:fs');
    mkdirSync(join(dir, '2'));
    copyFileSync(join(dir, '1', 'creds.enc'), join(dir, '2', 'creds.enc'));
    await expect(new EncryptedTenantAuth(dir, key, 2).read('creds')).rejects.toThrow();
    await expect(new EncryptedTenantAuth(dir, randomBytes(32).toString('hex'), 1).read('creds')).rejects.toThrow();
    expect(() => new EncryptedTenantAuth(dir, 'weak', 1)).toThrow();
  });

  it('salva chaves Signal de identificadores longos sem nomes ou conteúdo em claro', async () => {
    const auth = new EncryptedTenantAuth(dir, randomBytes(32).toString('hex'), 1);
    await auth.write('creds', { registered: false });
    const store = await auth.state();
    const id = '12345'.repeat(100);
    await store.state.keys.set({ session: { [id]: new Uint8Array([1, 2, 3]) } });
    expect(Array.from((await store.state.keys.get('session', [id]))[id] as Uint8Array)).toEqual([1, 2, 3]);
  });

  it('aguarda escrita de keys.set antes de revogar e bloqueia writes tardias', async () => {
    const auth = new EncryptedTenantAuth(dir, randomBytes(32).toString('hex'), 1);
    await auth.write('creds', { registered: true });
    const originalWrite = auth.write.bind(auth);
    let entered!: () => void, release!: () => void;
    const writing = new Promise<void>(resolve => { entered = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    auth.write = async (name, value) => { if (name.startsWith('key-')) { entered(); await gate; } return originalWrite(name, value); };
    const socket = { ev: { on: () => {} }, logout: jest.fn().mockResolvedValue(undefined), end: jest.fn() };
    let state!: Awaited<ReturnType<typeof auth.state>>;
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any, () => socket as any, async () => (state = await auth.state()));
    await pilot.connect(1, actor);
    const keyWrite = state.state.keys.set({ session: { synthetic: new Uint8Array([1]) } });
    await writing;
    let disconnected = false;
    const disconnecting = pilot.disconnect(1, actor).then(() => { disconnected = true; });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(disconnected).toBe(false);
    release();
    await Promise.all([keyWrite, disconnecting]);
    await expect(state.state.keys.set({ session: { late: new Uint8Array([2]) } })).rejects.toThrow();
    expect(await auth.read('creds')).toBeNull();
    expect((await state.state.keys.get('session', ['synthetic', 'late'])).synthetic).toBeNull();
  });

  it('falha saveCreds somente após drenar keys.set antes de revogar', async () => {
    const auth = new EncryptedTenantAuth(dir, randomBytes(32).toString('hex'), 1);
    await auth.write('creds', { registered: true });
    const originalWrite = auth.write.bind(auth);
    let entered!: () => void, release!: () => void;
    const writing = new Promise<void>(resolve => { entered = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    auth.write = async (name, value) => {
      if (name.startsWith('key-')) { entered(); await gate; }
      if (name === 'creds') throw new Error('disk failed');
      return originalWrite(name, value);
    };
    const callbacks: Record<string, (data: any) => void> = {};
    const socket = { ev: { on: (name: string, cb: any) => { callbacks[name] = cb; } }, end: jest.fn(), logout: jest.fn() };
    let state!: Awaited<ReturnType<typeof auth.state>>;
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any, () => socket as any, async () => (state = await auth.state()));
    await pilot.connect(1, actor);
    const keyWrite = state.state.keys.set({ session: { synthetic: new Uint8Array([1]) } });
    await writing;
    callbacks['creds.update']({});
    release();
    await keyWrite;
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(socket.end).toHaveBeenCalled();
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(await pilot.status(1, actor)).toEqual({ status: 'disconnected', qr: null, account: null });
    expect(await auth.read('creds')).toBeNull();
    expect((await state.state.keys.get('session', ['synthetic'])).synthetic).toBeNull();
    await expect(state.state.keys.set({ session: { late: new Uint8Array([2]) } })).rejects.toThrow('revogada');
  });

  it('falha de saveCreds e disconnect serializam revogação por tenant', async () => {
    const callbacks: Record<string, (data: any) => void> = {};
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let revokes = 0, active = 0, maximumActive = 0;
    const socket = { ev: { on: (name: string, cb: any) => { callbacks[name] = cb; } }, end: jest.fn(), logout: jest.fn() };
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any,
      () => socket as any, async () => ({ state: { creds: {}, keys: {} }, saveCreds: async () => { throw new Error('disk failed'); }, revoke: async () => { revokes++; maximumActive = Math.max(maximumActive, ++active); await gate; active--; } } as any));
    await pilot.connect(1, actor);
    callbacks['creds.update']({});
    await new Promise(resolve => setTimeout(resolve, 0));
    const disconnecting = pilot.disconnect(1, actor);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(revokes).toBe(1);
    release();
    await disconnecting;
    expect(revokes).toBeGreaterThanOrEqual(1);
    expect(maximumActive).toBe(1);
    expect((await pilot.status(1, actor)).status).toBe('disconnected');
  });

  it('normaliza DDI 351 sem duplicar prefixo; preserva Brasil e rejeita ambiguidade', () => {
    expect(normalizePhone('351912345678', '351')).toBe('351912345678');
    expect(normalizePhone('912345678', '351')).toBe('351912345678');
    expect(normalizePhone('+351 912 345 678', '351')).toBe('351912345678');
    expect(normalizePhone('35191234567', '351')).toBeNull();
    expect(normalizePhone('53987654321', '55')).toBe('5553987654321');
    expect(normalizePhone('5553987654321', '55')).toBe('5553987654321');
  });

  it('não cria socket para outra conta, papel ou personificação', async () => {
    let opened = 0;
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any, () => { opened++; return {} as any; });
    await expect(pilot.connect(1, { ...actor, restauranteId: 2 })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(pilot.connect(1, { ...actor, role: 'MANAGER' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(pilot.connect(1, { ...actor, impersonating: true })).rejects.toBeInstanceOf(ForbiddenException);
    expect(opened).toBe(0);
  });

  it('expõe rotas de conexão apenas no controlador ADMIN e registra provider', () => {
    expect(Reflect.getMetadata(MODULE_METADATA.PROVIDERS, UsuariosModule)).toContain(WhatsAppPilotService);
    expect(typeof AmigoSecretoController.prototype.whatsappStatus).toBe('function');
    expect(typeof AmigoSecretoController.prototype.whatsappConnect).toBe('function');
    expect(typeof AmigoSecretoController.prototype.whatsappDisconnect).toBe('function');
  });

  it('sem configuração local não abre conexão nem expõe QR', async () => {
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any);
    await expect(pilot.connect(1, actor)).rejects.toThrow('Piloto local desativado');
    expect(await pilot.status(1, actor)).toEqual({ status: 'disconnected', qr: null, account: null });
  });

  it('revoga somente credenciais do tenant após desconectar, sem gravação tardia', async () => {
    const key = randomBytes(32).toString('hex');
    const auth = new EncryptedTenantAuth(dir, key, 1);
    const other = new EncryptedTenantAuth(dir, key, 2);
    await auth.write('creds', { registered: true });
    await auth.write(`key-session-${'a'.repeat(64)}`, { private: true });
    await other.write('creds', { registered: true });
    const callbacks: Record<string, (data: any) => void> = {};
    const socket = { ev: { on: (name: string, cb: any) => { callbacks[name] = cb; } }, end: jest.fn(), logout: jest.fn().mockResolvedValue(undefined) };
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any, () => socket as any,
      async () => ({ ...await auth.state(), revoke: () => auth.revoke() }));
    await pilot.connect(1, actor);
    await pilot.disconnect(1, actor);
    callbacks['creds.update']({});
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(await auth.read('creds')).toBeNull();
    expect(await auth.read(`key-session-${'a'.repeat(64)}`)).toBeNull();
    expect(await other.read('creds')).toEqual({ registered: true });
    expect(socket.logout).not.toHaveBeenCalled();
    expect(socket.end).toHaveBeenCalled();
  });

  it('envia somente com conta conectada e identidade exata; falha não é êxito', async () => {
    const callbacks: Record<string, (data: any) => void> = {};
    const socket = { user: { id: '5511999999999:1@s.whatsapp.net' }, ev: { on: (name: string, cb: any) => { callbacks[name] = cb; } }, end: jest.fn(), onWhatsApp: jest.fn().mockResolvedValue([{ jid: '5511999999999@s.whatsapp.net', exists: true }]), sendMessage: jest.fn().mockResolvedValue({ key: { id: 'synthetic' } }) };
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any, () => socket as any,
      async () => ({ state: { creds: {}, keys: {} }, saveCreds: async () => {}, revoke: async () => {} } as any));
    await pilot.connect(1, actor);
    await expect(pilot.send(1, '5511999999999', { phone: '11999999999' }, { receiverName: 'B' })).rejects.toThrow();
    callbacks['connection.update']({ connection: 'open' });
    await expect(pilot.send(1, 'wrong', { phone: '11999999999' }, { receiverName: 'B' })).rejects.toThrow();
    expect(socket.sendMessage).not.toHaveBeenCalled();
    // key.id confirms provider acceptance only; this fixture emits no delivery receipt.
    expect(await pilot.send(1, '5511999999999', { phone: '11999999999' }, { receiverName: 'B' })).toEqual({ status: 'SENT', messageId: 'synthetic', recipientJid: '5511999999999@s.whatsapp.net' });
    expect(socket.sendMessage).toHaveBeenCalledTimes(1);
    expect(socket.sendMessage.mock.calls[0][0]).toBe('5511999999999@s.whatsapp.net');
    socket.sendMessage.mockRejectedValueOnce(new Error('unknown outcome'));
    await expect(pilot.send(1, '5511999999999', { phone: '11999999999' }, { receiverName: 'B' })).rejects.toThrow();
  });

  it('serializa connect/disconnect enquanto auth e revogação aguardam, sem ressuscitar QR', async () => {
    let releaseAuth!: () => void;
    let releaseRevoke!: () => void;
    const authGate = new Promise<void>(resolve => { releaseAuth = resolve; });
    const revokeGate = new Promise<void>(resolve => { releaseRevoke = resolve; });
    const callbacks: Record<string, (data: any) => void> = {};
    const socket = { ev: { on: (name: string, cb: any) => { callbacks[name] = cb; } }, logout: jest.fn().mockResolvedValue(undefined), end: jest.fn() };
    let opens = 0;
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any,
      () => { opens++; return socket as any; }, async () => { await authGate; return { state: { creds: {}, keys: {} }, saveCreds: async () => {}, revoke: async () => { await revokeGate; } } as any; });
    const connecting = pilot.connect(1, actor);
    await Promise.resolve();
    const disconnecting = pilot.disconnect(1, actor);
    releaseAuth();
    await connecting;
    releaseRevoke();
    await disconnecting;
    callbacks['connection.update']({ qr: 'stale' });
    expect(opens).toBe(1);
    expect(await pilot.status(1, actor)).toEqual({ status: 'disconnected', qr: null, account: null });
  });

  it('não abre nova sessão enquanto revogação anterior está pendente', async () => {
    let release!: () => void;
    const revoked = new Promise<void>(resolve => { release = resolve; });
    let opens = 0;
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any,
      () => { opens++; return { ev: { on: () => {} }, logout: async () => {}, end: jest.fn() } as any; },
      async () => ({ state: { creds: {}, keys: {} }, saveCreds: async () => {}, revoke: async () => { await revoked; } } as any));
    await pilot.connect(1, actor);
    const disconnecting = pilot.disconnect(1, actor);
    const reconnecting = pilot.connect(1, actor);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(opens).toBe(1);
    release();
    await Promise.all([disconnecting, reconnecting]);
    expect(opens).toBe(2);
  });

  it('revoga escrita de chaves pendente após close antes de desconectar', async () => {
    const key = randomBytes(32).toString('hex');
    const auth = new EncryptedTenantAuth(dir, key, 1);
    await auth.write('creds', { registered: true });
    const callbacks: Record<string, (data: any) => void> = {};
    const socket = { ev: { on: (name: string, cb: any) => { callbacks[name] = cb; } }, logout: jest.fn().mockResolvedValue(undefined), end: jest.fn() };
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any,
      () => socket as any, async () => auth.state());
    await pilot.connect(1, actor);
    callbacks['connection.update']({ connection: 'close' });
    expect((await pilot.status(1, actor)).status).toBe('closed');
    callbacks['connection.update']({ qr: 'stale' });
    expect((await pilot.status(1, actor)).qr).toBeNull();
    expect(await pilot.disconnect(1, actor)).toMatchObject({ remoteLogout: 'unconfirmed', warning: expect.stringContaining('telefone') });
    expect(await auth.read('creds')).toBeNull();
    expect(socket.logout).not.toHaveBeenCalled();
  });

  it('logout remoto conectado precede revogação e fechamento', async () => {
    const callbacks: Record<string, (data: any) => void> = {};
    let finish!: () => void;
    const gate = new Promise<void>(resolve => { finish = resolve; });
    const socket = { user: { id: '5511999999999@s.whatsapp.net' }, ev: { on: (name: string, cb: any) => { callbacks[name] = cb; } }, logout: jest.fn(() => gate), end: jest.fn() };
    const revoke = jest.fn().mockResolvedValue(undefined);
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any, () => socket as any,
      async () => ({ state: { creds: {}, keys: {} }, saveCreds: async () => {}, revoke } as any));
    await pilot.connect(1, actor);
    callbacks['connection.update']({ connection: 'open' });
    const disconnecting = pilot.disconnect(1, actor);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(socket.logout).toHaveBeenCalledTimes(1);
    expect(revoke).not.toHaveBeenCalled();
    expect(socket.end).not.toHaveBeenCalled();
    finish();
    expect(await disconnecting).toMatchObject({ status: 'disconnected', remoteLogout: 'confirmed' });
    expect(revoke).toHaveBeenCalledTimes(1);
    expect(socket.end).toHaveBeenCalledTimes(1);
  });

  it('falha no logout remoto não confirma unlink; revoga local e bloqueia envio', async () => {
    const callbacks: Record<string, (data: any) => void> = {};
    const socket = { user: { id: '5511999999999@s.whatsapp.net' }, ev: { on: (name: string, cb: any) => { callbacks[name] = cb; } }, logout: jest.fn().mockRejectedValue(new Error('offline')), end: jest.fn() };
    const revoke = jest.fn().mockResolvedValue(undefined);
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any, () => socket as any,
      async () => ({ state: { creds: {}, keys: {} }, saveCreds: async () => {}, revoke } as any));
    await pilot.connect(1, actor); callbacks['connection.update']({ connection: 'open' });
    expect(await pilot.disconnect(1, actor)).toMatchObject({ status: 'disconnected', remoteLogout: 'unconfirmed', warning: expect.stringContaining('telefone') });
    expect(revoke).toHaveBeenCalledTimes(1);
    expect(socket.end).toHaveBeenCalledTimes(1);
    await expect(pilot.send(1, '5511999999999', { phone: '11999999999' }, { receiverName: 'B' })).rejects.toThrow();
  });

  it('limita timeout de logout remoto e ainda revoga local', async () => {
    jest.useFakeTimers();
    try {
      const callbacks: Record<string, (data: any) => void> = {};
      const socket = { user: { id: '5511999999999@s.whatsapp.net' }, ev: { on: (name: string, cb: any) => { callbacks[name] = cb; } }, logout: jest.fn(() => new Promise<void>(() => {})), end: jest.fn() };
      const revoke = jest.fn().mockResolvedValue(undefined);
      const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any, () => socket as any,
        async () => ({ state: { creds: {}, keys: {} }, saveCreds: async () => {}, revoke } as any));
      await pilot.connect(1, actor); callbacks['connection.update']({ connection: 'open' });
      const disconnecting = pilot.disconnect(1, actor);
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
      await jest.advanceTimersByTimeAsync(5000);
      expect(await disconnecting).toMatchObject({ remoteLogout: 'unconfirmed', warning: expect.stringContaining('telefone') });
      expect(revoke).toHaveBeenCalledTimes(1);
      expect(socket.end).toHaveBeenCalledTimes(1);
    } finally { jest.useRealTimers(); }
  });

  it('reinicia automaticamente após scan 515 sem revogar credenciais, só conecta com identidade', async () => {
    const callbacks: Array<(data: any) => void> = [];
    const sockets: any[] = [];
    const revoke = jest.fn();
    const auth = jest.fn(async () => ({ state: { creds: { registered: true }, keys: {} }, saveCreds: async () => {}, revoke } as any));
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any,
      () => { const socket = { ev: { on: (name: string, cb: any) => { if (name === 'connection.update') callbacks.push(cb); } }, end: jest.fn(), user: undefined as any }; sockets.push(socket); return socket as any; }, auth);
    await pilot.connect(1, actor);
    callbacks[0]({ qr: 'scan' });
    callbacks[0]({ connection: 'close', lastDisconnect: { error: { output: { statusCode: 515 } } } });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(sockets).toHaveLength(2);
    expect(revoke).not.toHaveBeenCalled();
    expect(auth).toHaveBeenCalledTimes(2);
    expect((await pilot.status(1, actor)).status).not.toBe('connected');
    sockets[1].user = { id: '5511999999999@s.whatsapp.net' };
    callbacks[1]({ connection: 'open' });
    expect(await pilot.status(1, actor)).toMatchObject({ status: 'connected', account: '5511999999999' });
  });

  it('não reinicia sobre credenciais cuja gravação falhou após 515', async () => {
    const callbacks: Record<string, (data: any) => void> = {};
    let opens = 0;
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any,
      () => { opens++; return { ev: { on: (name: string, cb: any) => { callbacks[name] = cb; } }, end: jest.fn() } as any; },
      async () => ({ state: { creds: {}, keys: {} }, saveCreds: async () => { throw new Error('disk failure'); }, revoke: async () => {} } as any));
    await pilot.connect(1, actor);
    callbacks['creds.update']({});
    callbacks['connection.update']({ connection: 'close', lastDisconnect: { error: { output: { statusCode: 515 } } } });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(opens).toBe(1);
    expect((await pilot.status(1, actor)).status).not.toBe('connected');
  });

  it('não permanece conectando indefinidamente sem QR ou open', async () => {
    const socket = { ev: { on: jest.fn() }, end: jest.fn() };
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any,
      () => socket as any, async () => ({ state: { creds: {}, keys: {} }, saveCreds: async () => {}, revoke: async () => {} } as any));
    await pilot.connect(1, actor);
    jest.useFakeTimers();
    try {
      jest.advanceTimersByTime(121000);
      expect(await pilot.status(1, actor)).toMatchObject({ status: 'closed', warning: expect.stringMatching(/tempo|QR/i) });
    } finally { jest.useRealTimers(); }
    expect(socket.end).toHaveBeenCalled();
  });

  it('não marca open sem socket.user.id como conectado', async () => {
    const callbacks: Record<string, (data: any) => void> = {};
    const socket = { ev: { on: (name: string, cb: any) => { callbacks[name] = cb; } }, end: jest.fn() };
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any,
      () => socket as any, async () => ({ state: { creds: {}, keys: {} }, saveCreds: async () => {}, revoke: async () => {} } as any));
    await pilot.connect(1, actor);
    callbacks['connection.update']({ connection: 'open' });
    expect(await pilot.status(1, actor)).toMatchObject({ status: 'closed', account: null, warning: expect.stringContaining('identidade') });
  });

  it('limita reinícios 515 e mostra erro em português em vez de esperar indefinidamente', async () => {
    const callbacks: Array<(data: any) => void> = [];
    let opens = 0;
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any,
      () => { opens++; return { ev: { on: (name: string, cb: any) => { if (name === 'connection.update') callbacks.push(cb); } }, end: jest.fn() } as any; },
      async () => ({ state: { creds: {}, keys: {} }, saveCreds: async () => {}, revoke: async () => {} } as any));
    await pilot.connect(1, actor);
    callbacks[0]({ connection: 'close', lastDisconnect: { error: { output: { statusCode: 515 } } } });
    await new Promise(resolve => setTimeout(resolve, 0));
    callbacks[1]({ connection: 'close', lastDisconnect: { error: { output: { statusCode: 515 } } } });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(opens).toBe(2);
    expect(await pilot.status(1, actor)).toMatchObject({ status: 'closed', warning: expect.stringMatching(/conexão|reiniciar/i) });
  });

  it('reconnect após close preserva credenciais sem confirmar logout remoto', async () => {
    const callbacks: Record<string, (data: any) => void> = {};
    const sockets: { end: jest.Mock; logout: jest.Mock }[] = [];
    const revoke = jest.fn().mockResolvedValue(undefined);
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any,
      () => { const socket = { ev: { on: (name: string, cb: any) => { callbacks[name] = cb; } }, end: jest.fn(), logout: jest.fn() }; sockets.push(socket); return socket as any; },
      async () => ({ state: { creds: {}, keys: {} }, saveCreds: async () => {}, revoke } as any));
    await pilot.connect(1, actor);
    callbacks['connection.update']({ connection: 'close' });
    expect(await pilot.connect(1, actor)).toMatchObject({ warning: expect.stringContaining('telefone'), remoteLogout: 'unconfirmed' });
    expect(revoke).not.toHaveBeenCalled();
    expect(sockets[0].logout).not.toHaveBeenCalled();
    expect(sockets[0].end).toHaveBeenCalled();
    expect(sockets).toHaveLength(2);
  });

  it('mantém socket rastreável quando revogação falha, sem abrir outro', async () => {
    const callbacks: Record<string, (data: any) => void> = {};
    const socket = { ev: { on: (name: string, cb: any) => { callbacks[name] = cb; } }, logout: jest.fn(), end: jest.fn() };
    let opens = 0;
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any,
      () => { opens++; return socket as any; }, async () => ({ state: { creds: {}, keys: {} }, saveCreds: async () => {}, revoke: async () => { throw new Error('revoke failed'); } } as any));
    await pilot.connect(1, actor);
    callbacks['connection.update']({ connection: 'close' });
    await expect(pilot.disconnect(1, actor)).rejects.toThrow('revoke failed');
    expect(socket.end).toHaveBeenCalled();
    socket.end.mockClear();
    await expect(pilot.connect(1, actor)).rejects.toThrow('revoke failed');
    expect(socket.end).toHaveBeenCalledTimes(1);
    expect(opens).toBe(1);
  });

  it('disconnect aguarda o envio em curso antes de declarar desconexão', async () => {
    let release!: () => void;
    const sending = new Promise<{ key: { id: string } }>(resolve => { release = () => resolve({ key: { id: 'synthetic' } }); });
    const callbacks: Record<string, (data: any) => void> = {};
    const socket = { user: { id: '5511999999999@s.whatsapp.net' }, ev: { on: (name: string, cb: any) => { callbacks[name] = cb; } }, onWhatsApp: jest.fn().mockResolvedValue([{ jid: '5511999999999@s.whatsapp.net', exists: true }]), sendMessage: jest.fn(() => sending), logout: jest.fn().mockResolvedValue(undefined), end: jest.fn() };
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any,
      () => socket as any, async () => ({ state: { creds: {}, keys: {} }, saveCreds: async () => {}, revoke: async () => {} } as any));
    await pilot.connect(1, actor);
    callbacks['connection.update']({ connection: 'open' });
    const dispatch = pilot.send(1, '5511999999999', { phone: '11999999999' }, { receiverName: 'B' });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(socket.sendMessage).toHaveBeenCalledTimes(1);
    let disconnected = false;
    const disconnect = pilot.disconnect(1, actor).then(() => { disconnected = true; });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(disconnected).toBe(false);
    release();
    await Promise.all([dispatch, disconnect]);
    expect(socket.end).toHaveBeenCalled();
    await expect(pilot.send(1, '5511999999999', { phone: '11999999999' }, { receiverName: 'B' })).rejects.toThrow();
    expect(socket.sendMessage).toHaveBeenCalledTimes(1);
  });

  it('não duplica socket em conexões simultâneas', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let opens = 0;
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any,
      () => { opens++; return { ev: { on: () => {} } } as any; }, async () => { await gate; return { state: { creds: {}, keys: {} }, saveCreds: async () => {}, revoke: async () => {} } as any; });
    const first = pilot.connect(1, actor); const second = pilot.connect(1, actor);
    release(); await Promise.all([first, second]);
    expect(opens).toBe(1);
  });

  it('normaliza destinatários internacionais pelo mesmo contrato do sorteio', async () => {
    const callbacks: Record<string, (data: any) => void> = {};
    const socket = { user: { id: '5511999999999@s.whatsapp.net' }, ev: { on: (name: string, cb: any) => { callbacks[name] = cb; } }, onWhatsApp: jest.fn().mockResolvedValue([{ jid: '447911123456@s.whatsapp.net', exists: true }]), sendMessage: jest.fn().mockResolvedValue({ key: { id: 'synthetic' } }) };
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any, () => socket as any,
      async () => ({ state: { creds: {}, keys: {} }, saveCreds: async () => {}, revoke: async () => {} } as any));
    await pilot.connect(1, actor); callbacks['connection.update']({ connection: 'open' });
    await pilot.send(1, '5511999999999', { phone: '+447911123456' }, { receiverName: 'B' }, '44');
    expect(socket.sendMessage.mock.calls[0][0]).toBe('447911123456@s.whatsapp.net');
    await expect(pilot.send(1, '5511999999999', { phone: 'abc' }, { receiverName: 'B' }, '44')).rejects.toThrow();
    expect(socket.sendMessage).toHaveBeenCalledTimes(1);
  });

  it('QR expira; eventos de sessão antiga não substituem sessão atual', async () => {
    const sockets: { ev: { on: jest.Mock }; end: jest.Mock; user?: { id: string } }[] = [];
    const callbacks: Record<string, ((data: any) => void)[]> = {};
    const pilot = new WhatsAppPilotService({ restaurante: { findFirst: async () => ({ id: 1 }) } } as any, () => {
      const socket = { ev: { on: jest.fn((name: string, cb: (data: any) => void) => (callbacks[name] ??= []).push(cb)) }, end: jest.fn() };
      sockets.push(socket); return socket as any;
    }, () => ({ state: { creds: { registered: false }, keys: { get: async () => ({}), set: async () => {} } }, saveCreds: async () => {}, revoke: async () => {} } as any));
    await pilot.connect(1, actor);
    callbacks['connection.update'][0]({ qr: 'synthetic-qr' });
    expect((await pilot.status(1, actor)).qr).toBe('synthetic-qr');
    await pilot.disconnect(1, actor);
    await pilot.connect(1, actor);
    callbacks['connection.update'][0]({ qr: 'stale-qr', connection: 'open' });
    expect((await pilot.status(1, actor)).qr).toBeNull();
    expect((await pilot.status(1, actor)).status).not.toBe('connected');
    callbacks['connection.update'][1]({ qr: 'current-qr' });
    jest.useFakeTimers();
    try { jest.advanceTimersByTime(121000); expect(await pilot.status(1, actor)).toMatchObject({ status: 'closed', qr: null, warning: expect.stringContaining('QR') }); }
    finally { jest.useRealTimers(); }
    expect(sockets[0].end).toHaveBeenCalled();
  });
});

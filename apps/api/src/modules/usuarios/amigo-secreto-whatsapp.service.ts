import { ForbiddenException, Inject, Injectable, Optional, ServiceUnavailableException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile, unlink, readdir, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import type makeWASocket from '@whiskeysockets/baileys';
import type { AuthenticationState } from '@whiskeysockets/baileys';

// CommonJS Nest must load Baileys 7 ESM through native import(), not transpiled require().
const loadBaileys = () => (new Function('return import("@whiskeysockets/baileys")')() as Promise<typeof import('@whiskeysockets/baileys')>);
const bufferJson = {
  replacer(_key: string, value: any) { return value?.type === 'Buffer' && Array.isArray(value.data) ? { __bytes: value.data } : value instanceof Uint8Array ? { __bytes: [...value] } : value; },
  reviver(_key: string, value: any) { return value?.type === 'Buffer' && Array.isArray(value.data) ? Buffer.from(value.data) : value && Array.isArray(value.__bytes) ? Buffer.from(value.__bytes) : value; },
};
import { PrismaService } from '../../prisma/prisma.service';
import { normalizePhone } from './amigo-secreto.service';

// ponytail: serialização por tenant neste processo; múltiplas réplicas exigem lease distribuído.

type Actor = { role: string; restauranteId: number | null; impersonating?: boolean };
type Socket = ReturnType<typeof makeWASocket>;
type Session = { socket: Socket; status: 'connecting' | 'qr' | 'connected' | 'closed' | 'disconnected'; qr: string | null; qrAt: number; account: string | null; revoke: () => Promise<void>; restarts: number; warning?: string; credentialsSaved: Promise<void>; revocationRequired?: boolean; startedAt: number };

// ponytail: um processo piloto local; múltiplas réplicas exigem lease distribuído antes de operar sessões.
export class EncryptedTenantAuth {
  private readonly key: Buffer;
  private readonly root: string;
  private readonly tenant: number;
  constructor(dir: string, hexKey: string, tenant: number) {
    if (!/^[0-9a-f]{64}$/i.test(hexKey) || !Number.isSafeInteger(tenant) || tenant <= 0) throw new Error('Configuração de autenticação inválida');
    this.key = Buffer.from(hexKey, 'hex');
    this.tenant = tenant;
    this.root = join(dir, String(tenant));
  }
  private file(name: string) {
    if (!/^[a-z0-9_-]{1,150}$/i.test(name)) throw new Error('Nome de credencial inválido');
    return join(this.root, `${name}.enc`);
  }
  async read(name: string): Promise<any | null> {
    let raw: Buffer;
    try { raw = await readFile(this.file(name)); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    const decipher = createDecipheriv('aes-256-gcm', this.key, raw.subarray(0, 12));
    decipher.setAAD(Buffer.from(`${this.tenant}:${name}`));
    decipher.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString(), bufferJson.reviver);
  }
  async write(name: string, value: unknown) {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, nonce);
    cipher.setAAD(Buffer.from(`${this.tenant}:${name}`));
    const payload = Buffer.concat([cipher.update(JSON.stringify(value, bufferJson.replacer)), cipher.final()]);
    const temp = this.file(name) + '.' + randomBytes(8).toString('hex');
    try { await writeFile(temp, Buffer.concat([nonce, cipher.getAuthTag(), payload]), { mode: 0o600, flag: 'wx' }); await rename(temp, this.file(name)); }
    finally { await unlink(temp).catch(() => undefined); }
  }
  async revoke() {
    // Only encrypted files created by this adapter in this tenant directory; never remove the directory or other tenants.
    let entries;
    try { entries = await readdir(this.root); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    for (const name of entries) {
      if (name !== 'creds.enc' && !/^key-[a-z0-9_-]+-[a-f0-9]{64}\.enc$/i.test(name)) continue;
      const path = join(this.root, name);
      if ((await lstat(path)).isFile()) await unlink(path);
    }
  }
  async state(): Promise<{ state: AuthenticationState; saveCreds: () => Promise<void>; revoke: () => Promise<void> }> {
    const creds = await this.read('creds') ?? (await loadBaileys()).initAuthCreds();
    let pending = Promise.resolve();
    let closed = false;
    const queue = (write: () => Promise<void>): Promise<void> => {
      if (closed) return Promise.reject(new Error('Sessão revogada'));
      const result = pending.catch(() => undefined).then(write);
      pending = result.catch(() => undefined);
      return result;
    };
    return {
      state: { creds, keys: {
        get: async (type, ids) => Object.fromEntries(await Promise.all(ids.map(async id => [id, await this.read(`key-${type}-${createHash('sha256').update(id).digest('hex')}`)]))),
        set: data => queue(async () => { for (const [type, values] of Object.entries(data)) for (const [id, value] of Object.entries(values)) {
          const name = `key-${type}-${createHash('sha256').update(id).digest('hex')}`;
          if (value) await this.write(name, value);
          else await unlink(this.file(name)).catch(error => { if (error.code !== 'ENOENT') throw error; });
        } }),
      } },
      saveCreds: () => queue(() => this.write('creds', creds)),
      revoke: async () => { closed = true; await pending; await this.revoke(); },
    };
  }
}

@Injectable()
export class WhatsAppPilotService {
  private readonly sessions = new Map<number, Session>();
  private readonly operations = new Map<number, Promise<void>>();
  // ponytail: recibos antecipados só em memória; reinício antes do commit mantém estado não verificado.
  private readonly earlyReceipts = new Map<string, 'DELIVERED' | 'READ'>();
  private receiptKey(tenant: number, jid: string, id: string) { return `${tenant}:${jid}:${id}`; }
  async reconcileReceipt(tenant: number, jid: string, id: string) {
    const key = this.receiptKey(tenant, jid, id);
    const status = this.earlyReceipts.get(key);
    if (status) { await this.persistReceipt(tenant, jid, id, status); this.earlyReceipts.delete(key); }
  }
  private async persistReceipt(tenant: number, jid: string, id: string, deliveryStatus: 'DELIVERED' | 'READ') {
    const count = deliveryStatus === 'READ'
      ? await this.prisma.$executeRaw`UPDATE amigo_secreto_envio_item SET delivery_status = 'READ' WHERE restaurante_id = ${tenant} AND recipient_jid = ${jid} AND message_id = ${id} AND status = 'SENT' AND delivery_status IN ('ACCEPTED_UNVERIFIED', 'DELIVERED')`
      : await this.prisma.$executeRaw`UPDATE amigo_secreto_envio_item SET delivery_status = 'DELIVERED' WHERE restaurante_id = ${tenant} AND recipient_jid = ${jid} AND message_id = ${id} AND status = 'SENT' AND delivery_status = 'ACCEPTED_UNVERIFIED'`;
    const key = this.receiptKey(tenant, jid, id);
    if (!count && (this.earlyReceipts.has(key) || this.earlyReceipts.size < 100)) this.earlyReceipts.set(key, this.earlyReceipts.get(key) === 'READ' ? 'READ' : deliveryStatus);
  }
  private serialize<T>(tenant: number, operation: () => Promise<T>): Promise<T> {
    const previous = this.operations.get(tenant) ?? Promise.resolve();
    const result = previous.catch(() => undefined).then(operation);
    const finished = result.then(() => undefined, () => undefined);
    this.operations.set(tenant, finished);
    void finished.then(() => { if (this.operations.get(tenant) === finished) this.operations.delete(tenant); });
    return result;
  }
  constructor(private readonly prisma: PrismaService,
    @Optional() @Inject('AMIGO_WA_SOCKET_FACTORY') private readonly socketFactory?: typeof makeWASocket,
    @Optional() @Inject('AMIGO_WA_AUTH_FACTORY') private readonly authFactory?: (tenant: number) => Promise<{ state: AuthenticationState; saveCreds: () => Promise<void>; revoke?: () => Promise<void> }>) {}
  private async authorize(tenant: number, actor: Actor) {
    if (!Number.isSafeInteger(tenant) || tenant <= 0 || actor?.role !== UserRole.ADMIN || actor.restauranteId !== tenant || actor.impersonating ||
      !await this.prisma.restaurante.findFirst({ where: { id: tenant, ativo: true }, select: { id: true } })) throw new ForbiddenException();
  }
  private auth(tenant: number) {
    if (this.authFactory) return this.authFactory(tenant);
    if (process.env.AMIGO_WHATSAPP_PILOT !== '1' || !process.env.AMIGO_WHATSAPP_AUTH_DIR || !process.env.AMIGO_WHATSAPP_AUTH_KEY) throw new ServiceUnavailableException('Piloto local desativado.');
    return new EncryptedTenantAuth(process.env.AMIGO_WHATSAPP_AUTH_DIR, process.env.AMIGO_WHATSAPP_AUTH_KEY, tenant).state();
  }
  async connect(tenant: number, actor: Actor) {
    await this.authorize(tenant, actor);
    return this.serialize(tenant, async () => {
    const existing = this.sessions.get(tenant);
    const reconnectAfterClose = existing?.status === 'closed';
    if (reconnectAfterClose) {
      await existing.credentialsSaved;
      existing.socket.end(undefined);
      if (existing.revocationRequired) { await existing.revoke(); this.sessions.delete(tenant); }
    } else if (existing) return this.status(tenant, actor);
    const { state, saveCreds, revoke } = await this.auth(tenant);
    // No history, contacts, messages or presence; no socket is opened without explicit local opt-in.
    const socket = (this.socketFactory ?? (await loadBaileys()).default)({ auth: state, syncFullHistory: false, shouldSyncHistoryMessage: () => false, markOnlineOnConnect: false,
      logger: { level: 'silent', child() { return this; }, trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {} } as any });
    const session: Session = { socket, status: 'connecting', qr: null, qrAt: 0, account: null, restarts: existing?.restarts ?? 0, startedAt: Date.now(), credentialsSaved: Promise.resolve(), revoke: revoke ?? (async () => { throw new ServiceUnavailableException('Revogação indisponível.'); }) };
    this.sessions.set(tenant, session);
    socket.ev.on('messages.update', updates => {
      if (this.sessions.get(tenant) !== session || session.status !== 'connected') return;
      for (const { key, update } of updates) {
        if (key.fromMe !== true || !key.id || !/^\d{10,15}@s\.whatsapp\.net$/.test(key.remoteJid ?? '')) continue;
        const deliveryStatus = update.status === 4 ? 'READ' : update.status === 3 ? 'DELIVERED' : null;
        if (deliveryStatus) void this.persistReceipt(tenant, key.remoteJid!, key.id, deliveryStatus).catch(() => undefined);
      }
    });
    socket.ev.on('creds.update', () => {
      if (this.sessions.get(tenant) !== session) return;
      const saved = saveCreds();
      session.credentialsSaved = Promise.all([session.credentialsSaved, saved]).then(() => undefined);
      void session.credentialsSaved.catch(() => undefined);
      void saved.catch(() => { session.revocationRequired = true; return this.serialize(tenant, async () => {
        if (this.sessions.get(tenant) !== session) return;
        session.status = 'closed'; session.qr = null; session.account = null; session.revocationRequired = true;
        socket.end(undefined);
        // Drain queued Signal key writes; keep closed session if revocation fails.
        try {
          await session.revoke();
          if (this.sessions.get(tenant) === session) this.sessions.delete(tenant);
        } catch { /* connect/disconnect retries revocation. */ }
      }); });
    });
    socket.ev.on('connection.update', ({ qr, connection, lastDisconnect }) => {
      if (this.sessions.get(tenant) !== session || session.status === 'closed') return;
      if (connection === 'close') {
        session.status = 'closed'; session.qr = null; session.account = null;
        const reason = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
        if (reason === 515 && session.restarts < 1 && !session.revocationRequired) {
          void session.credentialsSaved.then(() => {
            if (this.sessions.get(tenant) === session && !session.revocationRequired) return this.connect(tenant, actor);
          }).catch(() => { session.warning = 'Falha ao salvar credenciais WhatsApp. Tente conectar novamente.'; });
        } else {
          session.warning = reason === 401 ? 'Sessão WhatsApp desconectada no telefone. Conecte novamente.' : 'Conexão WhatsApp encerrada. Tente conectar novamente.';
          if (reason === 401) { session.revocationRequired = true; void this.serialize(tenant, async () => {
            if (this.sessions.get(tenant) !== session) return;
            socket.end(undefined);
            try { await session.revoke(); this.sessions.delete(tenant); }
            catch { session.warning = 'Falha ao revogar credenciais WhatsApp. Tente desconectar novamente.'; }
          }); }
        }
      } else if (connection === 'open') {
        const account = socket.user?.id?.split('@')[0]?.split(':')[0];
        if (account && /^\d{10,15}$/.test(account)) { session.status = 'connected'; session.qr = null; session.account = account; session.restarts = 0; }
        else { session.status = 'closed'; session.qr = null; session.warning = 'Conexão WhatsApp sem identidade válida. Tente conectar novamente.'; socket.end(undefined); }
      } else if (qr) { session.qr = qr; session.qrAt = Date.now(); session.status = 'qr'; }
    });
    if (reconnectAfterClose) session.restarts = existing.restarts + 1;
    return { ...await this.status(tenant, actor), ...(reconnectAfterClose ? {
      remoteLogout: 'unconfirmed' as const,
      warning: 'Sessão anterior fechada; verifique dispositivos vinculados no telefone e remova esta sessão se necessário.',
    } : {}) };
    });
  }
  async status(tenant: number, actor: Actor) {
    await this.authorize(tenant, actor);
    const session = this.sessions.get(tenant);
    if (!session) return { status: 'disconnected', qr: null, account: null };
    if ((session.status === 'qr' && Date.now() - session.qrAt >= 120000) || (session.status === 'connecting' && Date.now() - session.startedAt >= 120000)) {
      const wasQr = session.status === 'qr';
      session.status = 'closed'; session.qr = null;
      session.warning = wasQr ? 'QR expirou. Tente conectar novamente.' : 'Tempo esgotado ao conectar WhatsApp. Tente novamente.';
      session.socket.end(undefined);
    }
    return { status: session.status, qr: session.qr, account: session.account, ...(session.warning ? { warning: session.warning } : {}) };
  }
  async disconnect(tenant: number, actor: Actor) {
    await this.authorize(tenant, actor);
    return this.serialize(tenant, async () => {
    const session = this.sessions.get(tenant);
    const connected = session?.status === 'connected';
    let remoteLogout: 'confirmed' | 'unconfirmed' = 'unconfirmed';
    if (session) {
      // Block sends immediately. Only a live connected socket can attempt remote unlink.
      session.status = 'closed'; session.qr = null; session.account = null;
      if (connected) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            session.socket.logout(),
            new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Logout remoto expirou')), 5000); }),
          ]);
          remoteLogout = 'confirmed';
        } catch { /* Remote unlink remains unconfirmed; local revocation still mandatory. */ }
        finally { if (timer) clearTimeout(timer); }
      }
      session.socket.end(undefined);
      session.revocationRequired = true;
      await session.revoke();
      this.sessions.delete(tenant);
    } else {
      const { revoke } = await this.auth(tenant);
      if (!revoke) throw new ServiceUnavailableException('Revogação indisponível.');
      await revoke();
    }
    return { status: 'disconnected', qr: null, account: null, remoteLogout,
      ...(remoteLogout === 'unconfirmed' ? { warning: 'Desconexão local concluída; verifique dispositivos vinculados no telefone e remova esta sessão se necessário.' } : {}) };
    });
  }
  private async recipientJid(socket: Socket, number: string) {
    const registered = await socket.onWhatsApp(number);
    const jid = registered?.length === 1 && registered[0].exists === true ? registered[0].jid : null;
    const canonical = number.startsWith('55') && number.length === 13 && number[4] === '9'
      ? `${number.slice(0, 4)}${number.slice(5)}@s.whatsapp.net` : null;
    if (!jid || (jid !== `${number}@s.whatsapp.net` && jid !== canonical)) throw new ServiceUnavailableException('Destinatário WhatsApp não confirmado.');
    return jid;
  }
  async send(tenant: number, account: string, recipient: { phone: string }, result: { receiverName: string }, countryCode = '55') {
    return this.serialize(tenant, async () => {
    const session = this.sessions.get(tenant);
    const number = typeof recipient?.phone === 'string' && typeof countryCode === 'string' ? normalizePhone(recipient.phone, countryCode) : null;
    if (process.env.AMIGO_WHATSAPP_PILOT !== '1' && !this.socketFactory) throw new ServiceUnavailableException('Piloto local desativado.');
    if (!session || session.status !== 'connected' || !account || session.account !== account || !number || !/^\d{10,15}$/.test(account) || !result.receiverName) throw new ServiceUnavailableException('Sessão ou destinatário indisponível.');
    const jid = await this.recipientJid(session.socket, number);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    let response: Awaited<ReturnType<Socket['sendMessage']>>;
    try {
      response = await Promise.race([
        session.socket.sendMessage(jid, { text: `Amigo secreto: você tirou ${result.receiverName}.` }),
        new Promise<never>((_, reject) => { timer = setTimeout(() => { timedOut = true; reject(new Error('Resultado do provedor incerto.')); }, 30000); timer.unref?.(); }),
      ]);
    } catch (error) {
      if (timedOut) { session.status = 'closed'; session.qr = null; session.account = null; session.socket.end(undefined); }
      throw error;
    } finally { if (timer) clearTimeout(timer); }
    if (!response?.key?.id) throw new Error('Resultado do provedor incerto.');
    return { status: 'SENT' as const, messageId: response.key.id, recipientJid: jid };
    });
  }
}

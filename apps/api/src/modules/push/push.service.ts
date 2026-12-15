import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import * as webpush from 'web-push';
import { PushSubscriptionInput, samePushKeys, validatePushSubscription } from './push-subscription.validation';

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  silent?: boolean;
}

export interface PushSendOptions {
  ttlSeconds?: number;
  timeoutMs?: number;
  topic?: string;
  expiresAt?: Date;
  restauranteId?: number;
  subscriptionIds?: number[];
  excludeSubscriptionIds?: number[];
}

export interface PushDeliveryResult {
  subscriptionId: number;
  status: 'accepted' | 'invalid' | 'transient-failure' | 'permanent-failure' | 'expired';
  statusCode?: number;
  retryAfterSeconds?: number;
}

export interface PushDeliveryReport {
  status: 'processed' | 'disabled' | 'expired';
  results: PushDeliveryResult[];
}

type SubscriptionIdentity = { id: number; usuarioId: number; p256dh: string; auth: string };
const identitySelect = { id: true, usuarioId: true, p256dh: true, auth: true } as const;

function retryAfterSeconds(error: unknown): number | undefined {
  if (!error || typeof error !== 'object' || !('headers' in error) || !error.headers || typeof error.headers !== 'object') return undefined;
  const value = (error.headers as Record<string, unknown>)['retry-after'];
  if (typeof value !== 'string' || value.length > 100) return undefined;
  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    return Number.isSafeInteger(seconds) ? seconds : undefined;
  }
  if (!/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)) return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, Math.ceil((timestamp - Date.now()) / 1000)) : undefined;
}

@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private readonly vapidDetails?: webpush.RequestOptions['vapidDetails'];

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
  ) {
    const publicKey = this.config.get<string>('VAPID_PUBLIC_KEY');
    const privateKey = this.config.get<string>('VAPID_PRIVATE_KEY');
    const subject = this.config.get<string>('VAPID_SUBJECT', 'mailto:admin@kaizenlists.com');

    if (publicKey && privateKey) {
      try {
        webpush.setVapidDetails(subject, publicKey, privateKey);
        this.vapidDetails = { subject, publicKey, privateKey };
      } catch {
        this.logger.warn('Web Push indisponível: configuração VAPID inválida');
      }
    }
  }

  getVapidPublicKey(): { publicKey: string } {
    return { publicKey: this.vapidDetails?.publicKey ?? '' };
  }

  async subscriptionStatus(usuarioId: number, input: PushSubscriptionInput) {
    const subscription = validatePushSubscription(input);
    const stored = await this.prisma.pushSubscription.findUnique({ where: { endpoint: subscription.endpoint }, select: identitySelect });
    if (this.vapidDetails && stored?.usuarioId === usuarioId && samePushKeys(stored, subscription.keys)) {
      return { subscribed: true, id: stored.id };
    }
    return { subscribed: false };
  }

  async subscribe(usuarioId: number, input: PushSubscriptionInput) {
    if (!this.vapidDetails) throw new ServiceUnavailableException('Notificações indisponíveis neste ambiente');
    const subscription = validatePushSubscription(input);
    const existing = await this.prisma.pushSubscription.findUnique({ where: { endpoint: subscription.endpoint }, select: identitySelect });
    if (existing) return this.confirmIdentity(existing, usuarioId, subscription);
    try {
      const created = await this.prisma.pushSubscription.create({
        data: { usuarioId, endpoint: subscription.endpoint, ...subscription.keys },
        select: { id: true },
      });
      return { id: created.id, subscribed: true };
    } catch (error: unknown) {
      // Duas abas podem registrar a mesma inscrição ao mesmo tempo.
      if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') {
        const winner = await this.prisma.pushSubscription.findUnique({ where: { endpoint: subscription.endpoint }, select: identitySelect });
        if (winner) return this.confirmIdentity(winner, usuarioId, subscription);
      }
      throw error;
    }
  }

  private confirmIdentity(stored: SubscriptionIdentity, usuarioId: number, input: PushSubscriptionInput) {
    if (stored.usuarioId !== usuarioId || !samePushKeys(stored, input.keys)) {
      throw new ConflictException('Não foi possível confirmar esta inscrição. Reative as notificações neste dispositivo.');
    }
    return { id: stored.id, subscribed: true };
  }

  async unsubscribe(usuarioId: number, endpoint: string) {
    // DELETE não faz rede: permite remover inscrições antigas fora da allowlist.
    if (typeof endpoint !== 'string' || !endpoint || endpoint.length > 4096) throw new BadRequestException('Endpoint de notificação inválido');
    let canonical = endpoint;
    try { canonical = new URL(endpoint).href; } catch { /* Permite limpar registro legado malformado sem fazer rede. */ }
    await this.prisma.pushSubscription.deleteMany({ where: { usuarioId, endpoint: canonical === endpoint ? endpoint : { in: [endpoint, canonical] } } });
    return { message: 'Inscrição removida' };
  }

  async sendOperatorTest(operatorId: number, targetUserId: number, restauranteId: number, sessionId: number, subscriptionId: number) {
    const session = await this.prisma.impersonationSession.findFirst({
      where: { id: sessionId, operatorId, targetUserId, restauranteId, endedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    const target = session && await this.prisma.usuario.findFirst({
      where: { id: targetUserId, restauranteId, ativo: true, aprovado: true, role: { in: ['ADMIN', 'COLLABORATOR'] } }, select: { id: true },
    });
    if (!target) throw new NotFoundException('Sessão assistida indisponível');
    const reserved = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${operatorId}::int, ${subscriptionId}::int)`;
      const owned = await tx.pushSubscription.findFirst({
        where: { id: subscriptionId, usuarioId: operatorId, usuario: { role: 'SUPER_ADMIN', ativo: true, aprovado: true } }, select: { id: true },
      });
      if (!owned) throw new NotFoundException('Inscrição do operador não encontrada');
      const previous = await tx.appLog.findFirst({
        where: { acao: 'PUSH_OPERATOR_TEST', entidade: 'PushSubscription', entidadeId: subscriptionId, usuarioId: operatorId },
        orderBy: { criadoEm: 'desc' }, select: { criadoEm: true },
      });
      if (previous && previous.criadoEm > new Date(Date.now() - 30_000)) return false;
      await tx.appLog.create({ data: { acao: 'PUSH_OPERATOR_TEST', entidade: 'PushSubscription', entidadeId: subscriptionId, usuarioId: operatorId, restauranteId, impersonationSessionId: sessionId } });
      return true;
    });
    if (!reserved) throw new HttpException('Aguarde antes de enviar outro teste', HttpStatus.TOO_MANY_REQUESTS);
    const stillActive = await this.prisma.impersonationSession.findFirst({
      where: { id: sessionId, operatorId, targetUserId, restauranteId, endedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }, select: { id: true },
    });
    if (!stillActive) throw new NotFoundException('Sessão assistida indisponível');
    const report = await this.sendToUser(operatorId, {
      title: 'Teste de lembrete de intervalo', body: 'Teste no aparelho do operador; não registra ponto.', url: '/', silent: false,
    }, { subscriptionIds: [subscriptionId], ttlSeconds: 30, expiresAt: new Date(Date.now() + 30_000) });
    return { providerAccepted: report.results.some(result => result.subscriptionId === subscriptionId && result.status === 'accepted'), delivered: false, sound: 'best-effort' as const, test: true };
  }

  async sendTest(usuarioId: number, restauranteId: number, subscriptionId: number) {
    const reservado = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${usuarioId}::int, ${subscriptionId}::int)`;
      const owned = await tx.pushSubscription.findFirst({
        where: { id: subscriptionId, usuarioId, usuario: { restauranteId, ativo: true, aprovado: true } },
        select: { id: true },
      });
      if (!owned) throw new NotFoundException('Inscrição não encontrada');
      const anterior = await tx.appLog.findFirst({
        where: { acao: 'PUSH_TEST', entidade: 'PushSubscription', entidadeId: subscriptionId, usuarioId, restauranteId },
        orderBy: { criadoEm: 'desc' }, select: { criadoEm: true },
      });
      if (anterior && anterior.criadoEm > new Date(Date.now() - 30_000)) return false;
      await tx.appLog.create({ data: { acao: 'PUSH_TEST', entidade: 'PushSubscription', entidadeId: subscriptionId, usuarioId, restauranteId } });
      return true;
    });
    if (!reservado) throw new HttpException('Aguarde antes de enviar outro teste', HttpStatus.TOO_MANY_REQUESTS);
    const report = await this.sendToUser(usuarioId, {
      title: 'Teste de notificação', body: 'Teste de notificação', url: '/collaborator/ponto', silent: false,
    }, { restauranteId, subscriptionIds: [subscriptionId] });
    return {
      providerAccepted: report.results.some(result => result.subscriptionId === subscriptionId && result.status === 'accepted'),
      delivered: false,
      sound: 'best-effort' as const,
    };
  }

  async sendToUser(usuarioId: number, payload: PushPayload, options: PushSendOptions = {}): Promise<PushDeliveryReport> {
    if (!this.vapidDetails) return { status: 'disabled', results: [] };
    // Preserva o TTL padrão das notificações existentes; lembretes devem passá-lo explicitamente.
    const ttl = options.ttlSeconds ?? 28 * 24 * 60 * 60;
    const timeout = options.timeoutMs ?? 5000;
    if (!Number.isInteger(ttl) || ttl < 0 || ttl > 28 * 24 * 60 * 60 || !Number.isInteger(timeout) || timeout < 1 || timeout > 30000
      || (options.topic !== undefined && !/^[A-Za-z0-9_-]{1,32}$/.test(options.topic))
      || (options.expiresAt !== undefined && !Number.isFinite(options.expiresAt.getTime()))) {
      throw new BadRequestException('Opções de notificação inválidas');
    }
    if (options.expiresAt && options.expiresAt.getTime() <= Date.now()) return { status: 'expired', results: [] };
    const subscriptions = await this.prisma.pushSubscription.findMany({
      where: {
        usuarioId,
        usuario: { ativo: true, aprovado: true, ...(options.restauranteId === undefined ? {} : { restauranteId: options.restauranteId }) },
        ...(options.subscriptionIds || options.excludeSubscriptionIds ? {
          id: { ...(options.subscriptionIds ? { in: options.subscriptionIds } : {}), ...(options.excludeSubscriptionIds ? { notIn: options.excludeSubscriptionIds } : {}) },
        } : {}),
      },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    const safePath = typeof payload.url === 'string' && payload.url.startsWith('/') && !payload.url.startsWith('//') && !/[\\\u0000-\u001f\u007f]/.test(payload.url) ? payload.url : '/';
    const serialized = JSON.stringify({ ...payload, url: safePath, ...(options.expiresAt ? { expiresAt: options.expiresAt.toISOString() } : {}) });
    const results = await Promise.all(subscriptions.map(async (sub): Promise<PushDeliveryResult> => {
      let subscription: PushSubscriptionInput;
      try { subscription = validatePushSubscription({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }); }
      catch { return { subscriptionId: sub.id, status: 'invalid' }; }
      const remaining = options.expiresAt ? Math.floor((options.expiresAt.getTime() - Date.now()) / 1000) : ttl;
      if (remaining < 0 || (options.expiresAt && options.expiresAt.getTime() <= Date.now())) return { subscriptionId: sub.id, status: 'expired' };
      try {
        const response = await webpush.sendNotification(subscription, serialized, { vapidDetails: this.vapidDetails, TTL: Math.min(ttl, remaining), timeout, ...(options.topic ? { topic: options.topic } : {}) });
        return { subscriptionId: sub.id, status: 'accepted', statusCode: response.statusCode };
      } catch (error: unknown) {
        const code = error && typeof error === 'object' && 'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : undefined;
        if (code === 404 || code === 410) {
          try { await this.prisma.pushSubscription.deleteMany({ where: { id: sub.id, usuarioId } }); }
          catch { this.logger.warn('Não foi possível remover uma inscrição push expirada'); }
          return { subscriptionId: sub.id, status: 'invalid', statusCode: code };
        }
        const transient = code === undefined || code === 408 || code === 429 || code >= 500;
        const retryAfter = transient ? retryAfterSeconds(error) : undefined;
        return { subscriptionId: sub.id, status: transient ? 'transient-failure' : 'permanent-failure', ...(code === undefined ? {} : { statusCode: code }), ...(retryAfter === undefined ? {} : { retryAfterSeconds: retryAfter }) };
      }
    }));
    const accepted = results.filter((result) => result.status === 'accepted').length;
    this.logger.debug(`Web Push aceito pelo provedor: ${accepted}/${results.length}`);
    return { status: 'processed', results };
  }
}

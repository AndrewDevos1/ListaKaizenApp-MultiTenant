import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { Prisma, StatusLembreteIntervalo, TipoPonto } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { IntervaloLembreteQueueService } from './intervalo-lembrete-queue.service';
import { EspelhoService } from './espelho.service';

const EXPIRACAO_MS = 120_000;
const LEASE_MS = 30_000;
const HEARTBEAT_MS = 10_000;
type LembreteProcessavel = Prisma.LembreteIntervaloGetPayload<{ include: { pausa: true; subscription: true; usuario: true } }>;
class LeaseAtivoError extends Error { constructor(readonly aguardarMs: number) { super('Lease de lembrete ainda ativo'); } }
const esperar = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

@Injectable()
export class IntervaloLembreteService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService, private readonly queue: IntervaloLembreteQueueService, private readonly espelho: EspelhoService, private readonly push: PushService) {}
  async onModuleInit() { await this.queue.registerProcessor((id) => this.processar(id)); }

  async atual(usuarioId: number, restauranteId: number, subscriptionId: number) {
    const pausa = await this.prisma.registroPonto.findFirst({ where: { usuarioId, restauranteId, removidoEm: null }, orderBy: [{ registradoEm: 'desc' }, { id: 'desc' }] });
    if (!pausa || pausa.tipo !== TipoPonto.PAUSA) return null;
    const subscription = await this.prisma.pushSubscription.findFirst({ where: { id: subscriptionId, usuario: { id: usuarioId, restauranteId, ativo: true, aprovado: true } } });
    if (!subscription) return null;
    const lembrete = await this.prisma.lembreteIntervalo.findUnique({ where: { restauranteId_usuarioId_pausaId: { restauranteId, usuarioId, pausaId: pausa.id } } });
    if (!lembrete || lembrete.subscriptionId !== subscription.id || lembrete.pausaVersao !== pausa.versao || lembrete.expiresAt <= new Date() || !new Set<StatusLembreteIntervalo>([StatusLembreteIntervalo.PENDENTE, StatusLembreteIntervalo.PROCESSANDO, StatusLembreteIntervalo.ACEITO_PROVEDOR]).has(lembrete.status)) return null;
    return this.resposta(lembrete);
  }

  async agendar(usuarioId: number, restauranteId: number, input: { pausaId: number; subscriptionId: number; duracaoMinutos?: number }) {
    if (!this.queue.enabled()) throw new ServiceUnavailableException('Lembretes de intervalo indisponíveis neste ambiente');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${usuarioId}::int, ${restauranteId}::int)`;
      const pausa = await tx.registroPonto.findFirst({ where: { id: input.pausaId, usuarioId, restauranteId, tipo: TipoPonto.PAUSA, removidoEm: null } });
      if (!pausa) throw new NotFoundException('Pausa confirmada não encontrada');
      const ultima = await tx.registroPonto.findFirst({ where: { usuarioId, restauranteId, dataOperacional: pausa.dataOperacional, removidoEm: null }, orderBy: [{ registradoEm: 'desc' }, { id: 'desc' }] });
      if (ultima?.id !== pausa.id || ultima.tipo !== TipoPonto.PAUSA) throw new NotFoundException('Pausa confirmada não está ativa');
      const subscription = await tx.pushSubscription.findFirst({ where: { id: input.subscriptionId, usuario: { id: usuarioId, restauranteId, ativo: true, aprovado: true } } });
      if (!subscription) throw new NotFoundException('Inscrição deste aparelho não encontrada');
      const minutos = await this.espelho.intervaloDaPausa(restauranteId, usuarioId, pausa, input.duracaoMinutos);
      if (!minutos) throw new BadRequestException('Duração prevista indisponível para esta pausa');
      const dueAt = new Date(pausa.registradoEm.valueOf() + minutos * 60_000);
      const expiresAt = new Date(dueAt.valueOf() + EXPIRACAO_MS);
      if (expiresAt <= new Date()) throw new BadRequestException('O prazo deste lembrete já expirou');
      const existente = await tx.lembreteIntervalo.findUnique({ where: { restauranteId_usuarioId_pausaId: { restauranteId, usuarioId, pausaId: pausa.id } } });
      const reutilizavel = existente && existente.pausaVersao === pausa.versao && existente.expiresAt > new Date()
        && (existente.status === StatusLembreteIntervalo.PENDENTE || existente.status === StatusLembreteIntervalo.PROCESSANDO || existente.status === StatusLembreteIntervalo.ACEITO_PROVEDOR);
      if (reutilizavel) {
        if (existente.subscriptionId !== subscription.id) throw new ConflictException('Este intervalo já possui lembrete em outro aparelho');
        return this.resposta(existente);
      }
      const data = { pausaVersao: pausa.versao, subscriptionId: subscription.id, dueAt, expiresAt, status: StatusLembreteIntervalo.PENDENTE, jobId: null, processamentoToken: null, processamentoHeartbeatEm: null, canceladoEm: null, aceitoEm: null };
      const lembrete = existente
        ? await tx.lembreteIntervalo.update({ where: { id: existente.id }, data })
        : await tx.lembreteIntervalo.create({ data: { restauranteId, usuarioId, pausaId: pausa.id, ...data } });
      const jobId = await this.queue.enqueue(tx, lembrete.id, dueAt, expiresAt);
      if (!jobId) throw new ServiceUnavailableException('Fila de lembretes indisponível');
      return this.resposta(await tx.lembreteIntervalo.update({ where: { id: lembrete.id }, data: { jobId } }));
    });
  }

  async processar(id: string) {
    let assumido: { lembrete: LembreteProcessavel; token: string } | null;
    try { assumido = await this.assumirEnvio(id); }
    catch (error) {
      if (!(error instanceof LeaseAtivoError)) throw error;
      await esperar(error.aguardarMs);
      assumido = await this.assumirEnvio(id);
    }
    if (!assumido) return;
    const { lembrete, token } = assumido;
    const heartbeat = setInterval(() => { void this.prisma.lembreteIntervalo.updateMany({ where: { id, status: StatusLembreteIntervalo.PROCESSANDO, processamentoToken: token }, data: { processamentoHeartbeatEm: new Date() } }); }, HEARTBEAT_MS);
    try {
      // Claim is the irreversible boundary; completion remains fenced by token.
      const report = await this.push.sendToUser(lembrete.usuarioId, { title: 'Intervalo concluído', body: 'Seu intervalo previsto terminou. Acesse Meu ponto quando voltar ao trabalho.', url: '/collaborator/ponto', tag: `intervalo-${id}`, silent: false }, { restauranteId: lembrete.restauranteId, subscriptionIds: [lembrete.subscriptionId], ttlSeconds: Math.max(0, Math.floor((lembrete.expiresAt.valueOf() - Date.now()) / 1000)), timeoutMs: 5000, topic: `intervalo-${id.slice(0, 20)}`, expiresAt: lembrete.expiresAt });
      if (report.status === 'expired' || (report.results.length > 0 && report.results.every((result) => result.status === 'expired'))) return void await this.atualizarEstado(id, token, StatusLembreteIntervalo.EXPIRADO);
      if (report.results.some((result) => result.status === 'accepted')) return void await this.atualizarEstado(id, token, StatusLembreteIntervalo.ACEITO_PROVEDOR, true);
      if (report.results.some((result) => result.status === 'transient-failure')) { await this.atualizarEstado(id, token, StatusLembreteIntervalo.PENDENTE); throw new Error('Falha transitória no provedor push'); }
      await this.atualizarEstado(id, token, StatusLembreteIntervalo.FALHOU);
    } finally { clearInterval(heartbeat); }
  }

  private async assumirEnvio(id: string): Promise<{ lembrete: LembreteProcessavel; token: string } | null> {
    const referencia = await this.prisma.lembreteIntervalo.findUnique({ where: { id }, select: { usuarioId: true, restauranteId: true } });
    if (!referencia) return null;
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${referencia.usuarioId}::int, ${referencia.restauranteId}::int)`;
      const lembrete = await tx.lembreteIntervalo.findUnique({ where: { id }, include: { pausa: true, subscription: true, usuario: true } });
      if (!lembrete || (lembrete.status !== StatusLembreteIntervalo.PENDENTE && lembrete.status !== StatusLembreteIntervalo.PROCESSANDO)) return null;
      const recuperavel = lembrete.status === StatusLembreteIntervalo.PROCESSANDO && (lembrete.processamentoHeartbeatEm ?? lembrete.atualizadoEm).valueOf() <= Date.now() - LEASE_MS;
      if (lembrete.status === StatusLembreteIntervalo.PROCESSANDO && !recuperavel) throw new LeaseAtivoError(Math.max(1, LEASE_MS - (Date.now() - (lembrete.processamentoHeartbeatEm ?? lembrete.atualizadoEm).valueOf())));
      if (recuperavel) await tx.lembreteIntervalo.updateMany({ where: { id, status: StatusLembreteIntervalo.PROCESSANDO, processamentoHeartbeatEm: lembrete.processamentoHeartbeatEm }, data: { status: StatusLembreteIntervalo.PENDENTE, processamentoToken: null, processamentoHeartbeatEm: null } });
      if (lembrete.expiresAt <= new Date()) { await tx.lembreteIntervalo.updateMany({ where: { id, status: StatusLembreteIntervalo.PENDENTE }, data: { status: StatusLembreteIntervalo.EXPIRADO } }); return null; }
      const ultima = await tx.registroPonto.findFirst({ where: { usuarioId: lembrete.usuarioId, restauranteId: lembrete.restauranteId, dataOperacional: lembrete.pausa.dataOperacional, removidoEm: null }, orderBy: [{ registradoEm: 'desc' }, { id: 'desc' }] });
      const elegivel = lembrete.usuario.ativo && lembrete.usuario.aprovado && lembrete.subscription.usuarioId === lembrete.usuarioId && lembrete.pausa.tipo === TipoPonto.PAUSA && lembrete.pausa.removidoEm === null && lembrete.pausa.versao === lembrete.pausaVersao && ultima?.id === lembrete.pausaId && ultima.tipo === TipoPonto.PAUSA;
      if (!elegivel) { await tx.lembreteIntervalo.updateMany({ where: { id, status: StatusLembreteIntervalo.PENDENTE }, data: { status: StatusLembreteIntervalo.CANCELADO, canceladoEm: new Date() } }); return null; }
      const token = randomUUID();
      const claimed = await tx.lembreteIntervalo.updateMany({ where: { id, status: StatusLembreteIntervalo.PENDENTE }, data: { status: StatusLembreteIntervalo.PROCESSANDO, processamentoToken: token, processamentoHeartbeatEm: new Date() } });
      return claimed.count ? { lembrete, token } : null;
    });
  }

  async cancelarAtivos(tx: Prisma.TransactionClient, usuarioId: number, restauranteId: number) {
    const pendentes = await tx.lembreteIntervalo.findMany({ where: { usuarioId, restauranteId, status: StatusLembreteIntervalo.PENDENTE } });
    for (const lembrete of pendentes) {
      const resultado = await tx.lembreteIntervalo.updateMany({
        where: { id: lembrete.id, status: StatusLembreteIntervalo.PENDENTE },
        data: { status: StatusLembreteIntervalo.CANCELADO, canceladoEm: new Date() },
      });
      if (resultado.count) await this.queue.cancel(tx, lembrete.id);
    }
  }
  private async atualizarEstado(id: string, token: string, status: StatusLembreteIntervalo, aceito = false) { await this.prisma.lembreteIntervalo.updateMany({ where: { id, status: StatusLembreteIntervalo.PROCESSANDO, processamentoToken: token }, data: { status, processamentoToken: null, processamentoHeartbeatEm: null, ...(aceito ? { aceitoEm: new Date() } : {}) } }); }
  private resposta(lembrete: { id: string; pausaId: number; subscriptionId: number; dueAt: Date; expiresAt: Date; status: StatusLembreteIntervalo }) { return { id: lembrete.id, pausaId: lembrete.pausaId, subscriptionId: lembrete.subscriptionId, dueAt: lembrete.dueAt, expiresAt: lembrete.expiresAt, status: lembrete.status, serverNow: new Date() }; }
}

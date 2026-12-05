import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma, StatusLembreteIntervalo, TipoPonto } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { IntervaloLembreteQueueService } from './intervalo-lembrete-queue.service';

const EXPIRACAO_MS = 120_000;

type IntervaloResolver = { intervaloDaPausa(restauranteId: number, usuarioId: number, pausa: { id: number; tipo: TipoPonto; dataOperacional: Date }): Promise<number | null> };

@Injectable()
export class IntervaloLembreteService {
  constructor(private readonly prisma: PrismaService, private readonly queue: IntervaloLembreteQueueService, private readonly espelho: IntervaloResolver) {}

  async agendar(usuarioId: number, restauranteId: number, input: { pausaId: number; subscriptionId: number }) {
    if (!this.queue.enabled()) throw new ServiceUnavailableException('Lembretes de intervalo indisponíveis neste ambiente');
    return this.prisma.$transaction(async (tx) => {
      const pausa = await tx.registroPonto.findFirst({ where: { id: input.pausaId, usuarioId, restauranteId, tipo: TipoPonto.PAUSA, removidoEm: null } });
      if (!pausa) throw new NotFoundException('Pausa confirmada não encontrada');
      const ultima = await tx.registroPonto.findFirst({ where: { usuarioId, restauranteId, dataOperacional: pausa.dataOperacional, removidoEm: null }, orderBy: [{ registradoEm: 'desc' }, { id: 'desc' }] });
      if (ultima?.id !== pausa.id || ultima.tipo !== TipoPonto.PAUSA) throw new NotFoundException('Pausa confirmada não está ativa');
      const subscription = await tx.pushSubscription.findFirst({ where: { id: input.subscriptionId, usuarioId } });
      if (!subscription) throw new NotFoundException('Inscrição deste aparelho não encontrada');
      const minutos = await this.espelho.intervaloDaPausa(restauranteId, usuarioId, pausa);
      if (!minutos) throw new BadRequestException('Duração prevista indisponível para esta pausa');
      const dueAt = new Date(pausa.registradoEm.valueOf() + minutos * 60_000);
      const expiresAt = new Date(dueAt.valueOf() + EXPIRACAO_MS);
      if (expiresAt <= new Date()) throw new BadRequestException('O prazo deste lembrete já expirou');
      const existente = await tx.lembreteIntervalo.findUnique({ where: { restauranteId_usuarioId_pausaId: { restauranteId, usuarioId, pausaId: pausa.id } } });
      if (existente?.status === StatusLembreteIntervalo.PENDENTE || existente?.status === StatusLembreteIntervalo.PROCESSANDO || existente?.status === StatusLembreteIntervalo.ACEITO_PROVEDOR) {
        if (existente.subscriptionId !== subscription.id) throw new ConflictException('Este intervalo já possui lembrete em outro aparelho');
        return this.resposta(existente);
      }
      const lembrete = await tx.lembreteIntervalo.create({ data: { restauranteId, usuarioId, pausaId: pausa.id, pausaVersao: pausa.versao, subscriptionId: subscription.id, dueAt, expiresAt } });
      const jobId = await this.queue.enqueue(tx, lembrete.id, dueAt, expiresAt);
      if (!jobId) throw new ServiceUnavailableException('Fila de lembretes indisponível');
      return this.resposta(await tx.lembreteIntervalo.update({ where: { id: lembrete.id }, data: { jobId } }));
    });
  }

  async cancelarAtivos(tx: Prisma.TransactionClient, usuarioId: number, restauranteId: number) {
    const ativos = await tx.lembreteIntervalo.findMany({ where: { usuarioId, restauranteId, status: { in: [StatusLembreteIntervalo.PENDENTE, StatusLembreteIntervalo.PROCESSANDO] } } });
    for (const lembrete of ativos) {
      const resultado = await tx.lembreteIntervalo.updateMany({ where: { id: lembrete.id, status: { in: [StatusLembreteIntervalo.PENDENTE, StatusLembreteIntervalo.PROCESSANDO] } }, data: { status: StatusLembreteIntervalo.CANCELADO, canceladoEm: new Date() } });
      if (resultado.count) await this.queue.cancel(tx, lembrete.id);
    }
  }

  private resposta(lembrete: { id: string; pausaId: number; dueAt: Date; expiresAt: Date; status: StatusLembreteIntervalo }) { return { id: lembrete.id, pausaId: lembrete.pausaId, dueAt: lembrete.dueAt, expiresAt: lembrete.expiresAt, status: lembrete.status, serverNow: new Date() }; }
}

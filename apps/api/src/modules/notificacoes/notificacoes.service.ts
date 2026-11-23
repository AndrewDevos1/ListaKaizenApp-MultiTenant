import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { TipoNotificacao } from '@prisma/client';
import { PushService } from '../push/push.service';

const TITULOS_NOTIFICACAO: Record<string, string> = {
  SUBMISSAO_PENDENTE: 'Nova submissão',
  SUBMISSAO_APROVADA: 'Submissão aprovada',
  SUBMISSAO_REJEITADA: 'Submissão rejeitada',
  RECEBIMENTO_CONFIRMADO: 'Recebimento confirmado',
  LISTA_RAPIDA_PENDENTE: 'Lista rápida pendente',
  LISTA_RAPIDA_APROVADA: 'Lista rápida aprovada',
  LISTA_RAPIDA_REJEITADA: 'Lista rápida rejeitada',
  SUGESTAO_APROVADA: 'Sugestão aprovada',
  SUGESTAO_REJEITADA: 'Sugestão rejeitada',
};

@Injectable()
export class NotificacoesService {
  constructor(
    private prisma: PrismaService,
    private push: PushService,
  ) {}

  async criarNaTransacao(tx: any, input: { usuarioId: number; restauranteId: number; tipo: TipoNotificacao; mensagem: string; referenciaId?: number; deepLink?: string }) {
    return tx.notificacao.create({ data: { usuarioId: input.usuarioId, restauranteId: input.restauranteId, tipo: input.tipo, mensagem: input.mensagem, referenciaId: input.referenciaId, deepLink: input.deepLink, lida: false } });
  }

  async notificarSubmissaoPendenteNaTransacao(tx: any, restauranteId: number, submissaoId: number) {
    const admins = await tx.usuario.findMany({
      where: { restauranteId, role: { in: ['ADMIN', 'SUPER_ADMIN'] }, ativo: true, aprovado: true },
      select: { id: true },
    });
    if (!admins.length) return;
    await tx.notificacao.createMany({
      data: admins.map(({ id }: { id: number }) => ({
        usuarioId: id,
        restauranteId,
        tipo: TipoNotificacao.SUBMISSAO_PENDENTE,
        mensagem: `Nova submissão #${submissaoId} pendente de aprovação.`,
        referenciaId: submissaoId,
        deepLink: `/admin/submissoes/${submissaoId}`,
        lida: false,
      })),
      skipDuplicates: true,
    });
  }

  async criar(
    usuarioId: number,
    restauranteId: number,
    tipo: TipoNotificacao,
    mensagem: string,
  ) {
    const notificacao = await this.prisma.notificacao.create({
      data: { usuarioId, restauranteId, tipo, mensagem, lida: false },
    });

    const titulo = TITULOS_NOTIFICACAO[tipo] ?? 'Kaizen Lists';
    this.push
      .sendToUser(usuarioId, { title: titulo, body: mensagem, url: '/admin/dashboard' })
      .catch(() => {});

    return notificacao;
  }

  async findAll(usuarioId: number, restauranteId?: number | null, page = 1, limit = 20) {
    const where = this.buildWhereUsuario(usuarioId, restauranteId);
    const [data, total] = await this.prisma.$transaction([
      this.prisma.notificacao.findMany({ where, orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit }),
      this.prisma.notificacao.count({ where }),
    ]);
    return { data, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async contarNaoLidas(usuarioId: number, restauranteId?: number | null) {
    const whereBase = this.buildWhereUsuario(usuarioId, restauranteId);
    const count = await this.prisma.notificacao.count({
      where: { ...whereBase, lida: false },
    });
    return { count };
  }

  async marcarLida(id: number, usuarioId: number) {
    const notificacao = await this.prisma.notificacao.findFirst({
      where: { id, usuarioId },
    });
    if (!notificacao) {
      throw new NotFoundException('Notificação não encontrada');
    }
    return this.prisma.notificacao.update({
      where: { id },
      data: { lida: true },
    });
  }

  async marcarTodasLidas(usuarioId: number, restauranteId?: number | null) {
    const whereBase = this.buildWhereUsuario(usuarioId, restauranteId);
    await this.prisma.notificacao.updateMany({
      where: { ...whereBase, lida: false },
      data: { lida: true },
    });
    return { message: 'Todas as notificações foram marcadas como lidas' };
  }

  async limparTodas(usuarioId: number, restauranteId?: number | null) {
    const whereBase = this.buildWhereUsuario(usuarioId, restauranteId);
    const result = await this.prisma.notificacao.deleteMany({
      where: whereBase,
    });
    return {
      message: 'Notificações limpas com sucesso',
      removidas: result.count,
    };
  }

  private buildWhereUsuario(usuarioId: number, restauranteId?: number | null) {
    if (restauranteId === null || restauranteId === undefined) {
      return { usuarioId };
    }
    return { usuarioId, restauranteId };
  }
}

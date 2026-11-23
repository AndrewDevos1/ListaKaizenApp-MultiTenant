import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import {
  StatusSubmissao,
  StatusPedido,
  StatusLoteConsolidado,
  TipoNotificacao,
  UserRole,
  Prisma,
} from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import {
  FilterSubmissoesDto,
  TipoFiltroSubmissoes,
} from './dto/filter-submissoes.dto';
import { UpdatePedidoStatusDto } from './dto/update-pedido-status.dto';
import { ConfirmarRecebimentoDto } from './dto/confirmar-recebimento.dto';
import { EditarSubmissaoDto } from './dto/editar-submissao.dto';
import { CancelarSubmissaoDto } from './dto/cancelar-submissao.dto';
import { NotificacoesService } from '../notificacoes/notificacoes.service';
import {
  recalcularLotesPorSubmissao,
  removerSubmissaoDeLoteConsolidado,
} from './lote-consolidado.helper';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type StatusConsolidado =
  | 'AGUARDANDO_SUBLISTAS'
  | 'PRONTO_PARA_APROVAR'
  | 'APROVADO_PARCIAL'
  | 'APROVADO_COMPLETO'
  | 'EXPIRADO';

@Injectable()
export class SubmissoesService {
  constructor(
    private prisma: PrismaService,
    private notificacoesService: NotificacoesService,
  ) {}

  // ─── Helpers ──────────────────────────────────────────────────────────────

  private async lockSubmissaoOrFail(prisma: any, id: number, restauranteId: number) {
    const [submissao] = await prisma.$queryRaw(Prisma.sql`
      SELECT id, lista_id, usuario_id, status FROM submissoes
      WHERE id = ${id} AND restaurante_id = ${restauranteId} FOR UPDATE
    `) as { id: number; lista_id: number; usuario_id: number; status: StatusSubmissao }[];
    if (!submissao) throw new NotFoundException('Submissão não encontrada');
    return submissao;
  }

  private garantirNaoCancelada(submissao: { status: StatusSubmissao }) {
    if (submissao.status === StatusSubmissao.CANCELADO) {
      throw new BadRequestException('Submissão cancelada não pode ser alterada');
    }
    if (submissao.status === StatusSubmissao.CONCLUIDO_SEM_COMPRA) {
      throw new BadRequestException('Submissão concluída sem compra não pode ser alterada');
    }
  }

  private async findSubmissaoOrFail(id: number, restauranteId: number) {
    const submissao = await this.prisma.submissao.findFirst({
      where: { id, restauranteId },
    });
    if (!submissao) {
      throw new NotFoundException('Submissão não encontrada');
    }
    return submissao;
  }

  private async findSubmissaoColaboradorOrFail(
    id: number,
    usuarioId: number,
    restauranteId: number,
  ) {
    const submissao = await this.prisma.submissao.findFirst({
      where: { id, usuarioId, restauranteId },
    });
    if (!submissao) {
      throw new NotFoundException('Submissão não encontrada');
    }
    return submissao;
  }

  private async validarContextoRecebimento(submissaoId: number, restauranteId: number) {
    const submissao = await this.findSubmissaoOrFail(submissaoId, restauranteId);

    if (
      submissao.status !== StatusSubmissao.APROVADO &&
      submissao.status !== StatusSubmissao.PARCIAL
    ) {
      throw new BadRequestException(
        'Só é possível confirmar recebimento em submissões APROVADO ou PARCIAL',
      );
    }

    const pedidosAprovados = await this.prisma.pedido.findMany({
      where: { submissaoId, status: StatusPedido.APROVADO },
      select: { id: true },
    });
    if (pedidosAprovados.length === 0) {
      throw new BadRequestException('Não há pedidos aprovados para confirmar recebimento');
    }

    return { submissao, pedidosAprovados: pedidosAprovados.map((p) => p.id) };
  }

  private validarItensConfirmados(
    itensConfirmados: number[],
    pedidosAprovados: number[],
  ) {
    const unicos = Array.from(new Set(itensConfirmados.map((id) => Number(id))));
    const aprovados = new Set(pedidosAprovados);

    for (const pedidoId of unicos) {
      if (!aprovados.has(pedidoId)) {
        throw new BadRequestException(
          `Pedido ${pedidoId} não é elegível para recebimento (somente APROVADO).`,
        );
      }
    }

    return unicos;
  }

  private async getRecebimentoBySubmissaoId(submissaoId: number, restauranteId: number) {
    return this.prisma.recebimento.findFirst({
      where: { submissaoId, restauranteId },
      include: {
        confirmadoPor: { select: { id: true, nome: true, email: true } },
        confirmadoAdmin: { select: { id: true, nome: true, email: true } },
        desfeitoPor: { select: { id: true, nome: true, email: true } },
        itens: {
          include: {
            pedido: {
              include: {
                item: { select: { id: true, nome: true, unidadeMedida: true } },
              },
            },
          },
          orderBy: { pedidoId: 'asc' },
        },
      },
    });
  }

  private async notificarRecebimentoConfirmado(
    submissaoId: number,
    restauranteId: number,
    autorNome: string,
  ) {
    const submissao = await this.prisma.submissao.findFirst({
      where: { id: submissaoId, restauranteId },
      include: {
        lista: { select: { nome: true } },
      },
    });
    if (!submissao) {
      return;
    }

    const mensagem = `Recebimento confirmado por ${autorNome} na submissão #${submissao.id} (${submissao.lista.nome}).`;
    const admins = await this.prisma.usuario.findMany({
      where: {
        restauranteId,
        ativo: true,
        role: { in: [UserRole.ADMIN, UserRole.SUPER_ADMIN] },
      },
      select: { id: true },
    });

    const destinos = new Set<number>([
      submissao.usuarioId,
      ...admins.map((admin) => admin.id),
    ]);

    await Promise.allSettled(
      Array.from(destinos).map((usuarioId) =>
        this.notificacoesService.criar(
          usuarioId,
          restauranteId,
          TipoNotificacao.RECEBIMENTO_CONFIRMADO,
          mensagem,
        ),
      ),
    );
  }

  private async recalcularStatusSubmissao(submissaoId: number, prisma: any = this.prisma) {
    const pedidos: { status: StatusPedido }[] = await prisma.pedido.findMany({
      where: { submissaoId },
    });

    const todos = pedidos.length;
    const aprovados = pedidos.filter(
      (p) => p.status === StatusPedido.APROVADO,
    ).length;
    const rejeitados = pedidos.filter(
      (p) => p.status === StatusPedido.REJEITADO,
    ).length;

    let status: StatusSubmissao;
    if (aprovados === todos) {
      status = StatusSubmissao.APROVADO;
    } else if (rejeitados === todos) {
      status = StatusSubmissao.REJEITADO;
    } else if (aprovados + rejeitados === todos) {
      status = StatusSubmissao.PARCIAL;
    } else {
      status = StatusSubmissao.PENDENTE;
    }

    await prisma.submissao.update({
      where: { id: submissaoId },
      data: { status },
    });
  }

  private serializarStatusConsolidado(
    status: StatusLoteConsolidado,
    janelaFim: Date,
  ): StatusConsolidado {
    if (
      status === StatusLoteConsolidado.AGUARDANDO_SUBLISTAS &&
      janelaFim.getTime() < Date.now()
    ) {
      return 'EXPIRADO';
    }

    return status;
  }

  private getMensagemConsolidado(
    status: StatusConsolidado,
    totalParticipantes: number,
    faltantesNomes: string[],
    janelaFim: Date,
  ): string {
    if (status === 'AGUARDANDO_SUBLISTAS') {
      if (faltantesNomes.length === 0) {
        return 'Aguardando fechamento do lote.';
      }
      return `Aguardando ${faltantesNomes.length}/${totalParticipantes} sublista(s): ${faltantesNomes.join(', ')}.`;
    }
    if (status === 'PRONTO_PARA_APROVAR') {
      return 'Todas as sublistas enviaram. Lote pronto para aprovação.';
    }
    if (status === 'APROVADO_COMPLETO') {
      return 'Lote aprovado com todas as sublistas presentes.';
    }
    if (status === 'APROVADO_PARCIAL') {
      return faltantesNomes.length > 0
        ? `Lote aprovado parcialmente. Faltantes: ${faltantesNomes.join(', ')}.`
        : 'Lote aprovado parcialmente.';
    }
    if (status === 'EXPIRADO') {
      return `Janela expirada em ${janelaFim.toLocaleString('pt-BR')}.`;
    }
    return 'Lote consolidado.';
  }

  private async findAllConsolidadasAdmin(
    restauranteId: number,
    filter: FilterSubmissoesDto,
  ) {
    const lotes = await this.prisma.submissaoConsolidadaLote.findMany({
      where: { restauranteId },
      include: {
        grupo: { select: { id: true, nome: true } },
        listaPai: { select: { id: true, nome: true } },
        participantes: {
          include: {
            lista: { select: { id: true, nome: true } },
            submissaoAtual: {
              include: {
                usuario: { select: { id: true, nome: true, email: true } },
                _count: { select: { pedidos: true } },
                recebimento: {
                  select: {
                    id: true,
                    confirmadoEm: true,
                    confirmadoAdminEm: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { janelaInicio: 'desc' },
    });

    const linhas = lotes
      .map((lote) => {
        const submissoesAtuais = lote.participantes
          .map((p) => p.submissaoAtual)
          .filter((submissao): submissao is NonNullable<typeof submissao> =>
            Boolean(submissao),
          );

        let submissoesFiltradas = submissoesAtuais;
        if (filter.arquivada !== undefined) {
          submissoesFiltradas = submissoesFiltradas.filter(
            (submissao) => submissao.arquivada === filter.arquivada,
          );
        }
        if (filter.status !== undefined) {
          submissoesFiltradas = submissoesFiltradas.filter(
            (submissao) => submissao.status === filter.status,
          );
        }

        if (submissoesFiltradas.length === 0) {
          return null;
        }

        const faltantes = lote.participantes.filter((p) => !p.recebida);
        const faltantesNomes = faltantes.map((p) => p.lista.nome);
        const status = this.serializarStatusConsolidado(lote.status, lote.janelaFim);
        const listaConsolidada = lote.grupo
          ? { id: lote.grupo.id, nome: lote.grupo.nome }
          : lote.listaPai
            ? { id: lote.listaPai.id, nome: lote.listaPai.nome }
            : { id: lote.id, nome: `Lote ${lote.id}` };

        const submissoesOrdenadas = submissoesFiltradas
          .map((submissao) => ({
            id: submissao.id,
            status: submissao.status,
            arquivada: submissao.arquivada,
            criadoEm: submissao.criadoEm,
            usuario: submissao.usuario,
            totalPedidos: submissao._count.pedidos,
            hasRecebimento: Boolean(submissao.recebimento?.id),
          }))
          .sort((a, b) => b.criadoEm.getTime() - a.criadoEm.getTime());

        const totalPedidos = submissoesOrdenadas.reduce(
          (acc, submissao) => acc + submissao.totalPedidos,
          0,
        );
        const recebidas = submissoesOrdenadas.filter(
          (submissao) => submissao.hasRecebimento,
        ).length;

        return {
          id: String(lote.id),
          lista: listaConsolidada,
          dataReferencia: lote.janelaInicio,
          status,
          mensagem: this.getMensagemConsolidado(
            status,
            lote.participantes.length,
            faltantesNomes,
            lote.janelaFim,
          ),
          totalSubmissoes: lote.participantes.length,
          totalPedidos,
          recebidas,
          submissoesParaRecebimento: submissoesOrdenadas
            .filter(
              (submissao) =>
                !submissao.hasRecebimento &&
                (submissao.status === StatusSubmissao.APROVADO ||
                  submissao.status === StatusSubmissao.PARCIAL),
            )
            .map((submissao) => submissao.id),
          submissoesArquivaveis: submissoesOrdenadas
            .filter((submissao) => !submissao.arquivada)
            .map((submissao) => submissao.id),
          submissoesDesarquivaveis: submissoesOrdenadas
            .filter((submissao) => submissao.arquivada)
            .map((submissao) => submissao.id),
          submissoes: submissoesOrdenadas,
          sublistasFaltantes: faltantesNomes,
        };
      })
      .filter((linha): linha is NonNullable<typeof linha> => Boolean(linha));

    return linhas.sort(
      (a, b) =>
        new Date(b.dataReferencia).getTime() - new Date(a.dataReferencia).getTime(),
    );
  }

  // ─── Admin endpoints ───────────────────────────────────────────────────────

  async findAllAdmin(restauranteId: number, filter: FilterSubmissoesDto) {
    if (filter.tipo === TipoFiltroSubmissoes.CONSOLIDADAS) {
      return this.findAllConsolidadasAdmin(restauranteId, filter);
    }

    const where: any = { restauranteId };

    if (filter.status !== undefined) {
      where.status = filter.status;
    }
    if (filter.arquivada !== undefined) {
      where.arquivada = filter.arquivada;
    }

    return this.prisma.submissao.findMany({
      where,
      include: {
        lista: { select: { id: true, nome: true } },
        usuario: { select: { id: true, nome: true, email: true } },
        _count: { select: { pedidos: true } },
        comprovanteSemCompra: { select: { id: true, snapshot: true, criadoEm: true } },
        recebimento: {
          select: {
            id: true,
            confirmadoEm: true,
            confirmadoAdminEm: true,
          },
        },
      },
      orderBy: { criadoEm: 'desc' },
    });
  }

  async findOneAdmin(id: number, restauranteId: number) {
    const submissao = await this.prisma.submissao.findFirst({
      where: { id, restauranteId },
      include: {
        lista: { select: { id: true, nome: true } },
        usuario: { select: { id: true, nome: true, email: true } },
        pedidos: {
          include: {
            item: true,
          },
        },
        comprovanteSemCompra: { select: { id: true, snapshot: true, criadoEm: true } },
        recebimento: {
          include: {
            confirmadoPor: { select: { id: true, nome: true, email: true } },
            confirmadoAdmin: { select: { id: true, nome: true, email: true } },
            itens: {
              include: {
                pedido: {
                  include: {
                    item: true,
                  },
                },
              },
              orderBy: { pedidoId: 'asc' },
            },
          },
        },
      },
    });
    if (!submissao) {
      throw new NotFoundException('Submissão não encontrada');
    }
    return submissao;
  }

  private async lockLoteConsolidadoOrFail(prisma: any, id: number, restauranteId: number) {
    const [lote] = await prisma.$queryRaw(Prisma.sql`
      SELECT id FROM submissoes_consolidadas_lotes
      WHERE id = ${id} AND restaurante_id = ${restauranteId} FOR UPDATE
    `) as { id: number }[];
    if (!lote) throw new NotFoundException('Lote consolidado não encontrado');
    return lote;
  }

  private async findLoteConsolidadoOrFail(
    id: number,
    restauranteId: number,
    prisma: any = this.prisma,
  ) {
    const lote = await prisma.submissaoConsolidadaLote.findFirst({
      where: { id, restauranteId },
      include: {
        participantes: {
          include: {
            lista: { select: { id: true, nome: true } },
          },
          orderBy: { id: 'asc' },
        },
      },
    });

    if (!lote) {
      throw new NotFoundException('Lote consolidado não encontrado');
    }

    return lote;
  }

  async aprovarLoteConsolidado(
    id: number,
    restauranteId: number,
    adminId: number,
    confirmarParcial = false,
  ) {
    const admin = await this.prisma.usuario.findFirst({
      where: {
        id: adminId,
        restauranteId,
        role: { in: [UserRole.ADMIN, UserRole.SUPER_ADMIN] },
      },
      select: { id: true },
    });
    if (!admin) {
      throw new NotFoundException('Administrador não encontrado');
    }

    return this.prisma.$transaction(async (tx) => {
      await this.lockLoteConsolidadoOrFail(tx, id, restauranteId);
      const lote = await this.findLoteConsolidadoOrFail(id, restauranteId, tx);
      const participantes = lote.participantes as {
        recebida: boolean; submissaoAtualId: number | null; lista: { nome: string };
      }[];
      const faltantes = participantes.filter((p) => !p.recebida);

      if (faltantes.length > 0 && !confirmarParcial) {
        throw new ConflictException({
          message: 'Ainda há sublistas faltantes para este lote',
          confirmacaoNecessaria: true,
          faltantes: faltantes.map((p) => p.lista.nome),
        });
      }

      const submissaoIds = participantes
        .map((p) => p.submissaoAtualId)
        .filter((submissaoId): submissaoId is number => Boolean(submissaoId))
        .sort((a, b) => a - b);
      if (submissaoIds.length === 0) {
        throw new BadRequestException('Não há submissões para aprovar neste lote');
      }
      for (const submissaoId of submissaoIds) {
        const submissao = await this.lockSubmissaoOrFail(tx, submissaoId, restauranteId);
        this.garantirNaoCancelada(submissao);
      }

      await tx.pedido.updateMany({
        where: { submissaoId: { in: submissaoIds }, status: StatusPedido.PENDENTE },
        data: { status: StatusPedido.APROVADO },
      });
      for (const submissaoId of submissaoIds) {
        await this.recalcularStatusSubmissao(submissaoId, tx);
      }

      return tx.submissaoConsolidadaLote.update({
        where: { id },
        data: {
          status: faltantes.length > 0
            ? StatusLoteConsolidado.APROVADO_PARCIAL
            : StatusLoteConsolidado.APROVADO_COMPLETO,
          aprovadoEm: new Date(),
          aprovadoPorId: admin.id,
        },
        include: {
          participantes: {
            include: {
              lista: { select: { id: true, nome: true } },
              submissaoAtual: { select: { id: true, status: true } },
            },
          },
        },
      });
    });
  }

  async reverterLoteConsolidado(id: number, restauranteId: number) {
    await this.prisma.$transaction(async (tx) => {
      await this.lockLoteConsolidadoOrFail(tx, id, restauranteId);
      const lote = await this.findLoteConsolidadoOrFail(id, restauranteId, tx);
      const participantes = lote.participantes as {
        recebida: boolean; submissaoAtualId: number | null;
      }[];
      const submissaoIds = participantes
        .map((p) => p.submissaoAtualId)
        .filter((submissaoId): submissaoId is number => Boolean(submissaoId))
        .sort((a, b) => a - b);
      if (submissaoIds.length === 0) {
        throw new BadRequestException('Não há submissões para reverter neste lote');
      }
      for (const submissaoId of submissaoIds) {
        const submissao = await this.lockSubmissaoOrFail(tx, submissaoId, restauranteId);
        this.garantirNaoCancelada(submissao);
      }

      await tx.pedido.updateMany({
        where: { submissaoId: { in: submissaoIds } },
        data: { status: StatusPedido.PENDENTE },
      });
      for (const submissaoId of submissaoIds) {
        await tx.submissao.update({
          where: { id: submissaoId },
          data: { status: StatusSubmissao.PENDENTE },
        });
      }

      await tx.submissaoConsolidadaLote.update({
        where: { id },
        data: {
          status: participantes.some((p) => !p.recebida)
            ? StatusLoteConsolidado.AGUARDANDO_SUBLISTAS
            : StatusLoteConsolidado.PRONTO_PARA_APROVAR,
          aprovadoEm: null,
          aprovadoPorId: null,
        },
      });
    });
    return { message: 'Lote consolidado revertido para pendente' };
  }

  async aprovarSubmissao(id: number, restauranteId: number) {
    await this.prisma.$transaction(async (tx) => {
      const submissao = await this.lockSubmissaoOrFail(tx, id, restauranteId);
      this.garantirNaoCancelada(submissao);

      await tx.pedido.updateMany({
        where: { submissaoId: id, status: StatusPedido.PENDENTE },
        data: { status: StatusPedido.APROVADO },
      });

      const pedidos = await tx.pedido.findMany({ where: { submissaoId: id } });
      const aprovados = pedidos.filter((p) => p.status === StatusPedido.APROVADO).length;
      const rejeitados = pedidos.filter((p) => p.status === StatusPedido.REJEITADO).length;
      const status = aprovados === pedidos.length
        ? StatusSubmissao.APROVADO
        : rejeitados === pedidos.length
          ? StatusSubmissao.REJEITADO
          : aprovados + rejeitados === pedidos.length
            ? StatusSubmissao.PARCIAL
            : StatusSubmissao.PENDENTE;
      await tx.submissao.update({ where: { id }, data: { status } });
    });

    await recalcularLotesPorSubmissao(this.prisma, id);
    return this.findOneAdmin(id, restauranteId);
  }

  async rejeitarSubmissao(id: number, restauranteId: number) {
    await this.prisma.$transaction(async (tx) => {
      const submissao = await this.lockSubmissaoOrFail(tx, id, restauranteId);
      this.garantirNaoCancelada(submissao);
      await tx.pedido.updateMany({
        where: { submissaoId: id, status: StatusPedido.PENDENTE },
        data: { status: StatusPedido.REJEITADO },
      });
      await this.recalcularStatusSubmissao(id, tx);
    });
    await recalcularLotesPorSubmissao(this.prisma, id);
    return this.findOneAdmin(id, restauranteId);
  }

  async cancelarSubmissaoColaborador(id: number, usuarioId: number, restauranteId: number, dto: CancelarSubmissaoDto) {
    const participacao = await this.prisma.submissaoConsolidadaParticipante.findFirst({
      where: { submissaoAtualId: id },
      select: { loteId: true },
    });
    await this.prisma.$transaction(async (tx) => {
      // Mantém a ordem do lote: lote antes da submissão, evitando ciclo com aprovação.
      if (participacao) await this.lockLoteConsolidadoOrFail(tx, participacao.loteId, restauranteId);
      const submissao = await this.lockSubmissaoOrFail(tx, id, restauranteId);
      if (submissao.usuario_id !== usuarioId) throw new NotFoundException('Submissão não encontrada');
      if (submissao.status !== StatusSubmissao.PENDENTE) throw new BadRequestException('Apenas submissões PENDENTES podem ser canceladas');
      const motivo = dto.motivo?.trim() || null;
      await tx.pedido.updateMany({ where: { submissaoId: id, status: StatusPedido.PENDENTE }, data: { status: StatusPedido.REJEITADO } });
      await tx.submissao.update({ where: { id }, data: { status: StatusSubmissao.CANCELADO, canceladaEm: new Date(), canceladaPorId: usuarioId, motivoCancelamento: motivo } });
      await tx.appLog.create({ data: { acao: 'CANCELAR_SUBMISSAO', entidade: 'Submissao', entidadeId: id, restauranteId, usuarioId, detalhes: { motivo } } });
      await removerSubmissaoDeLoteConsolidado(tx as PrismaService, id);
    });
    return this.findOneColaborador(id, usuarioId, restauranteId);
  }

  async updatePedidoStatus(pedidoId: number, restauranteId: number, dto: UpdatePedidoStatusDto) {
    let pedidoAtualizado: any;
    let submissaoId: number;
    await this.prisma.$transaction(async (tx) => {
      const pedido = await tx.pedido.findFirst({
        where: { id: pedidoId, submissao: { restauranteId } },
      });
      if (!pedido) throw new NotFoundException('Pedido não encontrado');
      const submissao = await this.lockSubmissaoOrFail(tx, pedido.submissaoId, restauranteId);
      this.garantirNaoCancelada(submissao);
      const pedidoAtual = await tx.pedido.findFirst({
        where: { id: pedidoId, submissaoId: pedido.submissaoId },
      });
      if (!pedidoAtual) throw new BadRequestException('Pedido foi substituído durante a edição');
      if (dto.status === StatusPedido.PENDENTE ? pedidoAtual.status === StatusPedido.PENDENTE : pedidoAtual.status !== StatusPedido.PENDENTE) {
        throw new BadRequestException(dto.status === StatusPedido.PENDENTE
          ? 'Pedido já está em PENDENTE'
          : `Apenas pedidos PENDENTE podem ser aprovados/rejeitados. Status atual: ${pedido.status}`);
      }
      pedidoAtualizado = await tx.pedido.update({
        where: { id: pedidoId }, data: { status: dto.status }, include: { item: true },
      });
      submissaoId = pedido.submissaoId;
      await this.recalcularStatusSubmissao(submissaoId, tx);
    });
    await recalcularLotesPorSubmissao(this.prisma, submissaoId!);
    return pedidoAtualizado;
  }

  // Paridade com legado (PUT /admin/submissoes/:id/editar): o admin corrige as
  // quantidades ATUAIS de uma submissão PENDENTE e os pedidos são recalculados
  // com a mesma regra de submeterLista (listas.service.ts).
  async editarSubmissao(id: number, restauranteId: number, dto: EditarSubmissaoDto) {
    const ids = dto.itens.map((i) => i.itemId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Itens duplicados na edição');
    }

    await this.prisma.$transaction(async (tx) => {
      const submissao = await this.lockSubmissaoOrFail(tx, id, restauranteId);
      if (submissao.status !== StatusSubmissao.PENDENTE) {
        throw new BadRequestException('Apenas submissões PENDENTES podem ser editadas');
      }

      await tx.$queryRaw(Prisma.sql`
        SELECT id FROM lista_item_ref
        WHERE lista_id = ${submissao.lista_id}
        FOR UPDATE
      `);
      const refs = await tx.listaItemRef.findMany({ where: { listaId: submissao.lista_id } });
      const porItem = new Map(refs.map((r) => [r.itemId, r]));
      for (const { itemId, quantidadeAtual } of dto.itens) {
        const ref = porItem.get(itemId);
        if (!ref) {
          throw new BadRequestException(`Item #${itemId} não pertence a esta lista`);
        }
        ref.quantidadeAtual = quantidadeAtual;
        await tx.listaItemRef.update({ where: { id: ref.id }, data: { quantidadeAtual } });
      }

      // A submissão bloqueada impede uma aprovação concorrente de perder pedidos decididos.
      const decididos = await tx.pedido.count({
        where: { submissaoId: id, status: { not: StatusPedido.PENDENTE } },
      });
      if (decididos > 0) {
        throw new BadRequestException('Submissão possui pedidos já decididos; reverta antes de editar');
      }
      await tx.pedido.deleteMany({ where: { submissaoId: id } });

      const pedidos = refs
        .filter((r) => r.quantidadeAtual < r.quantidadeMinima)
        .map((r) => ({
          submissaoId: id,
          itemId: r.itemId,
          qtdSolicitada:
            r.usaThreshold === true && r.qtdFardo && r.qtdFardo > 0
              ? r.qtdFardo
              : Math.max(0, r.quantidadeMinima - r.quantidadeAtual),
        }))
        .filter((p) => p.qtdSolicitada > 0);
      if (pedidos.length === 0) {
        throw new BadRequestException('Todos os itens ficariam acima do mínimo; arquive ou rejeite a submissão');
      }
      await tx.pedido.createMany({ data: pedidos });
    });

    await recalcularLotesPorSubmissao(this.prisma, id);
    return this.findOneAdmin(id, restauranteId);
  }

  async reverterSubmissao(id: number, restauranteId: number) {
    await this.prisma.$transaction(async (tx) => {
      const submissao = await this.lockSubmissaoOrFail(tx, id, restauranteId);
      this.garantirNaoCancelada(submissao);
      await tx.pedido.updateMany({
        where: { submissaoId: id },
        data: { status: StatusPedido.PENDENTE },
      });
      await tx.submissao.update({
        where: { id },
        data: { status: StatusSubmissao.PENDENTE },
      });
    });
    await recalcularLotesPorSubmissao(this.prisma, id);

    return this.findOneAdmin(id, restauranteId);
  }

  async arquivarSubmissao(id: number, restauranteId: number) {
    await this.prisma.$transaction(async (tx) => {
      const submissao = await this.lockSubmissaoOrFail(tx, id, restauranteId);
      this.garantirNaoCancelada(submissao);
      await tx.submissao.update({
        where: { id },
        data: { arquivada: true, status: StatusSubmissao.ARQUIVADO },
      });
    });
    return this.findOneAdmin(id, restauranteId);
  }

  async desarquivarSubmissao(id: number, restauranteId: number) {
    await this.prisma.$transaction(async (tx) => {
      const submissao = await this.lockSubmissaoOrFail(tx, id, restauranteId);
      this.garantirNaoCancelada(submissao);
      await tx.submissao.update({ where: { id }, data: { arquivada: false } });
      await this.recalcularStatusSubmissao(id, tx);
    });
    await recalcularLotesPorSubmissao(this.prisma, id);
    return this.findOneAdmin(id, restauranteId);
  }

  async getRecebimentoAdmin(id: number, restauranteId: number) {
    const submissao = await this.findSubmissaoOrFail(id, restauranteId);
    this.garantirNaoCancelada(submissao);
    const recebimento = await this.getRecebimentoBySubmissaoId(id, restauranteId);
    if (!recebimento) {
      throw new NotFoundException('Recebimento não encontrado');
    }
    return recebimento;
  }

  async getRecebimentoColaborador(
    id: number,
    usuarioId: number,
    restauranteId: number,
  ) {
    const submissao = await this.findSubmissaoColaboradorOrFail(id, usuarioId, restauranteId);
    this.garantirNaoCancelada(submissao);
    const recebimento = await this.getRecebimentoBySubmissaoId(id, restauranteId);
    if (!recebimento) {
      throw new NotFoundException('Recebimento não encontrado');
    }
    return recebimento;
  }

  private validarChaveIdempotencia(chave?: string) {
    const valor = typeof chave === 'string' ? chave.trim() : '';
    if (!UUID_REGEX.test(valor)) {
      throw new BadRequestException('Header Idempotency-Key (UUID) é obrigatório');
    }
    return valor.toLowerCase();
  }

  private hashSelecao(ids: number[]) {
    const ordenados = Array.from(new Set(ids.map(Number))).sort((a, b) => a - b);
    return createHash('sha256').update(ordenados.join(',')).digest('hex');
  }

  private arredondar(valor: number) {
    return Math.round(valor * 1e6) / 1e6;
  }

  private async confirmarRecebimento(
    ator: { id: number; nome: string; papel: 'colaborador' | 'admin' },
    submissaoId: number,
    restauranteId: number,
    dto: ConfirmarRecebimentoDto,
    chaveBruta?: string,
  ) {
    const chave = this.validarChaveIdempotencia(chaveBruta);
    const selecionados = Array.from(new Set((dto.itensConfirmados ?? []).map(Number)));
    const hash = this.hashSelecao(selecionados);

    const { aplicado } = await this.prisma.$transaction(async (tx) => {
      // Ordem de locks: submissão -> recebimento -> refs (por id).
      const submissao = await this.lockSubmissaoOrFail(tx, submissaoId, restauranteId);
      if (ator.papel === 'colaborador' && submissao.usuario_id !== ator.id) {
        throw new NotFoundException('Submissão não encontrada');
      }
      this.garantirNaoCancelada(submissao);

      const existente = await tx.recebimento.findFirst({
        where: { submissaoId, restauranteId },
        include: { itens: true },
      });
      if (existente) {
        await tx.$queryRaw(Prisma.sql`SELECT id FROM recebimentos WHERE id = ${existente.id} FOR UPDATE`);
        if (existente.desfeitoEm) {
          throw new ConflictException('Recebimento já foi desfeito e não pode ser reconfirmado');
        }
        const hashExistente =
          existente.hashConfirmacao ??
          this.hashSelecao(existente.itens.filter((i) => i.confirmado).map((i) => i.pedidoId));
        if (hashExistente !== hash) {
          throw new ConflictException(
            existente.chaveIdempotencia === chave
              ? 'Idempotency-Key já usada com outra seleção de itens'
              : 'Recebimento já confirmado com outra seleção de itens',
          );
        }
        return { aplicado: false };
      }

      const chaveEmUso = await tx.recebimento.findFirst({
        where: { restauranteId, chaveIdempotencia: chave },
        select: { id: true },
      });
      if (chaveEmUso) {
        throw new ConflictException('Idempotency-Key já usada em outro recebimento');
      }

      const pedidos = await tx.pedido.findMany({
        where: { submissaoId, status: StatusPedido.APROVADO },
        orderBy: { id: 'asc' },
      });
      if (pedidos.length === 0) {
        throw new BadRequestException('Não há pedidos aprovados para confirmar recebimento');
      }
      this.validarItensConfirmados(selecionados, pedidos.map((p) => p.id));

      const escolhidos = pedidos.filter((p) => selecionados.includes(p.id));
      const refs = new Map<number, { id: number; quantidade_atual: number }>();
      if (escolhidos.length > 0) {
        const rows = (await tx.$queryRaw(Prisma.sql`
          SELECT id, item_id, quantidade_atual FROM lista_item_ref
          WHERE lista_id = ${submissao.lista_id}
            AND item_id IN (${Prisma.join(escolhidos.map((p) => p.itemId))})
          ORDER BY id FOR UPDATE
        `)) as { id: number; item_id: number; quantidade_atual: number }[];
        for (const row of rows) refs.set(row.item_id, row);
      }

      const itensData: Prisma.RecebimentoItemCreateManyRecebimentoInput[] = [];
      const atualizacoes: { id: number; saldo: number }[] = [];
      for (const pedido of pedidos) {
        if (!selecionados.includes(pedido.id)) {
          itensData.push({ pedidoId: pedido.id, confirmado: false });
          continue;
        }
        const ref = refs.get(pedido.itemId);
        if (!ref) {
          throw new ConflictException(`Item do pedido ${pedido.id} não pertence mais à lista da submissão`);
        }
        const anterior = Number(ref.quantidade_atual);
        const posterior = this.arredondar(anterior + pedido.qtdSolicitada);
        ref.quantidade_atual = posterior;
        atualizacoes.push({ id: ref.id, saldo: posterior });
        itensData.push({
          pedidoId: pedido.id,
          confirmado: true,
          listaItemRefId: ref.id,
          qtdDelta: pedido.qtdSolicitada,
          saldoAnterior: anterior,
          saldoPosterior: posterior,
        });
      }

      const agora = new Date();
      await tx.recebimento.create({
        data: {
          submissaoId,
          restauranteId,
          ...(ator.papel === 'colaborador'
            ? { confirmadoPorId: ator.id, confirmadoEm: agora }
            : { confirmadoAdminId: ator.id, confirmadoAdminEm: agora }),
          observacoes: dto.observacoes?.trim() || null,
          chaveIdempotencia: chave,
          hashConfirmacao: hash,
          saldoAplicadoEm: agora,
          itens: { createMany: { data: itensData } },
        },
      });
      for (const { id, saldo } of atualizacoes) {
        await tx.listaItemRef.update({ where: { id }, data: { quantidadeAtual: saldo } });
      }
      await tx.appLog.create({
        data: {
          acao: 'CONFIRMAR_RECEBIMENTO',
          entidade: 'Submissao',
          entidadeId: submissaoId,
          restauranteId,
          usuarioId: ator.id,
          detalhes: { pedidosConfirmados: selecionados, chave },
        },
      });
      return { aplicado: true };
    });

    // Notifica somente quem de fato aplicou o recebimento (replays não renotificam).
    if (aplicado) {
      await this.notificarRecebimentoConfirmado(submissaoId, restauranteId, ator.nome);
    }
    const recebimento =
      ator.papel === 'colaborador'
        ? await this.getRecebimentoColaborador(submissaoId, ator.id, restauranteId)
        : await this.getRecebimentoAdmin(submissaoId, restauranteId);
    return { ...recebimento, replay: !aplicado };
  }

  async confirmarRecebimentoColaborador(
    submissaoId: number,
    usuarioId: number,
    restauranteId: number,
    dto: ConfirmarRecebimentoDto,
    chaveIdempotencia?: string,
  ) {
    this.validarChaveIdempotencia(chaveIdempotencia);
    const colaborador = await this.prisma.usuario.findUnique({
      where: { id: usuarioId },
      select: { nome: true },
    });
    return this.confirmarRecebimento(
      { id: usuarioId, nome: colaborador?.nome ?? 'colaborador', papel: 'colaborador' },
      submissaoId,
      restauranteId,
      dto,
      chaveIdempotencia,
    );
  }

  async confirmarRecebimentoAdmin(
    submissaoId: number,
    restauranteId: number,
    adminId: number,
    dto: ConfirmarRecebimentoDto,
    chaveIdempotencia?: string,
  ) {
    this.validarChaveIdempotencia(chaveIdempotencia);
    const admin = await this.prisma.usuario.findFirst({
      where: {
        id: adminId,
        restauranteId,
        role: { in: [UserRole.ADMIN, UserRole.SUPER_ADMIN] },
      },
      select: { id: true, nome: true },
    });
    if (!admin) {
      throw new NotFoundException('Administrador não encontrado');
    }
    return this.confirmarRecebimento(
      { id: admin.id, nome: admin.nome, papel: 'admin' },
      submissaoId,
      restauranteId,
      dto,
      chaveIdempotencia,
    );
  }

  async desfazerRecebimentoAdmin(submissaoId: number, restauranteId: number, adminId?: number) {
    const replay = await this.prisma.$transaction(async (tx) => {
      // Ordem de locks: submissão -> recebimento -> refs (por id).
      const submissao = await this.lockSubmissaoOrFail(tx, submissaoId, restauranteId);
      this.garantirNaoCancelada(submissao);
      const recebimento = await tx.recebimento.findFirst({
        where: { submissaoId, restauranteId },
        include: { itens: true },
      });
      if (!recebimento) {
        throw new NotFoundException('Recebimento não encontrado');
      }
      await tx.$queryRaw(Prisma.sql`SELECT id FROM recebimentos WHERE id = ${recebimento.id} FOR UPDATE`);
      if (recebimento.desfeitoEm) {
        return true;
      }

      // Somente os deltas persistidos são revertidos (recebimentos legados não têm delta).
      const comDelta = recebimento.itens.filter((i) => i.qtdDelta !== null);
      if (comDelta.some((i) => i.listaItemRefId === null)) {
        throw new ConflictException(
          'Não é possível desfazer: item recebido foi removido da lista e o saldo não pode ser revertido',
        );
      }
      const totais = new Map<number, number>();
      for (const item of comDelta) {
        totais.set(item.listaItemRefId!, (totais.get(item.listaItemRefId!) ?? 0) + item.qtdDelta!);
      }
      const refIds = Array.from(totais.keys()).sort((a, b) => a - b);
      const atuais = new Map<number, number>();
      if (refIds.length > 0) {
        const rows = (await tx.$queryRaw(Prisma.sql`
          SELECT id, quantidade_atual FROM lista_item_ref
          WHERE id IN (${Prisma.join(refIds)})
          ORDER BY id FOR UPDATE
        `)) as { id: number; quantidade_atual: number }[];
        for (const row of rows) atuais.set(row.id, Number(row.quantidade_atual));
      }
      for (const refId of refIds) {
        const atual = atuais.get(refId);
        if (atual === undefined || this.arredondar(atual - totais.get(refId)!) < 0) {
          throw new ConflictException(
            'Não é possível desfazer: o saldo atual é menor que a quantidade recebida (estoque já consumido ou ajustado)',
          );
        }
      }
      for (const refId of refIds) {
        await tx.listaItemRef.update({
          where: { id: refId },
          data: { quantidadeAtual: this.arredondar(atuais.get(refId)! - totais.get(refId)!) },
        });
      }
      await tx.recebimento.update({
        where: { id: recebimento.id },
        data: { desfeitoEm: new Date(), desfeitoPorId: adminId ?? null },
      });
      await tx.appLog.create({
        data: {
          acao: 'DESFAZER_RECEBIMENTO',
          entidade: 'Submissao',
          entidadeId: submissaoId,
          restauranteId,
          usuarioId: adminId ?? null,
          detalhes: { recebimentoId: recebimento.id },
        },
      });
      return false;
    });

    const recebimento = await this.getRecebimentoAdmin(submissaoId, restauranteId);
    return {
      message: replay ? 'Recebimento já havia sido desfeito' : 'Recebimento desfeito com sucesso',
      replay,
      recebimento,
    };
  }

  // ─── Merge endpoints ───────────────────────────────────────────────────────

  private async validarEAgruparMesclagem(prisma: any, submissaoIds: number[], restauranteId: number) {
    const ids = Array.from(new Set(submissaoIds)).sort((a, b) => a - b);
    if (ids.length < 2 || ids.length !== submissaoIds.length) throw new BadRequestException('Selecione ao menos duas submissões distintas');
    const submissoes = await prisma.submissao.findMany({
      where: { id: { in: ids }, restauranteId, status: StatusSubmissao.APROVADO, arquivada: false, canceladaEm: null },
      include: { usuario: { select: { nome: true } }, lista: { select: { id: true, nome: true } }, pedidos: { include: { item: { select: { id: true, nome: true, unidadeMedida: true } } } } },
    });
    if (submissoes.length !== ids.length) throw new BadRequestException('Todas as submissões devem existir no restaurante, estar APROVADAS e ativas');
    const grupos = new Map<number, any>();
    for (const submissao of submissoes) {
      if (submissao.pedidos.length === 0 || submissao.pedidos.some((p: any) => p.status !== StatusPedido.APROVADO)) throw new BadRequestException('Todas as submissões selecionadas devem ter somente pedidos APROVADOS');
      for (const pedido of submissao.pedidos) {
        const existente = grupos.get(pedido.itemId) ?? { itemId: pedido.item.id, nome: pedido.item.nome, unidade: pedido.item.unidadeMedida, qtdTotal: 0, fontes: [] };
        existente.qtdTotal += pedido.qtdSolicitada;
        existente.fontes.push({ submissaoId: submissao.id, listaId: submissao.lista.id, listaNome: submissao.lista.nome, colaboradorNome: submissao.usuario.nome, qtd: pedido.qtdSolicitada });
        grupos.set(pedido.itemId, existente);
      }
    }
    return Array.from(grupos.values()).sort((x, y) => x.itemId - y.itemId);
  }

  async mergePreview(submissaoIds: number[], restauranteId: number) {
    return this.validarEAgruparMesclagem(this.prisma, submissaoIds, restauranteId);
  }

  async mergeWhatsApp(submissaoIds: number[], restauranteId: number, criadoPorId: number, titulo?: string, chaveBruta?: string) {
    const chave = this.validarChaveIdempotencia(chaveBruta);
    const ids = Array.from(new Set(submissaoIds)).sort((a, b) => a - b);
    const tituloNormalizado = titulo?.trim().replace(/\s+/g, ' ') ?? '';
    const hashPayload = createHash('sha256').update(JSON.stringify({ submissaoIds: ids, titulo: tituloNormalizado })).digest('hex');
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`mesclagem:${restauranteId}:${chave}`}, 0))`);
        for (const id of ids) await this.lockSubmissaoOrFail(tx, id, restauranteId);
        const existente = await tx.mesclagemSubmissao.findFirst({ where: { restauranteId, chaveIdempotencia: chave } });
        if (existente) {
          if (existente.hashPayload !== hashPayload) throw new ConflictException('Idempotency-Key já usada com payload diferente');
          return { id: existente.id, texto: existente.texto, replay: true };
        }
        const itens = await this.validarEAgruparMesclagem(tx, submissaoIds, restauranteId);
        let texto = `*Pedido — ${new Date().toLocaleDateString('pt-BR')}*\n`;
        if (tituloNormalizado) texto += `${tituloNormalizado}\n`;
        texto += '\n' + itens.map((g) => `• *${g.nome}*: ${g.qtdTotal} ${g.unidade}`).join('\n');
        const mesclagem = await tx.mesclagemSubmissao.create({ data: { restauranteId, criadoPorId, chaveIdempotencia: chave, hashPayload, texto, snapshot: { itens }, participantes: { create: ids.map((submissaoId) => ({ submissaoId })) } } });
        await tx.appLog.create({ data: { acao: 'GERAR_MESCLAGEM_SUBMISSOES', entidade: 'MesclagemSubmissao', entidadeId: mesclagem.id, restauranteId, usuarioId: criadoPorId, detalhes: { submissaoIds: ids } } });
        return { id: mesclagem.id, texto, replay: false };
      });
    } catch (error) {
      const uniqueIdempotencyViolation = error instanceof Prisma.PrismaClientKnownRequestError
        && error.code === 'P2002'
        && Array.isArray(error.meta?.target)
        && error.meta.target.includes('chave_idempotencia');
      if (!uniqueIdempotencyViolation) throw error;
      const existente = await this.prisma.mesclagemSubmissao.findFirst({ where: { restauranteId, chaveIdempotencia: chave } });
      if (existente?.hashPayload === hashPayload) return { id: existente.id, texto: existente.texto, replay: true };
      throw new ConflictException('Idempotency-Key já usada com payload diferente');
    }
  }

  // ─── Colaborador endpoints ─────────────────────────────────────────────────

  async findAllColaborador(usuarioId: number, restauranteId: number) {
    return this.prisma.submissao.findMany({
      where: { usuarioId, restauranteId },
      include: {
        lista: { select: { id: true, nome: true } },
        _count: { select: { pedidos: true } },
        comprovanteSemCompra: { select: { id: true, snapshot: true, criadoEm: true } },
        recebimento: {
          select: {
            id: true,
            confirmadoEm: true,
            confirmadoAdminEm: true,
          },
        },
      },
      orderBy: { criadoEm: 'desc' },
    });
  }

  async findOneColaborador(
    id: number,
    usuarioId: number,
    restauranteId: number,
  ) {
    const submissao = await this.prisma.submissao.findFirst({
      where: { id, usuarioId, restauranteId },
      include: {
        lista: { select: { id: true, nome: true } },
        pedidos: {
          include: {
            item: true,
          },
        },
        comprovanteSemCompra: { select: { id: true, snapshot: true, criadoEm: true } },
        recebimento: {
          include: {
            confirmadoPor: { select: { id: true, nome: true, email: true } },
            confirmadoAdmin: { select: { id: true, nome: true, email: true } },
            itens: {
              include: {
                pedido: {
                  include: {
                    item: true,
                  },
                },
              },
              orderBy: { pedidoId: 'asc' },
            },
          },
        },
      },
    });
    if (!submissao) {
      throw new NotFoundException('Submissão não encontrada');
    }
    return submissao;
  }
}

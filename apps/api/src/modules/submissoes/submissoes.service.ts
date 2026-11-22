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
    await this.findSubmissaoOrFail(id, restauranteId);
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
    await this.findSubmissaoColaboradorOrFail(id, usuarioId, restauranteId);
    const recebimento = await this.getRecebimentoBySubmissaoId(id, restauranteId);
    if (!recebimento) {
      throw new NotFoundException('Recebimento não encontrado');
    }
    return recebimento;
  }

  async confirmarRecebimentoColaborador(
    submissaoId: number,
    usuarioId: number,
    restauranteId: number,
    dto: ConfirmarRecebimentoDto,
  ) {
    await this.findSubmissaoColaboradorOrFail(submissaoId, usuarioId, restauranteId);
    const { pedidosAprovados } = await this.validarContextoRecebimento(
      submissaoId,
      restauranteId,
    );
    const itensConfirmados = this.validarItensConfirmados(
      dto.itensConfirmados ?? [],
      pedidosAprovados,
    );

    const recebimentoExistente = await this.getRecebimentoBySubmissaoId(
      submissaoId,
      restauranteId,
    );
    if (recebimentoExistente?.confirmadoPorId) {
      throw new BadRequestException('Recebimento já confirmado pelo colaborador');
    }

    const agora = new Date();
    const itensConfirmadosSet = new Set(itensConfirmados);

    if (!recebimentoExistente) {
      await this.prisma.recebimento.create({
        data: {
          submissaoId,
          restauranteId,
          confirmadoPorId: usuarioId,
          confirmadoEm: agora,
          observacoes: dto.observacoes?.trim() || null,
          itens: {
            createMany: {
              data: pedidosAprovados.map((pedidoId) => ({
                pedidoId,
                confirmado: itensConfirmadosSet.has(pedidoId),
              })),
            },
          },
        },
      });
    } else {
      await this.prisma.recebimento.update({
        where: { id: recebimentoExistente.id },
        data: {
          confirmadoPorId: usuarioId,
          confirmadoEm: agora,
          observacoes: dto.observacoes?.trim() || recebimentoExistente.observacoes,
        },
      });

      if (recebimentoExistente.itens.length === 0) {
        await this.prisma.recebimentoItem.createMany({
          data: pedidosAprovados.map((pedidoId) => ({
            recebimentoId: recebimentoExistente.id,
            pedidoId,
            confirmado: itensConfirmadosSet.has(pedidoId),
          })),
          skipDuplicates: true,
        });
      } else if (!recebimentoExistente.confirmadoAdminId) {
        await Promise.all(
          pedidosAprovados.map((pedidoId) =>
            this.prisma.recebimentoItem.updateMany({
              where: { recebimentoId: recebimentoExistente.id, pedidoId },
              data: { confirmado: itensConfirmadosSet.has(pedidoId) },
            }),
          ),
        );
      }
    }

    const colaborador = await this.prisma.usuario.findUnique({
      where: { id: usuarioId },
      select: { nome: true },
    });
    await this.notificarRecebimentoConfirmado(
      submissaoId,
      restauranteId,
      colaborador?.nome ?? 'colaborador',
    );

    return this.getRecebimentoColaborador(submissaoId, usuarioId, restauranteId);
  }

  async confirmarRecebimentoAdmin(
    submissaoId: number,
    restauranteId: number,
    adminId: number,
    dto: ConfirmarRecebimentoDto,
  ) {
    await this.findSubmissaoOrFail(submissaoId, restauranteId);
    const { pedidosAprovados } = await this.validarContextoRecebimento(
      submissaoId,
      restauranteId,
    );
    const itensConfirmados = this.validarItensConfirmados(
      dto.itensConfirmados ?? [],
      pedidosAprovados,
    );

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

    const recebimentoExistente = await this.getRecebimentoBySubmissaoId(
      submissaoId,
      restauranteId,
    );
    if (recebimentoExistente?.confirmadoAdminId) {
      throw new BadRequestException('Recebimento já confirmado administrativamente');
    }

    const agora = new Date();
    const itensConfirmadosSet = new Set(itensConfirmados);

    if (!recebimentoExistente) {
      await this.prisma.recebimento.create({
        data: {
          submissaoId,
          restauranteId,
          confirmadoAdminId: admin.id,
          confirmadoAdminEm: agora,
          observacoes: dto.observacoes?.trim() || null,
          itens: {
            createMany: {
              data: pedidosAprovados.map((pedidoId) => ({
                pedidoId,
                confirmado: itensConfirmadosSet.has(pedidoId),
              })),
            },
          },
        },
      });
    } else {
      await this.prisma.recebimento.update({
        where: { id: recebimentoExistente.id },
        data: {
          confirmadoAdminId: admin.id,
          confirmadoAdminEm: agora,
          observacoes: dto.observacoes?.trim() || recebimentoExistente.observacoes,
        },
      });

      if (recebimentoExistente.itens.length === 0) {
        await this.prisma.recebimentoItem.createMany({
          data: pedidosAprovados.map((pedidoId) => ({
            recebimentoId: recebimentoExistente.id,
            pedidoId,
            confirmado: itensConfirmadosSet.has(pedidoId),
          })),
          skipDuplicates: true,
        });
      } else if (!recebimentoExistente.confirmadoPorId) {
        await Promise.all(
          pedidosAprovados.map((pedidoId) =>
            this.prisma.recebimentoItem.updateMany({
              where: { recebimentoId: recebimentoExistente.id, pedidoId },
              data: { confirmado: itensConfirmadosSet.has(pedidoId) },
            }),
          ),
        );
      }
    }

    await this.notificarRecebimentoConfirmado(submissaoId, restauranteId, admin.nome);

    return this.getRecebimentoAdmin(submissaoId, restauranteId);
  }

  async desfazerRecebimentoAdmin(submissaoId: number, restauranteId: number) {
    await this.findSubmissaoOrFail(submissaoId, restauranteId);
    const recebimento = await this.getRecebimentoBySubmissaoId(
      submissaoId,
      restauranteId,
    );
    if (!recebimento) {
      throw new NotFoundException('Recebimento não encontrado');
    }

    await this.prisma.$transaction([
      this.prisma.recebimentoItem.deleteMany({
        where: { recebimentoId: recebimento.id },
      }),
      this.prisma.recebimento.delete({
        where: { id: recebimento.id },
      }),
    ]);

    return { message: 'Recebimento desfeito com sucesso' };
  }

  // ─── Merge endpoints ───────────────────────────────────────────────────────

  async mergePreview(submissaoIds: number[], restauranteId: number) {
    const submissoes = await this.prisma.submissao.findMany({
      where: { id: { in: submissaoIds }, restauranteId },
      include: {
        usuario: { select: { id: true, nome: true } },
        pedidos: {
          where: { status: StatusPedido.APROVADO },
          include: {
            item: { select: { id: true, nome: true, unidadeMedida: true } },
          },
        },
      },
    });

    // Agrupar por item.nome
    const grupos = new Map<
      string,
      {
        itemNome: string;
        unidade: string;
        qtdTotal: number;
        breakdown: { submissaoId: number; colaboradorNome: string; qtd: number }[];
      }
    >();

    for (const submissao of submissoes) {
      for (const pedido of submissao.pedidos) {
        const chave = pedido.item.nome;
        if (!grupos.has(chave)) {
          grupos.set(chave, {
            itemNome: pedido.item.nome,
            unidade: pedido.item.unidadeMedida,
            qtdTotal: 0,
            breakdown: [],
          });
        }
        const grupo = grupos.get(chave)!;
        grupo.qtdTotal += pedido.qtdSolicitada;
        grupo.breakdown.push({
          submissaoId: submissao.id,
          colaboradorNome: submissao.usuario.nome,
          qtd: pedido.qtdSolicitada,
        });
      }
    }

    return Array.from(grupos.values()).sort((a, b) =>
      a.itemNome.localeCompare(b.itemNome, 'pt-BR'),
    );
  }

  async mergeWhatsApp(
    submissaoIds: number[],
    restauranteId: number,
    titulo?: string,
  ) {
    const grupos = await this.mergePreview(submissaoIds, restauranteId);
    const data = new Date().toLocaleDateString('pt-BR');

    let texto = `*Pedido — ${data}*\n`;
    if (titulo) texto += `${titulo}\n`;
    texto += '\n';

    for (const g of grupos) {
      texto += `• *${g.itemNome}*: ${g.qtdTotal} ${g.unidade}\n`;
      if (g.breakdown.length > 1) {
        texto += `  _(${g.breakdown.map((b) => `${b.colaboradorNome}: ${b.qtd}`).join(', ')})_\n`;
      }
    }

    return { texto };
  }

  // ─── Colaborador endpoints ─────────────────────────────────────────────────

  async findAllColaborador(usuarioId: number, restauranteId: number) {
    return this.prisma.submissao.findMany({
      where: { usuarioId, restauranteId },
      include: {
        lista: { select: { id: true, nome: true } },
        _count: { select: { pedidos: true } },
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

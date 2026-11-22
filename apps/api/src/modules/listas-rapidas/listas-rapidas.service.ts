import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { StatusListaRapida } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificacoesService } from '../notificacoes/notificacoes.service';
import { CreateListaRapidaDto } from './dto/create-lista-rapida.dto';
import { AddItemListaRapidaDto } from './dto/add-item-lista-rapida.dto';
import { UpdateListaRapidaItemDto } from './dto/update-lista-rapida-item.dto';

type StatusDecisaoListaRapida =
  | typeof StatusListaRapida.APROVADO
  | typeof StatusListaRapida.REJEITADO;

@Injectable()
export class ListasRapidasService {
  constructor(
    private prisma: PrismaService,
    private notificacoes: NotificacoesService,
  ) {}

  // ─── Helpers ──────────────────────────────────────────────────────────────

  private async findListaOrFail(id: number, restauranteId: number) {
    const lista = await this.prisma.listaRapida.findFirst({
      where: { id, restauranteId },
    });
    if (!lista) {
      throw new NotFoundException('Lista rápida não encontrada');
    }
    return lista;
  }

  private async findItemOrFail(itemId: number, restauranteId: number) {
    const item = await this.prisma.listaRapidaItem.findFirst({
      where: {
        id: itemId,
        listaRapida: { restauranteId },
      },
    });
    if (!item) {
      throw new NotFoundException('Item não encontrado');
    }
    return item;
  }

  private async validarItensDoRestaurante(itemIds: number[], restauranteId: number) {
    const idsUnicos = Array.from(new Set(itemIds));
    if (idsUnicos.length === 0) {
      return;
    }

    const itens = await this.prisma.item.findMany({
      where: { id: { in: idsUnicos }, restauranteId },
      select: { id: true },
    });

    if (itens.length !== idsUnicos.length) {
      throw new NotFoundException(
        'Um ou mais itens não pertencem ao restaurante informado',
      );
    }
  }

  // ─── Colaborador ──────────────────────────────────────────────────────────

  async create(
    restauranteId: number,
    usuarioId: number,
    dto: CreateListaRapidaDto,
  ) {
    const itemIds = (dto.itens ?? [])
      .map((item) => item.itemId)
      .filter((itemId): itemId is number => itemId !== undefined);

    await this.validarItensDoRestaurante(itemIds, restauranteId);

    return this.prisma.listaRapida.create({
      data: {
        restauranteId,
        usuarioId,
        nome: dto.nome,
        status: StatusListaRapida.RASCUNHO,
        itens: dto.itens
          ? {
              create: dto.itens.map((item) => ({
                nome: item.nome,
                quantidade: item.quantidade,
                unidade: item.unidade,
                itemId: item.itemId,
                prioridade: item.prioridade ?? 'prevencao',
                observacao: item.observacao,
              })),
            }
          : undefined,
      },
      include: { itens: true },
    });
  }

  async findAllByColaborador(usuarioId: number, restauranteId: number) {
    return this.prisma.listaRapida.findMany({
      where: { usuarioId, restauranteId },
      include: { itens: true },
      orderBy: { criadoEm: 'desc' },
    });
  }

  async findOne(id: number, restauranteId: number) {
    const lista = await this.prisma.listaRapida.findFirst({
      where: { id, restauranteId },
      include: { itens: true, usuario: { select: { id: true, nome: true, email: true } } },
    });
    if (!lista) throw new NotFoundException('Lista rápida não encontrada');
    return lista;
  }

  async findOneByColaborador(id: number, usuarioId: number, restauranteId: number) {
    const lista = await this.prisma.listaRapida.findFirst({
      where: { id, restauranteId, usuarioId },
      include: { itens: true },
    });
    if (!lista) throw new NotFoundException('Lista rápida não encontrada');
    return lista;
  }

  private async findOwnDraftOrFail(id: number, usuarioId: number, restauranteId: number) {
    const lista = await this.prisma.listaRapida.findFirst({
      where: { id, restauranteId, usuarioId },
    });
    if (!lista) throw new NotFoundException('Lista rápida não encontrada');
    if (lista.status !== StatusListaRapida.RASCUNHO) {
      throw new BadRequestException('Apenas listas em RASCUNHO podem ser alteradas');
    }
    return lista;
  }

  private async findOwnDraftItemOrFail(itemId: number, usuarioId: number, restauranteId: number) {
    const item = await this.prisma.listaRapidaItem.findFirst({
      where: { id: itemId, listaRapida: { restauranteId, usuarioId } },
      include: { listaRapida: { select: { usuarioId: true, status: true } } },
    });
    if (!item) throw new NotFoundException('Item não encontrado');
    if (item.listaRapida.status !== StatusListaRapida.RASCUNHO) {
      throw new BadRequestException('Apenas itens de listas em RASCUNHO podem ser alterados');
    }
    return item;
  }

  async share(id: number, usuarioId: number, restauranteId: number) {
    const lista = await this.prisma.listaRapida.findFirst({
      where: { id, restauranteId, usuarioId },
      include: { itens: true },
    });
    if (!lista) throw new NotFoundException('Lista rápida não encontrada');
    const itens = lista.itens.filter((item) => !item.descartado).map((item) =>
      `• ${item.nome}${item.quantidade == null ? '' : ` — ${item.quantidade}${item.unidade ? ` ${item.unidade}` : ''}`}${item.prioridade ? ` — ${item.prioridade}` : ''}`,
    );
    return { texto: [`Lista rápida: ${lista.nome}`, ...itens].join('\n') };
  }

  private async lockOwnDraft(tx: any, id: number, usuarioId: number, restauranteId: number) {
    await tx.$queryRaw`SELECT id FROM listas_rapidas WHERE id = ${id} FOR UPDATE`;
    const lista = await tx.listaRapida.findFirst({ where: { id, restauranteId, usuarioId } });
    if (!lista || lista.usuarioId !== usuarioId || lista.restauranteId !== restauranteId) {
      throw new NotFoundException('Lista rápida não encontrada');
    }
    if (lista.status !== StatusListaRapida.RASCUNHO) {
      throw new ConflictException('Apenas listas em RASCUNHO podem ser alteradas');
    }
    return lista;
  }

  async updateItemByColaborador(itemId: number, restauranteId: number, usuarioId: number, dto: UpdateListaRapidaItemDto) {
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.listaRapidaItem.findFirst({ where: { id: itemId, listaRapida: { restauranteId, usuarioId } } });
      if (!item) throw new NotFoundException('Item não encontrado');
      await this.lockOwnDraft(tx, item.listaRapidaId, usuarioId, restauranteId);
      return tx.listaRapidaItem.update({ where: { id: itemId }, data: {
        ...(dto.prioridade !== undefined ? { prioridade: dto.prioridade } : {}),
        ...(dto.observacao !== undefined ? { observacao: dto.observacao } : {}),
      } });
    });
  }

  async removeItemByColaborador(itemId: number, restauranteId: number, usuarioId: number) {
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.listaRapidaItem.findFirst({ where: { id: itemId, listaRapida: { restauranteId, usuarioId } } });
      if (!item) throw new NotFoundException('Item não encontrado');
      await this.lockOwnDraft(tx, item.listaRapidaId, usuarioId, restauranteId);
      return tx.listaRapidaItem.delete({ where: { id: itemId } });
    });
  }

  async deleteByColaborador(id: number, usuarioId: number, restauranteId: number) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockOwnDraft(tx, id, usuarioId, restauranteId);
      await tx.listaRapidaItem.deleteMany({ where: { listaRapidaId: id } });
      return tx.listaRapida.delete({ where: { id } });
    });
  }

  async submeter(id: number, usuarioId: number, restauranteId: number) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockOwnDraft(tx, id, usuarioId, restauranteId);
      const totalItens = await tx.listaRapidaItem.count({ where: { listaRapidaId: id } });
      if (totalItens === 0) throw new BadRequestException('Adicione pelo menos um item antes de submeter.');
      const transitioned = await tx.listaRapida.updateMany({
        where: { id, restauranteId, usuarioId, status: StatusListaRapida.RASCUNHO },
        data: { status: StatusListaRapida.PENDENTE },
      });
      if (transitioned.count !== 1) throw new BadRequestException('Lista rápida já foi submetida');
      const lista = await tx.listaRapida.findFirst({ where: { id, restauranteId, usuarioId }, include: { itens: true } });
      if (!lista) throw new NotFoundException('Lista rápida não encontrada');
      return lista;
    });
  }

  async addItem(
    listaRapidaId: number,
    restauranteId: number,
    usuarioId: number,
    dto: AddItemListaRapidaDto,
  ) {
    if (dto.itemId !== undefined) await this.validarItensDoRestaurante([dto.itemId], restauranteId);
    return this.prisma.$transaction(async (tx) => {
      await this.lockOwnDraft(tx, listaRapidaId, usuarioId, restauranteId);
      return tx.listaRapidaItem.create({ data: {
        listaRapidaId, nome: dto.nome, quantidade: dto.quantidade, unidade: dto.unidade,
        itemId: dto.itemId, prioridade: dto.prioridade ?? 'prevencao', observacao: dto.observacao,
      } });
    });
  }

  // ─── Admin ────────────────────────────────────────────────────────────────

  async findAllAdmin(restauranteId: number, status?: StatusListaRapida) {
    return this.prisma.listaRapida.findMany({
      where: {
        restauranteId,
        ...(status ? { status } : {}),
      },
      include: {
        itens: true,
        usuario: { select: { id: true, nome: true, email: true } },
      },
      orderBy: { criadoEm: 'desc' },
    });
  }

  private async lockAdmin(tx: any, id: number, restauranteId: number) {
    await tx.$queryRaw`SELECT id FROM listas_rapidas WHERE id = ${id} FOR UPDATE`;
    const lista = await tx.listaRapida.findFirst({ where: { id, restauranteId } });
    if (!lista) throw new NotFoundException('Lista rápida não encontrada');
    return lista;
  }

  async decidir(id: number, restauranteId: number, adminId: number, status: StatusDecisaoListaRapida, mensagemAdmin?: string) {
    return this.prisma.$transaction(async (tx) => {
      const lista = await this.lockAdmin(tx, id, restauranteId);
      if (lista.status !== StatusListaRapida.PENDENTE) throw new ConflictException('Apenas listas PENDENTE podem ser decididas');
      const decidida = await tx.listaRapida.update({ where: { id }, data: { status, adminId, mensagemAdmin, respondidoEm: new Date() }, include: { itens: true } });
      await this.notificacoes.criarNaTransacao(tx, {
        usuarioId: lista.usuarioId,
        restauranteId,
        tipo: status === StatusListaRapida.APROVADO ? 'LISTA_RAPIDA_APROVADA' : 'LISTA_RAPIDA_REJEITADA',
        mensagem: mensagemAdmin ? `Sua lista rápida foi ${status.toLowerCase()}: ${mensagemAdmin}` : `Sua lista rápida foi ${status.toLowerCase()}`,
        referenciaId: id,
        deepLink: `/collaborator/listas-rapidas/${id}`,
      });
      return decidida;
    });
  }
  async aprovar(id: number, restauranteId: number, adminId: number, mensagemAdmin?: string) { return this.decidir(id, restauranteId, adminId, StatusListaRapida.APROVADO, mensagemAdmin); }
  async rejeitar(id: number, restauranteId: number, adminId: number, mensagemAdmin?: string) { return this.decidir(id, restauranteId, adminId, StatusListaRapida.REJEITADO, mensagemAdmin); }
  async reverterDecisao(id: number, restauranteId: number) { return this.prisma.$transaction(async (tx) => { const lista = await this.lockAdmin(tx, id, restauranteId); if (![StatusListaRapida.APROVADO, StatusListaRapida.REJEITADO].includes(lista.status)) throw new ConflictException('Apenas decisões podem ser revertidas'); return tx.listaRapida.update({ where: { id }, data: { status: StatusListaRapida.PENDENTE } }); }); }
  async arquivar(id: number, restauranteId: number, adminId: number) { return this.prisma.$transaction(async (tx) => { const lista = await this.lockAdmin(tx, id, restauranteId); if (![StatusListaRapida.APROVADO, StatusListaRapida.REJEITADO].includes(lista.status)) throw new ConflictException('Apenas listas decididas podem ser arquivadas'); return tx.listaRapida.update({ where: { id }, data: { status: StatusListaRapida.ARQUIVADO, statusAnteriorArquivamento: lista.status, arquivadaEm: new Date(), arquivadoPorId: adminId }, include: { itens: true } }); }); }
  async desarquivar(id: number, restauranteId: number) { return this.prisma.$transaction(async (tx) => { const lista = await this.lockAdmin(tx, id, restauranteId); if (lista.status !== StatusListaRapida.ARQUIVADO || !lista.statusAnteriorArquivamento) throw new ConflictException('Lista não está arquivada'); return tx.listaRapida.update({ where: { id }, data: { status: lista.statusAnteriorArquivamento, statusAnteriorArquivamento: null } }); }); }
  async excluirArquivada(id: number, restauranteId: number) { return this.prisma.$transaction(async (tx) => { const lista = await this.lockAdmin(tx, id, restauranteId); if (lista.status !== StatusListaRapida.ARQUIVADO) throw new ConflictException('Apenas listas arquivadas podem ser excluídas'); await tx.listaRapidaItem.deleteMany({ where: { listaRapidaId: id } }); return tx.listaRapida.delete({ where: { id } }); }); }

  async updateItem(
    itemId: number,
    restauranteId: number,
    dto: UpdateListaRapidaItemDto,
  ) {
    if (dto.itemId !== undefined) await this.validarItensDoRestaurante([dto.itemId], restauranteId);
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.listaRapidaItem.findFirst({ where: { id: itemId, listaRapida: { restauranteId } } });
      if (!item) throw new NotFoundException('Item não encontrado');
      const lista = await this.lockAdmin(tx, item.listaRapidaId, restauranteId);
      if (lista.status !== StatusListaRapida.PENDENTE) throw new ConflictException('Apenas itens de listas PENDENTE podem ser alterados');
      return tx.listaRapidaItem.update({ where: { id: itemId }, data: {
        ...(dto.nome !== undefined ? { nome: dto.nome } : {}),
        ...(dto.quantidade !== undefined ? { quantidade: dto.quantidade } : {}),
        ...(dto.unidade !== undefined ? { unidade: dto.unidade } : {}),
        ...(dto.itemId !== undefined ? { itemId: dto.itemId } : {}),
      } });
    });
  }

  async definirDescarte(itemId: number, restauranteId: number, descartado: boolean) {
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.listaRapidaItem.findFirst({ where: { id: itemId, listaRapida: { restauranteId } } });
      if (!item) throw new NotFoundException('Item não encontrado');
      const lista = await this.lockAdmin(tx, item.listaRapidaId, restauranteId);
      if (lista.status !== StatusListaRapida.PENDENTE) throw new ConflictException('Apenas itens de listas PENDENTE podem ser alterados');
      if (item.descartado === descartado) return item;
      return tx.listaRapidaItem.update({ where: { id: itemId }, data: { descartado } });
    });
  }
}

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { StatusListaRapida } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateListaRapidaDto } from './dto/create-lista-rapida.dto';
import { AddItemListaRapidaDto } from './dto/add-item-lista-rapida.dto';
import { UpdateListaRapidaItemDto } from './dto/update-lista-rapida-item.dto';

@Injectable()
export class ListasRapidasService {
  constructor(private prisma: PrismaService) {}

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
    const itens = lista.itens.map((item) =>
      `• ${item.nome}${item.quantidade == null ? '' : ` — ${item.quantidade}${item.unidade ? ` ${item.unidade}` : ''}`}${item.prioridade ? ` — ${item.prioridade}` : ''}`,
    );
    return { texto: [`Lista rápida: ${lista.nome}`, ...itens].join('\n') };
  }

  async updateItemByColaborador(itemId: number, restauranteId: number, usuarioId: number, dto: UpdateListaRapidaItemDto) {
    await this.findOwnDraftItemOrFail(itemId, usuarioId, restauranteId);
    return this.prisma.listaRapidaItem.update({
      where: { id: itemId },
      data: {
        ...(dto.prioridade !== undefined ? { prioridade: dto.prioridade } : {}),
        ...(dto.observacao !== undefined ? { observacao: dto.observacao } : {}),
      },
    });
  }

  async removeItemByColaborador(itemId: number, restauranteId: number, usuarioId: number) {
    await this.findOwnDraftItemOrFail(itemId, usuarioId, restauranteId);
    return this.prisma.listaRapidaItem.delete({ where: { id: itemId } });
  }

  async deleteByColaborador(id: number, usuarioId: number, restauranteId: number) {
    const where = {
      id,
      restauranteId,
      usuarioId,
      status: StatusListaRapida.RASCUNHO,
    };

    return this.prisma.$transaction(async (tx) => {
      await tx.listaRapidaItem.deleteMany({ where: { listaRapida: where } });
      return tx.listaRapida.deleteMany({ where });
    }, { isolationLevel: 'Serializable' });
  }

  async submeter(id: number, usuarioId: number, restauranteId: number) {
    const lista = await this.findListaOrFail(id, restauranteId);

    if (lista.usuarioId !== usuarioId) {
      throw new ForbiddenException('Você não é o dono desta lista');
    }

    if (lista.status !== StatusListaRapida.RASCUNHO) {
      throw new BadRequestException(
        'Apenas listas em RASCUNHO podem ser submetidas',
      );
    }

    // Valida que a lista possui ao menos um item antes de submeter
    const totalItens = await this.prisma.listaRapidaItem.count({
      where: { listaRapidaId: id },
    });
    if (totalItens === 0) {
      throw new BadRequestException(
        'Adicione pelo menos um item antes de submeter.',
      );
    }

    const transitioned = await this.prisma.listaRapida.updateMany({
      where: { id, restauranteId, usuarioId, status: StatusListaRapida.RASCUNHO },
      data: { status: StatusListaRapida.PENDENTE },
    });
    if (transitioned.count !== 1) {
      throw new BadRequestException('Lista rápida já foi submetida');
    }
    return this.findOneByColaborador(id, usuarioId, restauranteId);
  }

  async addItem(
    listaRapidaId: number,
    restauranteId: number,
    usuarioId: number,
    dto: AddItemListaRapidaDto,
  ) {
    await this.findOwnDraftOrFail(listaRapidaId, usuarioId, restauranteId);

    if (dto.itemId !== undefined) {
      await this.validarItensDoRestaurante([dto.itemId], restauranteId);
    }

    return this.prisma.listaRapidaItem.create({
      data: {
        listaRapidaId,
        nome: dto.nome,
        quantidade: dto.quantidade,
        unidade: dto.unidade,
        itemId: dto.itemId,
        prioridade: dto.prioridade ?? 'prevencao',
        observacao: dto.observacao,
      },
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

  async aprovar(id: number, restauranteId: number) {
    const lista = await this.findListaOrFail(id, restauranteId);

    if (lista.status !== StatusListaRapida.PENDENTE) {
      throw new BadRequestException(
        'Apenas listas PENDENTE podem ser aprovadas',
      );
    }

    return this.prisma.listaRapida.update({
      where: { id },
      data: { status: StatusListaRapida.APROVADO },
      include: { itens: true },
    });
  }

  async rejeitar(id: number, restauranteId: number) {
    const lista = await this.findListaOrFail(id, restauranteId);

    if (lista.status !== StatusListaRapida.PENDENTE) {
      throw new BadRequestException(
        'Apenas listas PENDENTE podem ser rejeitadas',
      );
    }

    return this.prisma.listaRapida.update({
      where: { id },
      data: { status: StatusListaRapida.REJEITADO },
      include: { itens: true },
    });
  }

  async arquivar(id: number, restauranteId: number) {
    await this.findListaOrFail(id, restauranteId);

    return this.prisma.listaRapida.update({
      where: { id },
      data: { status: StatusListaRapida.ARQUIVADO },
      include: { itens: true },
    });
  }

  async updateItem(
    itemId: number,
    restauranteId: number,
    dto: UpdateListaRapidaItemDto,
  ) {
    await this.findItemOrFail(itemId, restauranteId);

    if (dto.itemId !== undefined) {
      await this.validarItensDoRestaurante([dto.itemId], restauranteId);
    }

    return this.prisma.listaRapidaItem.update({
      where: { id: itemId },
      data: {
        ...(dto.nome !== undefined ? { nome: dto.nome } : {}),
        ...(dto.quantidade !== undefined ? { quantidade: dto.quantidade } : {}),
        ...(dto.unidade !== undefined ? { unidade: dto.unidade } : {}),
        ...(dto.itemId !== undefined ? { itemId: dto.itemId } : {}),
      },
    });
  }

  async descartar(itemId: number, restauranteId: number) {
    const item = await this.findItemOrFail(itemId, restauranteId);

    return this.prisma.listaRapidaItem.update({
      where: { id: itemId },
      data: { descartado: !item.descartado },
    });
  }
}

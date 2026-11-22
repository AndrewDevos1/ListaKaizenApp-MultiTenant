import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { Prisma, StatusChecklist, StatusListaRapida, StatusPedido, StatusSubmissao } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateChecklistDto } from './dto/create-checklist.dto';
import { ConverterChecklistDto } from './dto/converter-checklist.dto';

const itemSelect = { id: true, nome: true, unidadeMedida: true } as const;

@Injectable()
export class ChecklistsService {
  constructor(private prisma: PrismaService) {}

  private includeItens() {
    return { itens: { include: { item: { select: itemSelect } }, orderBy: { criadoEm: 'asc' as const } } };
  }

  async create(dto: CreateChecklistDto, restauranteId: number) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM submissoes WHERE id = ${dto.submissaoId} FOR UPDATE`;
        const submissao = await tx.submissao.findFirst({ where: { id: dto.submissaoId, restauranteId } });
        if (!submissao) throw new NotFoundException('Submissão não encontrada');
        if (submissao.status !== StatusSubmissao.APROVADO && submissao.status !== StatusSubmissao.PARCIAL) throw new BadRequestException('Só é possível criar checklist para submissões com status APROVADO ou PARCIAL');
        const pedidos = await tx.pedido.findMany({ where: { submissaoId: dto.submissaoId, status: StatusPedido.APROVADO }, include: { item: { select: itemSelect } } });
        if (!pedidos.length) throw new BadRequestException('A submissão não possui pedidos aprovados para gerar checklist');
        return tx.checklist.create({ data: { submissaoId: dto.submissaoId, restauranteId, nomeSnapshot: null, itens: { create: pedidos.map((pedido) => ({ itemId: pedido.itemId, qtdPedida: pedido.qtdSolicitada, nomeSnapshot: pedido.item.nome, unidadeSnapshot: pedido.item.unidadeMedida })) } }, include: this.includeItens() });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Já existe um checklist para essa submissão');
      throw error;
    }
  }

  async converterListaRapida(id: number, restauranteId: number, dto: ConverterChecklistDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM listas_rapidas WHERE id = ${id} FOR UPDATE`;
        const lista = await tx.listaRapida.findFirst({ where: { id, restauranteId }, include: { itens: { include: { item: { select: itemSelect } } } } });
        if (!lista) throw new NotFoundException('Lista rápida não encontrada');
        if (lista.status !== StatusListaRapida.APROVADO) throw new ConflictException('Apenas listas APROVADO podem ser convertidas');
        const itens = lista.itens.filter((item) => !item.descartado);
        if (!itens.length) throw new BadRequestException('A lista não possui itens para gerar checklist');
        if (itens.some((item) => item.quantidade != null && item.quantidade < 0)) throw new BadRequestException('Quantidade deve ser maior ou igual a zero');
        const quantidades = new Map((dto.quantidades ?? []).map((quantidade) => [quantidade.listaRapidaItemId, quantidade.quantidade]));
        if (quantidades.size !== (dto.quantidades?.length ?? 0) || [...quantidades.keys()].some((itemId) => !itens.some((item) => item.id === itemId))) throw new BadRequestException('Quantidade informada para item inválido');
        return tx.checklist.create({ data: { listaRapidaId: id, restauranteId, nomeSnapshot: dto.nome ?? lista.nome, observacoesSnapshot: dto.observacoes, itens: { create: itens.map((item) => ({ itemId: item.itemId, qtdPedida: quantidades.get(item.id) ?? item.quantidade ?? 0, nomeSnapshot: item.nome, unidadeSnapshot: item.unidade ?? item.item?.unidadeMedida, observacoesSnapshot: item.observacao })) } }, include: this.includeItens() });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Já existe um checklist para essa lista rápida');
      throw error;
    }
  }

  async findAll(restauranteId: number) {
    return this.prisma.checklist.findMany({ where: { restauranteId }, include: { submissao: { select: { id: true, lista: { select: { nome: true } } } }, listaRapida: { select: { id: true, nome: true } }, itens: { select: { marcado: true } }, _count: { select: { itens: true } } }, orderBy: { criadoEm: 'desc' } });
  }

  async findOne(id: number, restauranteId: number) {
    const checklist = await this.prisma.checklist.findFirst({ where: { id, restauranteId }, include: { submissao: { select: { id: true, lista: { select: { nome: true } } } }, listaRapida: { select: { id: true, nome: true } }, ...this.includeItens() } });
    if (!checklist) throw new NotFoundException('Checklist não encontrado');
    return checklist;
  }

  async marcarItem(checklistItemId: number, restauranteId: number) {
    return this.prisma.$transaction(async (tx) => {
      const [item] = await tx.$queryRaw<Array<{ marcado: boolean; status: StatusChecklist }>>`
        SELECT ci.marcado, c.status
        FROM checklist_itens ci
        JOIN checklists c ON c.id = ci.checklist_id
        WHERE ci.id = ${checklistItemId} AND c.restaurante_id = ${restauranteId}
        FOR UPDATE OF c, ci
      `;
      if (!item) throw new NotFoundException('Item de checklist não encontrado');
      if (item.status !== StatusChecklist.ABERTO) throw new BadRequestException('Checklist já está finalizado');
      return tx.checklistItem.update({ where: { id: checklistItemId }, data: { marcado: !item.marcado }, include: { item: { select: itemSelect } } });
    });
  }

  async finalizar(id: number, restauranteId: number) {
    const result = await this.prisma.checklist.updateMany({ where: { id, restauranteId, status: StatusChecklist.ABERTO }, data: { status: StatusChecklist.FINALIZADO } });
    if (result.count) return this.findOne(id, restauranteId);
    if (await this.prisma.checklist.findFirst({ where: { id, restauranteId } })) throw new BadRequestException('Checklist já está finalizado');
    throw new NotFoundException('Checklist não encontrado');
  }

  async reabrir(id: number, restauranteId: number) {
    const result = await this.prisma.checklist.updateMany({ where: { id, restauranteId, status: StatusChecklist.FINALIZADO }, data: { status: StatusChecklist.ABERTO } });
    if (result.count) return this.findOne(id, restauranteId);
    if (await this.prisma.checklist.findFirst({ where: { id, restauranteId } })) throw new BadRequestException('Checklist já está aberto');
    throw new NotFoundException('Checklist não encontrado');
  }

  async whatsApp(id: number, restauranteId: number) {
    const checklist = await this.findOne(id, restauranteId);
    const nome = checklist.nomeSnapshot ?? checklist.listaRapida?.nome ?? checklist.submissao?.lista.nome ?? `Checklist #${id}`;
    const texto = (marcado: boolean) => checklist.itens.filter((item) => item.marcado === marcado).map((item) => `• ${item.nomeSnapshot ?? item.item?.nome ?? 'Item'}${item.qtdPedida ? ` — ${item.qtdPedida}${item.unidadeSnapshot ? ` ${item.unidadeSnapshot}` : ''}` : ''}`);
    return { texto: [`Checklist: ${nome}`, 'COMPRADOS', ...texto(true), 'PENDENTES', ...texto(false)].join('\n') };
  }
}

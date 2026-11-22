import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { StatusPedido, StatusCotacao } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateCotacaoDto } from './dto/create-cotacao.dto';
import { UpdateCotacaoItemDto } from './dto/update-cotacao-item.dto';

type ListaItemRefBloqueada = { itemId: number; quantidadeMinima: number; quantidadeAtual: number };

@Injectable()
export class CotacoesService {
  constructor(private prisma: PrismaService) {}

  async create(restauranteId: number, dto: CreateCotacaoDto) {
    if (dto.fornecedorId !== undefined) return this.createPorDeficit(restauranteId, dto);
    const { titulo, submissaoIds } = dto;
    let itens: { itemId: number; fornecedorId?: number | null; qtdSolicitada: number }[] = [];
    if (submissaoIds?.length) {
      const ids = [...new Set(submissaoIds)];
      const submissoes = await this.prisma.submissao.findMany({ where: { id: { in: ids }, restauranteId }, select: { id: true } });
      if (submissoes.length !== ids.length) throw new NotFoundException('Uma ou mais submissões não pertencem ao restaurante informado');
      const pedidos = await this.prisma.pedido.findMany({ where: { submissao: { id: { in: ids }, restauranteId }, status: StatusPedido.APROVADO }, include: { item: { select: { fornecedorId: true } } } });
      const soma = new Map<number, { itemId: number; fornecedorId: number | null; qtdSolicitada: number }>();
      for (const pedido of pedidos) {
        const atual = soma.get(pedido.itemId) ?? { itemId: pedido.itemId, fornecedorId: pedido.item.fornecedorId, qtdSolicitada: 0 };
        atual.qtdSolicitada += pedido.qtdSolicitada;
        soma.set(pedido.itemId, atual);
      }
      itens = [...soma.values()];
    }
    return this.prisma.$transaction((tx) => tx.cotacao.create({ data: { titulo, restauranteId, itens: { create: itens.map((item) => ({ ...item, fornecedorId: item.fornecedorId ?? undefined })) } }, include: { itens: { include: { item: { select: { id: true, nome: true, unidadeMedida: true } }, fornecedor: { select: { id: true, nome: true } } } } } }));
  }

  private async createPorDeficit(restauranteId: number, dto: CreateCotacaoDto) {
    return this.prisma.$transaction(async (tx) => {
      const fornecedor = await tx.fornecedor.findFirst({ where: { id: dto.fornecedorId, restauranteId, ativo: true }, select: { id: true } });
      if (!fornecedor) throw new NotFoundException('Fornecedor não encontrado');
      const refs = await tx.$queryRaw<ListaItemRefBloqueada[]>`
        SELECT lir.item_id AS "itemId", lir.quantidade_minima AS "quantidadeMinima", lir.quantidade_atual AS "quantidadeAtual"
        FROM lista_item_ref lir
        JOIN listas l ON l.id = lir.lista_id
        JOIN itens i ON i.id = lir.item_id
        WHERE l.restaurante_id = ${restauranteId} AND i.fornecedor_id = ${fornecedor.id}
        ORDER BY lir.id FOR UPDATE
      `;
      const deficits = new Map<number, number>();
      for (const ref of refs) {
        const deficit = Math.max(ref.quantidadeMinima - ref.quantidadeAtual, 0);
        if (deficit) deficits.set(ref.itemId, (deficits.get(ref.itemId) ?? 0) + deficit);
      }
      if (!deficits.size) throw new ConflictException('Nenhum déficit de estoque para este fornecedor');
      const existente = await tx.cotacao.findFirst({ where: { restauranteId, status: StatusCotacao.ABERTA, itens: { some: { fornecedorId: fornecedor.id } } }, select: { id: true } });
      if (existente) throw new ConflictException('Já existe uma cotação aberta para este fornecedor');
      return tx.cotacao.create({ data: { titulo: dto.titulo, restauranteId, itens: { create: [...deficits].map(([itemId, qtdSolicitada]) => ({ itemId, fornecedorId: fornecedor.id, qtdSolicitada })) } }, include: { itens: { include: { item: { select: { id: true, nome: true, unidadeMedida: true } }, fornecedor: { select: { id: true, nome: true } } } } } });
    });
  }

  async findAll(restauranteId: number) { return this.prisma.cotacao.findMany({ where: { restauranteId }, include: { _count: { select: { itens: true } } }, orderBy: { criadoEm: 'desc' } }); }
  async findOne(id: number, restauranteId: number) {
    const cotacao = await this.prisma.cotacao.findFirst({ where: { id, restauranteId }, include: { itens: { include: { item: { select: { id: true, nome: true, unidadeMedida: true } }, fornecedor: { select: { id: true, nome: true } } } } } });
    if (!cotacao) throw new NotFoundException('Cotação não encontrada');
    return cotacao;
  }
  async updateCotacaoItem(cotacaoItemId: number, dto: UpdateCotacaoItemDto, restauranteId: number) {
    const cotacaoItem = await this.prisma.cotacaoItem.findFirst({ where: { id: cotacaoItemId, cotacao: { restauranteId } } });
    if (!cotacaoItem) throw new NotFoundException('Item de cotação não encontrado');
    return this.prisma.cotacaoItem.update({ where: { id: cotacaoItemId }, data: { precoUnitario: dto.precoUnitario }, include: { item: { select: { id: true, nome: true, unidadeMedida: true } }, fornecedor: { select: { id: true, nome: true } } } });
  }
  async fechar(id: number, restauranteId: number) {
    const cotacao = await this.prisma.cotacao.findFirst({ where: { id, restauranteId } });
    if (!cotacao) throw new NotFoundException('Cotação não encontrada');
    if (cotacao.status === StatusCotacao.FECHADA) throw new BadRequestException('Cotação já está fechada');
    return this.prisma.cotacao.update({ where: { id }, data: { status: StatusCotacao.FECHADA } });
  }
}

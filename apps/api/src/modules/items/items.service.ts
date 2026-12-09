import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateItemDto } from './dto/create-item.dto';
import { UpdateItemDto } from './dto/update-item.dto';
import { FiltroCatalogo, paginarCatalogo, unidadeComparavel } from './catalogo-listas';

@Injectable()
export class ItemsService {
  constructor(private prisma: PrismaService) {}

  async create(dto: CreateItemDto, restauranteId: number) {
    return this.prisma.item.create({
      data: { ...dto, restauranteId },
    });
  }

  async findAll(restauranteId: number, fornecedorId?: number) {
    return this.prisma.item.findMany({
      where: {
        restauranteId,
        ativo: true,
        ...(fornecedorId ? { fornecedorId } : {}),
      },
      include: { fornecedor: { select: { id: true, nome: true } } },
      orderBy: { nome: 'asc' },
    });
  }

  async findOne(id: number, restauranteId: number) {
    const item = await this.prisma.item.findFirst({
      where: { id, restauranteId },
    });
    if (!item) {
      throw new NotFoundException('Item não encontrado');
    }
    return item;
  }

  async update(id: number, dto: UpdateItemDto, restauranteId: number) {
    await this.findOne(id, restauranteId);
    return this.prisma.item.update({ where: { id }, data: dto });
  }

  async remove(id: number, restauranteId: number) {
    await this.findOne(id, restauranteId);
    return this.prisma.item.update({
      where: { id },
      data: { ativo: false },
    });
  }

  async search(query: string, restauranteId: number) {
    return this.prisma.item.findMany({
      where: {
        restauranteId,
        ativo: true,
        nome: { contains: query, mode: 'insensitive' },
      },
      orderBy: { nome: 'asc' },
      take: 20,
    });
  }

  /**
   * Keep existing item endpoints compatible. This administrative selector uses
   * a tenant-scoped projection, then accent-normalized matching and pagination.
   * No privileged PostgreSQL extension or migration is required.
   */
  async catalogoListas(restauranteId: number, filtro: FiltroCatalogo) {
    const [fornecedores, registros] = await Promise.all([
      this.prisma.fornecedor.findMany({
        where: { restauranteId, ativo: true },
        select: { id: true, nome: true },
        orderBy: [{ nome: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.item.findMany({
        where: {
          restauranteId, ativo: true,
          OR: [{ fornecedorId: null }, { fornecedor: { is: { restauranteId, ativo: true } } }],
        },
        select: {
          id: true, nome: true, unidadeMedida: true, codigoFornecedor: true, precoAtual: true,
          fornecedor: { select: { id: true, nome: true } },
        },
      }),
    ]);
    const produtos = registros.map((item) => ({
      ...item, precoAtual: item.precoAtual === null ? null : Number(item.precoAtual),
    }));
    const unidades = [...new Set(produtos.map((item) => unidadeComparavel(item.unidadeMedida)).filter(Boolean))].sort();
    const resultado = paginarCatalogo(produtos, filtro);
    const ids = resultado.items.map((item) => item.id);
    const historicos = ids.length ? await this.prisma.historicoPrecoItem.findMany({
      where: { restauranteId, itemId: { in: ids } },
      orderBy: [{ itemId: 'asc' }, { criadoEm: 'desc' }, { id: 'desc' }],
      distinct: ['itemId'],
      select: { itemId: true, criadoEm: true, precoNovo: true },
    }) : [];
    const datas = new Map(historicos.map((h) => [h.itemId, h]));
    return {
      ...resultado, fornecedores, unidades,
      items: resultado.items.map((item) => {
        const historico = datas.get(item.id);
        return {
          ...item,
          precoAtualizadoEm: historico && item.precoAtual !== null && Number(historico.precoNovo) === item.precoAtual
            ? historico.criadoEm : null,
        };
      }),
    };
  }

  async getEstatisticas(restauranteId: number) {
    const desde = new Date();
    desde.setDate(desde.getDate() - 30);
    const [listaItens, submissoesPorStatus] = await Promise.all([
      this.prisma.listaItemRef.findMany({
        where: {
          quantidadeMinima: { gt: 0 },
          usaThreshold: true,
          lista: { restauranteId, deletado: false },
        },
        include: {
          item: { select: { id: true, nome: true, unidadeMedida: true } },
          lista: { select: { id: true, nome: true } },
        },
      }),
      this.prisma.submissao.groupBy({
        by: ['status'],
        where: { restauranteId, criadoEm: { gte: desde }, status: { not: 'ARQUIVADO' as any } },
        _count: { id: true },
      }),
    ]);

    const totalItens = listaItens.length;
    const itensOk = listaItens.filter((i) => i.quantidadeAtual >= i.quantidadeMinima).length;
    const itensFaltantes = totalItens - itensOk;

    const submissoesPorStatusMap: Record<string, number> = {};
    for (const s of submissoesPorStatus) {
      submissoesPorStatusMap[s.status] = s._count.id;
    }

    const totalListas = await this.prisma.lista.count({ where: { restauranteId, deletado: false } });

    return {
      resumo: {
        totalListas,
        totalItens,
        itensOk,
        itensFaltantes,
      },
      submissoesPorStatus: submissoesPorStatusMap,
      itens: listaItens.map((i) => ({
        itemId: i.itemId,
        itemNome: i.item.nome,
        unidade: i.item.unidadeMedida,
        listaId: i.listaId,
        listaNome: i.lista.nome,
        quantidadeAtual: i.quantidadeAtual ?? 0,
        quantidadeMinima: i.quantidadeMinima ?? 0,
      })),
    };
  }

  async exportarCsv(restauranteId: number): Promise<string> {
    const itens = await this.prisma.item.findMany({
      where: { restauranteId },
      include: { fornecedor: { select: { nome: true } } },
      orderBy: { nome: 'asc' },
    });

    const header = 'id,nome,unidadeMedida,ativo,fornecedor';
    const rows = itens.map((item) => {
      const fornecedor = item.fornecedor?.nome ?? '';
      return `${item.id},"${item.nome}","${item.unidadeMedida ?? ''}",${item.ativo},"${fornecedor}"`;
    });

    return [header, ...rows].join('\n');
  }
}

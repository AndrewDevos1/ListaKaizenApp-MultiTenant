import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class SupplierPortalService {
  constructor(private readonly prisma: PrismaService) {}

  private async binding(usuarioId: number, restauranteId: number) {
    const acesso = await this.prisma.fornecedorAcesso.findFirst({
      where: { usuarioId, restauranteId, status: 'APROVADO', fornecedor: { ativo: true, restauranteId } },
      include: { fornecedor: { select: { id: true, nome: true, ativo: true, restauranteId: true } } },
    });
    if (!acesso || acesso.restauranteId !== restauranteId || acesso.fornecedor.restauranteId !== restauranteId) throw new ForbiddenException('Acesso de fornecedor inválido');
    return acesso;
  }

  private async item(usuarioId: number, restauranteId: number, itemId: number) {
    const acesso = await this.binding(usuarioId, restauranteId);
    const item = await this.prisma.item.findFirst({ where: { id: itemId, fornecedorId: acesso.fornecedorId, restauranteId: acesso.restauranteId } });
    if (!item) throw new NotFoundException('Item não encontrado');
    return { acesso, item };
  }

  async perfil(usuarioId: number, restauranteId: number) {
    const acesso = await this.binding(usuarioId, restauranteId);
    const usuario = await this.prisma.usuario.findUnique({ where: { id: usuarioId }, select: { id: true, nome: true, email: true, username: true } });
    return { usuario, fornecedor: acesso.fornecedor };
  }

  async catalogo(usuarioId: number, restauranteId: number) {
    const acesso = await this.binding(usuarioId, restauranteId);
    return this.prisma.item.findMany({ where: { fornecedorId: acesso.fornecedorId, restauranteId: acesso.restauranteId }, orderBy: { nome: 'asc' } });
  }

  async criar(usuarioId: number, restauranteId: number, dto: { nome: string; unidadeMedida: string; codigoFornecedor?: string; marca?: string; descricao?: string; precoAtual?: number; ativo?: boolean }, autor: { id: number; nome: string }) {
    const acesso = await this.binding(usuarioId, restauranteId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const item = await tx.item.create({ data: { ...dto, nome: dto.nome.trim(), unidadeMedida: dto.unidadeMedida.trim().toLowerCase(), fornecedorId: acesso.fornecedorId, restauranteId: acesso.restauranteId } });
        if (dto.precoAtual !== undefined) await tx.historicoPrecoItem.create({ data: { itemId: item.id, fornecedorId: acesso.fornecedorId, restauranteId: acesso.restauranteId, precoAnterior: null, precoNovo: dto.precoAtual, autorId: autor.id, autorNome: autor.nome, origem: 'CATALOGO' } });
        return item;
      });
    } catch (error: any) {
      if (error?.code === 'P2002') throw new ConflictException('Já existe item com este código para o fornecedor');
      throw error;
    }
  }

  async historico(usuarioId: number, restauranteId: number, itemId: number) {
    const { acesso } = await this.item(usuarioId, restauranteId, itemId);
    return this.prisma.historicoPrecoItem.findMany({ where: { itemId, fornecedorId: acesso.fornecedorId, restauranteId: acesso.restauranteId }, orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }] });
  }

  async atualizar(usuarioId: number, restauranteId: number, itemId: number, dto: { nome?: string; unidadeMedida?: string; marca?: string | null; descricao?: string | null; precoAtual?: number }, autor: { id: number; nome: string }) {
    const { acesso } = await this.item(usuarioId, restauranteId, itemId);
    return this.prisma.$transaction(async (tx) => {
      const atual = await tx.item.findFirst({ where: { id: itemId, fornecedorId: acesso.fornecedorId, restauranteId: acesso.restauranteId } });
      if (!atual) throw new NotFoundException('Item não encontrado');
      const { precoAtual, ...dados } = dto;
      if (Object.keys(dados).length) await tx.item.update({ where: { id: itemId }, data: dados });
      if (precoAtual === undefined || Number(atual.precoAtual) === precoAtual) return atual;
      const atualizado = await tx.item.update({ where: { id: itemId }, data: { precoAtual } });
      await tx.historicoPrecoItem.create({ data: { itemId, fornecedorId: acesso.fornecedorId, restauranteId: acesso.restauranteId, precoAnterior: atual.precoAtual, precoNovo: precoAtual, autorId: autor.id, autorNome: autor.nome, origem: 'CATALOGO' } });
      return atualizado;
    });
  }
}

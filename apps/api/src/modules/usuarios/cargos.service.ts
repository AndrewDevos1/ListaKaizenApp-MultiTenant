import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export const CARGO_ACTIONS = ['PONTO_ESPELHO_EQUIPE_LER', 'PONTO_BATIDA_INSERIR', 'PONTO_BATIDA_CORRIGIR', 'PONTO_BATIDA_REMOVER', 'PONTO_JORNADA_GERIR', 'FORNECEDOR_LER', 'EPI_ENTREGAS_LER'] as const;
type Ator = { id: number; role: string; restauranteId: number | null; impersonating?: boolean };
type Concessao = { acao: string; escopo: string; alvoId?: number | null };
type Entrada = { nome: string; concessoes: Concessao[] };

@Injectable()
export class CargosService {
  constructor(private readonly prisma: PrismaService) {}

  private async admin(ator: Ator, restauranteId: number, tx: Prisma.TransactionClient | PrismaService = this.prisma, lock = false) {
    if (!Number.isInteger(restauranteId) || restauranteId <= 0 || ator.restauranteId !== restauranteId || ator.role !== 'ADMIN' || ator.impersonating) throw new ForbiddenException();
    if (lock) {
      // Lock the actor before the target; role/tenant revocation cannot race the audit/write.
      const rows = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM usuarios WHERE id = ${ator.id} AND restaurante_id = ${restauranteId} AND role = 'ADMIN' AND ativo = true AND aprovado = true FOR UPDATE`;
      if (!rows.length) throw new ForbiddenException();
    } else {
      const atual = await tx.usuario.findFirst({ where: { id: ator.id, restauranteId, ativo: true, aprovado: true, role: 'ADMIN' } });
      if (!atual) throw new ForbiddenException();
    }
  }

  async colaboradores(ator: Ator, restauranteId: number) {
    await this.admin(ator, restauranteId);
    return this.prisma.usuario.findMany({ where: { restauranteId, role: 'COLLABORATOR', ativo: true }, select: { id: true, nome: true, cargoId: true }, orderBy: { nome: 'asc' } });
  }

  async listar(ator: Ator, restauranteId: number) {
    await this.admin(ator, restauranteId);
    return this.prisma.cargo.findMany({ where: { restauranteId }, include: { concessoes: true }, orderBy: { nome: 'asc' } });
  }

  private async validar(restauranteId: number, entrada: Entrada) {
    if (typeof entrada?.nome !== 'string' || !entrada.nome.trim() || entrada.nome.trim().length > 80 || !Array.isArray(entrada.concessoes) || entrada.concessoes.length > 50) throw new BadRequestException('Cargo inválido');
    if (new Set(entrada.concessoes.map(g => `${g?.acao}:${g?.escopo}:${g?.alvoId ?? ''}`)).size !== entrada.concessoes.length) throw new BadRequestException('Concessão duplicada');
    for (const grant of entrada.concessoes) {
      if (!CARGO_ACTIONS.includes(grant?.acao as any) || !['TODOS', 'SETOR', 'FUNCIONARIO'].includes(grant.escopo) || (grant.acao === 'FORNECEDOR_LER' && grant.escopo !== 'TODOS')) throw new BadRequestException('Operação ou escopo indisponível');
      if (grant.escopo === 'TODOS') {
        if (grant.alvoId !== undefined && grant.alvoId !== null) throw new BadRequestException('Alvo inválido');
      } else {
        if (!Number.isInteger(grant.alvoId) || (grant.alvoId as number) <= 0) throw new BadRequestException('Alvo inválido');
        const alvo = grant.escopo === 'SETOR'
          ? await this.prisma.area.findFirst({ where: { id: grant.alvoId!, restauranteId } })
          : await this.prisma.usuario.findFirst({ where: { id: grant.alvoId!, restauranteId, role: 'COLLABORATOR' } });
        if (!alvo) throw new BadRequestException('Alvo fora do restaurante');
      }
    }
    return { nome: entrada.nome.trim(), concessoes: entrada.concessoes.map(g => ({ acao: g.acao, escopo: g.escopo as 'TODOS' | 'SETOR' | 'FUNCIONARIO', alvoId: g.escopo === 'TODOS' ? null : g.alvoId! })) };
  }

  async criar(ator: Ator, restauranteId: number, entrada: Entrada) {
    await this.admin(ator, restauranteId);
    const validado = await this.validar(restauranteId, entrada);
    return this.prisma.$transaction(async tx => {
      await this.admin(ator, restauranteId, tx, true);
      const cargo = await tx.cargo.create({ data: { restauranteId, nome: validado.nome, concessoes: { create: validado.concessoes.map(g => ({ acao: g.acao, escopo: g.escopo, alvoId: g.alvoId })) } }, include: { concessoes: true } });
      await tx.cargoAuditoria.create({ data: { restauranteId, autorId: ator.id, cargoId: cargo.id, operacao: 'CRIAR', depois: { nome: cargo.nome, concessoes: validado.concessoes } } });
      return cargo;
    });
  }

  async editar(ator: Ator, restauranteId: number, cargoId: number, entrada: Entrada) {
    await this.admin(ator, restauranteId);
    const validado = await this.validar(restauranteId, entrada);
    return this.prisma.$transaction(async tx => {
      await this.admin(ator, restauranteId, tx, true);
      const antes = await tx.cargo.findFirst({ where: { id: cargoId, restauranteId }, include: { concessoes: true } });
      if (!antes) throw new NotFoundException();
      await tx.cargoConcessao.deleteMany({ where: { cargoId, restauranteId } });
      const depois = await tx.cargo.update({ where: { id_restauranteId: { id: cargoId, restauranteId } }, data: { nome: validado.nome, concessoes: { create: validado.concessoes.map(g => ({ acao: g.acao, escopo: g.escopo, alvoId: g.alvoId })) } }, include: { concessoes: true } });
      await tx.cargoAuditoria.create({ data: { restauranteId, autorId: ator.id, cargoId, operacao: 'EDITAR', antes: { nome: antes.nome, concessoes: antes.concessoes.map(g => ({ acao: g.acao, escopo: g.escopo, alvoId: g.alvoId })) }, depois: { nome: depois.nome, concessoes: validado.concessoes } } });
      return depois;
    });
  }

  async desativar(ator: Ator, restauranteId: number, cargoId: number) {
    return this.prisma.$transaction(async tx => {
      await this.admin(ator, restauranteId, tx, true);
      const antes = await tx.cargo.findFirst({ where: { id: cargoId, restauranteId } });
      if (!antes) throw new NotFoundException();
      const depois = await tx.cargo.update({ where: { id_restauranteId: { id: cargoId, restauranteId } }, data: { ativo: false } });
      await tx.cargoAuditoria.create({ data: { restauranteId, autorId: ator.id, cargoId, operacao: 'DESATIVAR', antes: { ativo: antes.ativo }, depois: { ativo: false } } });
      return depois;
    });
  }

  async atribuir(ator: Ator, restauranteId: number, usuarioId: number, cargoId: number | null) {
    if (!Number.isInteger(usuarioId) || usuarioId <= 0 || usuarioId === ator.id || (cargoId !== null && (!Number.isInteger(cargoId) || cargoId <= 0))) throw new ForbiddenException();
    return this.prisma.$transaction(async tx => {
      await this.admin(ator, restauranteId, tx, true);
      // Lock actor first, target second; role/tenant changes serialize with assignment.
      const rows = await tx.$queryRaw<{ id: number; cargo_id: number | null }[]>`SELECT id, cargo_id FROM usuarios WHERE id = ${usuarioId} AND restaurante_id = ${restauranteId} AND role = 'COLLABORATOR' AND ativo = true FOR UPDATE`;
      if (!rows.length) throw new ForbiddenException();
      if (cargoId !== null && !await tx.cargo.findFirst({ where: { id: cargoId, restauranteId, ativo: true } })) throw new NotFoundException();
      await tx.usuario.update({ where: { id: usuarioId }, data: { cargoId } });
      await tx.cargoAuditoria.create({ data: { restauranteId, autorId: ator.id, alvoId: usuarioId, cargoId, operacao: 'ATRIBUIR', antes: { cargoId: rows[0].cargo_id }, depois: { cargoId } } });
      return { usuarioId, cargoId };
    });
  }
}

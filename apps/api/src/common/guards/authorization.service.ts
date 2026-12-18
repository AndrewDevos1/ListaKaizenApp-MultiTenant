import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export const ACTIONS = ['PONTO_ESPELHO_LER', 'PONTO_ESPELHO_EQUIPE_LER', 'PONTO_REGISTRAR', 'DOCUMENTOS_LER', 'DOCUMENTOS_GERIR', 'EPI_LER', 'EPI_GERIR', 'ALMOXARIFADO_LER', 'ALMOXARIFADO_GERIR', 'EQUIPE_LER', 'EQUIPE_GERIR', 'CONVITES_GERIR', 'FORNECEDOR_LER'] as const;
export type Action = typeof ACTIONS[number];
type Principal = { id: number; role: string; restauranteId: number | null; operatorId?: number; impersonating?: boolean };
type Subject = { id: number; restauranteId: number | null; ativo: boolean; aprovado: boolean; areas?: { areaId: number }[] };

// Ceiling: only the espelho-own pilot uses this resolver; other routes retain their existing guards.
@Injectable()
export class AuthorizationService {
  constructor(private readonly prisma: PrismaService) {}

  async allowed(principal: Principal, restauranteId: number, action: Action, subject: Subject, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<boolean> {
    if (!Number.isInteger(restauranteId) || restauranteId <= 0 || !ACTIONS.includes(action) ||
        principal.restauranteId !== restauranteId || subject.restauranteId !== restauranteId ||
        !subject.ativo || !subject.aprovado) return false;
    const user = await db.usuario.findUnique({ where: { id: principal.id }, select: { role: true, ativo: true, aprovado: true, restauranteId: true, cargoId: true } });
    if (!user?.ativo || !user.aprovado || user.role !== principal.role || user.restauranteId !== restauranteId) return false;
    const restaurante = await db.restaurante.findUnique({ where: { id: restauranteId }, select: { ativo: true, moduloPonto: true } });
    if (!restaurante?.ativo || (action.startsWith('PONTO_') && !restaurante.moduloPonto)) return false;
    if (action === 'PONTO_ESPELHO_LER' && principal.id === subject.id && (user.role === 'ADMIN' || user.role === 'COLLABORATOR')) return true;
    if (user.role === 'COLLABORATOR' && !principal.impersonating && action === 'PONTO_ESPELHO_EQUIPE_LER' && user.cargoId) {
      const cargo = await db.cargo.findFirst({ where: { id: user.cargoId, restauranteId, ativo: true }, include: { concessoes: { where: { acao: action } } } });
      return !!cargo?.concessoes.some(grant =>
        grant.escopo === 'TODOS' ||
        (grant.escopo === 'FUNCIONARIO' && grant.alvoId === subject.id) ||
        (grant.escopo === 'SETOR' && subject.areas?.some(area => area.areaId === grant.alvoId)));
    }
    if (action !== 'PONTO_ESPELHO_LER' || user.role !== 'ADMIN') return false;
    const grants = await db.autorizacaoConcessao.findMany({
      where: { restauranteId, principalId: principal.id, acao: action, revogadaEm: null },
      select: { escopo: true, alvoId: true },
    });
    return grants.some(grant =>
      grant.escopo === 'TODOS' ||
      (grant.escopo === 'FUNCIONARIO' && grant.alvoId === subject.id) ||
      (grant.escopo === 'SETOR' && subject.areas?.some(area => area.areaId === grant.alvoId)));
  }
}

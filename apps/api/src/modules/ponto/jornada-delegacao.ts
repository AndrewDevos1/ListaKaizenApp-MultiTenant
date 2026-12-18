import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export type AtorJornada = { id: number; role: string; restauranteId?: number | null; impersonating?: boolean };
type Db = Prisma.TransactionClient | PrismaService;

// Ordem única: módulo (restaurante), ator, alvo, cargo/concessão, vínculo de setor.
// FOR SHARE impede UPDATE/DELETE concorrente até COMMIT da operação.
export async function exigirModuloPonto(tx: Prisma.TransactionClient, restauranteId: number) {
  const rows = await tx.$queryRaw<{ modulo_ponto: boolean }[]>`SELECT modulo_ponto FROM restaurantes WHERE id = ${restauranteId} FOR SHARE`;
  if (!rows[0]?.modulo_ponto) throw new ForbiddenException('Módulo não habilitado para este restaurante');
}

// ponytail: delegação somente por pessoa; modelos globais permanecem exclusivos ADMIN.
export async function autorizarJornada(db: Db, ator: AtorJornada, restauranteId: number, usuarioId: number, lock = false) {
  if (ator.role === 'SUPER_ADMIN') return;
  if (!Number.isSafeInteger(restauranteId) || restauranteId < 1 || ator.restauranteId !== restauranteId || ator.impersonating) throw new ForbiddenException();
  if (ator.role === 'ADMIN') return;
  if (ator.role !== 'COLLABORATOR' || !Number.isSafeInteger(usuarioId) || usuarioId < 1 || usuarioId === ator.id) throw new ForbiddenException();
  const atores = await db.$queryRaw<{ cargo_id: number | null }[]>`SELECT cargo_id FROM usuarios WHERE id = ${ator.id} AND restaurante_id = ${restauranteId} AND role = 'COLLABORATOR' AND ativo = true AND aprovado = true ${Prisma.raw(lock ? 'FOR SHARE' : '')}`;
  if (!atores[0]?.cargo_id) throw new ForbiddenException();
  const alvos = await db.$queryRaw<{ id: number }[]>`SELECT id FROM usuarios WHERE id = ${usuarioId} AND restaurante_id = ${restauranteId} AND role = 'COLLABORATOR' AND ativo = true AND aprovado = true ${Prisma.raw(lock ? 'FOR SHARE' : '')}`;
  if (!alvos.length) throw new ForbiddenException();
  const grants = await db.$queryRaw<{ escopo: string; alvo_id: number | null }[]>`SELECT g.escopo, g.alvo_id FROM cargo_concessoes g JOIN cargos c ON c.id = g.cargo_id AND c.restaurante_id = g.restaurante_id WHERE c.id = ${atores[0].cargo_id} AND c.restaurante_id = ${restauranteId} AND c.ativo = true AND g.acao = 'PONTO_JORNADA_GERIR' AND (g.escopo = 'TODOS' OR (g.escopo = 'FUNCIONARIO' AND g.alvo_id = ${usuarioId}) OR (g.escopo = 'SETOR' AND EXISTS (SELECT 1 FROM area_colaborador ac WHERE ac.usuario_id = ${usuarioId} AND ac.area_id = g.alvo_id))) ${Prisma.raw(lock ? 'FOR SHARE OF g, c' : '')}`;
  if (!grants.length) throw new ForbiddenException();
  if (lock && grants.every(g => g.escopo === 'SETOR')) {
    const areaIds = grants.map(g => g.alvo_id);
    const membros = await db.$queryRaw<{ id: number }[]>`SELECT id FROM area_colaborador WHERE usuario_id = ${usuarioId} AND area_id IN (${Prisma.join(areaIds)}) FOR SHARE`;
    if (!membros.length) throw new ForbiddenException();
  }
}

export function usuarioJornada(value?: string) {
  if (!value || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw new ForbiddenException('usuarioId explícito obrigatório');
  return Number(value);
}

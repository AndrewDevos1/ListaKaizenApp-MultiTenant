import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TipoPonto, UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CorrigirPontoDto, InserirPontoDto } from './dto/corrigir-ponto.dto';

@Injectable()
export class PontoCorrecoesService {
  constructor(private readonly prisma: PrismaService) {}

  // ponytail: autorização apenas na transação de escrita; listagem/exportação continuam admin.
  private async autorizar(tx: Prisma.TransactionClient, restauranteId: number, ator: { id: number; role: string; restauranteId: number | null; impersonating?: boolean }, usuarioId: number, acao: string) {
    const modulo = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM restaurantes WHERE id = ${restauranteId} AND modulo_ponto = true FOR SHARE`;
    if (!modulo.length) throw new ForbiddenException('Módulo não habilitado para este restaurante');
    if (ator.role === 'SUPER_ADMIN') return;
    if (ator.restauranteId !== restauranteId || ator.impersonating) throw new ForbiddenException();
    const autores = await tx.$queryRaw<{ id: number; cargo_id: number | null }[]>`SELECT id, cargo_id FROM usuarios WHERE id = ${ator.id} AND restaurante_id = ${restauranteId} AND role = ${ator.role}::"UserRole" AND ativo = true AND aprovado = true FOR SHARE`;
    if (!autores.length) throw new ForbiddenException();
    if (ator.role === 'ADMIN') return;
    if (ator.role !== 'COLLABORATOR' || !autores[0].cargo_id || usuarioId === ator.id) throw new ForbiddenException();
    const alvos = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM usuarios WHERE id = ${usuarioId} AND restaurante_id = ${restauranteId} AND role = 'COLLABORATOR' AND ativo = true AND aprovado = true FOR SHARE`;
    if (!alvos.length) throw new ForbiddenException();
    const cargoId = autores[0].cargo_id;
    const grants = await tx.$queryRaw<{ id: number; escopo: string; alvo_id: number | null }[]>`SELECT g.id, g.escopo, g.alvo_id FROM cargo_concessoes g JOIN cargos c ON c.id = g.cargo_id AND c.restaurante_id = g.restaurante_id WHERE c.id = ${cargoId} AND c.restaurante_id = ${restauranteId} AND c.ativo = true AND g.acao = ${acao} AND (g.escopo = 'TODOS' OR (g.escopo = 'FUNCIONARIO' AND g.alvo_id = ${usuarioId}) OR (g.escopo = 'SETOR' AND EXISTS (SELECT 1 FROM area_colaborador ac WHERE ac.usuario_id = ${usuarioId} AND ac.area_id = g.alvo_id))) FOR SHARE OF g, c`;
    if (!grants.length) throw new ForbiddenException();
    if (!grants.some(g => g.escopo !== 'SETOR')) {
      const areaIds = grants.filter(g => g.escopo === 'SETOR').map(g => g.alvo_id);
      // A associação precisa permanecer bloqueada até a escrita, não apenas observada no EXISTS.
      const membros = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM area_colaborador WHERE usuario_id = ${usuarioId} AND area_id IN (${Prisma.join(areaIds)}) FOR SHARE`;
      if (!membros.length) throw new ForbiddenException();
    }
  }

  async listar(restauranteId: number, usuarioId: number, data: string) {
    const inicio = new Date(`${data}T00:00:00.000Z`);
    const fim = new Date(inicio.valueOf() + 86_400_000 - 1);
    return this.prisma.registroPonto.findMany({ where: { restauranteId, usuarioId, dataOperacional: { gte: inicio, lte: fim }, removidoEm: null }, orderBy: [{ registradoEm: 'asc' }, { id: 'asc' }] });
  }

  async corrigir(restauranteId: number, ator: { id: number; role: string; restauranteId: number | null; impersonating?: boolean }, id: number, dto: CorrigirPontoDto) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.registroPonto.findFirst({ where: { id, restauranteId, removidoEm: null } });
      if (!antes) throw new NotFoundException('Batida não encontrada');
      await this.autorizar(tx, restauranteId, ator, antes.usuarioId, 'PONTO_BATIDA_CORRIGIR');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${antes.usuarioId}::int, ${restauranteId}::int)`;
      if (antes.versao !== dto.versao) throw new ConflictException('Batida foi alterada; consulte novamente');
      const registradoEm = dto.registradoEm ? new Date(dto.registradoEm) : undefined;
      const data = { ...(dto.tipo ? { tipo: dto.tipo } : {}), ...(registradoEm ? { registradoEm, dataOperacional: inicioDoDiaBrasilia(registradoEm) } : {}), versao: { increment: 1 } };
      const atualizado = await tx.registroPonto.updateMany({ where: { id, restauranteId, usuarioId: antes.usuarioId, removidoEm: null, versao: dto.versao }, data });
      if (atualizado.count !== 1) throw new ConflictException('Batida foi alterada; consulte novamente');
      const depois = await tx.registroPonto.findFirst({ where: { id, restauranteId } });
      await tx.correcaoPonto.create({ data: { registroPontoId: id, restauranteId, atorId: ator.id, acao: 'CORRIGIR', motivo: dto.motivo.trim(), antes: serializar(antes), depois: serializar(depois!) } });
      return depois;
    });
  }

  async inserir(restauranteId: number, ator: { id: number; role: string; restauranteId: number | null; impersonating?: boolean }, dto: InserirPontoDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.autorizar(tx, restauranteId, ator, dto.usuarioId, 'PONTO_BATIDA_INSERIR');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${dto.usuarioId}::int, ${restauranteId}::int)`;
      const usuario = await tx.usuario.findFirst({ where: { id: dto.usuarioId, restauranteId, role: UserRole.COLLABORATOR, ativo: true }, select: { id: true } });
      if (!usuario) throw new NotFoundException('Colaborador não encontrado');
      const registradoEm = new Date(dto.registradoEm);
      const registro = await tx.registroPonto.create({ data: { usuarioId: dto.usuarioId, restauranteId, tipo: dto.tipo, registradoEm, dataOperacional: inicioDoDiaBrasilia(registradoEm) } });
      await tx.correcaoPonto.create({ data: { registroPontoId: registro.id, restauranteId, atorId: ator.id, acao: 'INSERIR', motivo: dto.motivo.trim(), depois: serializar(registro) } });
      return registro;
    });
  }

  async remover(restauranteId: number, ator: { id: number; role: string; restauranteId: number | null; impersonating?: boolean }, id: number, dto: CorrigirPontoDto) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.registroPonto.findFirst({ where: { id, restauranteId, removidoEm: null } });
      if (!antes) throw new NotFoundException('Batida não encontrada');
      await this.autorizar(tx, restauranteId, ator, antes.usuarioId, 'PONTO_BATIDA_REMOVER');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${antes.usuarioId}::int, ${restauranteId}::int)`;
      if (antes.versao !== dto.versao) throw new ConflictException('Batida foi alterada; consulte novamente');
      const removido = await tx.registroPonto.updateMany({ where: { id, restauranteId, usuarioId: antes.usuarioId, versao: dto.versao, removidoEm: null }, data: { removidoEm: new Date(), versao: { increment: 1 } } });
      if (removido.count !== 1) throw new ConflictException('Batida foi alterada; consulte novamente');
      const depois = await tx.registroPonto.findFirst({ where: { id, restauranteId } });
      await tx.correcaoPonto.create({ data: { registroPontoId: id, restauranteId, atorId: ator.id, acao: 'REMOVER', motivo: dto.motivo.trim(), antes: serializar(antes), depois: serializar(depois!) } });
      return { id };
    });
  }
}

function inicioDoDiaBrasilia(data: Date) {
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(data);
  const valor = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((parte) => parte.type === tipo)?.value;
  return new Date(`${valor('year')}-${valor('month')}-${valor('day')}T00:00:00.000Z`);
}
function serializar(registro: { id: number; usuarioId: number; restauranteId: number; tipo: TipoPonto; registradoEm: Date; dataOperacional: Date; observacoes: string | null; versao: number; removidoEm: Date | null }): Prisma.InputJsonValue { return { id: registro.id, usuarioId: registro.usuarioId, restauranteId: registro.restauranteId, tipo: registro.tipo, registradoEm: registro.registradoEm.toISOString(), dataOperacional: registro.dataOperacional.toISOString(), observacoes: registro.observacoes, versao: registro.versao, removidoEm: registro.removidoEm?.toISOString() ?? null }; }

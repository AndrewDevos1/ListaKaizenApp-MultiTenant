import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TipoPonto, UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CorrigirPontoDto, InserirPontoDto } from './dto/corrigir-ponto.dto';

@Injectable()
export class PontoCorrecoesService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(restauranteId: number, usuarioId: number, data: string) {
    const inicio = new Date(`${data}T00:00:00.000Z`);
    const fim = new Date(inicio.valueOf() + 86_400_000 - 1);
    return this.prisma.registroPonto.findMany({ where: { restauranteId, usuarioId, dataOperacional: { gte: inicio, lte: fim }, removidoEm: null }, orderBy: [{ registradoEm: 'asc' }, { id: 'asc' }] });
  }

  async corrigir(restauranteId: number, atorId: number, id: number, dto: CorrigirPontoDto) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.registroPonto.findFirst({ where: { id, restauranteId, removidoEm: null } });
      if (!antes) throw new NotFoundException('Batida não encontrada');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${antes.usuarioId}::int, ${restauranteId}::int)`;
      if (antes.versao !== dto.versao) throw new ConflictException('Batida foi alterada; consulte novamente');
      const registradoEm = dto.registradoEm ? new Date(dto.registradoEm) : undefined;
      const data = { ...(dto.tipo ? { tipo: dto.tipo } : {}), ...(registradoEm ? { registradoEm, dataOperacional: inicioDoDiaBrasilia(registradoEm) } : {}), versao: { increment: 1 } };
      const atualizado = await tx.registroPonto.updateMany({ where: { id, restauranteId, versao: dto.versao }, data });
      if (atualizado.count !== 1) throw new ConflictException('Batida foi alterada; consulte novamente');
      const depois = await tx.registroPonto.findFirst({ where: { id, restauranteId } });
      await tx.correcaoPonto.create({ data: { registroPontoId: id, restauranteId, atorId, acao: 'CORRIGIR', motivo: dto.motivo.trim(), antes: serializar(antes), depois: serializar(depois!) } });
      return depois;
    });
  }

  async inserir(restauranteId: number, atorId: number, dto: InserirPontoDto) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${dto.usuarioId}::int, ${restauranteId}::int)`;
      const usuario = await tx.usuario.findFirst({ where: { id: dto.usuarioId, restauranteId, role: UserRole.COLLABORATOR, ativo: true }, select: { id: true } });
      if (!usuario) throw new NotFoundException('Colaborador não encontrado');
      const registradoEm = new Date(dto.registradoEm);
      const registro = await tx.registroPonto.create({ data: { usuarioId: dto.usuarioId, restauranteId, tipo: dto.tipo, registradoEm, dataOperacional: inicioDoDiaBrasilia(registradoEm) } });
      await tx.correcaoPonto.create({ data: { registroPontoId: registro.id, restauranteId, atorId, acao: 'INSERIR', motivo: dto.motivo.trim(), depois: serializar(registro) } });
      return registro;
    });
  }

  async remover(restauranteId: number, atorId: number, id: number, dto: CorrigirPontoDto) {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.registroPonto.findFirst({ where: { id, restauranteId, removidoEm: null } });
      if (!antes) throw new NotFoundException('Batida não encontrada');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${antes.usuarioId}::int, ${restauranteId}::int)`;
      if (antes.versao !== dto.versao) throw new ConflictException('Batida foi alterada; consulte novamente');
      const removido = await tx.registroPonto.updateMany({ where: { id, restauranteId, versao: dto.versao, removidoEm: null }, data: { removidoEm: new Date(), versao: { increment: 1 } } });
      if (removido.count !== 1) throw new ConflictException('Batida foi alterada; consulte novamente');
      const depois = await tx.registroPonto.findFirst({ where: { id, restauranteId } });
      await tx.correcaoPonto.create({ data: { registroPontoId: id, restauranteId, atorId, acao: 'REMOVER', motivo: dto.motivo.trim(), antes: serializar(antes), depois: serializar(depois!) } });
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

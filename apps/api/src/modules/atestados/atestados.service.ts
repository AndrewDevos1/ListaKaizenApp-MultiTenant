import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CriarAtestadoDto } from './dto/criar-atestado.dto';
import { DecidirAtestadoDto } from './dto/decidir-atestado.dto';
import { ListarAtestadosDto } from './dto/listar-atestados.dto';

@Injectable()
export class AtestadosService {
  constructor(private readonly prisma: PrismaService) {}
  listar(restauranteId: number, filters: ListarAtestadosDto) { return this.prisma.atestado.findMany({ where: { restauranteId, ...(filters.usuarioId ? { usuarioId: filters.usuarioId } : {}) }, include: { usuario: { select: { id: true, nome: true, email: true } }, criadoPor: { select: { id: true, nome: true } }, decididoPor: { select: { id: true, nome: true } } }, orderBy: [{ inicio: 'desc' }, { criadoEm: 'desc' }] }); }
  async criar(restauranteId: number, adminId: number, dto: CriarAtestadoDto) {
    const inicio = parseData(dto.inicio), fim = parseData(dto.fim); if (inicio > fim || (!!dto.horaInicio !== !!dto.horaFim) || (dto.horaInicio && dto.horaFim && dto.horaInicio >= dto.horaFim)) throw new BadRequestException('Período de atestado inválido');
    const motivo = dto.motivo.replace(/^[ \t\n\r\f\v]+|[ \t\n\r\f\v]+$/g, ''); if (!motivo) throw new BadRequestException('Motivo é obrigatório');
    const usuario = await this.prisma.usuario.findFirst({ where: { id: dto.usuarioId, restauranteId }, select: { id: true } }); if (!usuario) throw new NotFoundException('Usuário não encontrado para este restaurante');
    const solicitacaoHash = createHash('md5').update([restauranteId, usuario.id, dto.inicio, dto.fim, dto.horaInicio ?? '', dto.horaFim ?? '', motivo].join('|')).digest('hex');
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${dto.usuarioId}::int, ${restauranteId}::int)`;
        const atestado = await tx.atestado.create({ data: { usuarioId: usuario.id, restauranteId, inicio, fim, horaInicio: dto.horaInicio, horaFim: dto.horaFim, motivo, criadoPorId: adminId, situacao: 'PENDENTE', solicitacaoHash } }); await tx.appLog.create({ data: { acao: 'ATESTADO_CRIADO', entidade: 'Atestado', entidadeId: atestado.id, restauranteId, usuarioId: adminId, detalhes: { usuarioId: usuario.id, inicio: dto.inicio, fim: dto.fim } } }); return atestado; });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException('Atestado duplicado');
      throw error;
    }
  }
  async decidir(restauranteId: number, adminId: number, id: number, dto: DecidirAtestadoDto) {
    return this.prisma.$transaction(async tx => {
      const alvo = await tx.atestado.findFirst({ where: { id, restauranteId }, select: { usuarioId: true } });
      if (!alvo) throw new NotFoundException('Atestado não encontrado para este restaurante');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${alvo.usuarioId}::int, ${restauranteId}::int)`;
      const resultado = await tx.atestado.updateMany({
        where: { id, restauranteId, situacao: 'PENDENTE' },
        data: { situacao: dto.situacao, decididoPorId: adminId, decididoEm: new Date(), observacaoDecisao: dto.observacao?.trim() },
      });
      if (resultado.count !== 1) throw new BadRequestException('Somente atestado pendente pode ser decidido');
      const decidido = await tx.atestado.findFirst({ where: { id, restauranteId } });
      await tx.appLog.create({ data: { acao: `ATESTADO_${dto.situacao}`, entidade: 'Atestado', entidadeId: id, restauranteId, usuarioId: adminId } });
      return decidido;
    });
  }

  async cancelar(restauranteId: number, adminId: number, id: number) {
    return this.prisma.$transaction(async tx => {
      const alvo = await tx.atestado.findFirst({ where: { id, restauranteId }, select: { id: true, usuarioId: true, situacao: true } });
      if (!alvo) throw new NotFoundException('Atestado não encontrado para este restaurante');
      if (alvo.situacao === 'CANCELADO') return { id, situacao: alvo.situacao };
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${alvo.usuarioId}::int, ${restauranteId}::int)`;
      const resultado = await tx.atestado.updateMany({
        where: { id, restauranteId, situacao: { not: 'CANCELADO' } },
        data: { situacao: 'CANCELADO', decididoPorId: adminId, decididoEm: new Date() },
      });
      if (resultado.count !== 1) throw new BadRequestException('Atestado já foi cancelado');
      const cancelado = await tx.atestado.findFirst({ where: { id, restauranteId } });
      await tx.appLog.create({ data: { acao: 'ATESTADO_CANCELADO', entidade: 'Atestado', entidadeId: id, restauranteId, usuarioId: adminId } });
      return cancelado;
    });
  }
}
function parseData(value: string) { if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Data inválida'); const data = new Date(`${value}T00:00:00.000Z`); if (Number.isNaN(data.valueOf()) || data.toISOString().slice(0, 10) !== value) throw new BadRequestException('Data inválida'); return data; }

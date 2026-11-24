import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

export type SalvarJornadaExcecao = { usuarioId: number; data: string; trabalha: boolean; entradaPrevista?: string; saidaPrevista?: string; chaveIdempotencia: string };

@Injectable()
export class JornadaExcecoesService {
  constructor(private readonly prisma: PrismaService) {}

  async salvar(restauranteId: number, adminId: number, dto: SalvarJornadaExcecao) {
    const data = dataValida(dto.data), entradaPrevista = dto.trabalha ? dto.entradaPrevista! : null, saidaPrevista = dto.trabalha ? dto.saidaPrevista! : null;
    if (!dto.chaveIdempotencia?.trim() || dto.chaveIdempotencia.length > 120) throw new BadRequestException('Chave de idempotência inválida');
    if (dto.trabalha && (!hora(entradaPrevista) || !hora(saidaPrevista) || entradaPrevista === saidaPrevista)) throw new BadRequestException('Horários da exceção inválidos');
    const payloadHash = hash({ data: dto.data, trabalha: dto.trabalha, entradaPrevista, saidaPrevista });
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${restauranteId}::int, ${dto.usuarioId}::int)`;
      const usuario = await tx.usuario.findFirst({ where: { id: dto.usuarioId, restauranteId, role: { in: ['ADMIN', 'COLLABORATOR'] } }, select: { id: true } });
      if (!usuario) throw new NotFoundException('Usuário não encontrado para este restaurante');
      const anterior = await tx.jornadaExcecao.findUnique({ where: { restauranteId_usuarioId_chaveIdempotencia: { restauranteId, usuarioId: usuario.id, chaveIdempotencia: dto.chaveIdempotencia } } });
      if (anterior) {
        if (anterior.payloadHash !== payloadHash) throw new ConflictException('Chave de idempotência reutilizada com payload diferente');
        return anterior;
      }
      const ativa = await tx.jornadaExcecao.findFirst({ where: { restauranteId, usuarioId: usuario.id, data, canceladaEm: null }, select: { id: true } });
      if (ativa) throw new ConflictException('Já existe exceção ativa para esta data');
      const excecao = await tx.jornadaExcecao.create({ data: { restauranteId, usuarioId: usuario.id, data, trabalha: dto.trabalha, entradaPrevista, saidaPrevista, chaveIdempotencia: dto.chaveIdempotencia, payloadHash, criadoPorId: adminId } });
      await tx.appLog.create({ data: { restauranteId, usuarioId: adminId, acao: 'SALVAR_EXCECAO_JORNADA', entidade: 'JornadaExcecao', entidadeId: excecao.id, detalhes: { usuarioId: usuario.id, data: dto.data, trabalha: dto.trabalha } } });
      return excecao;
    });
  }

  listar(restauranteId: number) {
    return this.prisma.jornadaExcecao.findMany({ where: { restauranteId }, include: { usuario: { select: { id: true, nome: true } } }, orderBy: [{ data: 'desc' }, { id: 'desc' }] });
  }

  async cancelar(restauranteId: number, adminId: number, id: number) {
    return this.prisma.$transaction(async (tx) => {
      const atualizado = await tx.jornadaExcecao.updateMany({ where: { id, restauranteId, canceladaEm: null }, data: { canceladaEm: new Date(), canceladaPorId: adminId } });
      if (!atualizado.count) throw new NotFoundException('Exceção não encontrada');
      const excecao = await tx.jornadaExcecao.findUnique({ where: { id } });
      await tx.appLog.create({ data: { restauranteId, usuarioId: adminId, acao: 'CANCELAR_EXCECAO_JORNADA', entidade: 'JornadaExcecao', entidadeId: id, detalhes: { usuarioId: excecao!.usuarioId, data: dataCivil(excecao!.data) } } });
      return { ...excecao!, restaurada: true, explicacao: 'A jornada aplicável à data voltará a valer.' };
    });
  }
}
function hash(payload: object) { return createHash('sha256').update(JSON.stringify(payload)).digest('hex'); }
function hora(value?: string | null) { return !!value && /^([01]\d|2[0-3]):[0-5]\d$/.test(value); }
function dataCivil(data: Date) { return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, '0')}-${String(data.getUTCDate()).padStart(2, '0')}`; }
function dataValida(value: string) { if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Data inválida'); const data = new Date(`${value}T00:00:00.000Z`); if (data.toISOString().slice(0, 10) !== value) throw new BadRequestException('Data inválida'); return data; }

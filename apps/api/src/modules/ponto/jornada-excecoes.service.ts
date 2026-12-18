import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AtorJornada, autorizarJornada, exigirModuloPonto } from './jornada-delegacao';

export type SalvarJornadaExcecao = { usuarioId: number; data: string; trabalha: boolean; entradaPrevista?: string; saidaPrevista?: string; modalidadeIntervalo?: 'SEM_INTERVALO' | 'HORARIO_PLANEJADO' | 'DURACAO_FLEXIVEL'; intervaloInicio?: string; intervaloFim?: string; intervaloMinimoMinutos?: number; intervaloReferenciaMinutos?: number; intervaloMaximoMinutos?: number; chaveIdempotencia: string };

@Injectable()
export class JornadaExcecoesService {
  constructor(private readonly prisma: PrismaService) {}

  async salvar(restauranteId: number, adminId: number, dto: SalvarJornadaExcecao, ator?: AtorJornada) {
    const data = dataValida(dto.data), entradaPrevista = dto.trabalha ? dto.entradaPrevista! : null, saidaPrevista = dto.trabalha ? dto.saidaPrevista! : null;
    const modalidadeIntervalo = dto.trabalha ? dto.modalidadeIntervalo ?? 'SEM_INTERVALO' : 'SEM_INTERVALO';
    const intervaloInicio = modalidadeIntervalo === 'HORARIO_PLANEJADO' ? dto.intervaloInicio ?? null : null, intervaloFim = modalidadeIntervalo === 'HORARIO_PLANEJADO' ? dto.intervaloFim ?? null : null;
    const intervaloMinimoMinutos = modalidadeIntervalo === 'DURACAO_FLEXIVEL' ? dto.intervaloMinimoMinutos ?? null : null, intervaloReferenciaMinutos = modalidadeIntervalo === 'DURACAO_FLEXIVEL' ? dto.intervaloReferenciaMinutos ?? null : null, intervaloMaximoMinutos = modalidadeIntervalo === 'DURACAO_FLEXIVEL' ? dto.intervaloMaximoMinutos ?? null : null;
    if (!dto.chaveIdempotencia?.trim() || dto.chaveIdempotencia.length > 120) throw new BadRequestException('Chave de idempotência inválida');
    if (dto.trabalha && (!hora(entradaPrevista) || !hora(saidaPrevista) || entradaPrevista === saidaPrevista)) throw new BadRequestException('Horários da exceção inválidos');
    const temPlanejado = dto.intervaloInicio !== undefined || dto.intervaloFim !== undefined, temFlexivel = dto.intervaloMinimoMinutos !== undefined || dto.intervaloReferenciaMinutos !== undefined || dto.intervaloMaximoMinutos !== undefined;
    if ((modalidadeIntervalo === 'SEM_INTERVALO' && (temPlanejado || temFlexivel)) || (modalidadeIntervalo === 'HORARIO_PLANEJADO' && temFlexivel) || (modalidadeIntervalo === 'DURACAO_FLEXIVEL' && temPlanejado)) throw new BadRequestException('Configuração de intervalo contraditória');
    if (modalidadeIntervalo === 'HORARIO_PLANEJADO' && (!hora(intervaloInicio) || !hora(intervaloFim) || !intervaloNaJornada(entradaPrevista, saidaPrevista, intervaloInicio, intervaloFim))) throw new BadRequestException('Intervalo planejado inválido');
    if (modalidadeIntervalo === 'DURACAO_FLEXIVEL' && (!intervaloMinimoMinutos || !intervaloReferenciaMinutos || !intervaloMaximoMinutos || intervaloMinimoMinutos > intervaloReferenciaMinutos || intervaloReferenciaMinutos > intervaloMaximoMinutos || intervaloMaximoMinutos > (minutos(saidaPrevista!) - minutos(entradaPrevista!) + 1440) % 1440)) throw new BadRequestException('Intervalo flexível inválido');
    const payloadHash = hash({ data: dto.data, trabalha: dto.trabalha, entradaPrevista, saidaPrevista, modalidadeIntervalo, intervaloInicio, intervaloFim, intervaloMinimoMinutos, intervaloReferenciaMinutos, intervaloMaximoMinutos });
    return this.prisma.$transaction(async (tx) => {
      if (ator) await exigirModuloPonto(tx, restauranteId);
      if (ator) await autorizarJornada(tx, ator, restauranteId, dto.usuarioId, true);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${dto.usuarioId}::int, ${restauranteId}::int)`;
      const usuario = await tx.usuario.findFirst({ where: { id: dto.usuarioId, restauranteId, role: { in: ['ADMIN', 'COLLABORATOR'] } }, select: { id: true } });
      if (!usuario) throw new NotFoundException('Usuário não encontrado para este restaurante');
      const anterior = await tx.jornadaExcecao.findUnique({ where: { restauranteId_usuarioId_chaveIdempotencia: { restauranteId, usuarioId: usuario.id, chaveIdempotencia: dto.chaveIdempotencia } } });
      if (anterior) {
        if (anterior.payloadHash !== payloadHash) throw new ConflictException('Chave de idempotência reutilizada com payload diferente');
        return anterior;
      }
      const ativa = await tx.jornadaExcecao.findFirst({ where: { restauranteId, usuarioId: usuario.id, data, canceladaEm: null }, select: { id: true } });
      if (ativa) throw new ConflictException('Já existe exceção ativa para esta data');
      const excecao = await tx.jornadaExcecao.create({ data: { restauranteId, usuarioId: usuario.id, data, trabalha: dto.trabalha, entradaPrevista, saidaPrevista, modalidadeIntervalo, intervaloInicio, intervaloFim, intervaloMinimoMinutos, intervaloReferenciaMinutos, intervaloMaximoMinutos, chaveIdempotencia: dto.chaveIdempotencia, payloadHash, criadoPorId: adminId } });
      await tx.appLog.create({ data: { restauranteId, usuarioId: adminId, acao: 'SALVAR_EXCECAO_JORNADA', entidade: 'JornadaExcecao', entidadeId: excecao.id, detalhes: { usuarioId: usuario.id, data: dto.data, trabalha: dto.trabalha } } });
      return excecao;
    });
  }

  listar(restauranteId: number, usuarioId?: number, ator?: AtorJornada) {
    if (ator) return this.prisma.$transaction(async (tx) => {
      await exigirModuloPonto(tx, restauranteId);
      if (ator.role === 'COLLABORATOR') await autorizarJornada(tx, ator, restauranteId, usuarioId!, true);
      return tx.jornadaExcecao.findMany({ where: { restauranteId, ...(usuarioId ? { usuarioId } : {}) }, include: { usuario: { select: { id: true, nome: true } } }, orderBy: [{ data: 'desc' }, { id: 'desc' }] });
    });
    return this.prisma.jornadaExcecao.findMany({ where: { restauranteId, ...(usuarioId ? { usuarioId } : {}) }, include: { usuario: { select: { id: true, nome: true } } }, orderBy: [{ data: 'desc' }, { id: 'desc' }] });
  }

  async cancelar(restauranteId: number, adminId: number, id: number, ator?: AtorJornada) {
    return this.prisma.$transaction(async (tx) => {
      if (ator) await exigirModuloPonto(tx, restauranteId);
      const alvo = await tx.jornadaExcecao.findFirst({
        where: { id, restauranteId, canceladaEm: null }, select: { usuarioId: true },
      });
      if (!alvo) throw new NotFoundException('Exceção não encontrada');
      if (ator) await autorizarJornada(tx, ator, restauranteId, alvo.usuarioId, true);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${alvo.usuarioId}::int, ${restauranteId}::int)`;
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
function intervaloNaJornada(entrada: string | null, saida: string | null, inicio: string | null, fim: string | null) { const entradaMin = minutos(entrada!), saidaMin = minutos(saida!); const jornadaFim = saidaMin <= entradaMin ? saidaMin + 1440 : saidaMin; const intervaloInicio = normalizar(minutos(inicio!), entradaMin), intervaloFim = normalizar(minutos(fim!), entradaMin); return intervaloInicio >= entradaMin && intervaloFim > intervaloInicio && intervaloFim <= jornadaFim; }
function minutos(value: string) { const [hora, minuto] = value.split(':').map(Number); return hora * 60 + minuto; }
function normalizar(value: number, entrada: number) { return value < entrada ? value + 1440 : value; }
function dataCivil(data: Date) { return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, '0')}-${String(data.getUTCDate()).padStart(2, '0')}`; }
function dataValida(value: string) { if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Data inválida'); const data = new Date(`${value}T00:00:00.000Z`); if (data.toISOString().slice(0, 10) !== value) throw new BadRequestException('Data inválida'); return data; }

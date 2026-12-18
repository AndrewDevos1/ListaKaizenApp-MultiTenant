import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CriarEscalaDto } from './dto/criar-escala.dto';
import { AtorJornada, autorizarJornada, exigirModuloPonto } from './jornada-delegacao';

@Injectable()
export class EscalaService {
  constructor(private readonly prisma: PrismaService) {}

  listar(restauranteId: number, usuarioId?: number, ator?: AtorJornada) {
    if (ator) return this.prisma.$transaction(async (tx) => {
      await exigirModuloPonto(tx, restauranteId);
      if (ator.role === 'COLLABORATOR') await autorizarJornada(tx, ator, restauranteId, usuarioId!, true);
      return tx.escalaTrabalho.findMany({
        where: { restauranteId, ...(usuarioId ? { usuarioId } : {}) },
        include: { usuario: { select: { id: true, nome: true } }, dias: { orderBy: { diaSemana: 'asc' } } },
        orderBy: [{ usuarioId: 'asc' }, { vigenciaInicio: 'desc' }],
      });
    });
    return this.prisma.escalaTrabalho.findMany({
      where: { restauranteId, ...(usuarioId ? { usuarioId } : {}) },
      include: { usuario: { select: { id: true, nome: true } }, dias: { orderBy: { diaSemana: 'asc' } } },
      orderBy: [{ usuarioId: 'asc' }, { vigenciaInicio: 'desc' }],
    });
  }

  async cancelar(restauranteId: number, adminId: number, id: number, ator?: AtorJornada) {
    return this.prisma.$transaction(async (tx) => {
      if (ator) await exigirModuloPonto(tx, restauranteId);
      const alvo = await tx.escalaTrabalho.findUnique({ where: { id }, select: { restauranteId: true, usuarioId: true } });
      if (!alvo || alvo.restauranteId !== restauranteId) throw new NotFoundException('Escala não encontrada');
      if (ator) await autorizarJornada(tx, ator, restauranteId, alvo.usuarioId, true);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${alvo.usuarioId}::int, ${restauranteId}::int)`;
      const escala = await tx.escalaTrabalho.findUnique({ where: { id } });
      if (!escala || escala.restauranteId !== restauranteId) throw new NotFoundException('Escala não encontrada');
      if (escala.vigenciaInicio <= hojeSaoPaulo()) throw new BadRequestException('Somente escalas futuras podem ser canceladas');
      const anterior = await tx.escalaTrabalho.findFirst({ where: { restauranteId, usuarioId: escala.usuarioId, vigenciaInicio: { lt: escala.vigenciaInicio }, vigenciaFim: diaAnterior(escala.vigenciaInicio) }, orderBy: { vigenciaInicio: 'desc' } });
      const posterior = escala.vigenciaFim ? await tx.escalaTrabalho.findFirst({ where: { restauranteId, usuarioId: escala.usuarioId, vigenciaInicio: { gt: escala.vigenciaFim } }, orderBy: { vigenciaInicio: 'asc' } }) : null;
      await tx.escalaTrabalho.delete({ where: { id: escala.id } });
      const restaurada = anterior ? await tx.escalaTrabalho.update({ where: { id: anterior.id }, data: { vigenciaFim: posterior ? diaAnterior(posterior.vigenciaInicio) : null } }) : null;
      await tx.appLog.create({ data: { acao: 'CANCELAR_ESCALA_TRABALHO', entidade: 'EscalaTrabalho', entidadeId: escala.id, restauranteId, usuarioId: adminId, detalhes: { usuarioId: escala.usuarioId, vigenciaInicio: dataCivil(escala.vigenciaInicio), escalaRestauradaId: restaurada?.id ?? null } } });
      return { ...escala, restaurada: true, escalaRestaurada: restaurada, explicacao: 'A escala anterior voltará a valer.' };
    }, { isolationLevel: 'Serializable' });
  }

  async criar(restauranteId: number, adminId: number, dto: CriarEscalaDto, ator?: AtorJornada) {
    const inicio = parseData(dto.vigenciaInicio);
    const fim = dto.vigenciaFim ? parseData(dto.vigenciaFim) : undefined;
    if (inicio <= hojeSaoPaulo()) throw new BadRequestException('A vigência da escala deve começar no futuro');
    if (fim && fim < inicio) throw new BadRequestException('Vigência final anterior à inicial');
    validarDias(dto.dias);

    return this.prisma.$transaction(async (tx) => {
      if (ator) await exigirModuloPonto(tx, restauranteId);
      if (ator) await autorizarJornada(tx, ator, restauranteId, dto.usuarioId, true);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${dto.usuarioId}::int, ${restauranteId}::int)`;
      const usuario = await tx.usuario.findFirst({ where: { id: dto.usuarioId, restauranteId, role: { in: ['ADMIN', 'COLLABORATOR'] } }, select: { id: true } });
      if (!usuario) throw new NotFoundException('Usuário não encontrado para este restaurante');
      const conflito = await tx.escalaTrabalho.findFirst({
        where: { usuarioId: usuario.id, restauranteId, vigenciaInicio: { lte: fim ?? new Date('9999-12-31T00:00:00.000Z') }, OR: [{ vigenciaFim: null }, { vigenciaFim: { gte: inicio } }] },
        include: { dias: true }, orderBy: { vigenciaInicio: 'desc' },
      });
      if (conflito && conflito.vigenciaInicio >= inicio) throw new BadRequestException('A vigência se sobrepõe a uma escala existente');
      if (conflito) {
        await tx.escalaTrabalho.update({ where: { id: conflito.id }, data: { vigenciaFim: diaAnterior(inicio) } });
        if (fim && (!conflito.vigenciaFim || conflito.vigenciaFim > fim)) await tx.escalaTrabalho.create({ data: { usuarioId: conflito.usuarioId, restauranteId, nome: conflito.nome, vigenciaInicio: diaSeguinte(fim), vigenciaFim: conflito.vigenciaFim, criadoPorId: conflito.criadoPorId, dias: { create: conflito.dias.map(({ diaSemana, trabalha, entradaPrevista, saidaPrevista, toleranciaMinutos }) => ({ diaSemana, trabalha, entradaPrevista, saidaPrevista, toleranciaMinutos })) } } });
      }
      const escala = await tx.escalaTrabalho.create({
        data: { usuarioId: usuario.id, restauranteId, nome: dto.nome.trim(), vigenciaInicio: inicio, vigenciaFim: fim, criadoPorId: adminId, dias: { create: dto.dias.map((dia) => ({ ...dia, entradaPrevista: dia.trabalha ? dia.entradaPrevista : null, saidaPrevista: dia.trabalha ? dia.saidaPrevista : null })) } },
        include: { dias: { orderBy: { diaSemana: 'asc' } } },
      });
      await tx.appLog.create({ data: { acao: 'CRIAR_ESCALA_TRABALHO', entidade: 'EscalaTrabalho', entidadeId: escala.id, restauranteId, usuarioId: adminId, detalhes: { usuarioId: usuario.id, vigenciaInicio: dto.vigenciaInicio } } });
      return escala;
    });
  }
}

function diaAnterior(data: Date) { return new Date(data.valueOf() - 86_400_000); }
function diaSeguinte(data: Date) { return new Date(data.valueOf() + 86_400_000); }
function dataCivil(data: Date) { return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, '0')}-${String(data.getUTCDate()).padStart(2, '0')}`; }
function hojeSaoPaulo() { const partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()); const valor = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((parte) => parte.type === tipo)?.value; return new Date(`${valor('year')}-${valor('month')}-${valor('day')}T00:00:00.000Z`); }
function parseData(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Data inválida');
  const data = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(data.valueOf()) || data.toISOString().slice(0, 10) !== value) throw new BadRequestException('Data inválida');
  return data;
}
function validarDias(dias: CriarEscalaDto['dias']) {
  const vistos = new Set<number>();
  for (const dia of dias) {
    if (dia.diaSemana > 6 || vistos.has(dia.diaSemana)) throw new BadRequestException('Dias da escala inválidos');
    vistos.add(dia.diaSemana);
    if (dia.trabalha && (!horaValida(dia.entradaPrevista) || !horaValida(dia.saidaPrevista) || dia.entradaPrevista === dia.saidaPrevista)) throw new BadRequestException('Horários da escala inválidos');
  }
}
function horaValida(value?: string) { return !!value && /^([01]\d|2[0-3]):[0-5]\d$/.test(value); }

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CriarModeloJornadaDto, AtribuirModeloJornadaDto } from './dto/jornada-modelos.dto';

@Injectable()
export class JornadaModelosService {
  constructor(private readonly prisma: PrismaService) {}

  listarModelos(restauranteId: number) {
    return this.prisma.modeloJornada.findMany({ where: { restauranteId }, include: { dias: { orderBy: { diaSemana: 'asc' } } }, orderBy: { nome: 'asc' } });
  }

  async criarModelo(restauranteId: number, criadoPorId: number, dto: CriarModeloJornadaDto) {
    validarDias(dto.dias);
    return this.prisma.modeloJornada.create({ data: { restauranteId, criadoPorId, nome: dto.nome.trim(), versao: 1, dias: { create: dto.dias.map(dia => ({ ...dia, entradaPrevista: dia.trabalha ? dia.entradaPrevista : null, saidaPrevista: dia.trabalha ? dia.saidaPrevista : null, intervaloInicio: dia.trabalha ? dia.intervaloInicio ?? null : null, intervaloFim: dia.trabalha ? dia.intervaloFim ?? null : null })) } }, include: { dias: { orderBy: { diaSemana: 'asc' } } } });
  }

  async atribuir(restauranteId: number, criadoPorId: number, dto: AtribuirModeloJornadaDto) {
    const inicio = data(dto.vigenciaInicio); const fim = dto.vigenciaFim ? data(dto.vigenciaFim) : null;
    if (fim && fim < inicio) throw new BadRequestException('Vigência final anterior à inicial');
    if (new Set(dto.usuarioIds).size !== dto.usuarioIds.length) throw new BadRequestException('Colaboradores duplicados');
    return this.prisma.$transaction(async tx => {
      const existente = await tx.atribuicaoJornada.findFirst({ where: { restauranteId, chaveIdempotencia: dto.chaveIdempotencia }, include: { dias: true } });
      if (existente) return [existente];
      const modelo = await tx.modeloJornada.findFirst({ where: { id: dto.modeloId, restauranteId, ativo: true }, include: { dias: { orderBy: { diaSemana: 'asc' } } } });
      if (!modelo) throw new NotFoundException('Modelo de jornada não encontrado');
      const usuarios = await tx.usuario.findMany({ where: { id: { in: dto.usuarioIds }, restauranteId, role: { in: ['ADMIN', 'COLLABORATOR'] }, ativo: true }, select: { id: true } });
      if (usuarios.length !== dto.usuarioIds.length) throw new BadRequestException('Colaboradores inválidos para este restaurante');
      const conflitos = await tx.atribuicaoJornada.findFirst({ where: { restauranteId, usuarioId: { in: dto.usuarioIds }, vigenciaInicio: { lte: fim ?? new Date('9999-12-31T00:00:00.000Z') }, OR: [{ vigenciaFim: null }, { vigenciaFim: { gte: inicio } }] }, select: { id: true } });
      if (conflitos) throw new BadRequestException('A vigência se sobrepõe a uma atribuição existente');
      const criadas = [];
      for (const usuarioId of dto.usuarioIds.sort((a, b) => a - b)) criadas.push(await tx.atribuicaoJornada.create({ data: { restauranteId, usuarioId, modeloId: modelo.id, modeloVersao: modelo.versao, vigenciaInicio: inicio, vigenciaFim: fim, chaveIdempotencia: dto.chaveIdempotencia, criadoPorId, dias: { create: modelo.dias.map(dia => ({ diaSemana: dia.diaSemana, trabalha: dia.trabalha, entradaPrevista: dia.entradaPrevista, saidaPrevista: dia.saidaPrevista, intervaloInicio: dia.intervaloInicio, intervaloFim: dia.intervaloFim })) } }, include: { dias: true } }));
      await tx.appLog.create({ data: { acao: 'ATRIBUIR_MODELO_JORNADA', entidade: 'AtribuicaoJornada', entidadeId: criadas[0].id, restauranteId, usuarioId: criadoPorId, detalhes: { modeloId: modelo.id, usuarios: dto.usuarioIds, vigenciaInicio: dto.vigenciaInicio } } });
      return criadas;
    });
  }
}
function data(value: string) { if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Data inválida'); const result = new Date(`${value}T00:00:00.000Z`); if (result.toISOString().slice(0, 10) !== value) throw new BadRequestException('Data inválida'); return result; }
function validarDias(dias: CriarModeloJornadaDto['dias']) { const vistos = new Set<number>(); for (const dia of dias) { if (dia.diaSemana > 6 || vistos.has(dia.diaSemana)) throw new BadRequestException('Dias inválidos'); vistos.add(dia.diaSemana); if (dia.trabalha && (!hora(dia.entradaPrevista) || !hora(dia.saidaPrevista) || dia.entradaPrevista === dia.saidaPrevista)) throw new BadRequestException('Horários inválidos'); if ((dia.intervaloInicio || dia.intervaloFim) && (!hora(dia.intervaloInicio) || !hora(dia.intervaloFim))) throw new BadRequestException('Intervalo planejado inválido'); } }
function hora(value?: string | null) { return !!value && /^([01]\d|2[0-3]):[0-5]\d$/.test(value); }

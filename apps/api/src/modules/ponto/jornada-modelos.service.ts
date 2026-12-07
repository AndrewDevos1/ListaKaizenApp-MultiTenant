import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CriarModeloJornadaDto, AtribuirModeloJornadaDto } from './dto/jornada-modelos.dto';

@Injectable()
export class JornadaModelosService {
  constructor(private readonly prisma: PrismaService) {}
  listarModelos(restauranteId: number) { return this.prisma.modeloJornada.findMany({ where: { restauranteId }, include: { dias: { orderBy: { diaSemana: 'asc' } } }, orderBy: [{ nome: 'asc' }, { versao: 'desc' }] }); }
  listarAtribuicoes(restauranteId: number) { return this.prisma.atribuicaoJornada.findMany({ where: { restauranteId }, include: { usuario: { select: { id: true, nome: true } }, dias: { orderBy: { diaSemana: 'asc' } } }, orderBy: [{ vigenciaInicio: 'desc' }, { usuario: { nome: 'asc' } }] }); }
  async criarModelo(restauranteId: number, criadoPorId: number, dto: CriarModeloJornadaDto) { validarDias(dto.dias); return this.prisma.modeloJornada.create({ data: { restauranteId, criadoPorId, nome: dto.nome.trim(), versao: 1, dias: { create: snapshot(dto.dias) } }, include: { dias: { orderBy: { diaSemana: 'asc' } } } }); }
  async evoluirModelo(restauranteId: number, criadoPorId: number, modeloId: number, dto: CriarModeloJornadaDto) {
    validarDias(dto.dias); return this.prisma.$transaction(async tx => { await tx.$executeRaw`SELECT pg_advisory_xact_lock(${restauranteId}::int, ${modeloId}::int)`; const antigo = await tx.modeloJornada.findFirst({ where: { id: modeloId, restauranteId, ativo: true } }); if (!antigo) throw new NotFoundException('Modelo de jornada não encontrado'); await tx.modeloJornada.update({ where: { id: antigo.id }, data: { ativo: false } }); return tx.modeloJornada.create({ data: { restauranteId, criadoPorId, nome: dto.nome.trim(), versao: antigo.versao + 1, dias: { create: snapshot(dto.dias) } }, include: { dias: { orderBy: { diaSemana: 'asc' } } } }); }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async atribuir(restauranteId: number, criadoPorId: number, dto: AtribuirModeloJornadaDto) {
    const inicio = data(dto.vigenciaInicio), fim = dto.vigenciaFim ? data(dto.vigenciaFim) : null;
    if (fim && fim < inicio) throw new BadRequestException('Vigência final anterior à inicial');
    const usuarioIds = [...new Set(dto.usuarioIds)].sort((a, b) => a - b); if (usuarioIds.length !== dto.usuarioIds.length) throw new BadRequestException('Colaboradores duplicados');
    const payloadHash = hash({ modeloId: dto.modeloId, usuarioIds, vigenciaInicio: dto.vigenciaInicio, vigenciaFim: dto.vigenciaFim ?? null, ...(dto.substituirVigente ? { substituirVigente: true } : {}) });
    try { return await this.prisma.$transaction(async tx => {
      for (const usuarioId of usuarioIds) await tx.$executeRaw`SELECT pg_advisory_xact_lock(${usuarioId}::int, ${restauranteId}::int)`;
      const lote = await tx.loteAtribuicaoJornada.findUnique({ where: { restauranteId_chaveIdempotencia: { restauranteId, chaveIdempotencia: dto.chaveIdempotencia } } });
      if (lote) return this.replay(tx, restauranteId, dto.chaveIdempotencia, payloadHash, lote.payloadHash);
      const dataHojeTravada = hoje();
      if (inicio < dataHojeTravada) throw new BadRequestException('Vigência inicial não pode estar no passado');
      const modelo = await tx.modeloJornada.findFirst({ where: { id: dto.modeloId, restauranteId, ativo: true }, include: { dias: { orderBy: { diaSemana: 'asc' } } } }); if (!modelo) throw new NotFoundException('Modelo de jornada não encontrado');
      const usuarios = await tx.usuario.findMany({ where: { id: { in: usuarioIds }, restauranteId, role: { in: ['ADMIN', 'COLLABORATOR'] }, ativo: true }, select: { id: true } }); if (usuarios.length !== usuarioIds.length) throw new BadRequestException('Colaboradores inválidos para este restaurante');
      const encerradas: { id: number; vigenciaFimAnterior: string | null; vigenciaFim: string }[] = [];
      const removidas: object[] = [];
      const sobreposicao = { restauranteId, usuarioId: { in: usuarioIds }, vigenciaInicio: { lte: fim ?? new Date('9999-12-31T00:00:00.000Z') }, OR: [{ vigenciaFim: null }, { vigenciaFim: { gte: inicio } }] };
      if (dto.substituirVigente) {
        const where = inicio.getTime() === dataHojeTravada.getTime() ? { restauranteId, usuarioId: { in: usuarioIds } } : sobreposicao;
        const anteriores = await tx.atribuicaoJornada.findMany({ where, include: { dias: { orderBy: { diaSemana: 'asc' } } } });
        const futuras = anteriores.filter(anterior => anterior.vigenciaInicio > dataHojeTravada);
        if (inicio > dataHojeTravada && futuras.length) throw new ConflictException('Já existe atribuição futura; escolha uma vigência sem conflito');
        if (inicio > dataHojeTravada && anteriores.some(anterior => anterior.vigenciaInicio.getTime() === inicio.getTime())) throw new ConflictException('A vigência se sobrepõe a uma atribuição já efetiva');
        if (inicio > dataHojeTravada) {
          const batida = await tx.registroPonto.findFirst({ where: { restauranteId, usuarioId: { in: usuarioIds }, dataOperacional: { gte: inicio }, removidoEm: null }, select: { id: true } });
          if (batida) throw new BadRequestException('Existem batidas na vigência afetada; substituição recusada');
        }
        const naoEfetivas = anteriores.filter(anterior => inicio.getTime() === dataHojeTravada.getTime() && anterior.vigenciaInicio >= dataHojeTravada);
        for (const anterior of naoEfetivas) {
          await tx.atribuicaoJornada.delete({ where: { id: anterior.id, restauranteId } });
          removidas.push({ categoria: anterior.vigenciaInicio.getTime() === dataHojeTravada.getTime() ? 'SAME_DAY' : 'FUTURA', motivo: 'SUBSTITUICAO_IMEDIATA', snapshot: { ...anterior, vigenciaInicio: anterior.vigenciaInicio.toISOString().slice(0, 10), vigenciaFim: anterior.vigenciaFim?.toISOString().slice(0, 10) ?? null, criadoEm: anterior.criadoEm.toISOString() } });
        }
        const novoFim = new Date(inicio.getTime() - 86400000);
        for (const anterior of anteriores.filter(anterior => anterior.vigenciaInicio < inicio && (!anterior.vigenciaFim || anterior.vigenciaFim >= inicio))) {
          await tx.atribuicaoJornada.update({ where: { id: anterior.id, restauranteId }, data: { vigenciaFim: novoFim } });
          encerradas.push({ id: anterior.id, vigenciaFimAnterior: anterior.vigenciaFim?.toISOString().slice(0, 10) ?? null, vigenciaFim: novoFim.toISOString().slice(0, 10) });
        }
      } else if (await tx.atribuicaoJornada.findFirst({ where: sobreposicao, select: { id: true } })) throw new ConflictException('A vigência se sobrepõe a uma atribuição existente');
      await tx.loteAtribuicaoJornada.create({ data: { restauranteId, chaveIdempotencia: dto.chaveIdempotencia, payloadHash } });
      const criadas = []; for (const usuarioId of usuarioIds) criadas.push(await tx.atribuicaoJornada.create({ data: { restauranteId, usuarioId, modeloId: modelo.id, modeloVersao: modelo.versao, vigenciaInicio: inicio, vigenciaFim: fim, chaveIdempotencia: dto.chaveIdempotencia, criadoPorId, dias: { create: snapshot(modelo.dias) } }, include: { dias: true } }));
      await tx.appLog.create({ data: { acao: dto.substituirVigente ? 'SUBSTITUIR_MODELO_JORNADA' : 'ATRIBUIR_MODELO_JORNADA', entidade: 'AtribuicaoJornada', entidadeId: criadas[0].id, restauranteId, usuarioId: criadoPorId, detalhes: { modeloId: modelo.id, usuarios: usuarioIds, vigenciaInicio: dto.vigenciaInicio, encerradas, removidas } } }); return criadas;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }); } catch (error) {
      if (error instanceof ConflictException || error instanceof BadRequestException || error instanceof NotFoundException) throw error;
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) { const lote = await this.prisma.loteAtribuicaoJornada.findUnique({ where: { restauranteId_chaveIdempotencia: { restauranteId, chaveIdempotencia: dto.chaveIdempotencia } } }); if (lote) return this.replay(this.prisma, restauranteId, dto.chaveIdempotencia, payloadHash, lote.payloadHash); throw new ConflictException('Conflito ao atribuir modelo; tente novamente'); } throw error;
    }
  }
  private async replay(tx: any, restauranteId: number, chave: string, recebido: string, esperado: string) { if (recebido !== esperado) throw new ConflictException('Chave de idempotência já utilizada com payload diferente'); return tx.atribuicaoJornada.findMany({ where: { restauranteId, chaveIdempotencia: chave }, include: { dias: { orderBy: { diaSemana: 'asc' } } }, orderBy: { usuarioId: 'asc' } }); }
}
function hash(payload: object) { return createHash('sha256').update(JSON.stringify(payload)).digest('hex'); }
type DiaIntervalo = { diaSemana: number; trabalha: boolean; entradaPrevista?: string | null; saidaPrevista?: string | null; intervaloInicio?: string | null; intervaloFim?: string | null; modalidadeIntervalo?: 'SEM_INTERVALO' | 'HORARIO_PLANEJADO' | 'DURACAO_FLEXIVEL' | null; intervaloMinimoMinutos?: number | null; intervaloReferenciaMinutos?: number | null; intervaloMaximoMinutos?: number | null };
function modalidade(dia: DiaIntervalo) { return dia.modalidadeIntervalo ?? (dia.intervaloInicio && dia.intervaloFim ? 'HORARIO_PLANEJADO' : 'SEM_INTERVALO'); }
function snapshot(dias: DiaIntervalo[]) { return dias.map(dia => { const modo = dia.trabalha ? modalidade(dia) : 'SEM_INTERVALO'; return { diaSemana: dia.diaSemana, trabalha: dia.trabalha, entradaPrevista: dia.trabalha ? dia.entradaPrevista ?? null : null, saidaPrevista: dia.trabalha ? dia.saidaPrevista ?? null : null, modalidadeIntervalo: modo, intervaloInicio: modo === 'HORARIO_PLANEJADO' ? dia.intervaloInicio ?? null : null, intervaloFim: modo === 'HORARIO_PLANEJADO' ? dia.intervaloFim ?? null : null, intervaloMinimoMinutos: modo === 'DURACAO_FLEXIVEL' ? dia.intervaloMinimoMinutos ?? null : null, intervaloReferenciaMinutos: modo === 'DURACAO_FLEXIVEL' ? dia.intervaloReferenciaMinutos ?? null : null, intervaloMaximoMinutos: modo === 'DURACAO_FLEXIVEL' ? dia.intervaloMaximoMinutos ?? null : null }; }); }
function data(value: string) { if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Data inválida'); const result = new Date(`${value}T00:00:00.000Z`); if (result.toISOString().slice(0, 10) !== value) throw new BadRequestException('Data inválida'); return result; }
function hoje() { const partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()); const valor = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((parte) => parte.type === tipo)?.value; return new Date(`${valor('year')}-${valor('month')}-${valor('day')}T00:00:00.000Z`); }
function validarDias(dias: CriarModeloJornadaDto['dias']) { const vistos = new Set<number>(); for (const dia of dias) { if (dia.diaSemana > 6 || vistos.has(dia.diaSemana)) throw new BadRequestException('Dias inválidos'); vistos.add(dia.diaSemana); if (dia.trabalha && (!hora(dia.entradaPrevista) || !hora(dia.saidaPrevista) || dia.entradaPrevista === dia.saidaPrevista)) throw new BadRequestException('Horários inválidos'); const modo = modalidade(dia); const duracoes = [dia.intervaloMinimoMinutos, dia.intervaloReferenciaMinutos, dia.intervaloMaximoMinutos]; if (modo === 'DURACAO_FLEXIVEL') { const [minimo, referencia, maximo] = duracoes; if (dia.intervaloInicio || dia.intervaloFim || !minimo || !referencia || !maximo || minimo > referencia || referencia > maximo || (dia.trabalha && maximo > (minutos(dia.saidaPrevista!) - minutos(dia.entradaPrevista!) + 1440) % 1440)) throw new BadRequestException('Intervalo flexível inválido'); } else if (duracoes.some((valor) => valor !== undefined && valor !== null)) throw new BadRequestException('Configuração de intervalo contraditória'); if (modo === 'HORARIO_PLANEJADO' && (!hora(dia.intervaloInicio) || !hora(dia.intervaloFim) || !intervaloNaJornada(dia))) throw new BadRequestException('Intervalo planejado inválido'); if (modo === 'SEM_INTERVALO' && (dia.intervaloInicio || dia.intervaloFim)) throw new BadRequestException('Configuração de intervalo contraditória'); } }
function hora(value?: string | null) { return !!value && /^([01]\d|2[0-3]):[0-5]\d$/.test(value); }
function intervaloNaJornada(dia: { entradaPrevista?: string | null; saidaPrevista?: string | null; intervaloInicio?: string | null; intervaloFim?: string | null }) { const entrada = minutos(dia.entradaPrevista!), saida = minutos(dia.saidaPrevista!); const jornadaFim = saida <= entrada ? saida + 1440 : saida; const inicio = normalizar(minutos(dia.intervaloInicio!), entrada), fim = normalizar(minutos(dia.intervaloFim!), entrada); return inicio >= entrada && fim > inicio && fim <= jornadaFim; }
function normalizar(value: number, entrada: number) { return value < entrada ? value + 1440 : value; }
function minutos(value: string) { const [hora, minuto] = value.split(':').map(Number); return hora * 60 + minuto; }

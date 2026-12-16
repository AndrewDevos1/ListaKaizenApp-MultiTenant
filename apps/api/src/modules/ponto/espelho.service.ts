import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, VinculoPonto } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { VinculoPontoDto } from './dto/vinculo-ponto.dto';
import { calcularIntervaloPrevistoMinutos } from './intervalo-previsto';

type UsuarioIdFiltro = number | Prisma.IntFilter;
type RegistroEspelho = Pick<Prisma.RegistroPontoGetPayload<Record<string, never>>, 'id' | 'usuarioId' | 'restauranteId' | 'tipo' | 'registradoEm' | 'dataOperacional'>;
type AtestadoEspelho = Pick<Prisma.AtestadoGetPayload<Record<string, never>>, 'usuarioId' | 'inicio' | 'fim' | 'horaInicio' | 'horaFim'>;
type AusenciaEspelho = Pick<Prisma.ClassificacaoAusenciaGetPayload<Record<string, never>>, 'usuarioId' | 'data' | 'tipo' | 'motivo'>;
type BancoHorasEspelho = Pick<Prisma.LancamentoBancoHorasGetPayload<Record<string, never>>, 'usuarioId' | 'dataReferencia' | 'tipo' | 'minutosDelta' | 'motivo'>;
type ExcecaoEspelho = { usuarioId: number; data: Date; trabalha: boolean; entradaPrevista: string | null; saidaPrevista: string | null; modalidadeIntervalo: 'SEM_INTERVALO' | 'HORARIO_PLANEJADO' | 'DURACAO_FLEXIVEL' | null; intervaloInicio: string | null; intervaloFim: string | null; intervaloMinimoMinutos: number | null; intervaloReferenciaMinutos: number | null; intervaloMaximoMinutos: number | null };

@Injectable()
export class EspelhoService {
  constructor(private readonly prisma: PrismaService) {}

  async consultarRh(restauranteId: number, usuarioId: number, competencia: string) {
    await this.exigirColaborador(restauranteId, usuarioId);
    return { usuarioId, ...await this.consultar(restauranteId, usuarioId, competencia) };
  }

  async salvarVinculo(restauranteId: number, adminId: number, usuarioId: number, dto: VinculoPontoDto) {
    if (!dataCivilValida(dto.admissao) || (dto.encerramento !== null && !dataCivilValida(dto.encerramento))) {
      throw new BadRequestException('Informe datas válidas para o vínculo.');
    }
    if (dto.encerramento && dto.encerramento < dto.admissao) {
      throw new BadRequestException('O último dia deve ser igual ou posterior à admissão.');
    }
    if (!Number.isInteger(usuarioId) || usuarioId < 1 || usuarioId > 2147483647) {
      throw new BadRequestException('Colaborador inválido');
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${usuarioId}::int, ${restauranteId}::int)`;
      await this.exigirColaborador(restauranteId, usuarioId, tx);
      const chave = { restauranteId, usuarioId };
      const where = { restauranteId_usuarioId: chave };
      const anterior = await tx.vinculoPonto.findUnique({ where });
      if ((anterior?.versao ?? 0) !== dto.versao) {
        throw new ConflictException('O vínculo mudou. Consulte o período novamente antes de salvar.');
      }
      const datas = { admissao: dataUtc(dto.admissao), encerramento: dto.encerramento ? dataUtc(dto.encerramento) : null };
      const atual = await tx.vinculoPonto.upsert({
        where, create: { ...chave, ...datas }, update: { ...datas, versao: { increment: 1 } },
      });
      await tx.appLog.create({ data: {
        restauranteId, usuarioId: adminId, acao: 'DEFINIR_VINCULO_PONTO', entidade: 'VinculoPonto', entidadeId: usuarioId,
        detalhes: { usuarioId, anterior: descreverVinculo(anterior), atual: descreverVinculo(atual) },
      } });
      return descreverVinculo(atual);
    });
  }

  async resumirRh(restauranteId: number, competencia: string) {
    const { inicio, fim } = competenciaMes(competencia);
    const usuarios = await this.prisma.usuario.findMany({
      where: { restauranteId, role: 'COLLABORATOR', ativo: true },
      select: { id: true, nome: true }, orderBy: { nome: 'asc' },
    });
    const usuarioIds = usuarios.map((usuario) => usuario.id);
    if (!usuarioIds.length) return { competencia, totalColaboradores: 0, totalPendentes: 0, colaboradores: [] };
    const [registros, escalas, atribuicoes, excecoes, atestados, ausencias, bancoHoras, vinculos] = await this.consultarDados(restauranteId, { in: usuarioIds }, inicio, fim);
    const colaboradores = usuarios.map((usuario) => {
      const espelho = this.apurarEspelho(competencia,
        registros.filter((item) => item.usuarioId === usuario.id),
        escalas.filter((item) => item.usuarioId === usuario.id),
        atribuicoes.filter((item) => item.usuarioId === usuario.id),
        excecoes.filter((item) => item.usuarioId === usuario.id),
        atestados.filter((item) => item.usuarioId === usuario.id),
        ausencias.filter((item) => item.usuarioId === usuario.id),
        bancoHoras.filter((item) => item.usuarioId === usuario.id), vinculos.find((v) => v.usuarioId === usuario.id));
      return { usuarioId: usuario.id, nome: usuario.nome, pendente: espelho.totais.diasPendentes > 0, ...espelho.totais };
    });
    return { competencia, totalColaboradores: colaboradores.length, totalPendentes: colaboradores.filter((item) => item.pendente).length, colaboradores };
  }

  async coberturaJornadasRh(restauranteId: number, data = dataCivil(new Date(Date.now()))) {
    if (!dataCivilValida(data)) throw new BadRequestException('Data inválida');
    const usuarios = await this.prisma.usuario.findMany({ where: { restauranteId, role: 'COLLABORATOR', ativo: true }, select: { id: true, nome: true }, orderBy: { nome: 'asc' } });
    const ids = usuarios.map((usuario) => usuario.id);
    if (!ids.length) return { data, contagens: { foraDoVinculo: 0, total: 0, livre: 0, vigente: 0, futura: 0, semIntervalo: 0, folga: 0, ausencia: 0, conflito: 0 }, colaboradores: [] };
    const limite = new Date('9999-12-31T00:00:00.000Z');
    const [escalas, atribuicoes, excecoes, ausencias, vinculos] = await Promise.all([
      this.prisma.escalaTrabalho.findMany({ where: { restauranteId, usuarioId: { in: ids }, vigenciaInicio: { lte: limite } }, select: { usuarioId: true, vigenciaInicio: true, vigenciaFim: true, dias: { select: { diaSemana: true, trabalha: true, entradaPrevista: true, saidaPrevista: true, toleranciaMinutos: true } } }, orderBy: { vigenciaInicio: 'desc' } }),
      this.prisma.atribuicaoJornada.findMany({ where: { restauranteId, usuarioId: { in: ids }, vigenciaInicio: { lte: limite } }, select: { usuarioId: true, modeloId: true, modeloVersao: true, vigenciaInicio: true, vigenciaFim: true, dias: { select: { diaSemana: true, trabalha: true, entradaPrevista: true, saidaPrevista: true, intervaloInicio: true, intervaloFim: true, modalidadeIntervalo: true, intervaloMinimoMinutos: true, intervaloReferenciaMinutos: true, intervaloMaximoMinutos: true } } }, orderBy: { vigenciaInicio: 'desc' } }),
      this.prisma.jornadaExcecao.findMany({ where: { restauranteId, usuarioId: { in: ids }, data: { gte: dataUtc(data), lte: dataUtc(data) }, canceladaEm: null }, select: { usuarioId: true, data: true, trabalha: true, entradaPrevista: true, saidaPrevista: true, modalidadeIntervalo: true, intervaloInicio: true, intervaloFim: true, intervaloMinimoMinutos: true, intervaloReferenciaMinutos: true, intervaloMaximoMinutos: true } }),
      this.prisma.classificacaoAusencia.findMany({ where: { restauranteId, usuarioId: { in: ids }, data: { gte: dataUtc(data), lte: dataUtc(data) } }, select: { usuarioId: true, data: true, tipo: true, motivo: true } }),
      this.prisma.vinculoPonto.findMany({ where: { restauranteId, usuarioId: { in: ids } } }),
    ]);
    const colaboradores = usuarios.map((usuario) => {
      const vinculo = vinculos.find((v) => v.usuarioId === usuario.id);
      if (foraDoPeriodo(data, vinculo)) {
        return { usuarioId: usuario.id, nome: usuario.nome, status: 'FORA_VINCULO', proximaVigencia: null };
      }
      const doUsuarioA = atribuicoes.filter((item) => item.usuarioId === usuario.id), doUsuarioE = escalas.filter((item) => item.usuarioId === usuario.id);
      const dia = apurarDiaEspelho(data, new Map(), doUsuarioE, doUsuarioA, excecoes.filter((item) => item.usuarioId === usuario.id), [], ausencias.filter((item) => item.usuarioId === usuario.id), [], data);
      const futura = [...doUsuarioA, ...doUsuarioE].filter((item) => dataIso(item.vigenciaInicio) > data && !foraDoPeriodo(dataIso(item.vigenciaInicio), vinculo)).sort((a, b) => a.vigenciaInicio.valueOf() - b.vigenciaInicio.valueOf())[0];
      const status = dia.conflitos.ativo ? 'CONFLITO'
        : dia.classificacao ? (dia.classificacao.tipo === 'FOLGA' ? 'FOLGA' : 'AUSENCIA')
        : dia.jornadaEfetiva?.trabalha === false ? 'FOLGA'
        : dia.jornadaEfetiva?.trabalha ? (dia.intervaloPrevistoMinutos === null ? 'SEM_INTERVALO' : 'VIGENTE')
        : futura ? 'FUTURA' : 'LIVRE';
      return { usuarioId: usuario.id, nome: usuario.nome, status, proximaVigencia: futura ? dataIso(futura.vigenciaInicio) : null };
    });
    return { data, contagens: { foraDoVinculo: colaboradores.filter((v) => v.status === 'FORA_VINCULO').length, total: colaboradores.length, livre: colaboradores.filter((v) => v.status === 'LIVRE').length, vigente: colaboradores.filter((v) => v.status === 'VIGENTE' || v.status === 'SEM_INTERVALO').length, futura: colaboradores.filter((v) => v.status === 'FUTURA').length, semIntervalo: colaboradores.filter((v) => v.status === 'SEM_INTERVALO').length, folga: colaboradores.filter((v) => v.status === 'FOLGA').length, ausencia: colaboradores.filter((v) => v.status === 'AUSENCIA').length, conflito: colaboradores.filter((v) => v.status === 'CONFLITO').length }, colaboradores };
  }

  async calendarioRh(restauranteId: number, competencia: string, usuarioId?: number, areaId?: number) {
    const { inicio, fim } = competenciaMes(competencia);
    const usuarios = await this.prisma.usuario.findMany({
      where: { restauranteId, role: 'COLLABORATOR', ativo: true, ...(usuarioId ? { id: usuarioId } : {}), ...(areaId ? { areas: { some: { areaId, area: { restauranteId } } } } : {}) },
      select: { id: true, nome: true, areas: { select: { area: { select: { id: true, nome: true } } } } }, orderBy: { nome: 'asc' },
    });
    if (usuarioId && !usuarios.length) throw new NotFoundException('Colaborador não encontrado');
    const ids = usuarios.map((usuario) => usuario.id);
    if (!ids.length) return { competencia, colaboradores: [] };
    const [registros, escalas, atribuicoes, excecoes, atestados, ausencias, bancoHoras, vinculos] = await this.consultarDados(restauranteId, { in: ids }, inicio, fim);
    return { competencia, colaboradores: usuarios.map((usuario) => ({
      usuarioId: usuario.id, nome: usuario.nome, areas: usuario.areas.map((vinculo) => vinculo.area),
      dias: this.apurarEspelho(competencia, registros.filter((item) => item.usuarioId === usuario.id), escalas.filter((item) => item.usuarioId === usuario.id), atribuicoes.filter((item) => item.usuarioId === usuario.id), excecoes.filter((item) => item.usuarioId === usuario.id), atestados.filter((item) => item.usuarioId === usuario.id), ausencias.filter((item) => item.usuarioId === usuario.id), bancoHoras.filter((item) => item.usuarioId === usuario.id), vinculos.find((v) => v.usuarioId === usuario.id)).dias,
    })) };
  }

  private async exigirColaborador(restauranteId: number, usuarioId: number, db: Prisma.TransactionClient = this.prisma) {
    const usuario = await db.usuario.findFirst({ where: { id: usuarioId, restauranteId, role: 'COLLABORATOR', ativo: true }, select: { id: true } });
    if (!usuario) throw new NotFoundException('Colaborador não encontrado');
  }

  async consultar(restauranteId: number, usuarioId: number, competencia: string) {
    const { inicio, fim } = competenciaMes(competencia);
    const [registros, escalas, atribuicoes, excecoes, atestados, ausencias, bancoHoras, vinculos] = await this.consultarDados(restauranteId, usuarioId, dataUtc(segunda(dataIso(inicio))), dataUtc(domingo(dataIso(fim))));
    return this.apurarEspelho(competencia, registros, escalas, atribuicoes, excecoes, atestados, ausencias, bancoHoras, vinculos[0]);
  }

  async intervaloDaPausa(restauranteId: number, usuarioId: number, pausa: Pick<RegistroEspelho, 'id' | 'tipo' | 'dataOperacional'>, duracaoMinutos?: number) {
    if (pausa.tipo !== 'PAUSA') return null;
    const espelho = await this.consultar(restauranteId, usuarioId, dataIso(pausa.dataOperacional).slice(0, 7));
    const dia = espelho.dias.find((dia) => dia.data === dataIso(pausa.dataOperacional));
    if (!dia?.intervaloPrevistoMinutos) return null;
    const minutos = duracaoMinutos === undefined ? dia.intervaloPrevistoMinutos : duracaoMinutos;
    if (!Number.isInteger(minutos) || minutos <= 0) throw new BadRequestException('Duração do lembrete inválida');
    if (dia.modalidadeIntervalo === 'DURACAO_FLEXIVEL') {
      if (dia.intervaloMinimoMinutos == null || dia.intervaloMaximoMinutos == null || minutos < dia.intervaloMinimoMinutos || minutos > dia.intervaloMaximoMinutos) throw new BadRequestException('Duração fora da faixa de intervalo atribuída');
    } else if (minutos !== dia.intervaloPrevistoMinutos) throw new BadRequestException('Esta jornada possui duração de intervalo fixa');
    return minutos;
  }

  private consultarDados(restauranteId: number, usuarioId: UsuarioIdFiltro, inicio: Date, fim: Date): Promise<[RegistroEspelho[], EscalaComDias[], AtribuicaoComDias[], ExcecaoEspelho[], AtestadoEspelho[], AusenciaEspelho[], BancoHorasEspelho[], VinculoPonto[]]> {
    return Promise.all([
      this.prisma.registroPonto.findMany({ where: { restauranteId, usuarioId, removidoEm: null, dataOperacional: { gte: inicio, lte: fim } }, select: { id: true, usuarioId: true, restauranteId: true, tipo: true, registradoEm: true, dataOperacional: true }, orderBy: [{ dataOperacional: 'asc' }, { registradoEm: 'asc' }, { id: 'asc' }] }),
      this.prisma.escalaTrabalho.findMany({ where: { restauranteId, usuarioId, vigenciaInicio: { lte: fim }, OR: [{ vigenciaFim: null }, { vigenciaFim: { gte: inicio } }] }, select: { usuarioId: true, vigenciaInicio: true, vigenciaFim: true, dias: { select: { diaSemana: true, trabalha: true, entradaPrevista: true, saidaPrevista: true, toleranciaMinutos: true } } }, orderBy: { vigenciaInicio: 'desc' } }),
      this.prisma.atribuicaoJornada.findMany({ where: { restauranteId, usuarioId, vigenciaInicio: { lte: fim }, OR: [{ vigenciaFim: null }, { vigenciaFim: { gte: inicio } }] }, select: { usuarioId: true, modeloId: true, modeloVersao: true, vigenciaInicio: true, vigenciaFim: true, dias: { select: { diaSemana: true, trabalha: true, entradaPrevista: true, saidaPrevista: true, intervaloInicio: true, intervaloFim: true, modalidadeIntervalo: true, intervaloMinimoMinutos: true, intervaloReferenciaMinutos: true, intervaloMaximoMinutos: true } } }, orderBy: { vigenciaInicio: 'desc' } }),
      this.prisma.jornadaExcecao.findMany({ where: { restauranteId, usuarioId, data: { gte: inicio, lte: fim }, canceladaEm: null }, select: { usuarioId: true, data: true, trabalha: true, entradaPrevista: true, saidaPrevista: true, modalidadeIntervalo: true, intervaloInicio: true, intervaloFim: true, intervaloMinimoMinutos: true, intervaloReferenciaMinutos: true, intervaloMaximoMinutos: true } }),
      this.prisma.atestado.findMany({ where: { restauranteId, usuarioId, situacao: 'APROVADO', inicio: { lte: fim }, fim: { gte: inicio } }, select: { usuarioId: true, inicio: true, fim: true, horaInicio: true, horaFim: true } }),
      this.prisma.classificacaoAusencia.findMany({ where: { restauranteId, usuarioId, data: { gte: inicio, lte: fim } }, select: { usuarioId: true, data: true, tipo: true, motivo: true } }),
      this.prisma.lancamentoBancoHoras.findMany({ where: { restauranteId, usuarioId, dataReferencia: { gte: inicio, lte: fim } }, select: { usuarioId: true, dataReferencia: true, tipo: true, minutosDelta: true, motivo: true } }),
      this.prisma.vinculoPonto.findMany({ where: { restauranteId, usuarioId } }),
    ]);
  }

  private apurarEspelho(competencia: string, registros: RegistroEspelho[], escalas: EscalaComDias[], atribuicoes: AtribuicaoComDias[], excecoes: ExcecaoEspelho[], atestados: AtestadoEspelho[], ausencias: AusenciaEspelho[], bancoHoras: BancoHorasEspelho[], vinculo?: VinculoPonto) {
    const { inicio, fim } = competenciaMes(competencia);
    const hoje = dataCivil(new Date(Date.now()));
    const porDia = agruparRegistros(registros);
    const apurarDia = (data: string) => apurarDiaEspelho(data, porDia, escalas, atribuicoes, excecoes, atestados, ausencias, bancoHoras, hoje, vinculo);
    const dias = diasDoMes(inicio, fim).map(apurarDia);
    const concluidos = dias.filter((dia) => !dia.foraDoVinculo && !dia.pendente && (dia.batidas.length > 0 || dia.minutosAbonados > 0 || dia.minutosBancoHoras !== 0 || dia.classificacao));
    const semanas = apurarSemanas(diasDoIntervalo(segunda(dataIso(inicio)), domingo(dataIso(fim))).map(apurarDia), hoje);
    return { competencia, vinculo: descreverVinculo(vinculo), dias, semanas, totais: {
      minutosRealizados: concluidos.reduce((t, d) => t + d.minutosRealizados, 0), minutosAbonados: concluidos.reduce((t, d) => t + d.minutosAbonados, 0), minutosBancoHoras: concluidos.reduce((t, d) => t + d.minutosBancoHoras, 0), minutosPrevistos: somarNullable(concluidos.map((d) => d.minutosPrevistos)), saldoOperacionalMinutos: somarNullable(concluidos.map((d) => d.saldoOperacionalMinutos)), diasPendentes: dias.filter((d) => !d.foraDoVinculo && d.pendente).length,
    } };
  }
}
function descreverVinculo(vinculo?: VinculoPonto | null) {
  return vinculo ? {
    admissao: dataIso(vinculo.admissao),
    encerramento: vinculo.encerramento ? dataIso(vinculo.encerramento) : null,
    versao: vinculo.versao,
  } : null;
}
function foraDoPeriodo(data: string, vinculo?: VinculoPonto) {
  return !!vinculo && (data < dataIso(vinculo.admissao) || (vinculo.encerramento !== null && data > dataIso(vinculo.encerramento)));
}
function competenciaMes(value: string) { if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw new BadRequestException('Competência inválida'); const inicio = new Date(`${value}-01T00:00:00.000Z`); return { inicio, fim: new Date(Date.UTC(inicio.getUTCFullYear(), inicio.getUTCMonth() + 1, 0)) }; }
function dataCivil(data: Date) { if (data.getUTCHours() === 0 && data.getUTCMinutes() === 0 && data.getUTCSeconds() === 0 && data.getUTCMilliseconds() === 0) return dataIso(data); const partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(data); const valor = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((parte) => parte.type === tipo)?.value; return `${valor('year')}-${valor('month')}-${valor('day')}`; }
function dataUtc(data: string) { return new Date(`${data}T00:00:00.000Z`); }
function dataCivilValida(data: string) { return /^\d{4}-\d{2}-\d{2}$/.test(data) && dataIso(dataUtc(data)) === data; }
function diasDoMes(inicio: Date, fim: Date) { return diasDoIntervalo(dataIso(inicio), dataIso(fim)); }
function dataIso(data: Date) { return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, '0')}-${String(data.getUTCDate()).padStart(2, '0')}`; }
function diasDoIntervalo(inicio: string, fim: string) { const dias: string[] = []; for (let d = dataUtc(inicio); d <= dataUtc(fim); d = new Date(d.valueOf() + 86_400_000)) dias.push(dataIso(d)); return dias; }
function weekday(data: string) { return new Date(`${data}T00:00:00.000Z`).getUTCDay(); }
type JornadaDia = { diaSemana: number; trabalha: boolean; entradaPrevista: string | null; saidaPrevista: string | null; toleranciaMinutos: number; intervaloInicio?: string | null; intervaloFim?: string | null; modalidadeIntervalo?: 'SEM_INTERVALO' | 'HORARIO_PLANEJADO' | 'DURACAO_FLEXIVEL' | null; intervaloMinimoMinutos?: number | null; intervaloReferenciaMinutos?: number | null; intervaloMaximoMinutos?: number | null };
type EscalaComDias = { usuarioId: number; vigenciaInicio: Date; vigenciaFim: Date | null; dias: JornadaDia[] };
type AtribuicaoComDias = { usuarioId: number; modeloId: number; modeloVersao: number; vigenciaInicio: Date; vigenciaFim: Date | null; dias: Array<Omit<JornadaDia, 'toleranciaMinutos'> & { intervaloInicio: string | null; intervaloFim: string | null }> };
type JornadaResolvida = { dias: JornadaDia[]; fonteJornada: { tipo: 'MODELO'; modeloId: number; versao: number } | { tipo: 'LEGADO' }; vigenciaInicio: Date; vigenciaFim: Date | null };
function vigente<T extends { vigenciaInicio: Date; vigenciaFim: Date | null }>(itens: T[], data: string) { const dia = new Date(`${data}T00:00:00.000Z`); return itens.find((item) => item.vigenciaInicio <= dia && (!item.vigenciaFim || item.vigenciaFim >= dia)); }
function jornadaDaData(escalas: EscalaComDias[], atribuicoes: AtribuicaoComDias[], data: string): JornadaResolvida | undefined {
  // A atribuição snapshot vigente vence a escala legada vigente; vigências são inclusivas.
  const atribuicao = vigente(atribuicoes, data);
  if (atribuicao) return { dias: atribuicao.dias.map((dia) => ({ ...dia, toleranciaMinutos: 0 })), fonteJornada: { tipo: 'MODELO', modeloId: atribuicao.modeloId, versao: atribuicao.modeloVersao }, vigenciaInicio: atribuicao.vigenciaInicio, vigenciaFim: atribuicao.vigenciaFim };
  const escala = vigente(escalas, data);
  return escala && { dias: escala.dias, fonteJornada: { tipo: 'LEGADO' }, vigenciaInicio: escala.vigenciaInicio, vigenciaFim: escala.vigenciaFim };
}
function minutos(inicio: string, fim: string) { const [hi, mi] = inicio.split(':').map(Number); const [hf, mf] = fim.split(':').map(Number); const diferenca = hf * 60 + mf - hi * 60 - mi; return diferenca < 0 ? diferenca + 1_440 : diferenca; }
function minutosPrevistosDaJornada(jornada: JornadaDia) { const carga = minutos(jornada.entradaPrevista!, jornada.saidaPrevista!); return carga - (calcularIntervaloPrevistoMinutos(jornada) ?? 0); }
function cobertura(atestados: Array<{ inicio: Date; fim: Date; horaInicio: string | null; horaFim: string | null }>, data: string, inicio: string, fim: string) {
  const inicioTurno = minutos('00:00', inicio), fimTurno = inicioTurno + minutos(inicio, fim);
  const intervalos = atestados
    .filter((a) => dataCivil(a.inicio) <= data && dataCivil(a.fim) >= data)
    .map((a) => {
      const horaInicial = minutos('00:00', a.horaInicio ?? inicio);
      let horaFinal = a.horaFim ? minutos('00:00', a.horaFim) : fimTurno;
      if (a.horaFim && horaFinal < horaInicial) horaFinal += 1_440;
      return { inicio: Math.max(inicioTurno, horaInicial), fim: Math.min(fimTurno, horaFinal) };
    })
    .filter((a) => a.inicio < a.fim)
    .sort((a, b) => a.inicio - b.inicio);
  let total = 0, fimAnterior = inicioTurno;
  for (const intervalo of intervalos) { const inicioEfetivo = Math.max(intervalo.inicio, fimAnterior); if (inicioEfetivo < intervalo.fim) total += intervalo.fim - inicioEfetivo; fimAnterior = Math.max(fimAnterior, intervalo.fim); }
  return total;
}
function apurar(registros: Array<{ tipo: string; registradoEm: Date }>) { let aberto: Date | undefined; let total = 0; for (const r of registros) { if (r.tipo === 'ENTRADA' || r.tipo === 'RETORNO') aberto = r.registradoEm; if ((r.tipo === 'PAUSA' || r.tipo === 'SAIDA') && aberto) { total += Math.max(0, Math.round((r.registradoEm.valueOf() - aberto.valueOf()) / 60_000)); aberto = undefined; } } return { minutos: total, pendente: !!aberto || !registros.some((r) => r.tipo === 'SAIDA') }; }
function agruparRegistros(registros: RegistroEspelho[]) {
  const porDia = new Map<string, RegistroEspelho[]>();
  for (const registro of registros) { const data = dataCivil(registro.dataOperacional); porDia.set(data, [...(porDia.get(data) ?? []), registro]); }
  return porDia;
}
function apurarDiaEspelho(data: string, porDia: Map<string, RegistroEspelho[]>, escalas: EscalaComDias[], atribuicoes: AtribuicaoComDias[], excecoes: ExcecaoEspelho[], atestados: AtestadoEspelho[], ausencias: AusenciaEspelho[], bancoHoras: BancoHorasEspelho[], hoje: string, vinculo?: VinculoPonto) {
  const foraDoVinculo = foraDoPeriodo(data, vinculo);
  const batidas = porDia.get(data) ?? [];
  const atribuicoesVigentes = foraDoVinculo ? [] : atribuicoes.filter((item) => vigente([item], data));
  const escalasVigentes = foraDoVinculo ? [] : escalas.filter((item) => vigente([item], data));
  const jornada = jornadaDaData(escalasVigentes, atribuicoesVigentes, data);
  const base = jornada?.dias.find((dia) => dia.diaSemana === weekday(data));
  const excecao = foraDoVinculo ? undefined : excecoes.find((item) => dataCivil(item.data) === data);
  const diaJornada = excecao ? { ...excecao, diaSemana: weekday(data), toleranciaMinutos: 0 } : base;
  const minutosPrevistos = !diaJornada ? null : diaJornada.trabalha ? minutosPrevistosDaJornada(diaJornada) : 0, apuracao = apurar(batidas);
  const pendente = batidas.length > 0 && apuracao.pendente;
  const minutosAbonados = minutosPrevistos ? Math.min(Math.max(0, minutosPrevistos - apuracao.minutos), cobertura(atestados, data, diaJornada!.entradaPrevista!, diaJornada!.saidaPrevista!)) : 0;
  const classificacao = ausencias.find((item) => dataCivil(item.data) === data) ?? null, lancamentos = bancoHoras.filter((item) => dataCivil(item.dataReferencia) === data);
  const motivosConflito = [
    ...(atribuicoesVigentes.length > 1 ? ['ATRIBUICOES_SOBREPOSTAS'] : []),
    ...(atribuicoesVigentes.length > 1 && new Set(atribuicoesVigentes.map((item) => `${item.modeloId}:${item.modeloVersao}`)).size < atribuicoesVigentes.length ? ['ATRIBUICOES_DUPLICADAS'] : []),
    ...(escalasVigentes.length > 1 ? ['ESCALAS_SOBREPOSTAS'] : []),
    ...(excecao?.trabalha && classificacao ? ['EXCECAO_INCOMPATIVEL_COM_AUSENCIA'] : []),
  ];
  // Metadado informativo do dia efetivo; não altera a apuração existente.
  const intervaloPrevistoMinutos = !classificacao && motivosConflito.length === 0 ? calcularIntervaloPrevistoMinutos(diaJornada) : null;
  const minutosBancoHoras = lancamentos.reduce((total, item) => total + item.minutosDelta, 0), saldoBruto = minutosPrevistos === null ? null : apuracao.minutos + minutosAbonados - minutosPrevistos + minutosBancoHoras;
  const naoEncerrado = data > hoje || (data === hoje && (batidas.length === 0 || pendente));
  const jornadaEfetiva = diaJornada ? {
    trabalha: diaJornada.trabalha,
    entradaPrevista: diaJornada.entradaPrevista,
    saidaPrevista: diaJornada.saidaPrevista,
    modalidadeIntervalo: diaJornada.modalidadeIntervalo ?? null,
    intervaloInicio: diaJornada.intervaloInicio ?? null,
    intervaloFim: diaJornada.intervaloFim ?? null,
    intervaloMinimoMinutos: diaJornada.intervaloMinimoMinutos ?? null,
    intervaloReferenciaMinutos: diaJornada.intervaloReferenciaMinutos ?? null,
    intervaloMaximoMinutos: diaJornada.intervaloMaximoMinutos ?? null,
  } : null;
  return { data, foraDoVinculo, batidas, jornadaEfetiva, minutosPrevistos, intervaloPrevistoMinutos, modalidadeIntervalo: diaJornada?.modalidadeIntervalo ?? null, intervaloMinimoMinutos: diaJornada?.intervaloMinimoMinutos ?? null, intervaloReferenciaMinutos: diaJornada?.intervaloReferenciaMinutos ?? null, intervaloMaximoMinutos: diaJornada?.intervaloMaximoMinutos ?? null, minutosAbonados, minutosRealizados: apuracao.minutos, minutosBancoHoras, classificacao, lancamentos, pendente, excecao: !!excecao, overnight: !!diaJornada?.trabalha && diaJornada.saidaPrevista! < diaJornada.entradaPrevista!, vigencia: jornada ? { inicio: dataIso(jornada.vigenciaInicio), fim: jornada.vigenciaFim ? dataIso(jornada.vigenciaFim) : null } : null, fonteJornada: jornada?.fonteJornada ?? null, conflitos: { ativo: motivosConflito.length > 0, motivos: motivosConflito }, saldoOperacionalMinutos: pendente || naoEncerrado || saldoBruto === null ? null : Math.abs(saldoBruto) <= (diaJornada?.toleranciaMinutos ?? 0) ? 0 : saldoBruto };
}
function apurarSemanas(dias: Array<ReturnType<typeof apurarDiaEspelho>>, hoje: string) {
  const semanas = new Map<string, typeof dias>();
  for (const dia of dias) { const inicio = segunda(dia.data); semanas.set(inicio, [...(semanas.get(inicio) ?? []), dia]); }
  return [...semanas.entries()].map(([inicio, diasSemana]) => {
    const fim = adicionarDias(inicio, 6);
    // A semana é civil. Só a interseção com o vínculo participa da apuração.
    const noVinculo = diasSemana.filter((dia) => !dia.foraDoVinculo);
    const foraDoVinculo = noVinculo.length === 0;
    const encerrados = noVinculo.filter((dia) => dia.data <= hoje);
    const naoApuravel = foraDoVinculo || encerrados.some((dia) => dia.minutosPrevistos === null && (dia.batidas.length > 0 || dia.minutosAbonados > 0 || dia.minutosBancoHoras !== 0 || dia.classificacao));
    const minutosPrevistos = naoApuravel ? null : encerrados.reduce((total, dia) => total + (dia.minutosPrevistos ?? 0), 0);
    const minutosRealizados = encerrados.reduce((total, dia) => total + dia.minutosRealizados, 0);
    const minutosAbonados = encerrados.reduce((total, dia) => total + dia.minutosAbonados, 0);
    const minutosBancoHoras = noVinculo.reduce((total, dia) => total + dia.minutosBancoHoras, 0), pendente = !foraDoVinculo && (fim >= hoje || noVinculo.some((dia) => dia.pendente));
    return { inicio, fim, foraDoVinculo, minutosPrevistos, minutosRealizados, minutosAbonados, minutosBancoHoras, pendente, saldoOperacionalMinutos: pendente || minutosPrevistos === null ? null : minutosRealizados + minutosAbonados - minutosPrevistos + minutosBancoHoras };
  });
}
function somarNullable(valores: Array<number | null>) { return !valores.length || valores.some((valor) => valor === null) ? null : valores.reduce<number>((total, valor) => total + valor!, 0); }
function segunda(data: string) { return adicionarDias(data, -((weekday(data) + 6) % 7)); }
function domingo(data: string) { return adicionarDias(data, 6 - ((weekday(data) + 6) % 7)); }
function adicionarDias(data: string, dias: number) { const d = new Date(`${data}T00:00:00.000Z`); d.setUTCDate(d.getUTCDate() + dias); return dataCivil(d); }

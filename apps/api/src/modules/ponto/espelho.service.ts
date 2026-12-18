import type { DashboardPonto } from 'shared';
import { classificarTurno, escolherTurno } from './dashboard-turno';
import { duracaoTurno } from './duracao-turno';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, VinculoPonto } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthorizationService } from '../../common/guards/authorization.service';
import { VinculoPontoDto } from './dto/vinculo-ponto.dto';
import { calcularIntervaloPrevistoMinutos } from './intervalo-previsto';

type FolgaEspelho = Pick<Prisma.PedidoFolgaGetPayload<Record<string, never>>, 'usuarioId' | 'data' | 'situacao' | 'estornoId'>;
type UsuarioIdFiltro = number | Prisma.IntFilter;
type RegistroEspelho = Pick<Prisma.RegistroPontoGetPayload<Record<string, never>>, 'id' | 'usuarioId' | 'restauranteId' | 'tipo' | 'registradoEm' | 'dataOperacional'>;
type AtestadoEspelho = Pick<Prisma.AtestadoGetPayload<Record<string, never>>, 'usuarioId' | 'inicio' | 'fim' | 'horaInicio' | 'horaFim'>;
type AusenciaEspelho = Pick<Prisma.ClassificacaoAusenciaGetPayload<Record<string, never>>, 'usuarioId' | 'data' | 'tipo' | 'motivo' | 'pedidoFolgaId'>;
type BancoHorasEspelho = Pick<Prisma.LancamentoBancoHorasGetPayload<Record<string, never>>, 'usuarioId' | 'dataReferencia' | 'tipo' | 'minutosDelta' | 'motivo'>;
type ExcecaoEspelho = { usuarioId: number; data: Date; trabalha: boolean; entradaPrevista: string | null; saidaPrevista: string | null; modalidadeIntervalo: 'SEM_INTERVALO' | 'HORARIO_PLANEJADO' | 'DURACAO_FLEXIVEL' | null; intervaloInicio: string | null; intervaloFim: string | null; intervaloMinimoMinutos: number | null; intervaloReferenciaMinutos: number | null; intervaloMaximoMinutos: number | null };

@Injectable()
export class EspelhoService {
  constructor(private readonly prisma: PrismaService) {}

  async consultarColaborador(restauranteId: number, usuarioId: number, competencia: string, comAcumulado: boolean) {
    return this.prisma.$transaction(db =>
      this.consultar(restauranteId, usuarioId, competencia, { comAcumulado, db }),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async consultarRh(restauranteId: number, usuarioId: number, competencia: string) {
    await this.exigirColaborador(restauranteId, usuarioId);
    return { usuarioId, ...await this.consultar(restauranteId, usuarioId, competencia, { comAcumulado: true }) };
  }

  async consultarEquipe(ator: { id: number; role: string; restauranteId: number | null; impersonating?: boolean }, restauranteId: number, usuarioId: number, competencia: string, authorization: AuthorizationService) {
    if (!Number.isInteger(usuarioId) || usuarioId <= 0 || !Number.isInteger(restauranteId) || ator.restauranteId !== restauranteId || ator.id === usuarioId) throw new ForbiddenException();
    return this.prisma.$transaction(async db => {
      // Mesma ordem dos revogadores: ator antes do alvo. SHARE bloqueia UPDATE sem modificar linhas.
      const actor = await db.$queryRaw<{ id: number; cargo_id: number | null }[]>`SELECT id, cargo_id FROM usuarios WHERE id = ${ator.id} AND restaurante_id = ${restauranteId} FOR SHARE`;
      if (!actor.length) throw new ForbiddenException();
      const target = await db.$queryRaw<{ id: number }[]>`SELECT id FROM usuarios WHERE id = ${usuarioId} AND restaurante_id = ${restauranteId} AND role = 'COLLABORATOR' FOR SHARE`;
      if (!target.length) throw new ForbiddenException();
      if (actor[0].cargo_id) {
        await db.$queryRaw`SELECT id FROM cargos WHERE id = ${actor[0].cargo_id} AND restaurante_id = ${restauranteId} FOR SHARE`;
        await db.$queryRaw`SELECT id FROM cargo_concessoes WHERE cargo_id = ${actor[0].cargo_id} AND acao = 'PONTO_ESPELHO_EQUIPE_LER' FOR SHARE`;
      }
      // A remoção do vínculo de setor trava a linha; área e concessão ficam estáveis até concluir a leitura.
      await db.$queryRaw`SELECT id FROM area_colaborador WHERE usuario_id = ${usuarioId} FOR SHARE`;
      const alvo = await db.usuario.findFirst({ where: { id: usuarioId, restauranteId, role: 'COLLABORATOR' }, select: { id: true, restauranteId: true, ativo: true, aprovado: true, areas: { select: { areaId: true } } } });
      if (!alvo || !await authorization.allowed(ator, restauranteId, 'PONTO_ESPELHO_EQUIPE_LER', alvo, db)) throw new ForbiddenException();
      await this.exigirColaborador(restauranteId, usuarioId, db);
      return { usuarioId, ...await this.consultar(restauranteId, usuarioId, competencia, { comAcumulado: true, db }) };
    }, { timeout: 30000 });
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
    const [registros, escalas, atribuicoes, excecoes, atestados, ausencias, bancoHoras, vinculos, pedidos] = await this.consultarDados(restauranteId, { in: usuarioIds }, inicio, fim);
    const colaboradores = usuarios.map((usuario) => {
      const espelho = this.apurarEspelho(competencia,
        registros.filter((item) => item.usuarioId === usuario.id),
        escalas.filter((item) => item.usuarioId === usuario.id),
        atribuicoes.filter((item) => item.usuarioId === usuario.id),
        excecoes.filter((item) => item.usuarioId === usuario.id),
        atestados.filter((item) => item.usuarioId === usuario.id),
        ausencias.filter((item) => item.usuarioId === usuario.id),
        bancoHoras.filter((item) => item.usuarioId === usuario.id), vinculos.find((v) => v.usuarioId === usuario.id), pedidos.filter(p => p.usuarioId === usuario.id));
      return { usuarioId: usuario.id, nome: usuario.nome, pendente: espelho.totais.diasPendentes > 0, ...espelho.totais };
    });
    return { competencia, totalColaboradores: colaboradores.length, totalPendentes: colaboradores.filter((item) => item.pendente).length, colaboradores };
  }

  async coberturaJornadasRh(restauranteId: number, data = instanteLocal(new Date(Date.now())).data) {
    if (!dataCivilValida(data)) throw new BadRequestException('Data inválida');
    const usuarios = await this.prisma.usuario.findMany({ where: { restauranteId, role: 'COLLABORATOR', ativo: true }, select: { id: true, nome: true }, orderBy: { nome: 'asc' } });
    const ids = usuarios.map((usuario) => usuario.id);
    if (!ids.length) return { data, contagens: { foraDoVinculo: 0, total: 0, livre: 0, vigente: 0, futura: 0, semIntervalo: 0, folga: 0, ausencia: 0, conflito: 0 }, colaboradores: [] };
    const limite = new Date('9999-12-31T00:00:00.000Z');
    const [escalas, atribuicoes, excecoes, ausencias, vinculos] = await Promise.all([
      this.prisma.escalaTrabalho.findMany({ where: { restauranteId, usuarioId: { in: ids }, vigenciaInicio: { lte: limite } }, select: { usuarioId: true, vigenciaInicio: true, vigenciaFim: true, dias: { select: { diaSemana: true, trabalha: true, entradaPrevista: true, saidaPrevista: true, toleranciaMinutos: true } } }, orderBy: { vigenciaInicio: 'desc' } }),
      this.prisma.atribuicaoJornada.findMany({ where: { restauranteId, usuarioId: { in: ids }, vigenciaInicio: { lte: limite } }, select: { usuarioId: true, modeloId: true, modeloVersao: true, vigenciaInicio: true, vigenciaFim: true, dias: { select: { diaSemana: true, trabalha: true, entradaPrevista: true, saidaPrevista: true, intervaloInicio: true, intervaloFim: true, modalidadeIntervalo: true, intervaloMinimoMinutos: true, intervaloReferenciaMinutos: true, intervaloMaximoMinutos: true } } }, orderBy: { vigenciaInicio: 'desc' } }),
      this.prisma.jornadaExcecao.findMany({ where: { restauranteId, usuarioId: { in: ids }, data: { gte: dataUtc(data), lte: dataUtc(data) }, canceladaEm: null }, select: { usuarioId: true, data: true, trabalha: true, entradaPrevista: true, saidaPrevista: true, modalidadeIntervalo: true, intervaloInicio: true, intervaloFim: true, intervaloMinimoMinutos: true, intervaloReferenciaMinutos: true, intervaloMaximoMinutos: true } }),
      this.prisma.classificacaoAusencia.findMany({ where: { restauranteId, usuarioId: { in: ids }, data: { gte: dataUtc(data), lte: dataUtc(data) } }, select: { usuarioId: true, data: true, tipo: true, motivo: true, pedidoFolgaId: true } }),
      this.prisma.vinculoPonto.findMany({ where: { restauranteId, usuarioId: { in: ids } } }),
    ]);
    const colaboradores = usuarios.map((usuario) => {
      const vinculo = vinculos.find((v) => v.usuarioId === usuario.id);
      if (foraDoPeriodo(data, vinculo)) {
        return { usuarioId: usuario.id, nome: usuario.nome, status: 'FORA_VINCULO', proximaVigencia: null };
      }
      const doUsuarioA = atribuicoes.filter((item) => item.usuarioId === usuario.id), doUsuarioE = escalas.filter((item) => item.usuarioId === usuario.id);
      const dia = apurarDiaEspelho(data, new Map(), doUsuarioE, doUsuarioA, excecoes.filter((item) => item.usuarioId === usuario.id), [], ausencias.filter((item) => item.usuarioId === usuario.id), [], { data, hora: '00:00' });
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

  async dashboardRh(restauranteId: number): Promise<DashboardPonto> {
    return this.prisma.$transaction(async db => {
      const agora = Date.now();
      const local = instanteLocal(new Date(agora));
      const hoje = local.data;
      const ontem = adicionarDias(hoje, -1);
      const meiaNoite = agora - agora % 60_000 - minutos('00:00', local.hora) * 60_000;
      const areas = await db.area.findMany({ where: { restauranteId }, select: { id: true, nome: true }, orderBy: { nome: 'asc' } });
      const quadro: DashboardPonto = { restauranteId, agora, fuso: 'America/Sao_Paulo', areas, pessoas: [] };
      const usuarios = await db.usuario.findMany({
        where: { restauranteId, role: { in: ['COLLABORATOR', 'ADMIN'] }, ativo: true, aprovado: true },
        select: { id: true, nome: true, areas: { where: { area: { restauranteId } }, select: { area: { select: { id: true, nome: true } } } } },
        orderBy: [{ nome: 'asc' }, { id: 'asc' }],
      });
      if (!usuarios.length) return quadro;

      const [batidas, escalas, atribuicoes, excecoes, atestados, ausencias, , vinculos, folgas] =
        await this.consultarDados(restauranteId, { in: usuarios.map(u => u.id) },
          dataUtc(ontem), dataUtc(hoje), undefined, db, false);
      const registrosDe = porUsuario(batidas), escalasDe = porUsuario(escalas), modelosDe = porUsuario(atribuicoes);
      const excecoesDe = porUsuario(excecoes), atestadosDe = porUsuario(atestados), ausenciasDe = porUsuario(ausencias);
      const vinculosDe = porUsuario(vinculos), folgasDe = porUsuario(folgas);
      // O registrador mantém a jornada aberta até a saída. Para quem não tem batidas nos
      // dois dias, obtenha o último registro válido via índice em uma única consulta.
      const semBatidas = usuarios.filter(u => !registrosDe(u.id).length).map(u => u.id);
      const abertas = semBatidas.length ? await db.$queryRaw<{ id: number }[]>`
        SELECT u.id FROM unnest(ARRAY[${Prisma.join(semBatidas)}]::int[]) AS u(id)
        CROSS JOIN LATERAL (
          SELECT tipo FROM registros_ponto
          WHERE usuario_id = u.id AND restaurante_id = ${restauranteId} AND removido_em IS NULL
          ORDER BY registrado_em DESC, id DESC LIMIT 1
        ) ultima WHERE ultima.tipo <> 'SAIDA'
      ` : [];
      const antigas = new Set(abertas.map(u => u.id));
      for (const { id, nome, areas: vinculosArea } of usuarios) {
        const registros = agruparRegistros(registrosDe(id));
        const turno = (data: string, zero: number) => {
          const pedido = folgasDe(id).find(p => dataIso(p.data) === data && p.situacao === 'APROVADA');
          const { dia, tolerancia, inconsistente, inicioDispensado } = resolverDia(data, registros, escalasDe(id), modelosDe(id),
            excecoesDe(id), atestadosDe(id), ausenciasDe(id), [], local, vinculosDe(id)[0], pedido);
          const j = dia.jornadaEfetiva;
          const dispensa = !!pedido || !!dia.classificacao || inicioDispensado === null;
          const escalado = !dispensa && j?.trabalha && j.entradaPrevista && j.saidaPrevista;
          const base = escalado ? zero + minutos('00:00', j.entradaPrevista!) * 60_000 : null;
          const inicio = base === null ? null : base + (inicioDispensado ?? 0) * 60_000;
          const horaTurno = (hora: string) => base! + minutos(j!.entradaPrevista!, hora) * 60_000;
          const fim = escalado ? horaTurno(j.saidaPrevista!) : null;
          const referencia = dia.intervaloPrevistoMinutos;
          const flexivel = j?.modalidadeIntervalo === 'DURACAO_FLEXIVEL';
          const fimPausa = escalado && !flexivel && j.intervaloFim ? horaTurno(j.intervaloFim) : null;
          const pausaDispensada = fimPausa !== null && inicio !== null && fimPausa <= inicio;
          return classificarTurno({
            usuarioId: id, nome, data, inicio, fim, toleranciaMinutos: tolerancia,
            batidas: dia.batidas.map(b => ({ tipo: b.tipo, instante: b.registradoEm.getTime() })),
            inconsistente: (data === hoje && antigas.has(id)) || inconsistente || dia.conflitos.ativo || (!!dia.batidas.length && !!pedido),
            intervalo: escalado && referencia && !pausaDispensada ? {
              inicio: !flexivel && j.intervaloInicio ? horaTurno(j.intervaloInicio) : null,
              fim: fimPausa,
              referencia, maximo: j.intervaloMaximoMinutos,
            } : null,
          }, agora);
        };
        const pessoa = escolherTurno(turno(ontem, meiaNoite - 86_400_000), turno(hoje, meiaNoite), agora, meiaNoite);
        if (pessoa) {
          const dia = resolverDia(pessoa.data, registros, escalasDe(id), modelosDe(id),
            excecoesDe(id), atestadosDe(id), ausenciasDe(id), [], local, vinculosDe(id)[0],
            folgasDe(id).find(p => dataIso(p.data) === pessoa.data && p.situacao === 'APROVADA')).dia;
          const batidas = dia.batidas.map(b => ({ tipo: b.tipo, instante: b.registradoEm.getTime() }));
          const duracao = duracaoTurno(batidas, agora);
          quadro.pessoas.push({ ...pessoa, areas: vinculosArea.map(v => v.area), batidas,
            trabalhadoMs: pessoa.situacao !== 'PENDENTE' ? duracao.trabalhadoMs : null,
            pausaRealMs: duracao.pausaRealMs,
            pausaPrevistaMinutos: dia.intervaloPrevistoMinutos ?? null });
        }
      }
      return quadro;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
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
    const [registros, escalas, atribuicoes, excecoes, atestados, ausencias, bancoHoras, vinculos, pedidos] = await this.consultarDados(restauranteId, { in: ids }, inicio, fim);
    return { competencia, colaboradores: usuarios.map((usuario) => ({
      usuarioId: usuario.id, nome: usuario.nome, areas: usuario.areas.map((vinculo) => vinculo.area),
      dias: this.apurarEspelho(competencia, registros.filter((item) => item.usuarioId === usuario.id), escalas.filter((item) => item.usuarioId === usuario.id), atribuicoes.filter((item) => item.usuarioId === usuario.id), excecoes.filter((item) => item.usuarioId === usuario.id), atestados.filter((item) => item.usuarioId === usuario.id), ausencias.filter((item) => item.usuarioId === usuario.id), bancoHoras.filter((item) => item.usuarioId === usuario.id), vinculos.find((v) => v.usuarioId === usuario.id), pedidos.filter(p => p.usuarioId === usuario.id)).dias,
    })) };
  }

  private async exigirColaborador(restauranteId: number, usuarioId: number, db: Prisma.TransactionClient = this.prisma) {
    const usuario = await db.usuario.findFirst({ where: { id: usuarioId, restauranteId, role: 'COLLABORATOR', ativo: true }, select: { id: true } });
    if (!usuario) throw new NotFoundException('Colaborador não encontrado');
  }

  async consultar(restauranteId: number, usuarioId: number, competencia: string, {
    comAcumulado = false, db = this.prisma,
  }: { comAcumulado?: boolean; db?: Prisma.TransactionClient } = {}) {
    const { inicio, fim } = competenciaMes(competencia);
    // Só consultas individuais de saldo precisam estender a leitura até a admissão.
    // O intervalo do lembrete e o resumo de equipe mantêm o recorte mensal.
    const vinculos = comAcumulado
      ? await db.vinculoPonto.findMany({ where: { restauranteId, usuarioId } })
      : undefined;
    const admissao = vinculos?.[0]?.admissao;
    const primeiraSemana = dataUtc(segunda(dataIso(inicio)));
    const desde = admissao && admissao < primeiraSemana ? admissao : primeiraSemana;
    const [registros, escalas, atribuicoes, excecoes, atestados, ausencias, bancoHoras, periodos, pedidos] =
      await this.consultarDados(restauranteId, usuarioId, desde, dataUtc(domingo(dataIso(fim))), vinculos, db);
    return this.apurarEspelho(competencia, registros, escalas, atribuicoes, excecoes, atestados, ausencias, bancoHoras, periodos[0], pedidos, comAcumulado);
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

  private consultarDados(restauranteId: number, usuarioId: UsuarioIdFiltro, inicio: Date, fim: Date, vinculos?: VinculoPonto[], db: Prisma.TransactionClient = this.prisma, incluirBanco = true): Promise<[RegistroEspelho[], EscalaComDias[], AtribuicaoComDias[], ExcecaoEspelho[], AtestadoEspelho[], AusenciaEspelho[], BancoHorasEspelho[], VinculoPonto[], FolgaEspelho[]]> {
    return Promise.all([
      db.registroPonto.findMany({ where: { restauranteId, usuarioId, removidoEm: null, dataOperacional: { gte: inicio, lte: fim } }, select: { id: true, usuarioId: true, restauranteId: true, tipo: true, registradoEm: true, dataOperacional: true }, orderBy: [{ dataOperacional: 'asc' }, { registradoEm: 'asc' }, { id: 'asc' }] }),
      db.escalaTrabalho.findMany({ where: { restauranteId, usuarioId, vigenciaInicio: { lte: fim }, OR: [{ vigenciaFim: null }, { vigenciaFim: { gte: inicio } }] }, select: { usuarioId: true, vigenciaInicio: true, vigenciaFim: true, dias: { select: { diaSemana: true, trabalha: true, entradaPrevista: true, saidaPrevista: true, toleranciaMinutos: true } } }, orderBy: { vigenciaInicio: 'desc' } }),
      db.atribuicaoJornada.findMany({ where: { restauranteId, usuarioId, vigenciaInicio: { lte: fim }, OR: [{ vigenciaFim: null }, { vigenciaFim: { gte: inicio } }] }, select: { usuarioId: true, modeloId: true, modeloVersao: true, vigenciaInicio: true, vigenciaFim: true, dias: { select: { diaSemana: true, trabalha: true, entradaPrevista: true, saidaPrevista: true, intervaloInicio: true, intervaloFim: true, modalidadeIntervalo: true, intervaloMinimoMinutos: true, intervaloReferenciaMinutos: true, intervaloMaximoMinutos: true } } }, orderBy: { vigenciaInicio: 'desc' } }),
      db.jornadaExcecao.findMany({ where: { restauranteId, usuarioId, data: { gte: inicio, lte: fim }, canceladaEm: null }, select: { usuarioId: true, data: true, trabalha: true, entradaPrevista: true, saidaPrevista: true, modalidadeIntervalo: true, intervaloInicio: true, intervaloFim: true, intervaloMinimoMinutos: true, intervaloReferenciaMinutos: true, intervaloMaximoMinutos: true } }),
      db.atestado.findMany({ where: { restauranteId, usuarioId, situacao: 'APROVADO', inicio: { lte: dataUtc(adicionarDias(dataIso(fim), 1)) }, fim: { gte: inicio } }, select: { usuarioId: true, inicio: true, fim: true, horaInicio: true, horaFim: true } }),
      db.classificacaoAusencia.findMany({ where: { restauranteId, usuarioId, data: { gte: inicio, lte: fim } }, select: { usuarioId: true, data: true, tipo: true, motivo: true, pedidoFolgaId: true } }),
      !incluirBanco ? [] : db.lancamentoBancoHoras.findMany({ where: { restauranteId, usuarioId, dataReferencia: { gte: inicio, lte: fim } }, select: { usuarioId: true, dataReferencia: true, tipo: true, minutosDelta: true, motivo: true } }),
      vinculos ?? db.vinculoPonto.findMany({ where: { restauranteId, usuarioId } }),
      db.pedidoFolga.findMany({
        where: { restauranteId, usuarioId, data: { gte: inicio, lte: fim }, OR: [
          { situacao: { in: ['PENDENTE', 'APROVADA', 'REVISAO'] } },
          { situacao: 'CANCELADA', estornoId: { not: null } },
        ] },
        select: { usuarioId: true, data: true, situacao: true, estornoId: true },
      }),
    ]);
  }

  private apurarEspelho(competencia: string, registros: RegistroEspelho[], escalas: EscalaComDias[], atribuicoes: AtribuicaoComDias[], excecoes: ExcecaoEspelho[], atestados: AtestadoEspelho[], ausencias: AusenciaEspelho[], bancoHoras: BancoHorasEspelho[], vinculo: VinculoPonto | undefined, pedidos: FolgaEspelho[], comAcumulado = false) {
    const { inicio, fim } = competenciaMes(competencia);
    const agora = instanteLocal(new Date(Date.now()));
    const porDia = agruparRegistros(registros);
    const folgas = new Map(pedidos.map(p => [dataIso(p.data), p]));
    const apurarDia = (data: string) =>
      apurarDiaEspelho(data, porDia, escalas, atribuicoes, excecoes, atestados, ausencias, bancoHoras, agora, vinculo, folgas.get(data));
    const periodo = diasDoIntervalo(segunda(dataIso(inicio)), domingo(dataIso(fim))).map(apurarDia);
    const dias = periodo.filter(dia => dia.data.startsWith(competencia + '-'));
    return {
      competencia, vinculo: descreverVinculo(vinculo), dias,
      semanas: apurarSemanas(periodo, agora.data), totais: totalizar(dias),
      ...(comAcumulado && {
        acumulado: calcularAcumulado(vinculo, dataIso(fim), agora.data, periodo, apurarDia),
      }),
    };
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
export function dataUtc(data: string) { return new Date(`${data}T00:00:00.000Z`); }
export function dataCivilValida(data: string) { return /^\d{4}-\d{2}-\d{2}$/.test(data) && dataIso(dataUtc(data)) === data; }
export function dataIso(data: Date) { return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, '0')}-${String(data.getUTCDate()).padStart(2, '0')}`; }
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
type PeriodoTrabalhado = { inicio: Date; minutos: number };

function apurar(registros: Array<{ tipo: string; registradoEm: Date }>) {
  const periodos: PeriodoTrabalhado[] = [];
  let aberto: Date | undefined;
  let anterior: string | undefined;
  let inconsistente = false;
  for (const { tipo, registradoEm } of registros) {
    const valido = !anterior ? tipo === 'ENTRADA'
      : anterior === 'PAUSA' ? tipo === 'RETORNO'
      : anterior !== 'SAIDA' && (tipo === 'PAUSA' || tipo === 'SAIDA');
    if (!valido) {
      inconsistente = true;
      break;
    }
    if (aberto) {
      const duracao = Math.round((registradoEm.valueOf() - aberto.valueOf()) / 60_000);
      if (duracao < 0) { inconsistente = true; break; }
      periodos.push({ inicio: aberto, minutos: duracao });
      aberto = undefined;
    } else {
      aberto = registradoEm;
    }
    anterior = tipo;
  }
  return {
    minutos: periodos.reduce((total, p) => total + p.minutos, 0),
    periodos,
    inconsistente,
    pendente: inconsistente || (!!registros.length && anterior !== 'SAIDA'),
  };
}

const relogioCivil = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
});

export function instanteLocal(instante: Date) {
  const partes = relogioCivil.formatToParts(instante);
  const valor = (tipo: Intl.DateTimeFormatPartTypes) => partes.find(p => p.type === tipo)!.value;
  return { data: valor('year') + '-' + valor('month') + '-' + valor('day'), hora: valor('hour') + ':' + valor('minute') };
}

// Une as faixas aprovadas em minutos do turno e retira o que já foi trabalhado
// ou estava reservado ao intervalo. Uma pausa flexível não tem faixa fixa.
function calcularAbono(
  atestados: AtestadoEspelho[], data: string, jornada: JornadaDia,
  apuracao: ReturnType<typeof apurar>, previstos: number,
) {
  const faltante = previstos - apuracao.minutos;
  if (!atestados.length) return { minutosAbonados: 0, inicioDispensado: 0 };
  const entrada = jornada.entradaPrevista!;
  const inicio = minutos('00:00', entrada);
  const duracao = minutos(entrada, jornada.saidaPrevista!);
  const diaSeguinte = inicio + duracao > 1440 ? adicionarDias(data, 1) : null;
  const cobertos = new Uint8Array(duracao);
  const marcar = (de: number, ate: number, valor: number) => {
    if (de < duracao && ate > 0) cobertos.fill(valor, Math.max(0, de), Math.min(duracao, ate));
  };
  for (const atestado of atestados) {
    const de = dataCivil(atestado.inicio), ate = dataCivil(atestado.fim);
    if (!atestado.horaInicio || !atestado.horaFim) {
      if (de <= data && data <= ate) return { minutosAbonados: Math.max(0, faltante), inicioDispensado: null };
      continue;
    }
    const min = minutos('00:00', atestado.horaInicio) - inicio;
    const fim = min + minutos(atestado.horaInicio, atestado.horaFim);
    if (de <= data && data <= ate) marcar(min, fim, 1);
    if (diaSeguinte && de <= diaSeguinte && diaSeguinte <= ate) marcar(min + 1440, fim + 1440, 1);
  }
  // Primeiro minuto exigível, antes de descontar o trabalho para o espelho.
  let primeiroLivre = cobertos.indexOf(0);
  if (jornada.intervaloInicio && jornada.intervaloFim && jornada.modalidadeIntervalo !== 'DURACAO_FLEXIVEL') {
    const de = minutos(entrada, jornada.intervaloInicio);
    const ate = de + minutos(jornada.intervaloInicio, jornada.intervaloFim);
    if (primeiroLivre >= de && primeiroLivre < ate) primeiroLivre = cobertos.indexOf(0, ate);
    // O intervalo não gera crédito de abono.
    marcar(de, ate, 0);
  }
  const cobertura = cobertos.reduce((total, minuto) => total + minuto, 0);
  const inicioDispensado = cobertura >= previstos || primeiroLivre < 0 ? null : primeiroLivre;
  for (const periodo of apuracao.periodos) {
    const local = instanteLocal(periodo.inicio);
    const deslocamento = (dataUtc(local.data).valueOf() - dataUtc(data).valueOf()) / 60_000;
    const de = deslocamento + minutos('00:00', local.hora) - inicio;
    marcar(de, de + periodo.minutos, 0);
  }
  const minutosAbonados = Math.min(Math.max(0, faltante), cobertos.reduce((total, minuto) => total + minuto, 0));
  return { minutosAbonados, inicioDispensado };
}

function agruparRegistros(registros: RegistroEspelho[]) {
  const porDia = new Map<string, RegistroEspelho[]>();
  for (const registro of registros) { const data = dataCivil(registro.dataOperacional); porDia.set(data, [...(porDia.get(data) ?? []), registro]); }
  return porDia;
}
function porUsuario<T extends { usuarioId: number }>(itens: T[]) {
  const grupos = new Map<number, T[]>();
  for (const item of itens) {
    const grupo = grupos.get(item.usuarioId);
    if (grupo) grupo.push(item);
    else grupos.set(item.usuarioId, [item]);
  }
  return (id: number) => grupos.get(id) ?? [];
}

function apurarDiaEspelho(...dados: Parameters<typeof resolverDia>) {
  return resolverDia(...dados).dia;
}

function resolverDia(data: string, porDia: Map<string, RegistroEspelho[]>, escalas: EscalaComDias[], atribuicoes: AtribuicaoComDias[], excecoes: ExcecaoEspelho[], atestados: AtestadoEspelho[], ausencias: AusenciaEspelho[], bancoHoras: BancoHorasEspelho[], agora: ReturnType<typeof instanteLocal>, vinculo?: VinculoPonto, pedido?: FolgaEspelho) {
  const folga = pedido?.estornoId ? undefined : pedido?.situacao;
  const foraDoVinculo = foraDoPeriodo(data, vinculo);
  const batidas = porDia.get(data) ?? [];
  const atribuicoesVigentes = foraDoVinculo ? [] : atribuicoes.filter((item) => vigente([item], data));
  const escalasVigentes = foraDoVinculo ? [] : escalas.filter((item) => vigente([item], data));
  const jornada = jornadaDaData(escalasVigentes, atribuicoesVigentes, data);
  const base = jornada?.dias.find((dia) => dia.diaSemana === weekday(data));
  const excecao = foraDoVinculo ? undefined : excecoes.find((item) => dataCivil(item.data) === data);
  const diaJornada = excecao ? { ...excecao, diaSemana: weekday(data), toleranciaMinutos: 0 } : base;
  const classificacao = ausencias.find(item => dataCivil(item.data) === data) ?? null;
  const lancamentos = bancoHoras.filter(item => dataCivil(item.dataReferencia) === data);
  // Se a escala for removida, só a troca vinculada (ou estornada) comprova o turno.
  // Uma folga antiga sem referência continua fora do saldo disponível.
  const folgaComTurno = classificacao?.tipo === 'FOLGA' && (classificacao.pedidoFolgaId || pedido?.estornoId);
  const minutosPrevistos = !foraDoVinculo && folgaComTurno ? 0
    : !diaJornada ? null : !diaJornada.trabalha || classificacao?.tipo === 'FOLGA' ? 0
    : minutosPrevistosDaJornada(diaJornada);
  const apuracao = apurar(batidas);
  const { minutosAbonados, inicioDispensado } = minutosPrevistos && diaJornada
    ? calcularAbono(atestados, data, diaJornada, apuracao, minutosPrevistos)
    : { minutosAbonados: 0, inicioDispensado: 0 };
  const overnight = !!diaJornada?.trabalha && diaJornada.saidaPrevista! < diaJornada.entradaPrevista!;
  // Sem batidas, a diferença só entra após a saída prevista no horário de Brasília.
  // Isso não grava falta nem cria lançamento no banco de horas.
  const dataSaida = overnight ? adicionarDias(data, 1) : data;
  const antesDaSaida = dataSaida > agora.data
    || (dataSaida === agora.data && !!diaJornada?.saidaPrevista && agora.hora < diaJornada.saidaPrevista);
  const aguardandoJornada = data > agora.data || (!batidas.length && !!minutosPrevistos && antesDaSaida);
  const pendente = !foraDoVinculo && !aguardandoJornada && apuracao.pendente;
  const motivosConflito = [
    ...(atribuicoesVigentes.length > 1 ? ['ATRIBUICOES_SOBREPOSTAS'] : []),
    ...(atribuicoesVigentes.length > 1 && new Set(atribuicoesVigentes.map((item) => `${item.modeloId}:${item.modeloVersao}`)).size < atribuicoesVigentes.length ? ['ATRIBUICOES_DUPLICADAS'] : []),
    ...(escalasVigentes.length > 1 ? ['ESCALAS_SOBREPOSTAS'] : []),
    ...(excecao?.trabalha && classificacao && !classificacao.pedidoFolgaId ? ['EXCECAO_INCOMPATIVEL_COM_AUSENCIA'] : []),
  ];
  // Metadado informativo do dia efetivo; não altera a apuração existente.
  const intervaloPrevistoMinutos = !classificacao && motivosConflito.length === 0 ? calcularIntervaloPrevistoMinutos(diaJornada) : null;
  const minutosBancoHoras = lancamentos.reduce((total, item) => total + item.minutosDelta, 0);
  // Após uma interrupção podem existir vários turnos aprovados que já terminaram.
  // O banco ainda reserva cada carga. Evite gerar a mesma dívida por ausência de batidas.
  const reservada = folga === 'APROVADA' && !batidas.length && !classificacao;
  const diferenca = minutosPrevistos === null ? null : reservada ? 0
    : apuracao.minutos + minutosAbonados - minutosPrevistos;
  // A tolerância é da jornada. Um lançamento explícito não pode ser absorvido por ela.
  const tolerancia = minutosPrevistos ? diaJornada?.toleranciaMinutos ?? 0 : 0;
  const saldoOperacionalMinutos = pendente || aguardandoJornada || diferenca === null ? null
    : (Math.abs(diferenca) <= tolerancia ? 0 : diferenca) + minutosBancoHoras;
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
  const dia = {
    data, folga, foraDoVinculo, batidas, jornadaEfetiva, minutosPrevistos, intervaloPrevistoMinutos,
    modalidadeIntervalo: diaJornada?.modalidadeIntervalo ?? null,
    intervaloMinimoMinutos: diaJornada?.intervaloMinimoMinutos ?? null,
    intervaloReferenciaMinutos: diaJornada?.intervaloReferenciaMinutos ?? null,
    intervaloMaximoMinutos: diaJornada?.intervaloMaximoMinutos ?? null,
    minutosAbonados, minutosRealizados: apuracao.minutos, minutosBancoHoras,
    classificacao, lancamentos, pendente, aguardandoJornada, excecao: !!excecao, overnight,
    vigencia: jornada ? { inicio: dataIso(jornada.vigenciaInicio), fim: jornada.vigenciaFim ? dataIso(jornada.vigenciaFim) : null } : null,
    fonteJornada: jornada?.fonteJornada ?? null,
    conflitos: { ativo: motivosConflito.length > 0, motivos: motivosConflito },
    saldoOperacionalMinutos,
  };
  return { dia, tolerancia, inicioDispensado, inconsistente: apuracao.inconsistente };
}

type DiaApurado = ReturnType<typeof apurarDiaEspelho>;

function temReferenciaOuMovimento(dia: DiaApurado) {
  return dia.minutosPrevistos !== null || dia.batidas.length > 0 || dia.lancamentos.length > 0 || !!dia.classificacao;
}

// Só dias apurados entram no subtotal. O extrato de lançamentos é independente
// e continua mostrando todos os ajustes, inclusive os de datas sem referência.
function calcularAcumulado(
  vinculo: VinculoPonto | undefined, fimMes: string, hoje: string,
  periodo: DiaApurado[], apurarDia: (data: string) => DiaApurado,
) {
  if (!vinculo) return null;
  const inicio = dataIso(vinculo.admissao);
  const limite = fimMes < hoje ? fimMes : hoje;
  const encerramento = vinculo.encerramento && dataIso(vinculo.encerramento);
  const fim = encerramento && encerramento < limite ? encerramento : limite;
  const mensal = new Map(periodo.map(dia => [dia.data, dia]));
  let minutosPositivos = 0, minutosNegativos = 0, minutosAjustes = 0;
  let diasApurados = 0, diasPendentes = 0, diasSemReferencia = 0;
  let primeiraPendencia: string | null = null;
  let primeiroSemReferencia: string | null = null;

  // Não somar semanas inteiras. A semana que cruza a competência aparece em dois meses.
  for (let data = inicio; data <= fim; data = adicionarDias(data, 1)) {
    const dia = mensal.get(data) ?? apurarDia(data);
    if (dia.aguardandoJornada || !temReferenciaOuMovimento(dia)) continue;
    if (dia.pendente) {
      diasPendentes++;
      primeiraPendencia ??= data;
      continue;
    }
    if (dia.saldoOperacionalMinutos === null) {
      diasSemReferencia++;
      primeiroSemReferencia ??= data;
      continue;
    }
    // O saldo diário já inclui tolerância e ajustes. Separar antes de dividir por sinal.
    const jornada = dia.saldoOperacionalMinutos - dia.minutosBancoHoras;
    minutosPositivos += Math.max(0, jornada);
    minutosNegativos += Math.min(0, jornada);
    minutosAjustes += dia.minutosBancoHoras;
    diasApurados++;
  }
  return {
    inicio, fim: inicio <= fim ? fim : null,
    diasApurados, diasPendentes, primeiraPendencia, diasSemReferencia, primeiroSemReferencia,
    minutosPositivos, minutosNegativos, minutosAjustes,
    saldoMinutos: diasApurados ? minutosPositivos + minutosNegativos + minutosAjustes : null,
  };
}

function totalizar(dias: DiaApurado[]) {
  // Mesmo recorte e mesmos saldos para as duas visões. Uma data vazia sem
  // escala não invalida o período. Se houver movimento sem escala, não há saldo.
  const considerados = dias.filter(dia => !dia.foraDoVinculo && !dia.aguardandoJornada && temReferenciaOuMovimento(dia));
  return {
    minutosRealizados: considerados.reduce((total, d) => total + d.minutosRealizados, 0),
    minutosAbonados: considerados.reduce((total, d) => total + d.minutosAbonados, 0),
    minutosBancoHoras: considerados.reduce((total, d) => total + d.minutosBancoHoras, 0),
    minutosPrevistos: somarNullable(considerados.map(d => d.minutosPrevistos)),
    saldoOperacionalMinutos: somarNullable(considerados.map(d => d.saldoOperacionalMinutos)),
    diasPendentes: considerados.filter(d => d.pendente).length,
  };
}

function apurarSemanas(dias: DiaApurado[], hoje: string) {
  const semanas = new Map<string, DiaApurado[]>();
  for (const dia of dias) {
    const inicio = segunda(dia.data);
    semanas.set(inicio, [...(semanas.get(inicio) ?? []), dia]);
  }
  return [...semanas.entries()].map(([inicio, diasSemana]) => {
    const fim = adicionarDias(inicio, 6);
    const foraDoVinculo = diasSemana.every(d => d.foraDoVinculo);
    const totais = totalizar(diasSemana);
    const turnoNaVirada = diasSemana.some(d => !d.foraDoVinculo && d.data < hoje && d.aguardandoJornada);
    const pendente = !foraDoVinculo && (fim >= hoje || turnoNaVirada || totais.diasPendentes > 0);
    return {
      inicio, fim, foraDoVinculo, ...totais, pendente,
      saldoOperacionalMinutos: pendente ? null : totais.saldoOperacionalMinutos,
    };
  });
}

function somarNullable(valores: Array<number | null>) { return !valores.length || valores.some((valor) => valor === null) ? null : valores.reduce<number>((total, valor) => total + valor!, 0); }
function segunda(data: string) { return adicionarDias(data, -((weekday(data) + 6) % 7)); }
function domingo(data: string) { return adicionarDias(data, 6 - ((weekday(data) + 6) % 7)); }
export function adicionarDias(data: string, dias: number) { const d = new Date(`${data}T00:00:00.000Z`); d.setUTCDate(d.getUTCDate() + dias); return dataCivil(d); }

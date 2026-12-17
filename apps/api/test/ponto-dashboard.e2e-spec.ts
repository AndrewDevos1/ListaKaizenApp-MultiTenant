import { INestApplication } from '@nestjs/common';
import { PrismaClient, TipoPonto, UserRole } from '@prisma/client';
import type { PessoaTurno } from 'shared';
import { randomUUID } from 'crypto';
import { EspelhoService } from '../src/modules/ponto/espelho.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { api, bearer, bootApp, describeDb, login, mkTenant, mkUser, mover, relogio } from './helpers/e2e-app';
import { conferirDashboardWeb } from './helpers/dashboard-web';

const web = process.env.PONTO_DASHBOARD_WEB === '1';
const rota = '/api/v1/admin/espelho-ponto/dashboard';
const data = new Date('2026-12-14');
const local = (hora: string, dia = 14) => `2026-12-${dia}T${hora}:00-03:00`;
const nomes = ['Ana Luz', 'Bia Alves', 'Caio Reis', 'Leo Dias', 'Lia Cruz', 'Lucas Lima', 'Rui Moraes'];
const inicios = ['17:45', '18:00', '17:45', '19:00', '21:00', '20:00', '19:00'];
const entradas = ['17:45', '17:58', '17:45', '19:00', null, null, '19:05'];

describeDb('Dashboard do Ponto #200', () => {
  let app: INestApplication, prisma: PrismaClient;
  let a: number, b: number, gestor: number, gestorB: number;
  let email: string, admin: string, adminB: string, colaborador: string, operador: string;
  const ids: number[] = [];
  const consultar = (token = admin, query = '') => api(app).get(rota + query).set(bearer(token));
  const equipe = async (token = admin): Promise<PessoaTurno[]> => (await consultar(token).expect(200)).body.pessoas;
  const escala = (restauranteId: number, criadoPorId: number, usuarioId: number, entradaPrevista: string) =>
    prisma.escalaTrabalho.create({ data: {
      usuarioId, restauranteId, criadoPorId, vigenciaInicio: data, nome: 'Turno de teste',
      dias: { create: [{ diaSemana: 1, trabalha: true, entradaPrevista, saidaPrevista: '01:00', toleranciaMinutos: 5 }] },
    } });
  const bater = (restauranteId: number, usuarioId: number, tipo: TipoPonto, hora: string) =>
    prisma.registroPonto.create({ data: {
      usuarioId, restauranteId, tipo, dataOperacional: data, registradoEm: new Date(local(hora)),
    } });

  beforeAll(async () => {
    ({ app, prisma } = await bootApp(web ? 3011 : 0));
    relogio(local('20:45'));
    a = (await mkTenant(prisma, 'Painel A', { moduloFuncionarios: false })).id;
    b = (await mkTenant(prisma, 'Painel B')).id;
    const u = await mkUser(prisma, 'Gestor Turno', UserRole.ADMIN, a);
    gestor = u.id;
    email = u.email;
    admin = await login(app, email);
    const outro = await mkUser(prisma, 'Gestor Segundo', UserRole.ADMIN, b);
    gestorB = outro.id;
    adminB = await login(app, outro.email);
    operador = await login(app, (await mkUser(prisma, 'Operador Painel', UserRole.SUPER_ADMIN, null)).email);
    for (const [i, nome] of nomes.entries()) {
      const pessoa = await mkUser(prisma, nome, UserRole.COLLABORATOR, a);
      ids.push(pessoa.id);
      if (nome === 'Lucas Lima') colaborador = await login(app, pessoa.email);
      await escala(a, gestor, pessoa.id, inicios[i]);
      if (i === 0 || i === 2) {
        const minutos = i === 0 ? 30 : 15;
        await prisma.jornadaExcecao.create({ data: {
          usuarioId: pessoa.id, restauranteId: a, data, trabalha: true, entradaPrevista: '17:45', saidaPrevista: '01:00',
          modalidadeIntervalo: 'DURACAO_FLEXIVEL', intervaloMinimoMinutos: minutos, intervaloReferenciaMinutos: minutos,
          intervaloMaximoMinutos: minutos, chaveIdempotencia: randomUUID(), criadoPorId: gestor,
        } });
      }
      if (entradas[i]) await bater(a, pessoa.id, 'ENTRADA', entradas[i]!);
    }
    await bater(a, ids[0], 'PAUSA', '20:07');
    await bater(a, ids[2], 'PAUSA', '20:33');
    const salao = await prisma.area.create({ data: { nome: 'Salão sintético', restauranteId: a } });
    const cozinha = await prisma.area.create({ data: { nome: 'Cozinha sintética', restauranteId: a } });
    await prisma.area.create({ data: { nome: 'Área vazia', restauranteId: a } });
    await prisma.areaColaborador.createMany({ data: [
      { areaId: salao.id, usuarioId: ids[0] }, { areaId: salao.id, usuarioId: ids[1] },
      { areaId: cozinha.id, usuarioId: ids[1] }, { areaId: cozinha.id, usuarioId: ids[2] },
    ] });
    const pessoaB = await mkUser(prisma, 'Equipe vizinha', UserRole.COLLABORATOR, b);
    await escala(b, gestorB, pessoaB.id, '19:00');
  });
  beforeEach(() => { mover(local('20:45')); });
  afterAll(async () => {
    jest.useRealTimers();
    await app?.close();
    await prisma?.$disconnect();
  });

  it('às 20h45 exibe 7 pessoas distintas, dois alertas e os retornos do cenário', async () => {
    const r = await consultar().expect(200);
    expect(r.headers['cache-control']).toContain('no-store');
    expect(r.body).toMatchObject({ agora: Date.now(), restauranteId: a, fuso: 'America/Sao_Paulo' });
    const pessoas: PessoaTurno[] = r.body.pessoas;
    expect(pessoas.map(p => p.usuarioId)).toEqual(ids);
    expect(pessoas.map(p => p.situacao)).toEqual([
      'INTERVALO', 'TRABALHANDO', 'INTERVALO', 'TRABALHANDO', 'AGUARDANDO', 'ATRASADO', 'TRABALHANDO',
    ]);
    expect(pessoas.map(p => p.alerta).filter(Boolean)).toEqual(['EXCESSO', 'ATRASO']);
    expect(pessoas[0].pausa?.limite).toBe(Date.now() - 8 * 60000);
    expect(pessoas[2].pausa?.retorno).toBe(Date.parse(local('20:48')));
    expect(pessoas[6].entradaTardia).toBe(false);
  });

  it('detalhe e grupos de área são exclusivos, sem gravações e sem dados de outro restaurante', async () => {
    const r = await consultar().expect(200);
    const pessoas: PessoaTurno[] = r.body.pessoas;
    expect(r.body.areas.map((area: { nome: string }) => area.nome)).toEqual(['Área vazia', 'Cozinha sintética', 'Salão sintético']);
    expect(pessoas[0].areas?.map(area => area.nome)).toEqual(['Salão sintético']);
    expect(pessoas[1].areas).toHaveLength(2);
    const grupos = pessoas.map(p => !p.areas?.length ? 'SEM_SETOR' : p.areas.length > 1 ? 'MULTIPLAS' : String(p.areas[0].id));
    expect(grupos).toHaveLength(7);
    expect(grupos.filter(g => g === 'MULTIPLAS')).toHaveLength(1);
    expect(grupos.filter(g => g === 'SEM_SETOR')).toHaveLength(4);
    expect(pessoas[0].batidas?.map(b => b.tipo)).toEqual(['ENTRADA', 'PAUSA']);
    expect(pessoas[0].trabalhadoMs).toBe(142 * 60_000);
    expect(pessoas[0].pausaRealMs).toBe(38 * 60_000);
    expect(pessoas[5].trabalhadoMs).toBeNull();
    const vizinho = await consultar(adminB).expect(200);
    expect(vizinho.body.areas).toEqual([]);
    expect(vizinho.body.pessoas).toHaveLength(1);
    expect(vizinho.body.pessoas[0].areas).toEqual([]);
  });

  it('nega acesso sem perfil, contexto, módulo ou vínculo com o restaurante', async () => {
    const bloqueado = await mkTenant(prisma, 'Painel desativado', { moduloPonto: false });
    const token = await login(app, (await mkUser(prisma, 'Gestor desativado', UserRole.ADMIN, bloqueado.id)).email);
    await api(app).get(rota).expect(401);
    for (const t of [colaborador, token, operador]) await consultar(t).expect(403);
    await consultar(admin, '?restauranteId=' + b).expect(403);
    await consultar(operador, '?restauranteId=' + bloqueado.id).expect(403);
    const vizinho = await equipe(adminB);
    expect(vizinho.map(p => p.nome)).toEqual(['Equipe vizinha']);
    expect((await consultar(operador, '?restauranteId=' + b).expect(200)).body.pessoas).toEqual(vizinho);
  });

  it('consulta lotes sem gravações ou consultas adicionais por integrante', async () => {
    const db = new PrismaClient({ log: [{ level: 'query', emit: 'event' }] });
    const servico = new EspelhoService(db as unknown as PrismaService);
    const consultas: string[] = [];
    db.$on('query', e => consultas.push(e.query.trimStart()));
    const medir = async (id: number) => {
      consultas.length = 0;
      await servico.dashboardRh(id);
      expect(consultas.some(sql => /\b(INSERT|UPDATE|DELETE)\b/i.test(sql))).toBe(false);
      return consultas.filter(sql => /^SELECT\b/i.test(sql)).length;
    };
    try {
      await db.$connect();
      const um = await medir(b);
      const sete = await medir(a);
      console.log('SELECTs na consulta do painel', { um, sete });
      expect(sete).toBeGreaterThan(0);
      // O lote com pessoas sem batida faz uma consulta única adicional para turnos abertos antigos.
      expect(sete).toBeLessThanOrEqual(um + 1);
    } finally { await db.$disconnect(); }
  });

  if (web) it('Chrome com Web, API e PostgreSQL em seis combinações de tema e largura', async () => {
    await conferirDashboardWeb(email, ids[5], ids[1]);
  });

  it('folga, dispensa, exceção e batida sem escala não geram atrasos indevidos', async () => {
    for (const nome of ['Folga', 'Dispensa', 'Exceção', 'Avulso', 'Inconsistente']) {
      const { id: usuarioId } = await mkUser(prisma, nome, UserRole.COLLABORATOR, b);
      const base = { restauranteId: b, usuarioId };
      if (nome !== 'Avulso') await escala(b, gestorB, usuarioId, '18:00');
      if (nome === 'Folga') await prisma.classificacaoAusencia.create({ data: {
        ...base, data, tipo: 'FOLGA', classificadoPorId: gestorB,
      } });
      if (nome === 'Dispensa') await prisma.atestado.create({ data: {
        ...base, inicio: data, fim: data, situacao: 'APROVADO', criadoPorId: gestorB, decididoPorId: gestorB,
        decididoEm: new Date(), motivo: 'Sintético', solicitacaoHash: randomUUID().replace(/-/g, '').repeat(2),
      } });
      if (nome === 'Exceção') await prisma.jornadaExcecao.create({ data: {
        ...base, data, trabalha: true, criadoPorId: gestorB, entradaPrevista: '22:00', saidaPrevista: '02:00',
        chaveIdempotencia: randomUUID(),
      } });
      if (nome === 'Avulso') await bater(b, usuarioId, 'ENTRADA', '19:30');
      if (nome === 'Inconsistente') await bater(b, usuarioId, 'RETORNO', '19:40');
    }
    const pessoas = await equipe(adminB);
    expect(pessoas).toHaveLength(4);
    expect(pessoas.find(p => p.nome === 'Avulso')).toMatchObject({ inicio: null, alerta: 'SEM_ESCALA' });
    expect(pessoas.find(p => p.nome === 'Exceção')).toMatchObject({ situacao: 'AGUARDANDO', alerta: null });
    expect(pessoas.find(p => p.nome === 'Inconsistente')).toMatchObject({ situacao: 'PENDENTE', alerta: 'INCONSISTENCIA' });
  });

  it('sinaliza pendência antiga sem presumir atraso e inclui gestor com batida sem escala', async () => {
    const { id } = await mkUser(prisma, 'Jornada aberta', UserRole.COLLABORATOR, b);
    await escala(b, gestorB, id, '17:00');
    await prisma.registroPonto.create({ data: {
      usuarioId: id, restauranteId: b, tipo: 'ENTRADA', dataOperacional: new Date('2026-12-12'),
      registradoEm: new Date(local('19:00', 12)),
    } });
    await bater(b, gestorB, 'ENTRADA', '19:02');
    const pessoas = await equipe(adminB);
    expect(pessoas.find(p => p.usuarioId === id)).toMatchObject({ situacao: 'PENDENTE', alerta: 'INCONSISTENCIA' });
    expect(pessoas.find(p => p.usuarioId === gestorB)).toMatchObject({ inicio: null, alerta: 'SEM_ESCALA' });
  });

  it('acompanha Lucas da entrada até a saída após 00h, com histórico de atraso', async () => {
    const lucas = async () => (await equipe()).filter(p => p.usuarioId === ids[5]);
    for (const [hora, tipo, situacao] of [
      ['20:46', 'ENTRADA', 'TRABALHANDO'], ['21:15', 'PAUSA', 'INTERVALO'],
      ['21:45', 'RETORNO', 'TRABALHANDO'], ['00:45', 'SAIDA', 'ENCERRADO'],
    ]) {
      mover(local(hora, hora === '00:45' ? 15 : 14));
      if (tipo === 'SAIDA') {
        expect((await lucas())[0].situacao).toBe('TRABALHANDO');
        expect((await equipe()).find(p => p.nome === 'Ana Luz')?.data).toBe('2026-12-14');
      }
      await api(app).post('/api/v1/collaborator/ponto/registrar').set(bearer(colaborador)).send({ tipo }).expect(201);
      expect(await lucas()).toEqual([expect.objectContaining({
        situacao, alerta: null, data: '2026-12-14', entradaTardia: true,
      })]);
    }
    const saida = await prisma.registroPonto.findFirstOrThrow({ where: { usuarioId: ids[5], tipo: 'SAIDA' } });
    mover(local('00:50', 15));
    await api(app).patch('/api/v1/admin/ponto/batidas/' + saida.id).set(bearer(admin)).send({
      registradoEm: local('00:46', 15), versao: 1, motivo: 'Conferência após meia-noite',
    }).expect(200);
    // O corretor atual grava a data civil. O painel não reatribui nem inventa uma saída.
    expect(await lucas()).toEqual([expect.objectContaining({
      situacao: 'PENDENTE', alerta: 'INCONSISTENCIA', data: '2026-12-14',
    })]);
  });

  it('usa somente batidas válidas após correção e remoção pelo RH', async () => {
    const row = await prisma.registroPonto.findFirstOrThrow({ where: { usuarioId: ids[1] } });
    const url = '/api/v1/admin/ponto/batidas/' + row.id;
    await api(app).patch(url).set(bearer(admin)).send({
      registradoEm: local('18:08'), versao: 1, motivo: 'Conferência do horário',
    }).expect(200);
    expect((await equipe()).find(p => p.usuarioId === ids[1])?.entradaTardia).toBe(true);
    await api(app).delete(url).set(bearer(admin)).send({ versao: 2, motivo: 'Duplicada' }).expect(200);
    expect((await equipe()).find(p => p.usuarioId === ids[1])).toMatchObject({ entrada: null, alerta: 'ATRASO' });
  });
});

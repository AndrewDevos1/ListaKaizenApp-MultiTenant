import { randomUUID } from 'crypto';
import { isDisposableTestDatabaseUrl } from '../../../test/disposable-test-db';
import { PrismaService } from '../../prisma/prisma.service';
import { JornadaModelosService } from './jornada-modelos.service';
import { EspelhoService } from './espelho.service';
import { AtribuirModeloJornadaDto } from './dto/jornada-modelos.dto';

const url = process.env.TEST_DATABASE_URL;
const integration = isDisposableTestDatabaseUrl(url) ? describe : describe.skip;

integration('#144 atribuição de jornada (PostgreSQL real)', () => {
  let prisma: PrismaService;
  let service: JornadaModelosService;
  let originalUrl: string | undefined;
  let a: number, b: number, admin: number, adminB: number, user: number, other: number, foreign: number;
  let modelo: number, modeloB: number;
  const tenants: number[] = [];
  const today = '2030-06-10';
  const future = '2030-06-15';
  const date = (value: string) => new Date(`${value}T00:00:00.000Z`);
  const dto = (extra: Partial<AtribuirModeloJornadaDto> = {}): AtribuirModeloJornadaDto => ({
    modeloId: modelo, usuarioIds: [user], vigenciaInicio: today, chaveIdempotencia: randomUUID(), ...extra,
  });
  const assign = (extra: Partial<AtribuirModeloJornadaDto> = {}) => service.atribuir(a, admin, dto(extra));
  const state = async () => ({
    atribuicoes: await prisma.atribuicaoJornada.findMany({ where: { restauranteId: a }, include: { dias: { orderBy: { id: 'asc' } } }, orderBy: { id: 'asc' } }),
    lotes: await prisma.loteAtribuicaoJornada.findMany({ where: { restauranteId: a }, orderBy: { id: 'asc' } }),
    logs: await prisma.appLog.findMany({ where: { restauranteId: a }, orderBy: { id: 'asc' } }),
  });

  beforeAll(async () => {
    // Never inherit DATABASE_URL: it may point at the acceptance database.
    originalUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const [database] = await prisma.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    expect(database.name).toBe(decodeURIComponent(new URL(url!).pathname.slice(1)));
    service = new JornadaModelosService(prisma);
  });

  beforeEach(async () => {
    jest.useFakeTimers({ now: new Date('2030-06-10T15:00:00Z'), doNotFake: ['setTimeout', 'setInterval', 'setImmediate', 'nextTick', 'queueMicrotask', 'clearTimeout', 'clearInterval', 'clearImmediate', 'performance'] });
    a = (await prisma.restaurante.create({ data: { nome: `jornada-144-A-${randomUUID()}` } })).id;
    tenants.push(a);
    b = (await prisma.restaurante.create({ data: { nome: `jornada-144-B-${randomUUID()}` } })).id;
    tenants.push(b);
    const usuario = async (restauranteId: number, role: 'ADMIN' | 'COLLABORATOR') => (await prisma.usuario.create({ data: { restauranteId, role, nome: 'Integração jornada', email: `${randomUUID()}@example.invalid`, senha: 'synthetic-not-a-login', aprovado: true } })).id;
    admin = await usuario(a, 'ADMIN'); adminB = await usuario(b, 'ADMIN');
    user = await usuario(a, 'COLLABORATOR'); other = await usuario(a, 'COLLABORATOR'); foreign = await usuario(b, 'COLLABORATOR');
    const dias = Array.from({ length: 7 }, (_, diaSemana) => ({ diaSemana, trabalha: true, entradaPrevista: '08:00', saidaPrevista: '16:00' }));
    modelo = (await service.criarModelo(a, admin, { nome: 'Jornada A', dias })).id;
    modeloB = (await service.criarModelo(b, adminB, { nome: 'Jornada B', dias })).id;
  });
  afterEach(() => jest.useRealTimers());
  afterAll(async () => {
    try {
      if (prisma) {
        const where = { restauranteId: { in: tenants } };
        await prisma.registroPonto.deleteMany({ where });
        await prisma.atribuicaoJornada.deleteMany({ where });
        await prisma.loteAtribuicaoJornada.deleteMany({ where });
        await prisma.modeloJornada.deleteMany({ where });
        await prisma.appLog.deleteMany({ where });
        await prisma.usuario.deleteMany({ where });
        await prisma.restaurante.deleteMany({ where: { id: { in: tenants } } });
      }
    } finally {
      await prisma?.$disconnect();
      if (originalUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = originalUrl;
    }
  });

  it('substituição futura encerra véspera, preserva snapshot e audita uma vez no replay', async () => {
    const [old] = await assign();
    const input = dto({ vigenciaInicio: future, substituirVigente: true });
    const [replacement] = await service.atribuir(a, admin, input);
    const persisted = await prisma.atribuicaoJornada.findUniqueOrThrow({ where: { id: old.id }, include: { dias: true } });
    expect(persisted).toMatchObject({ vigenciaFim: date('2030-06-14'), dias: old.dias });
    expect(replacement).toMatchObject({ vigenciaInicio: date(future), vigenciaFim: null, modeloVersao: 1 });
    expect(replacement.dias).toHaveLength(7);
    const before = await state();
    expect((await service.atribuir(a, admin, input)).map((row: { id: number }) => row.id)).toEqual([replacement.id]);
    expect(await state()).toEqual(before);
    expect(before.logs.filter(log => log.acao === 'SUBSTITUIR_MODELO_JORNADA')).toEqual([
      expect.objectContaining({ detalhes: expect.objectContaining({ encerradas: [{ id: old.id, vigenciaFimAnterior: null, vigenciaFim: '2030-06-14' }] }) }),
    ]);
  });

  it('substitui vigente hoje, remove futura não efetiva, preserva histórico e batidas, audita', async () => {
    jest.setSystemTime(new Date('2030-06-01T15:00:00Z'));
    const [historica] = await assign({ vigenciaInicio: '2030-06-01' });
    jest.setSystemTime(new Date('2030-06-10T15:00:00Z'));
    const [sameDay] = await assign({ substituirVigente: true });
    const [futura] = await assign({ vigenciaInicio: '2030-06-11', substituirVigente: true });
    const batidas = await Promise.all([
      prisma.registroPonto.create({ data: { restauranteId: a, usuarioId: user, tipo: 'ENTRADA', dataOperacional: date(today), registradoEm: new Date('2030-06-10T11:00:00Z') } }),
      prisma.registroPonto.create({ data: { restauranteId: a, usuarioId: user, tipo: 'PAUSA', dataOperacional: date(today), registradoEm: new Date('2030-06-10T15:00:00Z') } }),
      prisma.registroPonto.create({ data: { restauranteId: a, usuarioId: user, tipo: 'RETORNO', dataOperacional: date(today), registradoEm: new Date('2030-06-10T16:00:00Z') } }),
    ]);
    const antes = await prisma.registroPonto.findMany({ where: { restauranteId: a, usuarioId: user }, orderBy: { id: 'asc' } });

    await expect(assign({ substituirVigente: true })).resolves.toHaveLength(1);

    await expect(prisma.atribuicaoJornada.findUniqueOrThrow({ where: { id: historica.id } })).resolves.toMatchObject({ vigenciaFim: date('2030-06-09') });
    await expect(prisma.atribuicaoJornada.findUnique({ where: { id: sameDay.id } })).resolves.toBeNull();
    await expect(prisma.atribuicaoJornada.findUnique({ where: { id: futura.id } })).resolves.toBeNull();
    const nova = await prisma.atribuicaoJornada.findFirstOrThrow({ where: { restauranteId: a, usuarioId: user, vigenciaInicio: date(today) }, include: { dias: { orderBy: { diaSemana: 'asc' } } } });
    expect(nova).toMatchObject({ modeloId: modelo, modeloVersao: 1, vigenciaFim: null });
    expect(await prisma.registroPonto.findMany({ where: { restauranteId: a, usuarioId: user }, orderBy: { id: 'asc' } })).toEqual(antes);
    expect(antes.map(({ id, tipo, dataOperacional, registradoEm }) => ({ id, tipo, dataOperacional, registradoEm }))).toEqual(
      batidas.sort((a, b) => a.id - b.id).map(({ id, tipo, dataOperacional, registradoEm }) => ({ id, tipo, dataOperacional, registradoEm })),
    );
    const espelho = await new EspelhoService(prisma).consultar(a, user, '2030-06');
    expect(espelho.dias.find(dia => dia.data === today)).toMatchObject({
      fonteJornada: { tipo: 'MODELO', modeloId: modelo, versao: 1 },
      batidas: [...batidas]
        .sort((a, b) => a.registradoEm.getTime() - b.registradoEm.getTime() || a.id - b.id)
        .map(({ id, tipo }) => expect.objectContaining({ id, tipo })),
    });
    const logs = await prisma.appLog.findMany({ where: { restauranteId: a, acao: 'SUBSTITUIR_MODELO_JORNADA' }, orderBy: { id: 'asc' } });
    expect(logs).toHaveLength(3);
    expect(logs[2]).toEqual(expect.objectContaining({ detalhes: expect.objectContaining({
      encerradas: [],
      removidas: [
        expect.objectContaining({ categoria: 'SAME_DAY', motivo: 'SUBSTITUICAO_IMEDIATA', snapshot: expect.objectContaining({ id: sameDay.id, restauranteId: a, usuarioId: user, modeloId: modelo, modeloVersao: 1, vigenciaInicio: today, vigenciaFim: '2030-06-10', dias: expect.any(Array) }) }),
        expect.objectContaining({ categoria: 'FUTURA', motivo: 'SUBSTITUICAO_IMEDIATA', snapshot: expect.objectContaining({ id: futura.id, restauranteId: a, usuarioId: user, modeloId: modelo, modeloVersao: 1, vigenciaInicio: '2030-06-11', vigenciaFim: null, dias: expect.any(Array) }) }),
      ],
    }) }));
  });

  it('substituição imediata com fim curto remove futura posterior, preserva replay e batidas', async () => {
    jest.setSystemTime(new Date('2030-06-01T15:00:00Z'));
    const [vigente] = await assign({ vigenciaInicio: '2030-06-01' });
    jest.setSystemTime(new Date('2030-06-10T15:00:00Z'));
    const [futura] = await assign({ vigenciaInicio: '2030-07-01', substituirVigente: true });
    const batida = await prisma.registroPonto.create({ data: { restauranteId: a, usuarioId: user, tipo: 'ENTRADA', dataOperacional: date(today), registradoEm: new Date('2030-06-10T11:00:00Z') } });
    const input = dto({ vigenciaFim: '2030-06-11', substituirVigente: true });

    const [nova] = await service.atribuir(a, admin, input);

    await expect(prisma.atribuicaoJornada.findUnique({ where: { id: futura.id } })).resolves.toBeNull();
    await expect(prisma.atribuicaoJornada.findUniqueOrThrow({ where: { id: vigente.id } })).resolves.toMatchObject({ vigenciaFim: date('2030-06-09') });
    await expect(prisma.registroPonto.findUniqueOrThrow({ where: { id: batida.id } })).resolves.toEqual(batida);
    const beforeReplay = await state();
    expect((await service.atribuir(a, admin, input)).map((row: { id: number }) => row.id)).toEqual([nova.id]);
    expect(await state()).toEqual(beforeReplay);
    expect(beforeReplay.logs.at(-1)).toEqual(expect.objectContaining({ detalhes: expect.objectContaining({ removidas: [expect.objectContaining({ categoria: 'FUTURA', snapshot: expect.objectContaining({ id: futura.id, vigenciaInicio: '2030-07-01' }) })] }) }));
  });

  it('atribui hoje mesmo com ciclo anterior aberto sem alterar a batida', async () => {
    const batida = await prisma.registroPonto.create({ data: { restauranteId: a, usuarioId: user, tipo: 'ENTRADA', dataOperacional: date('2030-06-09'), registradoEm: new Date('2030-06-09T23:00:00Z') } });

    await expect(assign()).resolves.toHaveLength(1);

    await expect(prisma.registroPonto.findUniqueOrThrow({ where: { id: batida.id } })).resolves.toEqual(batida);
  });

  it('isola modelo, colaboradores, listagens e chave de idempotência por tenant', async () => {
    const before = await state();
    await expect(assign({ modeloId: modeloB })).rejects.toThrow('Modelo de jornada não encontrado');
    await expect(assign({ usuarioIds: [user, foreign] })).rejects.toThrow('Colaboradores inválidos');
    expect(await state()).toEqual(before);
    const chaveIdempotencia = randomUUID();
    const [own] = await assign({ chaveIdempotencia });
    const [theirs] = await service.atribuir(b, adminB, dto({ modeloId: modeloB, usuarioIds: [foreign], chaveIdempotencia }));
    expect(own.id).not.toBe(theirs.id);
    expect((await service.listarAtribuicoes(a)).map((row: { id: number }) => row.id)).toEqual([own.id]);
    expect((await service.listarAtribuicoes(b)).map((row: { id: number }) => row.id)).toEqual([theirs.id]);
    expect((await service.listarModelos(a)).map((row: { id: number }) => row.id)).toEqual([modelo]);
    await assign({ vigenciaInicio: future, substituirVigente: true });
    expect(await prisma.atribuicaoJornada.findUniqueOrThrow({ where: { id: theirs.id } })).toMatchObject({ vigenciaFim: null });
  });

  it('recusa substituição que alcançaria outra atribuição futura sem alterar a vigente', async () => {
    await assign({ vigenciaFim: '2030-06-19' });
    await assign({ vigenciaInicio: '2030-06-20' });
    const before = await state();
    await expect(assign({ vigenciaInicio: future, substituirVigente: true })).rejects.toThrow('Já existe atribuição futura');
    expect(await state()).toEqual(before);
  });

  it('recusa substituição com batida na vigência afetada sem encerrar a anterior', async () => {
    await assign();
    await prisma.registroPonto.create({ data: { restauranteId: a, usuarioId: user, tipo: 'ENTRADA', dataOperacional: date(future), registradoEm: new Date('2030-06-15T11:00:00Z') } });
    const before = await state();
    await expect(assign({ vigenciaInicio: future, substituirVigente: true })).rejects.toThrow('Existem batidas na vigência afetada');
    expect(await state()).toEqual(before);
  });

  it('rollback real de FK restaura encerramentos, snapshots e lote; mesma chave pode tentar novamente', async () => {
    await assign({ usuarioIds: [user, other] });
    const before = await state();
    const input = dto({ usuarioIds: [user, other], vigenciaInicio: future, substituirVigente: true });
    // Invalid actor fails INSERT after the real transaction updated both prior assignments and inserted its batch.
    await expect(service.atribuir(a, -1, input)).rejects.toMatchObject({ code: 'P2003' });
    expect(await state()).toEqual(before);
    expect(await service.atribuir(a, admin, input)).toHaveLength(2);
  });

  it('replay após virar o dia retorna atribuição original sem escrita', async () => {
    const input = dto({ chaveIdempotencia: randomUUID() });
    const [original] = await service.atribuir(a, admin, input);
    const before = await state();
    jest.setSystemTime(new Date('2030-06-11T15:00:00Z'));

    expect((await service.atribuir(a, admin, input)).map((row: { id: number }) => row.id)).toEqual([original.id]);
    expect(await state()).toEqual(before);
  });

  it('concorrência da mesma chave substitui uma vez; replay retorna os mesmos IDs', async () => {
    await assign({ usuarioIds: [user, other] });
    const input = dto({ usuarioIds: [other, user], vigenciaInicio: future, substituirVigente: true });
    const results = await Promise.all(Array.from({ length: 3 }, () => service.atribuir(a, admin, input)));
    const ids = results[0].map((row: { id: number }) => row.id);
    expect(results.map(rows => rows.map((row: { id: number }) => row.id))).toEqual([ids, ids, ids]);
    expect((await service.atribuir(a, admin, { ...input, usuarioIds: [user, other] })).map((row: { id: number }) => row.id)).toEqual(ids);
    const after = await state();
    expect(after.atribuicoes).toHaveLength(4);
    expect(after.lotes).toHaveLength(2);
    expect(after.logs.filter(log => log.acao === 'SUBSTITUIR_MODELO_JORNADA')).toHaveLength(1);
    await expect(service.atribuir(a, admin, { ...input, vigenciaInicio: '2030-06-16' })).rejects.toThrow('payload diferente');
    expect(await state()).toEqual(after);
  });

  it('chaves concorrentes diferentes não duplicam vigência', async () => {
    const results = await Promise.allSettled([assign(), assign()]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    const failure = results.find(result => result.status === 'rejected') as PromiseRejectedResult;
    expect(failure.reason.getStatus()).toBe(409);
    const after = await state();
    expect(after.atribuicoes).toHaveLength(1);
    expect(after.lotes).toHaveLength(1);
    expect(after.logs).toHaveLength(1);
  });
});

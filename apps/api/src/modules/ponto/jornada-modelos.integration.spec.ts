import { randomUUID } from 'crypto';
import { isDisposableTestDatabaseUrl } from '../../../test/disposable-test-db';
import { PrismaService } from '../../prisma/prisma.service';
import { JornadaModelosService } from './jornada-modelos.service';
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

  it.each(['ENTRADA', 'PAUSA', 'RETORNO'] as const)('rejeita início hoje com ciclo anterior aberto em %s sem escrita', async tipo => {
    await prisma.registroPonto.create({ data: { restauranteId: a, usuarioId: user, tipo, dataOperacional: date('2030-06-09'), registradoEm: new Date('2030-06-09T23:00:00Z') } });
    const before = await state();
    await expect(assign()).rejects.toThrow('Existe ciclo de ponto aberto');
    expect(await state()).toEqual(before);
    // Closing the prior cycle proves the rejection was not merely a prior-day record check.
    await prisma.registroPonto.create({ data: { restauranteId: a, usuarioId: user, tipo: 'SAIDA', dataOperacional: date('2030-06-09'), registradoEm: new Date('2030-06-10T01:00:00Z') } });
    expect(await assign()).toHaveLength(1);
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

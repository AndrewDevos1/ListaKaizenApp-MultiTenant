import { ConflictException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { CotacoesService } from './cotacoes.service';
import { isDisposableTestDatabaseUrl } from '../submissoes/disposable-test-db';

const url = process.env.TEST_DATABASE_URL;
const testDatabaseUrl = isDisposableTestDatabaseUrl(url);

if (process.env.REQUIRE_DB_INTEGRATION === '1' && !testDatabaseUrl) {
  throw new Error('REQUIRE_DB_INTEGRATION=1 exige TEST_DATABASE_URL para banco descartável (_test ou _testN)');
}

const d = testDatabaseUrl ? describe : describe.skip;

jest.setTimeout(60_000);

d('CotacoesService.createPorDeficit (PostgreSQL real)', () => {
  let prisma: PrismaClient;
  const tag = `cotacao114_${Date.now()}`;

  function deferred() {
    let resolve!: () => void;
    return { promise: new Promise<void>((done) => { resolve = done; }), resolve };
  }

  async function waitForLock(applicationName: string) {
    const deadline = Date.now() + 5_000;
    do {
      const blocked = await prisma.$queryRaw<Array<{ application_name: string }>>`
        SELECT application_name
        FROM pg_stat_activity
        WHERE application_name = ${applicationName}
          AND state = 'active'
          AND wait_event_type = 'Lock'
      `;
      if (blocked.length === 1) return;
      await new Promise<void>((done) => setTimeout(done, 10));
    } while (Date.now() < deadline);
    throw new Error(`cotação não aguardou lock PostgreSQL: ${applicationName}`);
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaClient();
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('recalcula déficit após aguardar ajuste concorrente da referência bloqueada', async () => {
    const restaurante = await prisma.restaurante.create({ data: { nome: `${tag}_restaurante` } });
    const fornecedor = await prisma.fornecedor.create({
      data: { nome: `${tag}_fornecedor`, nomeNormalizado: `${tag}_fornecedor`, restauranteId: restaurante.id },
    });
    const lista = await prisma.lista.create({ data: { nome: `${tag}_lista`, restauranteId: restaurante.id } });
    const item = await prisma.item.create({
      data: { nome: `${tag}_item`, unidadeMedida: 'un', restauranteId: restaurante.id, fornecedorId: fornecedor.id },
    });
    const ref = await prisma.listaItemRef.create({
      data: { listaId: lista.id, itemId: item.id, quantidadeMinima: 10, quantidadeAtual: 2 },
    });

    const applicationName = `${tag}_gerar`;
    const urlB = new URL(url!);
    urlB.searchParams.set('application_name', applicationName);
    const prismaB = new PrismaClient({ datasources: { db: { url: urlB.toString() } } });
    await prismaB.$connect();
    const adjustmentLocked = deferred();
    const releaseAdjustment = deferred();
    try {
      const adjustment = prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT id FROM lista_item_ref WHERE id = ${ref.id} FOR UPDATE`;
        adjustmentLocked.resolve();
        await releaseAdjustment.promise;
        await tx.listaItemRef.update({ where: { id: ref.id }, data: { quantidadeAtual: 10, quantidadeMinima: 10 } });
      });
      await adjustmentLocked.promise;

      const generation = new CotacoesService(prismaB as any)
        .create(restaurante.id, { fornecedorId: fornecedor.id, titulo: 'Reposição' });
      await waitForLock(applicationName);
      releaseAdjustment.resolve();
      await adjustment;

      await expect(generation).rejects.toBeInstanceOf(ConflictException);
      expect(await prisma.cotacao.count({ where: { restauranteId: restaurante.id } })).toBe(0);
    } finally {
      releaseAdjustment.resolve();
      await prismaB.$disconnect();
    }
  });
});

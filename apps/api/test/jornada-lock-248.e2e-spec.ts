import { ForbiddenException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { EscalaService } from '../src/modules/ponto/escala.service';
import { JornadaExcecoesService } from '../src/modules/ponto/jornada-excecoes.service';
import { isDisposableTestDatabaseUrl } from './disposable-test-db';

const url = process.env.TEST_DATABASE_URL;
const enabled = process.env.AUTHZ248_JORNADA_LOCK === '1';
if (enabled && (!isDisposableTestDatabaseUrl(url) || new URL(url!).pathname !== '/authz248_jornada_lock_187593_test' || new URL(url!).port !== '55495')) throw new Error('Banco exclusivo authz248_jornada_lock_187593_test:55495 obrigatório');

(enabled ? describe : describe.skip)('revogação concorrente módulo jornada PostgreSQL', () => {
  let db: PrismaClient;
  let tenant: number;
  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url } } });
    const identity = await db.$queryRaw<{ db: string; port: number }[]>`SELECT current_database() AS db, inet_server_port() AS port`;
    if (identity[0]?.db !== 'authz248_jornada_lock_187593_test' || identity[0]?.port !== 5432) throw new Error('Identidade do banco inválida');
    tenant = (await db.restaurante.create({ data: { nome: 'Jornada lock sintético', moduloPonto: true } })).id;
  });
  afterAll(async () => { if (tenant) await db.restaurante.delete({ where: { id: tenant } }); await db?.$disconnect(); });

  for (const [name, Service, model] of [['escala', EscalaService, 'escalaTrabalho'], ['exceção', JornadaExcecoesService, 'jornadaExcecao']] as const) {
    it(`${name}: mantém lock do módulo até leitura terminar`, async () => {
      await db.restaurante.update({ where: { id: tenant }, data: { moduloPonto: true } });
      let release!: () => void;
      let reading!: () => void;
      const barrier = new Promise<void>((resolve) => { reading = resolve; });
      const hold = new Promise<void>((resolve) => { release = resolve; });
      const service = new Service({
        $transaction: (fn: (tx: any) => Promise<unknown>) => db.$transaction(async (tx) => fn({
          ...tx,
          $queryRaw: tx.$queryRaw.bind(tx),
          [model]: { findMany: async (args: unknown) => { reading(); await hold; return (tx[model].findMany as any)(args); } },
        }), { timeout: 15000 }),
      } as any);
      const read = service.listar(tenant, undefined, { id: 1, role: 'ADMIN', restauranteId: tenant });
      await barrier;
      const update = db.restaurante.update({ where: { id: tenant }, data: { moduloPonto: false } });
      // Prisma promises são lazy; força a execução antes de consultar pg_stat_activity.
      const pending = update.then(() => undefined);
      try {
        const deadline = Date.now() + 8000;
        let blocked = false;
        while (Date.now() < deadline) {
          blocked = (await db.$queryRaw<{ blocked: boolean }[]>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%restaurantes%') AS blocked`)[0].blocked;
          if (blocked) break;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        expect(blocked).toBe(true);
      } finally { release(); await read; await pending; }
      expect((await db.restaurante.findUniqueOrThrow({ where: { id: tenant } })).moduloPonto).toBe(false);
    });
    it(`${name}: espera desativação concorrente e nega leitura`, async () => {
      await db.restaurante.update({ where: { id: tenant }, data: { moduloPonto: true } });
      let release!: () => void;
      let locked!: () => void;
      const barrier = new Promise<void>((resolve) => { locked = resolve; });
      const hold = new Promise<void>((resolve) => { release = resolve; });
      const writer = db.$transaction(async (tx) => {
        await tx.restaurante.update({ where: { id: tenant }, data: { moduloPonto: false } });
        locked();
        await hold;
      }, { timeout: 15000 });
      await barrier;
      const service = new Service(db as any);
      const read = service.listar(tenant, undefined, { id: 1, role: 'ADMIN', restauranteId: tenant });
      try {
        // Confirma bloqueio real do SELECT FOR SHARE; sem sleeps nem corrida de temporização.
        const deadline = Date.now() + 8000;
        let blocked = false;
        while (Date.now() < deadline) {
          blocked = (await db.$queryRaw<{ blocked: boolean }[]>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%modulo_ponto%') AS blocked`)[0].blocked;
          if (blocked) break;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        expect(blocked).toBe(true);
      } finally { release(); await writer; }
      await expect(read).rejects.toBeInstanceOf(ForbiddenException);
    });
  }
});

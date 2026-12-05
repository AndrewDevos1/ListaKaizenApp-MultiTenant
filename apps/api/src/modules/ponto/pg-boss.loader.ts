import type { Prisma } from '@prisma/client';

export type PgBossInstance = {
  start(): Promise<unknown>;
  stop(): Promise<void>;
  createQueue(name: string, options?: object): Promise<void>;
  send(name: string, data?: object | null, options?: object): Promise<string | null>;
  cancel(name: string, id: string | string[], options?: object): Promise<{ affected: number }>;
  work(name: string, options: object, handler: (jobs: Array<{ id: string; data: unknown }>) => Promise<void>): Promise<string>;
  on(event: 'error', listener: (error: unknown) => void): unknown;
};

type PgBossModule = {
  PgBoss: new (options: object) => PgBossInstance;
  fromPrisma(tx: Prisma.TransactionClient): { executeSql(text: string, values?: unknown[]): Promise<{ rows: unknown[] }> };
};

let loaded: Promise<PgBossModule> | undefined;

export function loadPgBoss(): Promise<PgBossModule> {
  // CommonJS compilation rewrites import() to require(); preserve native ESM loading for pg-boss.
  const nativeImport = new Function('specifier', 'return import(specifier)') as (specifier: string) => Promise<PgBossModule>;
  loaded ??= nativeImport('pg-boss');
  return loaded;
}

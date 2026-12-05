import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import { loadPgBoss, PgBossInstance } from './pg-boss.loader';

export const INTERVALO_LEMBRETE_QUEUE = 'intervalo-lembrete';

@Injectable()
export class IntervaloLembreteQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IntervaloLembreteQueueService.name);
  private boss?: PgBossInstance;

  constructor(private readonly config: ConfigService) {}

  enabled() {
    return this.config.get<string>('INTERVALO_LEMBRETE_ENABLED') === 'true';
  }

  async onModuleInit() {
    if (!this.enabled()) return;
    if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('INTERVALO_LEMBRETE_ENABLED requer Node >= 22');
    const connectionString = this.config.get<string>('DATABASE_URL');
    if (!connectionString) throw new Error('DATABASE_URL é obrigatória para o lembrete de intervalo');
    const { PgBoss } = await loadPgBoss();
    this.boss = new PgBoss({ connectionString, schema: 'kaizen_intervalo', max: 3, useListenNotify: false, instanceHeartbeatSeconds: 10, superviseIntervalSeconds: 10 });
    this.boss.on('error', (error) => this.logger.error('Fila de lembrete indisponível', error instanceof Error ? error.stack : undefined));
    await this.boss.start();
    await this.boss.createQueue(INTERVALO_LEMBRETE_QUEUE, { retryLimit: 2, retryDelay: 5, expireInSeconds: 30, retentionSeconds: 120, deleteAfterSeconds: 86400 });
  }

  async onModuleDestroy() { await this.boss?.stop(); }

  async enqueue(tx: Prisma.TransactionClient, lembreteId: string, dueAt: Date, expiresAt: Date) {
    if (!this.enabled() || !this.boss) return null;
    const { fromPrisma } = await loadPgBoss();
    const seconds = Math.max(1, Math.ceil((expiresAt.getTime() - dueAt.getTime()) / 1000));
    return this.boss.send(INTERVALO_LEMBRETE_QUEUE, { lembreteId }, { id: lembreteId, db: fromPrisma(tx), startAfter: dueAt, retentionSeconds: seconds, retryLimit: 2, retryDelay: 5, expireInSeconds: 30, deleteAfterSeconds: 86400 });
  }

  async cancel(tx: Prisma.TransactionClient, lembreteId: string) {
    if (!this.enabled() || !this.boss) return;
    const { fromPrisma } = await loadPgBoss();
    await this.boss.cancel(INTERVALO_LEMBRETE_QUEUE, lembreteId, { db: fromPrisma(tx) });
  }
}

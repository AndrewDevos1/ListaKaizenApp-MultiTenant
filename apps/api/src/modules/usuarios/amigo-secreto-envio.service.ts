import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

// ponytail: somente simulação local; integração real requer autorização e contrato de confirmação antes de habilitar outro adaptador.
@Injectable()
export class SimulatedWhatsAppAdapter {
  async send(_recipient: unknown, _result: unknown): Promise<'SENT' | 'RETRY'> { return 'SENT'; }
}

type Actor = { id: number; role: string; restauranteId: number | null; impersonating?: boolean };
type Person = { id: string; name: string; phone: string };
type Edge = { giverId: string; receiverId: string };

@Injectable()
export class AmigoSecretoEnvioService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  constructor(private readonly prisma: PrismaService, private readonly adapter: SimulatedWhatsAppAdapter = new SimulatedWhatsAppAdapter()) {}

  onModuleInit() {
    this.timer = setInterval(() => { void this.tick().catch(() => { /* retry next tick; no private data in logs */ }); }, 5000);
    this.timer.unref?.();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  private async authorize(tenant: number, actor: Actor) {
    if (!Number.isInteger(tenant) || tenant <= 0 || !actor || actor.role !== UserRole.ADMIN || actor.restauranteId !== tenant || actor.impersonating) throw new ForbiddenException();
    if (!await this.prisma.restaurante.findFirst({ where: { id: tenant, ativo: true }, select: { id: true } })) throw new ForbiddenException();
  }

  async start(tenant: number, actor: Actor, id: number, input: { ownerConsent?: boolean; recipientConsentIds?: string[]; intervalSeconds?: number }) {
    await this.authorize(tenant, actor);
    if (!Number.isInteger(id) || id <= 0) throw new NotFoundException();
    const entry = await this.prisma.amigoSecreto.findFirst({ where: { id, restauranteId: tenant } });
    if (!entry) throw new NotFoundException();
    if (entry.status !== 'FINAL' || !entry.pairs) throw new ConflictException('Finalize o sorteio antes de confirmar a simulação.');
    const people = entry.participants as Person[];
    const edges = entry.pairs as Edge[];
    if (!input || Object.keys(input).some(key => !['ownerConsent', 'recipientConsentIds', 'intervalSeconds'].includes(key)) || input.ownerConsent !== true || !Array.isArray(input.recipientConsentIds) || new Set(input.recipientConsentIds).size !== people.length || !people.every(p => input.recipientConsentIds!.includes(p.id)) || edges.length !== people.length || !edges.every(e => people.some(p => p.id === e.giverId) && people.some(p => p.id === e.receiverId)) || (input.intervalSeconds !== undefined && (!Number.isInteger(input.intervalSeconds) || input.intervalSeconds < 60 || input.intervalSeconds > 3600))) throw new BadRequestException('Confirmações explícitas e intervalo de 60 a 3600 segundos obrigatórios.');
    try {
      await this.prisma.$transaction(async tx => {
        const envio = await tx.amigoSecretoEnvio.create({ data: { restauranteId: tenant, sorteioId: id, actorId: actor.id, intervalSeconds: input.intervalSeconds ?? 60 } });
        await tx.amigoSecretoEnvioItem.createMany({ data: people.map(p => ({ envioId: envio.id, restauranteId: tenant, sorteioId: id, giverId: p.id })) });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' || (error as { code?: string })?.code === 'P2002') throw new ConflictException('Simulação já confirmada para este sorteio.');
      throw error;
    }
    return this.status(tenant, actor, id);
  }

  async status(tenant: number, actor: Actor, id: number) {
    await this.authorize(tenant, actor);
    const envio = await this.prisma.amigoSecretoEnvio.findUnique({ where: { sorteioId: id } });
    if (!envio || envio.restauranteId !== tenant) throw new NotFoundException();
    const counts = await this.prisma.amigoSecretoEnvioItem.groupBy({ by: ['status'], where: { envioId: envio.id, restauranteId: tenant }, _count: { _all: true } });
    return { status: envio.status, intervalSeconds: envio.intervalSeconds, counts: Object.fromEntries(counts.map(row => [row.status, row._count._all])) };
  }

  async control(tenant: number, actor: Actor, id: number, action: 'pause' | 'resume' | 'cancel') {
    await this.authorize(tenant, actor);
    if (!['pause', 'resume', 'cancel'].includes(action)) throw new BadRequestException();
    const from = action === 'resume' ? 'PAUSED' : action === 'pause' ? 'RUNNING' : undefined;
    await this.prisma.$transaction(async tx => {
      const rows = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM amigo_secreto_envio WHERE sorteio_id = ${id} AND restaurante_id = ${tenant} FOR UPDATE`;
      if (!rows.length) throw new ConflictException('Transição indisponível.');
      const updated = await tx.amigoSecretoEnvio.updateMany({ where: { id: rows[0].id, status: from ?? { in: ['RUNNING', 'PAUSED'] } }, data: { status: action === 'pause' ? 'PAUSED' : action === 'resume' ? 'RUNNING' : 'CANCELLED' } });
      if (!updated.count) throw new ConflictException('Transição indisponível.');
      if (action === 'cancel') await tx.amigoSecretoEnvioItem.updateMany({ where: { sorteioId: id, restauranteId: tenant, status: 'PENDING' }, data: { status: 'CANCELLED' } });
    }, { timeout: 120000 });
    return this.status(tenant, actor, id);
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      // Claims are committed before the adapter call. An interrupted claim is AMBIGUOUS, never re-sent.
      await this.prisma.amigoSecretoEnvioItem.updateMany({ where: { status: 'IN_FLIGHT', claimedAt: { lt: new Date(Date.now() - 300000) } }, data: { status: 'AMBIGUOUS' } });
      const claimed = await this.prisma.$transaction(async tx => {
        const rows = await tx.$queryRaw<{ id: number; envio_id: number; sorteio_id: number; restaurante_id: number; giver_id: string; attempts: number }[]>`
          SELECT i.id, i.envio_id, i.sorteio_id, i.restaurante_id, i.giver_id, i.attempts
          FROM amigo_secreto_envio_item i JOIN amigo_secreto_envio e ON e.id = i.envio_id
          WHERE i.status = 'PENDING' AND e.status = 'RUNNING' AND e.next_at <= CURRENT_TIMESTAMP
          ORDER BY e.next_at, i.id LIMIT 1 FOR UPDATE OF i, e SKIP LOCKED`;
        const row = rows[0];
        if (!row) return null;
        await tx.amigoSecretoEnvioItem.update({ where: { id: row.id }, data: { status: 'IN_FLIGHT', claimedAt: new Date(), attempts: { increment: 1 } } });
        await tx.$executeRaw`UPDATE amigo_secreto_envio SET next_at = CURRENT_TIMESTAMP + interval_seconds * INTERVAL '1 second' WHERE id = ${row.envio_id}`;
        return row;
      });
      if (!claimed) return;
      try {
        // Same parent-row lock as control; claim remains committed before send.
        await this.prisma.$transaction(async tx => {
          const batch = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM amigo_secreto_envio WHERE id = ${claimed.envio_id} FOR UPDATE`;
          if (batch[0]?.status !== 'RUNNING') return;
          const item = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM amigo_secreto_envio_item WHERE id = ${claimed.id} FOR UPDATE`;
          if (item[0]?.status !== 'IN_FLIGHT') return;
          try {
            const event = await tx.amigoSecreto.findFirst({ where: { id: claimed.sorteio_id, restauranteId: claimed.restaurante_id, status: 'FINAL' } });
            const person = (event?.participants as Person[] | undefined)?.find(p => p.id === claimed.giver_id);
            const edge = (event?.pairs as Edge[] | undefined)?.find(e => e.giverId === claimed.giver_id);
            const receiver = (event?.participants as Person[] | undefined)?.find(p => p.id === edge?.receiverId);
            if (!person || !receiver) throw new Error('Invalid snapshot');
            const result = await this.adapter.send(person, { receiverName: receiver.name });
            await tx.amigoSecretoEnvioItem.updateMany({ where: { id: claimed.id, status: 'IN_FLIGHT' }, data: { status: result === 'SENT' ? 'SENT' : claimed.attempts + 1 >= 3 ? 'FAILED' : 'PENDING' } });
          } catch {
            // Unknown outcome: never retry automatically; provider may have accepted it.
            await tx.amigoSecretoEnvioItem.updateMany({ where: { id: claimed.id, status: 'IN_FLIGHT' }, data: { status: 'AMBIGUOUS' } });
          }
        }, { timeout: 120000 });
      } catch {
        // Transaction failure after dispatch: committed claim remains IN_FLIGHT, then AMBIGUOUS.
      }
    } finally { this.running = false; }
  }
}

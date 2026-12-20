import { INestApplication } from '@nestjs/common';
import { PrismaClient, UserRole } from '@prisma/client';
import { api, bearer, bootApp, login, mkTenant, mkUser } from './helpers/e2e-app';
import { AmigoSecretoEnvioService, SimulatedWhatsAppAdapter } from '../src/modules/usuarios/amigo-secreto-envio.service';

const url = process.env.TEST_DATABASE_URL;
const enabled = process.env.AMIGO263_HTTP === '1';
if (enabled && (!url || new URL(url).hostname !== '127.0.0.1' || !/^kaizen263_test$/.test(new URL(url).pathname.slice(1)) || !process.env.AMIGO263_PORT || new URL(url).port !== process.env.AMIGO263_PORT)) throw new Error('Somente banco sintético isolado kaizen263_test no contêiner próprio');
(enabled ? describe : describe.skip)('PoC #263 HTTP/PostgreSQL isolado', () => {
  let app: INestApplication, db: PrismaClient, worker: AmigoSecretoEnvioService;
  let a: number, b: number, adminA: string, adminB: string, collaborator: string, root: string, id: number;
  const path = '/api/v1/admin/amigo-secreto';
  const people = ['Ana', 'Beto', 'Caio'].map((name, i) => ({ id: String(i), name, phone: `1198765000${i}` }));
  const consent = { ownerConsent: true, recipientConsentIds: people.map(p => p.id) };
  beforeAll(async () => {
    ({ app, prisma: db } = await bootApp());
    worker = app.get(AmigoSecretoEnvioService);
    worker.onModuleDestroy(); // controlled synthetic clock: no background dispatch
    await db.amigoSecretoEnvioItem.deleteMany(); await db.amigoSecretoEnvio.deleteMany(); // exclusive disposable fixture only
    a = (await mkTenant(db, 'PoC 263 A')).id; b = (await mkTenant(db, 'PoC 263 B')).id;
    const ua = await mkUser(db, 'Admin A 263', UserRole.ADMIN, a);
    const ub = await mkUser(db, 'Admin B 263', UserRole.ADMIN, b);
    const uc = await mkUser(db, 'Colaborador 263', UserRole.COLLABORATOR, a);
    const ur = await mkUser(db, 'Root 263', UserRole.SUPER_ADMIN, null);
    [adminA, adminB, collaborator, root] = await Promise.all([login(app, ua.email), login(app, ub.email), login(app, uc.email), login(app, ur.email)]);
  });
  afterAll(async () => { await app?.close(); await db?.$disconnect(); });
  it('não cria fila no sorteio; bloqueia consentimento incompleto, tenant e papéis', async () => {
    id = (await api(app).post(path).set(bearer(adminA)).send({ name: 'Sintético', countryCode: '55', mode: 'secret', participants: people, fixed: [] }).expect(201)).body.id;
    await api(app).post(`${path}/${id}/draw`).set(bearer(adminA)).expect(201);
    await api(app).post(`${path}/${id}/envio`).set(bearer(adminA)).send(consent).expect(409);
    await api(app).post(`${path}/${id}/finalize`).set(bearer(adminA)).expect(201);
    expect(await db.amigoSecretoEnvio.count({ where: { sorteioId: id } })).toBe(0);
    await api(app).post(`${path}/${id}/envio`).set(bearer(adminA)).send({ ...consent, recipientConsentIds: ['0'] }).expect(400);
    await api(app).post(`${path}/${id}/envio`).set(bearer(adminA)).send({ ...consent, intervalSeconds: 59 }).expect(400);
    await api(app).post(`${path}/${id}/envio`).set(bearer(adminB)).send(consent).expect(404);
    await api(app).post(`${path}/${id}/envio`).set(bearer(collaborator)).send(consent).expect(403);
    await api(app).post(`${path}/${id}/envio`).set(bearer(root)).send(consent).expect(403);
    await api(app).post(`${path}/${id}/envio`).send(consent).expect(401);
    expect(await db.amigoSecretoEnvio.count({ where: { sorteioId: id } })).toBe(0);
  });
  it('persistência, intervalo, pausa, retomada, cancelamento e privacidade', async () => {
    const started = await api(app).post(`${path}/${id}/envio`).set(bearer(adminA)).send(consent).expect(201);
    expect(started.body).toEqual({ status: 'RUNNING', mode: 'SIMULATED', account: null, intervalSeconds: 60, counts: { PENDING: 3 } });
    await api(app).post(`${path}/${id}/envio`).set(bearer(adminA)).send(consent).expect(409);
    await api(app).get(`${path}/${id}/envio`).set(bearer(adminB)).expect(404);
    await api(app).get(`${path}/${id}/envio`).set(bearer(collaborator)).expect(403);
    await worker.tick();
    expect((await api(app).get(`${path}/${id}/envio`).set(bearer(adminA)).expect(200)).body.counts).toEqual({ SENT: 1, PENDING: 2 });
    const batch = await db.amigoSecretoEnvio.findUniqueOrThrow({ where: { sorteioId: id } });
    expect(batch.nextAt.getTime() - Date.now()).toBeGreaterThan(55000);
    await worker.tick();
    expect(await db.amigoSecretoEnvioItem.count({ where: { sorteioId: id, status: 'SENT' } })).toBe(1);
    await api(app).post(`${path}/${id}/envio/pause`).set(bearer(adminA)).expect(201);
    await db.amigoSecretoEnvio.update({ where: { sorteioId: id }, data: { nextAt: new Date(0) } });
    await worker.tick();
    expect(await db.amigoSecretoEnvioItem.count({ where: { sorteioId: id, status: 'SENT' } })).toBe(1);
    await api(app).post(`${path}/${id}/envio/resume`).set(bearer(adminA)).expect(201);
    await worker.tick();
    expect(await db.amigoSecretoEnvioItem.count({ where: { sorteioId: id, status: 'SENT' } })).toBe(2);
    const sent = await db.amigoSecretoEnvioItem.findFirstOrThrow({ where: { sorteioId: id, status: 'SENT' } });
    const fields = JSON.stringify(sent);
    expect(fields).not.toContain('1198765000'); expect(fields).not.toContain('receiverId');
    await api(app).post(`${path}/${id}/envio/cancel`).set(bearer(adminA)).expect(201);
    expect(await db.amigoSecretoEnvioItem.count({ where: { sorteioId: id, status: 'CANCELLED' } })).toBe(1);
    await api(app).post(`${path}/${id}/envio/resume`).set(bearer(adminA)).expect(409);
  });
  it.each(['pause', 'cancel'] as const)('%s aguarda envio ativo antes de confirmar e impede novo send', async action => {
    const adapter = app.get(SimulatedWhatsAppAdapter);
    const original = adapter.send;
    let entered!: () => void, release!: () => void;
    const sending = new Promise<void>(resolve => { entered = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    let sends = 0;
    adapter.send = async () => { sends++; entered(); await gate; return 'SENT'; };
    try {
      const raceId = (await api(app).post(path).set(bearer(adminA)).send({ name: 'Concorrência', countryCode: '55', mode: 'secret', participants: people, fixed: [] }).expect(201)).body.id;
      await api(app).post(`${path}/${raceId}/draw`).set(bearer(adminA)).expect(201);
      await api(app).post(`${path}/${raceId}/finalize`).set(bearer(adminA)).expect(201);
      await api(app).post(`${path}/${raceId}/envio`).set(bearer(adminA)).send(consent).expect(201);
      const otherId = (await api(app).post(path).set(bearer(adminA)).send({ name: 'Outra fila', countryCode: '55', mode: 'secret', participants: people, fixed: [] }).expect(201)).body.id;
      await api(app).post(`${path}/${otherId}/draw`).set(bearer(adminA)).expect(201);
      await api(app).post(`${path}/${otherId}/finalize`).set(bearer(adminA)).expect(201);
      await api(app).post(`${path}/${otherId}/envio`).set(bearer(adminA)).send(consent).expect(201);
      const tick = worker.tick();
      await sending;
      let confirmed = false;
      const control = api(app).post(`${path}/${raceId}/envio/${action}`).set(bearer(adminA)).then(response => { confirmed = true; return response; });
      let blocked = false;
      for (let n = 0; n < 200 && !blocked; n++) {
        const rows = await db.$queryRaw<{ blocked: bigint }[]>`SELECT count(*) AS blocked FROM pg_stat_activity WHERE query LIKE '%SELECT id FROM amigo_secreto_envio WHERE sorteio_id%' AND cardinality(pg_blocking_pids(pid)) > 0`;
        blocked = rows[0].blocked > 0n;
        if (!blocked) await new Promise(resolve => setTimeout(resolve, 10));
      }
      expect(blocked).toBe(true);
      expect(confirmed).toBe(false);
      await api(app).post(`${path}/${otherId}/envio/pause`).set(bearer(adminA)).expect(201);
      expect(confirmed).toBe(false);
      release();
      await tick;
      expect((await control).status).toBe(201);
      expect(await db.amigoSecretoEnvioItem.count({ where: { sorteioId: raceId, status: 'SENT' } })).toBe(1);
      await db.amigoSecretoEnvio.update({ where: { sorteioId: raceId }, data: { nextAt: new Date(0) } });
      await worker.tick();
      expect(sends).toBe(1);
    } finally { release?.(); adapter.send = original; }
  });
  it('retry limitado somente quando adaptador confirma ausência de entrega; exceção vira ambígua', async () => {
    const adapter = app.get(SimulatedWhatsAppAdapter);
    const original = adapter.send.bind(adapter);
    let attempts = 0;
    adapter.send = async () => { attempts++; return 'RETRY'; };
    try {
      const retryId = (await api(app).post(path).set(bearer(adminA)).send({ name: 'Retry', countryCode: '55', mode: 'secret', participants: people, fixed: [] }).expect(201)).body.id;
      await api(app).post(`${path}/${retryId}/draw`).set(bearer(adminA)).expect(201);
      await api(app).post(`${path}/${retryId}/finalize`).set(bearer(adminA)).expect(201);
      await api(app).post(`${path}/${retryId}/envio`).set(bearer(adminA)).send(consent).expect(201);
      const row = await db.amigoSecretoEnvioItem.findFirstOrThrow({ where: { sorteioId: retryId }, orderBy: { id: 'asc' } });
      for (let n = 0; n < 3; n++) {
        await db.amigoSecretoEnvio.update({ where: { sorteioId: retryId }, data: { nextAt: new Date(0) } });
        await worker.tick();
      }
      expect((await db.amigoSecretoEnvioItem.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('FAILED');
      expect(attempts).toBe(3);
      adapter.send = async () => { throw new Error('unknown outcome'); };
      await db.amigoSecretoEnvio.update({ where: { sorteioId: retryId }, data: { nextAt: new Date(0) } });
      await worker.tick();
      expect(await db.amigoSecretoEnvioItem.count({ where: { sorteioId: retryId, status: 'AMBIGUOUS' } })).toBe(1);
    } finally { adapter.send = original; }
  });
  it('recuperação ambígua não reenviada após reinício do worker', async () => {
    const next = (await api(app).post(path).set(bearer(adminA)).send({ name: 'Recuperação', countryCode: '55', mode: 'secret', participants: people, fixed: [] }).expect(201)).body.id;
    await api(app).post(`${path}/${next}/draw`).set(bearer(adminA)).expect(201);
    await api(app).post(`${path}/${next}/finalize`).set(bearer(adminA)).expect(201);
    await api(app).post(`${path}/${next}/envio`).set(bearer(adminA)).send(consent).expect(201);
    const row = await db.amigoSecretoEnvioItem.findFirstOrThrow({ where: { sorteioId: next } });
    await db.amigoSecretoEnvioItem.update({ where: { id: row.id }, data: { status: 'IN_FLIGHT', attempts: 1, claimedAt: new Date(0) } });
    await worker.tick();
    expect((await db.amigoSecretoEnvioItem.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('AMBIGUOUS');
    await worker.tick();
    expect((await db.amigoSecretoEnvioItem.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('AMBIGUOUS');
  });
});

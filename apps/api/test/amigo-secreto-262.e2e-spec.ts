import { INestApplication } from '@nestjs/common';
import { PrismaClient, UserRole } from '@prisma/client';
import { api, bearer, bootApp, login, mkTenant, mkUser } from './helpers/e2e-app';

const url = process.env.TEST_DATABASE_URL;
const enabled = process.env.AMIGO262_HTTP === '1';
if (enabled && (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).port !== '59880' || new URL(url).pathname !== '/amigo262_test')) throw new Error('Somente banco sintético exclusivo amigo262:59880');
(enabled ? describe : describe.skip)('amigo secreto #262 HTTP/PostgreSQL', () => {
  let app: INestApplication, db: PrismaClient;
  let a: number, b: number, adminA: string, adminB: string, collaborator: string, root: string;
  const path = '/api/v1/admin/amigo-secreto';
  const people = ['Ana', 'Beto', 'Caio'].map((name, i) => ({ id: String(i), name, phone: `1198765000${i}` }));
  const draft = { name: 'Equipe', countryCode: '55', mode: 'secret', participants: people, fixed: [{ giverId: '0', receiverId: '1' }] };
  beforeAll(async () => {
    ({ app, prisma: db } = await bootApp());
    a = (await mkTenant(db, 'Amigo 262 A')).id; b = (await mkTenant(db, 'Amigo 262 B')).id;
    const ua = await mkUser(db, 'Admin A 262', UserRole.ADMIN, a);
    const ub = await mkUser(db, 'Admin B 262', UserRole.ADMIN, b);
    const uc = await mkUser(db, 'Colaborador 262', UserRole.COLLABORATOR, a);
    const ur = await mkUser(db, 'Root 262', UserRole.SUPER_ADMIN, null);
    [adminA, adminB, collaborator, root] = await Promise.all([login(app, ua.email), login(app, ub.email), login(app, uc.email), login(app, ur.email)]);
  });
  afterAll(async () => { await app?.close(); await db?.$disconnect(); });
  it('fluxo A, sigilo, finalização, revelação auditada e imutabilidade', async () => {
    const created = await api(app).post(path).set(bearer(adminA)).send(draft).expect(201);
    const id = created.body.id;
    expect(created.body).not.toHaveProperty('pairs');
    const drawn = await api(app).post(`${path}/${id}/draw`).set(bearer(adminA)).expect(201);
    expect(drawn.body).not.toHaveProperty('pairs');
    const reopened = await api(app).get(`${path}/${id}`).set(bearer(adminA)).expect(200);
    expect(reopened.body).toMatchObject({ drawn: true, status: 'DRAFT' });
    expect(reopened.body).not.toHaveProperty('pairs');
    const listed = await api(app).get(path).set(bearer(adminA)).expect(200);
    expect(listed.body[0]).not.toHaveProperty('pairs');
    await api(app).post(`${path}/${id}/reveal`).set(bearer(adminA)).expect(404);
    await api(app).put(`${path}/${id}`).set(bearer(adminB)).send(draft).expect(404);
    await api(app).post(`${path}/${id}/draw`).set(bearer(adminB)).expect(404);
    await api(app).post(`${path}/${id}/finalize`).set(bearer(adminB)).expect(404);
    expect((await api(app).get(`${path}/${id}`).set(bearer(adminA)).expect(200)).body).not.toHaveProperty('pairs');
    await api(app).post(`${path}/${id}/finalize`).set(bearer(adminA)).expect(201);
    await api(app).put(`${path}/${id}`).set(bearer(adminA)).send(draft).expect(409);
    await api(app).post(`${path}/${id}/draw`).set(bearer(adminA)).expect(409);
    await api(app).get(`${path}/${id}/pairs`).set(bearer(adminA)).expect(404);
    const revealed = await api(app).post(`${path}/${id}/reveal`).set(bearer(adminA)).expect(201);
    expect(revealed.body.pairs).toHaveLength(3);
    expect(revealed.body.pairs).toContainEqual({ giverId: '0', receiverId: '1' });
    expect(await db.amigoSecretoRevelacao.count({ where: { sorteioId: id, actorId: (await db.amigoSecreto.findUniqueOrThrow({ where: { id } })).actorId } })).toBe(1);
    for (const token of [adminB, collaborator, root]) {
      await api(app).get(`${path}/${id}`).set(bearer(token)).expect(token === adminB ? 404 : 403);
      await api(app).post(`${path}/${id}/reveal`).set(bearer(token)).expect(token === adminB ? 404 : 403);
    }
    await api(app).get(`${path}/${id}?restauranteId=${b}`).set(bearer(adminA)).expect(200);
    await api(app).get(`${path}/${id}`).expect(401);
  });
  it('rascunho manual editável mantém ciclo e bloqueia edição após finalizar', async () => {
    const created = await api(app).post(path).set(bearer(adminA)).send({ ...draft, mode: 'manual', fixed: [] }).expect(201);
    const id = created.body.id;
    const reversed = [...people].reverse();
    await api(app).put(`${path}/${id}`).set(bearer(adminA)).send({ ...draft, mode: 'manual', fixed: [], participants: reversed }).expect(200);
    const drawn = await api(app).post(`${path}/${id}/draw`).set(bearer(adminA)).expect(201);
    expect(drawn.body.pairs).toEqual([{ giverId: '2', receiverId: '1' }, { giverId: '1', receiverId: '0' }, { giverId: '0', receiverId: '2' }]);
    expect((await api(app).get(`${path}/${id}/pairs`).set(bearer(adminA)).expect(200)).body.pairs).toEqual(drawn.body.pairs);
    await api(app).get(`${path}/${id}/pairs`).set(bearer(adminB)).expect(404);
    await api(app).post(`${path}/${id}/finalize`).set(bearer(adminA)).expect(201);
    await api(app).put(`${path}/${id}`).set(bearer(adminA)).send(draft).expect(409);
    expect((await api(app).get(`${path}/${id}`).set(bearer(adminA)).expect(200)).body).not.toHaveProperty('pairs');
  });
  it('tenant B só lista próprios sorteios e restrições inviáveis não persistem', async () => {
    expect((await api(app).get(path).set(bearer(adminB)).expect(200)).body).toEqual([]);
    await api(app).post(path).set(bearer(adminA)).send({ ...draft, unexpected: people }).expect(400);
    await api(app).post(path).set(bearer(adminA)).send({ ...draft, participants: [{ ...people[0], extraneous: 'hidden' }, people[1], people[2]] }).expect(400);
    await api(app).post(path).set(bearer(adminA)).send({ ...draft, fixed: [{ giverId: '0', receiverId: '1' }, { giverId: '1', receiverId: '0' }] }).expect(400);
    await api(app).post(path).set(bearer(adminA)).send({ ...draft, participants: [{ ...people[0], employeeId: 999999 }, people[1], people[2]] }).expect(400);
  });
});

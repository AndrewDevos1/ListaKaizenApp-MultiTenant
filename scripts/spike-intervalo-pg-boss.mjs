// Spike inicial INT-01 — não integra a aplicação. Executar só em DB Docker descartável.
// Copiar este arquivo para diretório temporário e instalar pg-boss na versão avaliada.
// Ex.: npm install --save-exact pg-boss@12.41.0 ; node spike-intervalo-pg-boss.mjs
// INT_SPIKE_DATABASE_URL deve apontar para banco kaizen_int_spike_* e host loopback.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { PgBoss } from 'pg-boss';

const url = new URL(process.env.INT_SPIKE_DATABASE_URL ?? '');
assert.ok(['postgres:', 'postgresql:'].includes(url.protocol));
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
assert.match(url.pathname, /^\/kaizen_int_spike_[a-z0-9_]+$/);
assert.equal(url.search, '', 'Use URL PG direta; sem parâmetros de override');
assert.ok(!process.env.DATABASE_URL || process.env.DATABASE_URL !== url.href,
  'Não reutilize a conexão habitual da aplicação');
const schema = 'int_spike_' + randomUUID().replace(/-/g, '').slice(0, 12);
const queue = 'intervalo-spike';
const make = () => new PgBoss({ connectionString: url.href, schema, max: 3 });
const instances = [];
const seen = new Map();
let notBefore = 0;
const worker = async jobs => {
  for (const job of jobs) {
    const key = job.data.case;
    const attempts = (seen.get(key)?.attempts ?? 0) + 1;
    seen.set(key, { attempts, at: Date.now() });
    if (key === 'retry' && attempts === 1) throw new Error('synthetic transient failure');
    if (key === 'delayed') assert.ok(Date.now() >= notBefore);
  }
};
try {
  const a = make(); instances.push(a);
  a.on('error', err => console.error('worker error:', err.message));
  await a.start();
  await a.createQueue(queue);
  notBefore = Date.now() + 7000;
  const delayedId = await a.send(queue, { case: 'delayed' }, { startAfter: new Date(notBefore) });
  assert.ok(delayedId);
  const cancelledId = await a.send(queue, { case: 'cancelled' }, { startAfter: new Date(notBefore) });
  assert.ok(cancelledId);
  await a.cancel(queue, cancelledId);
  const retryId = await a.send(queue, { case: 'retry' }, { retryLimit: 2, retryDelay: 1 });
  assert.ok(retryId);
  await a.stop(); // reinício gracioso antes do prazo
  instances.pop();
  const b = make(), c = make(); instances.push(b, c);
  for (const instance of [b, c]) {
    instance.on('error', err => console.error('worker error:', err.message));
    await instance.start();
    await instance.work(queue, worker);
  }
  const deadline = Date.now() + 35_000;
  while (Date.now() < deadline && (!seen.has('delayed') || (seen.get('retry')?.attempts ?? 0) < 2)) await wait(250);
  await wait(3000);
  assert.equal(seen.get('delayed')?.attempts, 1);
  assert.ok(seen.get('delayed').at >= notBefore);
  assert.equal(seen.has('cancelled'), false);
  assert.equal(seen.get('retry')?.attempts, 2);
  console.log(JSON.stringify({ result: 'PASS_INITIAL_SPIKE', schema, delayedMs: seen.get('delayed').at - notBefore, attempts: seen.get('retry').attempts, cancelledNotRun: true }));
  // Ainda testar crash abrupto, transação Prisma 6, expiração e persistência do domínio.
} finally {
  for (const instance of instances.reverse()) await instance.stop().catch(err => console.error('stop:', err.message));
  // Não excluir banco ou schema automaticamente; Hermes verifica identidade e faz cleanup do laboratório.
}

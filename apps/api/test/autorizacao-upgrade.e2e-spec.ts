import { execFileSync } from 'child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'fs';
import { join, resolve } from 'path';
import { PrismaClient, UserRole } from '@prisma/client';
import { api, bearer, bootApp, login, mkTenant, mkUser } from './helpers/e2e-app';
import { isDisposableTestDatabaseUrl } from './disposable-test-db';

// This test alone owns authz247_upgrade_test. Never use an ambient DATABASE_URL.
const url = process.env.TEST_DATABASE_URL;
const enabled = process.env.AUTHZ247_UPGRADE === '1';
if (enabled && (!isDisposableTestDatabaseUrl(url) || new URL(url!).pathname !== '/authz247_upgrade_test' || new URL(url!).port !== '55495')) {
  throw new Error('Upgrade exige banco exclusivo authz247_upgrade_test no PostgreSQL local porta 55495');
}
const migration = '20261217020000_autorizacao_concessoes';
const project = resolve(__dirname, '..');
const prismaBin = resolve(project, '..', '..', 'node_modules', 'prisma', 'build', 'index.js');
const migrate = (schema: string, command: 'deploy' | 'status') =>
  execFileSync(process.execPath, [prismaBin, 'migrate', command, '--schema', schema], {
    cwd: project, env: { ...process.env, DATABASE_URL: url! }, encoding: 'utf8', stdio: 'pipe', timeout: 180_000,
  });

(enabled ? describe : describe.skip)('upgrade #247 on existing synthetic PostgreSQL fixture', () => {
  it('preserves old tenant/users/content, installs grants once and enforces HTTP isolation', async () => {
    const db = new PrismaClient({ datasources: { db: { url: url! } } });
    let app: Awaited<ReturnType<typeof bootApp>>['app'] | undefined;
    let served: PrismaClient | undefined;
    const scratch = mkdtempSync(join(process.env.TMPDIR || process.cwd(), 'authz247-migrations-'));
    try {
      await db.$connect();
      const [{ name, port }] = await db.$queryRaw<{ name: string; port: number }[]>`SELECT current_database() AS name, inet_server_port() AS port`;
      if (name !== 'authz247_upgrade_test' || port !== 5432) throw new Error('Identidade do banco descartável não confere');
      const source = join(project, 'prisma', 'migrations');
      const staged = join(scratch, 'migrations');
      for (const dir of readdirSync(source)) if (dir !== migration) cpSync(join(source, dir), join(staged, dir), { recursive: true });
      const schema = join(scratch, 'schema.prisma');
      cpSync(join(project, 'prisma', 'schema.prisma'), schema);
      migrate(schema, 'deploy');
      expect(await db.$queryRaw<{ exists: string | null }[]>`SELECT to_regclass('public.autorizacao_concessoes')::text AS exists`).toEqual([{ exists: null }]);

      // Representative already-existing tenant, users and historical point content.
      const tenantA = await mkTenant(db, 'Upgrade A');
      const tenantB = await mkTenant(db, 'Upgrade B');
      const user = await mkUser(db, 'Upgrade Worker', UserRole.COLLABORATOR, tenantA.id);
      const foreign = await mkUser(db, 'Upgrade Foreign', UserRole.COLLABORATOR, tenantB.id);
      const entry = await db.registroPonto.create({ data: {
        restauranteId: tenantA.id, usuarioId: user.id, tipo: 'ENTRADA',
        registradoEm: new Date('2026-11-04T11:00:00Z'), dataOperacional: new Date('2026-11-04T00:00:00Z'),
      } });
      const before = await db.usuario.findUniqueOrThrow({ where: { id: user.id } });
      migrate(join(project, 'prisma', 'schema.prisma'), 'deploy');
      migrate(join(project, 'prisma', 'schema.prisma'), 'deploy');
      expect(migrate(join(project, 'prisma', 'schema.prisma'), 'status')).toMatch(/up to date|applied/i);
      expect(await db.usuario.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({
        senha: before.senha, restauranteId: tenantA.id, ativo: before.ativo,
      });
      expect(await db.registroPonto.findUniqueOrThrow({ where: { id: entry.id } })).toMatchObject({
        usuarioId: user.id, restauranteId: tenantA.id, registradoEm: entry.registradoEm,
      });
      expect(await db.autorizacaoConcessao.count()).toBe(0); // no implicit grant backfill
      ({ app, prisma: served } = await bootApp());
      const token = await login(app, user.email);
      await api(app).get('/api/v1/collaborator/espelho-ponto?competencia=2026-11').set(bearer(token)).expect(200);
      await api(app).get(`/api/v1/collaborator/espelho-ponto?competencia=2026-11&usuarioId=${foreign.id}`).set(bearer(token)).expect(403);
      await expect(db.autorizacaoConcessao.create({ data: {
        principalId: user.id, restauranteId: tenantB.id, acao: 'PONTO_ESPELHO_LER', escopo: 'PROPRIO',
      } })).rejects.toThrow();
      expect(await db.autorizacaoConcessao.count()).toBe(0);
    } finally {
      await app?.close();
      await served?.$disconnect();
      await db.$disconnect();
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 300_000);
});

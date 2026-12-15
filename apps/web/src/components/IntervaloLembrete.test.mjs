import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../', import.meta.url);
const read = path => fs.readFileSync(new URL(path, root), 'utf8');

test('layout mantém alerta global nas rotas collaborator', () => {
  const source = read('app/collaborator/layout.tsx');
  assert.match(source, /IntervaloLembreteProvider/);
  assert.match(source, /IntervaloLembreteBanner/);
});

test('provider reconcilia somente statuses elegíveis e invalida identidade stale', () => {
  const source = read('contexts/IntervaloLembreteContext.tsx');
  assert.match(source, /type Lembrete = \{ id: string;/);
  assert.match(source, /usePonto\(identidadeLocal\)/);
  assert.match(source, /\/v1\/collaborator\/ponto\/intervalo\/lembrete/);
  for (const status of ['PENDENTE', 'PROCESSANDO', 'ACEITO_PROVEDOR']) assert.match(source, new RegExp(status));
  assert.doesNotMatch(source, /status === ['"]ATIVO['"]/);
  assert.match(source, /subscriptionId/);
  assert.match(source, /user\?\.id/);
  assert.match(source, /tenantId/);
  assert.match(source, /visibilitychange/);
  assert.match(source, /focus/);
  assert.match(source, /online/);
  assert.match(source, /pathname/);
  assert.match(source, /sessionStorage/);
  assert.match(source, /intervalo-local:\$\{identidadeLocal\}:\$\{pausaId\}:\$\{ponto\.status\?\.ultimoRegistro\?\.versao/);
  assert.doesNotMatch(source, /intervalo-local:\$\{identidade\}:\$\{pausaId\}/);
  assert.match(source, /serverNow/);
  assert.doesNotMatch(source, /if \(identityRef\.current !== identidade\)/);
  assert.doesNotMatch(source, /lembrete && sessionStorage\.getItem/);
});

test('push atualiza identidade somente em effect e cerca busy por revisão', () => {
  const source = read('hooks/usePushNotifications.ts');
  assert.doesNotMatch(source, /const currentUser = useRef\(user\);\s*currentUser\.current = user;/);
  assert.match(source, /useEffect\(\(\) => \{\s*currentUser\.current = user;\s*revision\.current\+\+/);
  assert.match(source, /busyRevision\.current === operationRevision/);
});

test('provider cerca limpeza sem identidade por geração e identidade capturadas', () => {
  const source = read('contexts/IntervaloLembreteContext.tsx');
  assert.doesNotMatch(source, /if \(!user\?\.id \|\| !subscriptionId \|\| user\.impersonating\) \{ setLembrete\(null\); return; \}/);
  assert.match(source, /atual === generation\.current && chave === identityRef\.current/);
});

test('usePonto invalida identidade em effect e protege operação por generation', () => {
  const source = read('app/collaborator/ponto/usePonto.ts');
  assert.doesNotMatch(source, /if \(identityRef\.current !== identityKey\)/);
  assert.match(source, /const atual = \+\+generation\.current;[\s\S]*api\.post/);
  assert.match(source, /atual === generation\.current/);
  assert.match(source, /ocupadoGeneration\.current === atual/);
});

test('alerta global mantém retorno manual, modal acessível e movimento reduzido', () => {
  const source = read('components/IntervaloLembreteBanner.tsx');
  const css = read('components/IntervaloLembreteBanner.module.css');
  assert.match(source, /Seu intervalo acabou/);
  assert.match(source, /Falta 1 minuto para voltar/);
  assert.match(source, /Entendi/);
  assert.match(source, /Ir para Meu Ponto/);
  assert.doesNotMatch(source, /registrar\('RETORNO'\)/);
  assert.match(source, /aria-labelledby="intervalo-alerta-titulo"/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /@media \(max-width:/);
});

test('página e card escolhem dueAt confirmado sem substituir referência administrativa', () => {
  for (const path of ['app/collaborator/ponto/page.tsx', 'app/collaborator/ponto/PontoCard.tsx']) {
    const source = read(path);
    assert.match(source, /useIntervaloLembrete/);
    assert.match(source, /dueAt/);
  }
  assert.match(read('app/collaborator/ponto/page.tsx'), /Referência administrativa/);
});

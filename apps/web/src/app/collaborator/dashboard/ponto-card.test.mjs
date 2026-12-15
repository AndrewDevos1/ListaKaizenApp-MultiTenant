import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const dashboard = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');
const card = readFileSync(new URL('../ponto/PontoCard.tsx', import.meta.url), 'utf8');
const page = readFileSync(new URL('../ponto/page.tsx', import.meta.url), 'utf8');

test('Provider global possui a única chamada usePonto; página e card consomem contexto', () => {
  const provider = readFileSync(new URL('../../../contexts/IntervaloLembreteContext.tsx', import.meta.url), 'utf8');
  assert.equal([provider, card, page].join('\n').match(/\busePonto\(/g)?.length, 1);
  assert.match(provider, /const ponto = usePonto\(identidadeLocal\)/);
  for (const source of [card, page]) {
    assert.match(source, /const \{[^}]*ponto[^}]*\} = useIntervaloLembrete\(\)/);
    assert.doesNotMatch(source, /import \{[^}]*\busePonto\b[^}]*\} from/);
  }
  for (const source of [card, page]) {
    assert.doesNotMatch(source, /api\.(?:get|post).*\/v1\/collaborator\/ponto\/(?:status|registrar)/s);
    assert.doesNotMatch(source, /useRef\((?:false|0)\).*ocupado|const \[status, setStatus\]|const \[registrando, setRegistrando\]/s);
  }
});

test('card é prioritário e exige módulo de ponto explicitamente ativo', () => {
  assert.match(dashboard, /user\?\.modulos\?\.moduloPonto === true/);
  assert.doesNotMatch(dashboard, /moduloPonto !== false/);
  assert.ok(dashboard.indexOf('<PontoCard') < dashboard.indexOf('widgetsGrid'));
});

test('listas independem de Funcionários; ponto exige seu módulo', () => {
  assert.match(dashboard, /const enabled = !!user/);
  assert.doesNotMatch(dashboard, /moduloFuncionarios/);
  assert.match(dashboard, /moduloPonto === true/);
});

test('renderiza uma única ação primária pela prioridade RETORNO, PAUSA, ENTRADA, SAIDA', () => {
  assert.match(card, /\['RETORNO', 'PAUSA', 'ENTRADA', 'SAIDA'\]/);
  assert.doesNotMatch(card, /tiposDisponiveis\.map/);
  assert.match(card, /Confirmar saída/);
});

test('confirmação de SAIDA revalida carregamento, conexão e permissão corrente', () => {
  assert.match(card, /ponto\.loading\s*\|\|\s*ponto\.registrando\s*\|\|\s*!ponto\.online/);
  assert.match(card, /tiposDisponiveis\.includes\('SAIDA'\)/);
  assert.match(card, /if\s*\([^)]*loading[^)]*!ponto\.online[^)]*includes\('SAIDA'\)/s);
});

test('requisições assíncronas usam identidade mutável, geração e midpoint do relógio', () => {
  const hook = readFileSync(new URL('../ponto/usePonto.ts', import.meta.url), 'utf8');
  const provider = readFileSync(new URL('../../../contexts/IntervaloLembreteContext.tsx', import.meta.url), 'utf8');
  for (const source of [hook, provider]) {
    assert.match(source, /identityRef|identidadeRef/);
    assert.match(source, /generation|geracao/);
  }
  assert.match(provider, /requestStart|inicioRequest|inicioRequisicao/);
  assert.match(provider, /requestEnd|fimRequest|fimRequisicao/);
  assert.match(provider, /\(\s*(?:requestStart|inicioRequest|inicioRequisicao)\s*\+\s*(?:requestEnd|fimRequest|fimRequisicao)\s*\)\s*\/\s*2/);
});

test('módulo ausente não renderiza card', () => {
  assert.doesNotMatch(dashboard, /moduloPonto !== false/);
});

test('card oferece estado seguro, detalhes, offline e confirmação de saída', () => {
  assert.match(card, /tiposDisponiveis/);
  assert.match(card, /Conexão indisponível/);
  assert.match(card, /Confirmar saída/);
  assert.match(card, /\/collaborator\/ponto/);
  assert.match(card, /Somente o horário confirmado pelo servidor/);
});

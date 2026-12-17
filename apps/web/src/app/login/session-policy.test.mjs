import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
test('login não oferece override da sessão e mantém salvar e-mail', () => {
  const login = read('./page.tsx');
  assert.doesNotMatch(login, /Sessão neste dispositivo|tipoSessao|login\(email, senha,|inatividade|Nunca sair/);
  assert.match(login, /Salvar email/);
  assert.match(login, /Esqueci minha senha/);
});
test('somente administrador configura duração e nenhum perfil recebe controle pessoal', () => {
  const settings = read('../../components/SessionSettings.tsx');
  assert.doesNotMatch(settings, /'pessoal'|Neste dispositivo/);
  assert.match(settings, /user\.role === 'ADMIN'/);
  assert.match(settings, /172800/);
  assert.match(settings, /120 dias/);
});

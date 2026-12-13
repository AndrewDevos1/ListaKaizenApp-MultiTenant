import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
test('cadastro bloqueado por padrão até aprovação jurídica; contrato inclui aceite versionado', () => {
  const page = read('./page.tsx');
  const client = read('../../lib/restaurant-registration.ts');
  assert.match(page, /NEXT_PUBLIC_LEGAL_APPROVED.*=== 'true'/);
  assert.match(page, /acceptedTerms/);
  assert.match(page, /Aceito os Termos de Uso e declaro ciência da Política de Privacidade/);
  assert.match(page, /href="\/terms"/);
  assert.match(page, /href="\/privacy"/);
  assert.match(client, /2026-12-13-draft-1/);
  assert.match(page, /telefone/);
  assert.match(page, /showPassword/);
});
test('perfil opcional acessível após login e pela configuração', () => {
  assert.match(read('../login/page.tsx'), /\/admin\/restaurante-perfil\?onboarding=1/);
  const profile = read('../admin/restaurante-perfil/page.tsx');
  assert.match(profile, /\/restaurantes\/profile/);
  assert.match(profile, /Pular por enquanto/);
  assert.match(profile, /quantidadeFuncionarios/);
  assert.match(profile, /value === '' \? null : value/);
  assert.match(profile, /Object\.keys\(empty\)/);
  assert.match(profile, /if \(!loaded\) return/);
  assert.match(profile, /!loaded \? <>[\s\S]*Tentar novamente/);
  assert.match(read('../../components/Sidebar.tsx'), /\/admin\/restaurante-perfil/);
});
test('lista super admin apresenta contato, confirmação e perfil complementar', () => {
  const list = read('../admin/restaurantes/page.tsx');
  for (const field of ['ownerNome', 'ownerEmail', 'ownerEmailVerifiedAt', 'ownerTelefone', 'tipoEstabelecimento', 'quantidadeFuncionarios']) assert.match(list, new RegExp(field));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

let auth = {};
function load(name) {
  const filename = fileURLToPath(new URL(`./${name}.tsx`, import.meta.url));
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true } });
  const mod = new Module(filename);
  mod.paths = Module._nodeModulePaths(filename);
  const original = mod.require.bind(mod);
  mod.require = id => id.endsWith('.module.css') ? {} : id === '@/contexts/AuthContext' ? { useAuth: () => auth } : id === '@/lib/api' ? { getApiErrorMessage: (_err, fallback) => fallback } : original(id);
  mod._compile(compiled.outputText, filename);
  return mod.exports.default;
}

test('personificação identifica pessoa, função e restaurante com retorno acessível', () => {
  const Banner = load('ImpersonationBanner');
  for (const [role, label] of [['ADMIN', 'Administrador'], ['COLLABORATOR', 'Colaborador']]) {
    auth = { user: { nome: 'Ana Lima', role, restauranteId: 7, impersonating: true } };
    const html = renderToStaticMarkup(React.createElement(Banner, { restaurante: 'Bistrô Central' }));
    for (const text of ['Personificação ativa', 'Ana Lima', label, 'Bistrô Central', 'Retornar']) {
      assert.ok(html.includes(text), `banner ausente: ${text}`);
    }
    assert.doesNotMatch(html, /Restaurante #|COLLABORATOR|ADMIN/);
  }
  auth = { user: { nome: 'Operador', role: 'SUPER_ADMIN' } };
  assert.equal(renderToStaticMarkup(React.createElement(Banner, { restaurante: 'Gestão Kaizen' })), '');
});

test('ação explícita somente SUPER_ADMIN para ADMIN/COLLABORATOR elegíveis com tenant', () => {
  const Action = load('ImpersonationAction');
  const target = { id: 2, nome: 'Alvo', role: 'ADMIN', ativo: true, aprovado: true };
  const render = (user = target, restauranteId = 7) => renderToStaticMarkup(React.createElement(Action, { user, restauranteId }));
  auth = { isSuperAdmin: true };
  assert.match(render(), /Personificar/);
  assert.match(render({ ...target, role: 'COLLABORATOR' }), /Personificar/);
  for (const role of ['SUPER_ADMIN', 'CONTADOR', 'SUPPLIER']) assert.equal(render({ ...target, role }), '');
  assert.equal(render({ ...target, ativo: false }), '');
  assert.equal(render({ ...target, aprovado: false }), '');
  assert.equal(render(target, null), '');
  auth = { isSuperAdmin: false };
  assert.equal(render(), '');
});

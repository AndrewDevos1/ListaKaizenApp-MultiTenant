import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const component = await readFile(new URL('./NavbarStyleSettings.tsx', import.meta.url), 'utf8');
const admin = await readFile(new URL('../app/admin/configuracoes/page.tsx', import.meta.url), 'utf8');
const collaborator = await readFile(new URL('../app/collaborator/configuracoes/page.tsx', import.meta.url), 'utf8');
const sidebar = await readFile(new URL('./Sidebar.tsx', import.meta.url), 'utf8');

test('#208 settings routes retain their role layouts and both menu variants', () => {
  assert.match(admin, /<NavbarStyleSettings admin \/>/);
  assert.match(collaborator, /<NavbarStyleSettings admin={false} \/>/);
  assert.equal((sidebar.match(/href={roleIsAdmin \? '\/admin\/configuracoes' : effectiveRole === UserRole\.CONTADOR \? '\/contador\/configuracoes' : '\/collaborator\/configuracoes'}/g) ?? []).length, 2);
});

test('#208 only the effective account can submit a server-confirmed navbar preference', () => {
  assert.match(component, /user\?\.role === 'ADMIN'/);
  assert.match(component, /user\?\.role === 'COLLABORATOR'/);
  assert.match(component, /api\.get<\{ style: NavbarStyle \}>\('\/v1\/auth\/navbar-style'\)/);
  assert.match(component, /api\.put<\{ style: NavbarStyle \}>\('\/v1\/auth\/navbar-style', \{ style: ready\.selected \}\)/);
  assert.ok(component.indexOf('setNavbarStyle(data.style, user?.id)') > component.indexOf('await api.put'));
  assert.match(component, /identityRef\.current !== current/);
  assert.match(component, /Acesso negado/);
});

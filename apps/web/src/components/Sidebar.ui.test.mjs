import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const sidebar = await readFile(new URL('./Sidebar.tsx', import.meta.url), 'utf8');

test('#120 supplier sidebar uses only supplier navigation', () => {
  assert.ok(sidebar.includes("id: 'fornecedor'"));
  assert.ok(sidebar.includes("href: '/supplier'"));
  assert.ok(sidebar.includes("? 'Fornecedor'"));
  assert.ok(sidebar.includes('effectiveRole === UserRole.SUPPLIER ? supplierMenuGroups : collaboratorMenuGroups'));
  assert.ok(!sidebar.includes('effectiveRole === UserRole.CONTADOR ? contadorMenuGroups : collaboratorMenuGroups'));
});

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

test('#130 keeps the authenticated SUPER_ADMIN bell compact and inactive', () => {
  assert.ok(sidebar.includes('<NotificationBell inactive={isSuperAdmin} />'));
});

test('#130 NotificationBell suppresses unavailable-restaurante text when inactive', async () => {
  const bell = await readFile(new URL('./NotificationBell.tsx', import.meta.url), 'utf8');
  assert.ok(bell.includes('{!available && !inactive && <span>Selecione um restaurante para notificações.</span>}'));
  assert.ok(bell.includes('const available = !!user && !!restauranteId && !inactive;'));
});

test('#102 exposes Estatísticas only in the ADMIN dashboard group', () => {
  assert.ok(sidebar.includes("label: 'Estatísticas', href: '/admin/estatisticas'"));
  assert.ok(sidebar.includes('user?.role === UserRole.ADMIN'));
});

test('#130 collapse control exposes state and mobile resize resets legacy menu', () => {
  assert.ok(sidebar.includes('aria-expanded={!isMenuCollapsed}'));
  assert.ok(sidebar.includes('} else if (isLegacyStyle) {\n        setIsMobileCollapsed(true);'));
});

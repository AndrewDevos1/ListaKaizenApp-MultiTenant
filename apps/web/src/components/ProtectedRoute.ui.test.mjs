import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const protectedRoute = await readFile(new URL('./ProtectedRoute.tsx', import.meta.url), 'utf8');

test('#120 supplier route isolation redirects generic authenticated UI to supplier portal', () => {
  assert.match(protectedRoute, /user\.role === 'SUPPLIER'/);
  assert.match(protectedRoute, /router\.replace\('\/supplier'\)/);
});

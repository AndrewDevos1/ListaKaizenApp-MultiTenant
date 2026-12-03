import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const page = await readFile(new URL('./page.tsx', import.meta.url), 'utf8');

test('#128 does not render the empty-restaurants state after a loading error', () => {
  assert.ok(page.includes("{!error && restaurantes.length === 0 ? ("));
});

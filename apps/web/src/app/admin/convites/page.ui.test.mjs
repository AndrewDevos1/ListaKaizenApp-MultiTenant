import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const page = await readFile(new URL('./page.tsx', import.meta.url), 'utf8');

test('#133 preserves distinct email-bound and single-use-link invite choices', () => {
  assert.ok(page.includes("if (form.email.trim())"));
  assert.ok(page.includes("payload.email = form.email.trim();"));
  assert.ok(page.includes('Deixe em branco para gerar um link de uso único.'));
});

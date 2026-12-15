import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const page = await readFile(new URL('./page.tsx', import.meta.url), 'utf8');

test('#182 reset displays and copies the generated password without opening a third-party URL', () => {
  const resetModal = page.split('{/* ── Modal Senha Gerada (Resetar) ── */}')[1];
  assert.ok(resetModal, 'reset modal exists');
  assert.match(resetModal, /\{senhaGerada\}/);
  assert.match(resetModal, /navigator\.clipboard\.writeText\(senhaGerada\)/);
  assert.doesNotMatch(resetModal, /window\.open|https?:\/\/wa\.me|WhatsApp/);
});

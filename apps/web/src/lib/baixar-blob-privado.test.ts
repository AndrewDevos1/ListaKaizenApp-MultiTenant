import assert from 'node:assert/strict';
import { test } from 'node:test';
import { baixarBlobPrivado } from './baixar-blob-privado';

test('baixarBlobPrivado anexa, clica e só revoga depois do timer', () => {
  const originalUrl = globalThis.URL;
  const originalDocument = globalThis.document;
  const originalSetTimeout = globalThis.setTimeout;
  const url = { createObjectURL: () => 'blob:privado', revokeObjectURL: () => calls.push('revoke') };
  const link = { href: '', download: '', click: () => calls.push('click'), remove: () => calls.push('remove') };
  const calls: string[] = [];
  let deferred: () => void = () => {};
  globalThis.URL = url as unknown as typeof URL;
  globalThis.document = { body: { appendChild: () => calls.push('append') }, createElement: () => link } as unknown as Document;
  globalThis.setTimeout = ((callback: () => void) => { deferred = callback; return 1 as unknown as ReturnType<typeof setTimeout>; }) as typeof setTimeout;
  try {
    baixarBlobPrivado(new Blob(['privado']), 'arquivo.pdf');
    assert.deepEqual(calls, ['append', 'click']);
    assert.equal(link.href, 'blob:privado');
    assert.equal(link.download, 'arquivo.pdf');
    deferred();
    assert.deepEqual(calls, ['append', 'click', 'revoke', 'remove']);
  } finally {
    globalThis.URL = originalUrl;
    globalThis.document = originalDocument;
    globalThis.setTimeout = originalSetTimeout;
  }
});

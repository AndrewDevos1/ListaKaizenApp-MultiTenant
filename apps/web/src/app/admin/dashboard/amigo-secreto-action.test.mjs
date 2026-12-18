import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const source = () => readFile(new URL('./page.tsx', import.meta.url), 'utf8');

test('atalho presente somente ao ADMIN direto, sem retirar o menu lateral', async () => {
  const page = await source();
  const sidebar = await readFile(new URL('../../../components/Sidebar.tsx', import.meta.url), 'utf8');
  assert.match(page, /<QuickActions user={user} \/>/);
  assert.match(page, /user\?\.role === 'ADMIN' && !user\.impersonating && \(/);
  assert.match(page, /<Link href="\/admin\/amigo-secreto" className={styles\.actionButton}>\s*<FaGift className={styles\.actionIcon} \/> Amigo Secreto\s*<\/Link>/);
  assert.match(sidebar, /label: 'Amigo Secreto', href: '\/admin\/amigo-secreto'/);
});

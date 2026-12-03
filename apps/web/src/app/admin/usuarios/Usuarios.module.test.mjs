import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const css = await readFile(new URL('./Usuarios.module.css', import.meta.url), 'utf8');

test('#132 applies dark surfaces and readable table text only to admin users', () => {
  for (const selector of [
    "[data-theme='dark'] .pageWrapper",
    "[data-theme='dark'] .filtersBar",
    "[data-theme='dark'] .tableWrapper",
    "[data-theme='dark'] .tableFooter",
    "[data-theme='dark'] .rowPendente td",
  ]) assert.ok(css.includes(selector));
});

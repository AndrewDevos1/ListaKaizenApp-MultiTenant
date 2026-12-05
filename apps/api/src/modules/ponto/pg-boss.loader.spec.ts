import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('pg-boss loader', () => {
  it('preserva native dynamic import for the ESM-only dependency', () => {
    const source = readFileSync(resolve(__dirname, 'pg-boss.loader.ts'), 'utf8');
    expect(source).toContain("return import(specifier)");
    expect(source).not.toContain("from 'pg-boss'");
  });
});

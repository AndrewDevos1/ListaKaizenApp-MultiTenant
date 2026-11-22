import { isDisposableTestDatabaseUrl } from '../test/disposable-test-db';

describe('isDisposableTestDatabaseUrl', () => {
  it.each([
    'postgresql://u:***@127.0.0.1:55500/kzn_epi_cons_test',
    'postgresql://u@localhost/kzn_45_test2',
    'postgresql://u@127.0.0.1/app_test?schema=public',
  ])('aceita %s', (url) => expect(isDisposableTestDatabaseUrl(url)).toBe(true));

  it('rejeita protocolo não PostgreSQL mesmo com nome descartável', () => {
    expect(isDisposableTestDatabaseUrl('mysql://u@127.0.0.1/app_test')).toBe(false);
  });

  it.each([
    'postgresql://u@h/app?schema=app_test',
    'postgresql://u@127.0.0.1/app?schema=app_test',
    'postgresql://u@127.0.0.1/prod_testing',
    'postgresql://u@127.0.0.1/prod_test_backup',
    'postgresql://u@db_test.example.com/prod',
    'postgresql://u@db.example.com/kzn_45_test',
    'postgresql://u@127.0.0.1/',
    'not a url',
    '',
    undefined,
  ])('rejeita %s', (url) => expect(isDisposableTestDatabaseUrl(url)).toBe(false));
});

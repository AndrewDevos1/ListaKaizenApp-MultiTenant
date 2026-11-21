import { isDisposableTestDatabaseUrl } from "./disposable-test-db";

describe("isDisposableTestDatabaseUrl", () => {
  it.each([
    "postgresql://u:p@127.0.0.1:55500/kzn_45_test",
    "postgresql://u@localhost/kzn_45_test2",
    "postgresql://u@127.0.0.1/app_test?schema=public",
  ])("aceita %s", (u) => expect(isDisposableTestDatabaseUrl(u)).toBe(true));

  it.each([
    "postgresql://u@h/app?schema=app_test",
    "postgresql://u@127.0.0.1/app?schema=app_test",
    "postgresql://u@127.0.0.1/prod_testing",
    "postgresql://u@db_test.example.com/prod",
    "postgresql://u@db.example.com/kzn_45_test",
    "http://localhost/foo_test",
    "https://127.0.0.1/foo_test",
    "mysql://localhost/foo_test",
    "postgresql://u@127.0.0.1/",
    "not a url",
    "",
    undefined,
  ])("rejeita %s", (u) => expect(isDisposableTestDatabaseUrl(u)).toBe(false));
});

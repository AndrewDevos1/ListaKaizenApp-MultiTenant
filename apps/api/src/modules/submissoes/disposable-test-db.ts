// Gate de banco descartável: host local e NOME do banco terminando em _test ou _testN.
export function isDisposableTestDatabaseUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    const db = decodeURIComponent(u.pathname.replace(/^\//, ""));
    return (
      ["postgresql:", "postgres:"].includes(u.protocol) &&
      ["127.0.0.1", "localhost"].includes(u.hostname) &&
      /_test\d*$/.test(db)
    );
  } catch {
    return false;
  }
}

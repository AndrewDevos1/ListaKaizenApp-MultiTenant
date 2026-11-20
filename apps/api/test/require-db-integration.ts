import { isDisposableTestDatabaseUrl } from './disposable-test-db';

if (process.env.REQUIRE_DB_INTEGRATION === '1' && !isDisposableTestDatabaseUrl(process.env.TEST_DATABASE_URL)) {
  throw new Error('REQUIRE_DB_INTEGRATION=1 requires TEST_DATABASE_URL on 127.0.0.1/localhost with database name ending in _test or _testN');
}

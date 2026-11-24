import assert from 'node:assert/strict';
import { logoutWithLocalCleanup } from './logout-local';

async function main() {
  const local = new Map([
    ['accessToken', 'local-token'],
    ['user', 'local-user'],
  ]);
  const session = new Map([
    ['accessToken', 'session-token'],
    ['user', 'session-user'],
  ]);
  let user: object | null = { id: 1 };
  let cacheInvalidated = false;
  const networkError = new Error('network unavailable');
  const requests: string[] = [];
  const api = {
    post(path: string) {
      requests.push(path);
      return Promise.reject(networkError);
    },
  };

  await assert.rejects(
    logoutWithLocalCleanup(
      () => api.post('/v1/auth/logout'),
      () => {
        local.delete('accessToken');
        local.delete('user');
        session.delete('accessToken');
        session.delete('user');
        cacheInvalidated = true;
        user = null;
      },
    ),
    networkError,
  );

  assert.deepEqual(requests, ['/v1/auth/logout']);
  assert.equal(local.size, 0);
  assert.equal(session.size, 0);
  assert.equal(cacheInvalidated, true);
  assert.equal(user, null);
}

void main();

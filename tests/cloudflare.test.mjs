import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorker } from '../cloudflare/worker.mjs';
const worker = createWorker(['<head>', '</head>']);
const owner = 'owner@example.invalid';
const context = (email) => ({ access: { getIdentity: async () => ({ email }) } });
const request = (path = '/', method = 'GET') => new Request('https://unit.invalid' + path, { method });
test('only verified owner can read the snapshot', async () => {
  const env = {
    OWNER_EMAIL: owner,
    SNAPSHOT: {
      get: async (key, type) => {
        assert.equal(key, 'snapshot.v1');
        assert.equal(type, 'arrayBuffer');
        return 'snapshot';
      },
    },
  };
  const response = await worker.fetch(request(), env, context(owner.toUpperCase()));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /private, no-store/);
  assert.equal(await response.text(), '<head>snapshot</head>');
  const head = await worker.fetch(request('/live.html', 'HEAD'), env, context(owner));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});
test('deny by default before touching storage', async () => {
  let reads = 0;
  const env = {
    OWNER_EMAIL: owner,
    SNAPSHOT: {
      get: async () => {
        reads++;
        return 'data';
      },
    },
  };
  for (const ctx of [
    {},
    context('guest@example.invalid'),
    context(null),
    {
      access: {
        getIdentity: async () => {
          throw new Error('unavailable');
        },
      },
    },
  ]) {
    const res = await worker.fetch(request(), env, ctx);
    assert.equal(res.status, 403);
    assert.equal(await res.text(), '');
  }
  assert.equal((await worker.fetch(request(), { ...env, OWNER_EMAIL: '' }, context(owner))).status, 403);
  assert.equal(
    (await worker.fetch(request('/data/observations.sqlite'), env, context(owner))).status,
    404,
  );
  assert.equal((await worker.fetch(request('/', 'POST'), env, context(owner))).status, 405);
  assert.equal(reads, 0);
});
test('missing snapshot returns empty non-cacheable error', async () => {
  const res = await worker.fetch(
    request(),
    { OWNER_EMAIL: owner, SNAPSHOT: { get: async () => null } },
    context(owner),
  );
  assert.equal(res.status, 503);
  assert.equal(await res.text(), '');
  assert.match(res.headers.get('cache-control'), /no-store/);
});

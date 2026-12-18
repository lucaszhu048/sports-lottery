import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorker } from '../cloudflare/worker.mjs';
const worker = createWorker(['<head>', '</head>']);
const request = (path = '/', method = 'GET') =>
  new Request('https://unit.invalid' + path, { method, headers: { 'CF-Connecting-IP': '192.0.2.1' } });
test('anonymous visitors can read only the public snapshot', async () => {
  const env = {
    SNAPSHOT: {
      get: async (key, type) => {
        assert.equal(key, 'public.v1');
        assert.equal(type, 'arrayBuffer');
        return 'snapshot';
      },
    },
  };
  const response = await worker.fetch(request(), env);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.match(response.headers.get('x-robots-tag'), /noindex/);
  assert.equal(await response.text(), '<head>snapshot</head>');
  const head = await worker.fetch(request('/live.html', 'HEAD'), env);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});
test('unsupported paths and writes never touch storage', async () => {
  let reads = 0;
  const env = {
    SNAPSHOT: {
      get: async () => {
        reads++;
        return 'data';
      },
    },
  };
  for (const path of [
    '/snapshot.v1',
    '/public.v1',
    '/data/observations.sqlite',
    '/data/cloudflare.json',
    '/api/upload',
  ]) {
    assert.equal((await worker.fetch(request(path), env)).status, 404);
  }
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const response = await worker.fetch(request('/', method), env);
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'GET, HEAD');
  }
  assert.match(await (await worker.fetch(request('/robots.txt'), env)).text(), /Disallow: \//);
  assert.equal(reads, 0);
});
test('missing public data never serves a private fallback', async () => {
  const res = await worker.fetch(request(), {
    SNAPSHOT: { get: async (key) => (key === 'snapshot.v1' ? 'private' : null) },
  });
  assert.equal(res.status, 503);
  assert.equal(await res.text(), '');
  assert.match(res.headers.get('cache-control'), /no-store/);
});
test('rate limiting runs before KV reads', async () => {
  const res = await worker.fetch(request(), {
    PAGE_LIMIT: { limit: async ({ key }) => ({ success: key !== '192.0.2.1' }) },
  });
  assert.equal(res.status, 429);
  assert.equal(res.headers.get('retry-after'), '60');
});

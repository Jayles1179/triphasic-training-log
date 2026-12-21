import assert from 'node:assert/strict';
import test from 'node:test';
import { runCanary } from '../ops/reliability-canary.mjs';

const responseFor = url => {
  if (url.endsWith('/api/app/me')) return new Response(null, { status: 401 });
  if (url.endsWith('/exercise-videos.js')) return new Response('ignored', { headers: { 'content-type': 'application/javascript; charset=utf-8' } });
  return new Response(null, { status: 302, headers: { location: '/signin' } });
};

test('uses only fixed URLs and credential-free GET with manual redirects', async () => {
  const seen = [];
  const result = await runCanary({ fetcher: async (url, opts) => {
    seen.push(url);
    assert.equal(opts.method, 'GET');
    assert.equal(opts.redirect, 'manual');
    assert.equal(opts.credentials, 'omit');
    assert.ok(opts.signal instanceof AbortSignal);
    return responseFor(url);
  }, now: () => 0 });
  assert.deepEqual(seen, ['https://app.cgaathletics.fit/', 'https://app.cgaathletics.fit/exercise-videos.js', 'https://app.cgaathletics.fit/api/app/me']);
  assert.equal(result.state, 'passed');
  assert.deepEqual(result.samples[0].map(s => s.httpStatus), [302, 200, 401]);
});

test('rejects wrong-origin redirect, HTML in place of asset, and unexpected signed-out session access', async () => {
  const result = await runCanary({ sleep: async ms => assert.equal(ms, 15000), fetcher: async url => {
    if (url.endsWith('/api/app/me')) return new Response(null, { status: 200 });
    if (url.endsWith('/exercise-videos.js')) return new Response('<html>do not log this</html>', { headers: { 'content-type': 'text/html' } });
    return new Response(null, { status: 302, headers: { location: 'https://example.test/signin?secret=not-logged' } });
  } });
  assert.equal(result.state, 'confirmed_failure');
  assert.equal(result.samples.length, 2);
  assert.ok(result.samples.flat().every(s => s.result === 'contract_failed'));
  assert.doesNotMatch(JSON.stringify(result), /secret|example\.test|do not log this/);
});

test('does not call a transient failure a confirmed regression or log the exception', async () => {
  let count = 0;
  const result = await runCanary({ sleep: async () => {}, fetcher: async url => {
    if (++count === 1) throw new DOMException('do not log this', 'TimeoutError');
    return responseFor(url);
  } });
  assert.equal(count, 6);
  assert.equal(result.state, 'inconclusive');
  assert.equal(result.samples[0][0].result, 'timeout');
  assert.doesNotMatch(JSON.stringify(result), /do not log this/);
});

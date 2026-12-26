import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';

// Run from the extracted production-source directory after building.
//
// The worker is PIN-gated. For local testing the preview passes throwaway
// secrets (override with APP_PIN / SESSION_SECRET in the environment) and,
// because the jsdom harnesses cannot sign in themselves, it supplies the
// matching session cookie on requests that arrive without one — the same
// cookie the worker would set after a real POST /signin, computed here with
// Node's HMAC so the two implementations cross-check each other. Send the
// header `x-preview-no-auth: 1` to see the gate as a signed-out visitor
// (the journal smoke test uses this for its 401 / redirect assertions).
const workerSource = await readFile('dist/server/index.js', 'utf8');
const { default: worker } = await import('data:text/javascript;base64,' + Buffer.from(workerSource).toString('base64'));
const database = new DatabaseSync(':memory:');
database.exec(await readFile('drizzle/0000_training_logs.sql', 'utf8'));
const env = {
  DB: {
    prepare(sql) {
      const statement = database.prepare(sql);
      const wrap = values => ({
        first: async () => statement.get(...values),
        run: async () => statement.run(...values),
        all: async () => ({ results: statement.all(...values) })
      });
      return { bind: (...values) => wrap(values), ...wrap([]) };
    }
  },
  APP_PIN: process.env.APP_PIN ?? 'test-pin',
  SESSION_SECRET: process.env.SESSION_SECRET ?? 'test-session-secret'
};
const sessionCookie = 'triphasic_session=' +
  createHmac('sha256', env.SESSION_SECRET).update('jason').digest('base64url');

// Photoreal demo reels/posters are served from the decoded media/ files on
// disk (see scripts/build.mjs: inlining them made the preview bundle too
// heavy for parallel test previews). Exact bytes, MIME and range support,
// matching the Workers Assets route in production.
const photorealDir = new URL('./production-source/media/', import.meta.url);
async function servePhotoreal(incoming, outgoing, pathname) {
  const name = pathname.slice(1);
  let bytes;
  try { bytes = await readFile(new URL(name, photorealDir)); }
  catch { outgoing.writeHead(404); outgoing.end('not found'); return; }
  const type = name.endsWith('.mp4') ? 'video/mp4' : 'image/webp';
  const range = /^bytes=(\d+)-(\d*)$/.exec(incoming.headers.range ?? '');
  if (range && incoming.method === 'GET') {
    const start = Number(range[1]);
    const end = Math.min(range[2] ? Number(range[2]) : bytes.length - 1, bytes.length - 1);
    outgoing.writeHead(206, { 'content-type': type, 'content-length': end - start + 1,
      'content-range': `bytes ${start}-${end}/${bytes.length}`, 'accept-ranges': 'bytes' });
    outgoing.end(bytes.subarray(start, end + 1));
    return;
  }
  outgoing.writeHead(200, { 'content-type': type, 'content-length': bytes.length, 'accept-ranges': 'bytes' });
  outgoing.end(incoming.method === 'HEAD' ? undefined : bytes);
}

const port = Number(process.argv[2] ?? 8765);
const origin = 'http://127.0.0.1:' + port;
createServer(async (incoming, outgoing) => {
  try {
    const pathname = new URL(incoming.url, origin).pathname;
    if ((incoming.method === 'GET' || incoming.method === 'HEAD') &&
        /^\/cga-photoreal-[a-z0-9-]+\.(mp4|webp)$/.test(pathname)) {
      await servePhotoreal(incoming, outgoing, pathname);
      return;
    }
    const headers = new Headers(incoming.headers);
    if (!headers.has('cookie') && incoming.headers['x-preview-no-auth'] !== '1') {
      headers.set('cookie', sessionCookie);
    }
    const method = incoming.method;
    const body = method === 'GET' || method === 'HEAD' ? undefined : Readable.toWeb(incoming);
    const request = new Request(new URL(incoming.url, origin), { method, headers, body, duplex: 'half' });
    const response = await worker.fetch(request, env);
    const outHeaders = Object.fromEntries(response.headers);
    const setCookies = response.headers.getSetCookie?.() ?? [];
    if (setCookies.length) outHeaders['set-cookie'] = setCookies;
    outgoing.writeHead(response.status, outHeaders);
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    outgoing.writeHead(500);
    outgoing.end(String(error));
  }
}).listen(port, '127.0.0.1', () => process.stdout.write(origin + '\n'));

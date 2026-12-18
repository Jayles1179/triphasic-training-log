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

const port = Number(process.argv[2] ?? 8765);
const origin = 'http://127.0.0.1:' + port;
createServer(async (incoming, outgoing) => {
  try {
    const path=new URL(incoming.url,origin).pathname;
    if (incoming.method==="GET" && /^\/demos\/g\d{3}\.gif$/.test(path)) {
      try { const bytes=await readFile("dist/media"+path);outgoing.writeHead(200,{"Content-Type":"image/gif"});outgoing.end(bytes); }
      catch {outgoing.writeHead(404);outgoing.end();}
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
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    outgoing.writeHead(500);
    outgoing.end(String(error));
  }
}).listen(port, '127.0.0.1', () => process.stdout.write(origin + '\n'));

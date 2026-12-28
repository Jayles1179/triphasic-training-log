// Render-diff for the member-entitlements build (one-off, not a standing
// suite): serves the same accounts from the PRE-CHANGE baseline build
// and the NEW build and asserts the responses are byte-identical for
// every surface that existed before — the fixed accounts' shells, a
// single-program member's shell on each template, the sign-in page, and
// the gateway page. (The members station is excepted by design: it
// gained the grant/revoke toggles. Multi-program member surfaces are
// new and have no baseline.)
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";

const NEW_DIR = "/home/hatch/workspace/triphasic-app/production-source/";
const OLD_DIR = "/home/hatch/workspace/entitlements-build/baseline-source/";
execFileSync("node", ["scripts/build.mjs"], { cwd: OLD_DIR, stdio: "inherit" });
execFileSync("node", ["scripts/build.mjs"], { cwd: NEW_DIR, stdio: "inherit" });

function makeEnv(schema) {
  const database = new DatabaseSync(":memory:");
  database.exec(schema);
  return { DB: { prepare(sql) { const st = database.prepare(sql); const wrap = v => ({ first: async () => st.get(...v), run: async () => st.run(...v), all: async () => ({ results: st.all(...v) }) }); return { bind: (...v) => wrap(v), ...wrap([]) }; } },
    APP_PIN: "jason-test-pin", MEGAN_PIN: "megan-test-pin", RPE_PIN: "rpe-test-pin", SESSION_SECRET: "diff-secret" };
}
async function startServer(port, dir) {
  const workerSource = await readFile(dir + "dist/server/index.js", "utf8");
  const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
  const schema = await readFile(dir + "drizzle/0000_training_logs.sql", "utf8");
  const env = makeEnv(schema);
  const origin = "http://127.0.0.1:" + port;
  const server = createServer(async (req, res) => { try {
    const method = req.method; const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(req);
    const request = new Request(new URL(req.url, origin), { method, headers: new Headers(req.headers), body, duplex: "half" });
    const response = await worker.fetch(request, env);
    res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) { res.writeHead(500); res.end(String(e)); } });
  await new Promise(r => server.listen(port, "127.0.0.1", r));
  return { server, origin, worker, env };
}
async function signin(origin, pin) {
  const r = await fetch(origin + "/signin", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ pin }), redirect: "manual" });
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}
const postMembers = (origin, cookie, fields) => fetch(origin + "/members", {
  method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
  body: new URLSearchParams(fields), redirect: "manual"
});

let failures = 0;
const report = (name, same) => { console.log(`${same ? "IDENTICAL" : "DIFFERS  "}  ${name}`); if (!same) failures++; };

const oldS = await startServer(8841, OLD_DIR);
const newS = await startServer(8842, NEW_DIR);
try {
  for (const [label, pin] of [["jason", "jason-test-pin"], ["megan", "megan-test-pin"], ["rpe", "rpe-test-pin"]]) {
    const oldCookie = await signin(oldS.origin, pin);
    const newCookie = await signin(newS.origin, pin);
    const oldShell = await (await fetch(oldS.origin + "/", { headers: { Cookie: oldCookie } })).text();
    const newShell = await (await fetch(newS.origin + "/", { headers: { Cookie: newCookie } })).text();
    report(`${label} shell`, oldShell === newShell);
  }
  // Single-program members on each template, created through each
  // build's own station (the baseline has no entitlements; the new
  // build backfills exactly one) — their shells must not move a byte.
  for (const [label, name, program] of [["member-rpe", "Sam Carter", "rpe"], ["member-athlete", "Pat Athlete", "athlete"]]) {
    const shells = [];
    for (const side of [oldS, newS]) {
      const jasonCookie = await signin(side.origin, "jason-test-pin");
      const created = await (await postMembers(side.origin, jasonCookie, { action: "create", adult: "1", name, program })).text();
      const pin = created.match(/<strong>(\d{6})<\/strong>/)?.[1];
      const cookie = await signin(side.origin, pin);
      shells.push(await (await fetch(side.origin + "/", { headers: { Cookie: cookie } })).text());
    }
    report(`${label} shell`, shells[0] === shells[1]);
  }
  const oldSignin = await (await fetch(oldS.origin + "/signin")).text();
  const newSignin = await (await fetch(newS.origin + "/signin")).text();
  report("sign-in page", oldSignin === newSignin);
  const gatewayOf = async side => {
    const response = await side.worker.fetch(new Request("https://cgaathletics.fit/"), side.env);
    return response.text();
  };
  report("gateway page", (await gatewayOf(oldS)) === (await gatewayOf(newS)));
} finally {
  oldS.server.close();
  newS.server.close();
}
console.log(failures ? `\n${failures} surface(s) differ` : "\nall pre-existing surfaces byte-identical");
if (failures) process.exit(1);

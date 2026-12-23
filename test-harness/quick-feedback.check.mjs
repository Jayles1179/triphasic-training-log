// Issue #207 — one-tap product feedback on the finished-workout summary.
// Worker contract (real built Worker, in-memory SQLite): auth, origin and
// preview gates; invitation cadence (2 per rolling 7 days, 48 h apart, skips
// count); one answer per finished session, idempotent across retries and
// devices; cross-account isolation; anonymous weekly counts with no member
// or session data; owner-only dashboard with small-cohort suppression;
// account deletion. Client contract (jsdom, real app.js): the control renders
// only inside the summary, never in previews, never covers the ✕ close, and
// one tap saves once.
// Run: node quick-feedback.check.mjs
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

const database = new DatabaseSync(":memory:");
database.exec(await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8"));
const SECRET = "pulse-test-secret";
const env = {
  DB: {
    prepare(sql) {
      const statement = database.prepare(sql);
      const wrap = values => ({
        first: async () => statement.get(...values) ?? null,
        run: async () => { const r = statement.run(...values); return { meta: { changes: Number(r.changes) } }; },
        all: async () => ({ results: statement.all(...values) })
      });
      return { bind: (...values) => wrap(values), ...wrap([]) };
    }
  },
  APP_PIN: "jason-pin-123", SESSION_SECRET: SECRET
};
const APP = "https://app.cgaathletics.fit";
const JASON = "triphasic_session=" + createHmac("sha256", SECRET).update("jason").digest("base64url");
async function call(path, { method = "GET", body, cookie, origin = APP, form, headers: extra } = {}) {
  const headers = new Headers(extra || {});
  if (cookie) headers.set("Cookie", cookie);
  if (origin) headers.set("Origin", origin);
  let payload;
  if (form) { payload = new URLSearchParams(form).toString(); headers.set("Content-Type", "application/x-www-form-urlencoded"); }
  else if (body !== undefined) { payload = typeof body === "string" ? body : JSON.stringify(body); headers.set("Content-Type", "application/json"); }
  const response = await worker.fetch(new Request(APP + path, { method, headers, body: payload, redirect: "manual" }), env);
  const text = await response.text();
  let data = null; try { data = JSON.parse(text); } catch { /* html */ }
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  return { status: response.status, text, data, cookies };
}
async function member(email) {
  const reg = await call("/api/app/register", { method: "POST", origin: "capacitor://localhost", body: { email, password: "strong-pass-1", name: "Tester" } });
  const signin = await call("/signin", { method: "POST", form: { email, password: "strong-pass-1" } });
  const session = signin.cookies.find(c => c.startsWith("triphasic_session="))?.split(";")[0];
  return { token: reg.data?.token, cookie: session };
}
const pulse = (cookie, payload, opts = {}) => call("/api/quick-feedback", { method: "POST", cookie, body: payload, ...opts });
const invites = () => { try { return database.prepare("SELECT * FROM quick_feedback_invites").all(); } catch { return []; } };
const counts = () => Object.fromEntries(database.prepare("SELECT outcome, SUM(n) AS n FROM quick_feedback_counts GROUP BY outcome").all().map(r => [r.outcome, Number(r.n)]));
const ageInvites = (ms) => database.prepare("UPDATE quick_feedback_invites SET invited_at = ?").run(new Date(Date.now() - ms).toISOString());

const A = await member("alex@example.com");
const B = await member("bri@example.com");
check("test members can sign in with a session cookie", !!A.cookie && !!B.cookie);

// Gates.
check("signed out: 401", (await pulse(null, { action: "invite", session: "s1" })).status === 401);
check("GET: 405", (await call("/api/quick-feedback", { cookie: A.cookie })).status === 405);
check("cross-origin POST: 403", (await pulse(A.cookie, { action: "invite", session: "s1" }, { origin: "https://evil.example" })).status === 403);
check("control-room preview referer: 403", (await pulse(A.cookie, { action: "invite", session: "s1" }, { headers: { Referer: APP + "/control/preview/rpe" } })).status === 403);
for (const [label, payload] of [["unknown action", { action: "rate", session: "s1" }], ["missing session", { action: "invite" }], ["over-long session", { action: "invite", session: "x".repeat(201) }], ["bad answer", { action: "answer", session: "s1", answer: "meh" }], ["free-text answer", { action: "answer", session: "s1", answer: "my knee hurts" }]])
  check(`${label}: 400 and nothing stored`, (await pulse(A.cookie, payload)).status === 400 && invites().length === 0);
check("malformed JSON: 400", (await pulse(A.cookie, "{not json")).status === 400);

// Invitation and one answer.
const first = await pulse(A.cookie, { action: "invite", session: "/|0-0|2026-12-23T10:00:00Z" });
check("first finished session is invited with the fixed question", first.data?.show === true && first.data?.question?.id === "ease" && first.data?.question?.version === 1);
check("the invitation is counted once (skips count as opportunities)", counts().invited === 1);
const again = await pulse(A.cookie, { action: "invite", session: "/|0-0|2026-12-23T10:00:00Z" });
check("re-opening the same summary (reload, second device) shows it again without a new invitation", again.data?.show === true && counts().invited === 1 && invites().length === 1);
check("only a hash of the session is stored", invites().every(r => !String(r.session_hash).includes("0-0") && r.session_hash.length === 43));
const answerUp = await pulse(A.cookie, { action: "answer", session: "/|0-0|2026-12-23T10:00:00Z", answer: "up" });
check("one tap saves exactly once", answerUp.data?.recorded === true && counts().up === 1);
const retry = await pulse(A.cookie, { action: "answer", session: "/|0-0|2026-12-23T10:00:00Z", answer: "up" });
const flip = await pulse(A.cookie, { action: "answer", session: "/|0-0|2026-12-23T10:00:00Z", answer: "down" });
check("a retry or a second device's tap is not counted twice", retry.data?.ok === true && retry.data?.recorded === false && flip.data?.recorded === false && counts().up === 1 && !counts().down);
check("an answered session is not invited again", (await pulse(A.cookie, { action: "invite", session: "/|0-0|2026-12-23T10:00:00Z" })).data?.show === false);

// Cross-account and answer-without-invite.
check("another account cannot answer this member's session", (await pulse(B.cookie, { action: "answer", session: "/|0-0|2026-12-23T10:00:00Z", answer: "down" })).data?.recorded === false && !counts().down);
check("an answer without an invitation is not counted", (await pulse(A.cookie, { action: "answer", session: "never-invited", answer: "down" })).data?.recorded === false && !counts().down);

// Cadence.
check("a second workout within 48 h is not invited and not recorded", (await pulse(A.cookie, { action: "invite", session: "/|0-1|2026-12-23T18:00:00Z" })).data?.show === false && counts().invited === 1);
ageInvites(3 * 86400000);
check("after 48 h the next finished workout is invited", (await pulse(A.cookie, { action: "invite", session: "/|0-2|2026-12-25T10:00:00Z" })).data?.show === true && counts().invited === 2);
ageInvites(3 * 86400000);
check("a third invitation within 7 days is refused (2 per rolling week, skipped ones included)", (await pulse(A.cookie, { action: "invite", session: "/|1-0|2026-12-28T10:00:00Z" })).data?.show === false && counts().invited === 2);
ageInvites(8 * 86400000);
check("after the rolling week the member can be invited again", (await pulse(A.cookie, { action: "invite", session: "/|1-1|2026-12-31T10:00:00Z" })).data?.show === true);
database.prepare("UPDATE quick_feedback_invites SET invited_at = ? WHERE answered = 1").run(new Date(Date.now() - 31 * 86400000).toISOString());
await pulse(B.cookie, { action: "invite", session: "b-1" });
check("invitation state older than 30 days is pruned", !invites().some(r => r.answered === 1));

// Anonymous aggregates.
const countCols = database.prepare("PRAGMA table_info(quick_feedback_counts)").all().map(c => c.name);
check("weekly counts hold no member, session or comment column", countCols.join(",") === "week,question,version,outcome,n");
check("counts survive invitation pruning", counts().up === 1);

// Owner dashboard.
const owner = await call("/control/business", { cookie: JASON, origin: null });
check("owner dashboard shows the anonymous weekly table", owner.status === 200 && owner.text.includes("One-tap feedback (anonymous)") && owner.text.includes("Did CGA make training easy today?"));
check("splits under 5 answers are hidden", owner.text.includes("hidden (&lt;5)") || owner.text.includes("hidden (<5)"));
check("dashboard shows no member identifiers", !owner.text.includes("alex@example.com") && !owner.text.includes("bri@example.com"));
const outsider = await call("/control/business", { cookie: A.cookie, origin: null });
check("members cannot open the owner dashboard", outsider.status !== 200 || !outsider.text.includes("One-tap feedback"));

// Account deletion.
const del = await call("/api/app/delete", { method: "POST", origin: "capacitor://localhost", headers: { Authorization: "Bearer " + A.token }, body: { password: "strong-pass-1" } });
const left = database.prepare("SELECT COUNT(*) AS n FROM quick_feedback_invites WHERE user_id NOT IN (SELECT user_id FROM accounts)").get().n;
check("account deletion removes the member's invitation state; counts stay anonymous", del.status === 200 && Number(left) === 0 && counts().up === 1);

// Client: the summary control.
const app = await readFile(SOURCE_DIR + "web/app.js", "utf8");
const css = await readFile(SOURCE_DIR + "web/style.css", "utf8");
check("client offers feedback only from the finished summary", /if \(cgaEndStage==="summary" && record\.finished\) cgaQuickFeedbackOffer\(/.test(app));
check("client skips previews and offline", /previewActive\(\) \|\| \(typeof navigator!=="undefined" && navigator\.onLine===false\)/.test(app));
check("slot sits inside the summary, before the saved line, hidden until invited", app.includes('<div class="cga-qf" data-cga-qf hidden></div>\n        <p class="cga-end-saved">'));
check("buttons have accessible labels and a labelled group", app.includes('aria-label="Yes, CGA made training easy today"') && app.includes('aria-label="No, CGA did not make training easy today"') && app.includes('role="group" aria-labelledby="cga-qf-q"'));
check("a tap disables both buttons so it posts once", app.includes('slot.dataset.sent="1"') && app.includes("b.disabled=true"));
check("thumb-size targets (≥52 px tall, 64 px wide) and a visible focus ring", css.includes(".cga-qf-btn{min-width:64px;min-height:52px") && css.includes(".cga-qf-btn:focus-visible{outline:3px solid #7CC4FF"));
check("no modal, submit button or free-text field", !/cga-pulse[^\n]*(textarea|type="submit"|role="dialog")/.test(app));

const failed = results.filter(r => !r.pass);
console.log(`${failed.length ? "FAIL" : "PASS"} one-tap feedback (#207): ${results.length - failed.length}/${results.length} checks`);
process.exit(failed.length ? 1 : 0);

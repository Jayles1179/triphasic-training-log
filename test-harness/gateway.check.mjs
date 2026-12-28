// Gateway (cgaathletics.fit) checks.
//
// Drives the REAL built worker by hostname and proves:
//  (a) the apex root serves the CGA Athletics gateway page — badge,
//      tagline, the program cards, the member sign-in door, and only the
//      two public marketing links plus the canonical metadata link. No
//      workers.dev or muse.ai address appears anywhere, and the page
//      carries no form and no script (a one-way street);
//  (b) nothing of the app exists on the apex host — /signin, /members,
//      /api/journal and the app assets all 404 there, and a POST to the
//      apex root 404s too;
//  (c) www.cgaathletics.fit redirects 301 to the apex;
//  (d) the app host behaves exactly as the workers.dev host always has:
//      signed-out root redirects to /signin, the sign-in page renders,
//      Jason's PIN signs in and his shell loads.
//
// Run: node gateway.check.mjs   (exit code 0 = all checks passed)
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");

const JASON_PIN = "jason-test-pin";
const database = new DatabaseSync(":memory:");
database.exec(schema);
const env = {
  DB: { prepare(sql) {
    const statement = database.prepare(sql);
    const wrap = values => ({
      first: async () => statement.get(...values),
      run: async () => statement.run(...values),
      all: async () => ({ results: statement.all(...values) })
    });
    return { bind: (...values) => wrap(values), ...wrap([]) };
  } },
  APP_PIN: JASON_PIN, MEGAN_PIN: "megan-test-pin", RPE_PIN: "rpe-test-pin",
  SESSION_SECRET: "gateway-test-secret"
};
const call = (url, init = {}) => worker.fetch(new Request(url, init), env);

// (a) The gateway page itself.
const page = await call("https://cgaathletics.fit/");
const body = await page.text();
check("apex root serves 200 HTML", page.status === 200 &&
  (page.headers.get("Content-Type") ?? "").includes("text/html"));
check("page carries the tagline", body.includes("WHERE STRENGTH FINDS PURPOSE"));
check("page carries the badge as a data URI", body.includes("data:image/jpeg;base64,"));
check("page names the actual member programs, PULSE and CGA Coach",
  body.includes("Readiness Training") && body.includes("Athlete") &&
  body.includes("FURNACE") && body.includes("Tempered") &&
  body.includes("Functional Performance") && body.includes("Foundry Strength") &&
  body.includes("ALLOY") && body.includes("IGNITION") && body.includes("COBALT") &&
  body.includes("<span>09</span>PULSE") && body.includes("<span>10</span>IGNITION") && body.includes("<span>06</span>COBALT") && body.includes("CGA Coach") && body.includes("Ten structured plans"));
check("unoffered programs are not advertised as member plans",
  !body.includes("Forged Strength") && !body.includes("Tone — 8-Week Program"));
check("conjugate is card 04 (Tempered)", body.includes("<span>04</span>Tempered"));
// Session lengths on the gateway cards must match the app's program library.
const appProgramLibrary = await readFile(SOURCE_DIR + "web/onboarding-match.js", "utf8");
const appMinutes = id => appProgramLibrary.match(new RegExp(id + ":\\{[^}]*minutes:\"([^\"]+)\""))?.[1] ?? "";
const minutesToken = value => value.match(/(?:\d+–\d+|\d+)\+? min/)?.[0] ?? "";
const cardAt = label => {
  const start = body.indexOf(label);
  return start < 0 ? "" : body.slice(start, body.indexOf('<div class="card">', start));
};
for (const [label, id] of [
  ["<h3><span>01</span>Readiness Training</h3>", "rpe"],
  ["<h3><span>02</span>Athlete</h3>", "athlete"],
  ["<h3><span>03</span>ALLOY</h3>", "alloy"],
  ["<h3><span>04</span>Tempered</h3>", "conjugate"],
  ["<h3><span>05</span>FURNACE</h3>", "furnace"],
  ["<h3><span>06</span>COBALT</h3>", "cobalt"],
  ["<h3><span>07</span>Functional Performance</h3>", "functional"],
  ["<h3><span>08</span>Foundry Strength</h3>", "essentials"],
  ["<h3><span>09</span>PULSE</h3>", "tut"],
  ["<h3><span>10</span>IGNITION</h3>", "ignition"]
]) {
  const token = minutesToken(appMinutes(id));
  check(`gateway card ${id} session length matches onboarding-match.js (${appMinutes(id)})`,
    !!token && cardAt(label).includes(token));
}
const hrefs=[...body.matchAll(/href="([^"]+)"/g)].map(match=>match[1]).sort();
const expected=["/learn","/refer","/privacy","/terms","/subscription","/support","https://app.cgaathletics.fit/signin","https://cgaathletics.fit/"].sort();
check("gateway links are the public allowlist, legal/support links and member door",
  JSON.stringify(hrefs)===JSON.stringify(expected),`found ${hrefs.join(", ")}`);
check("the branded door remains an anchor", /<a[^>]+href="https:\/\/app\.cgaathletics\.fit\/signin"/.test(body));
check("canonical link is metadata", body.includes('<link rel="canonical" href="https://cgaathletics.fit/">'));
check("door reads as the member door", body.includes("Members — sign in"));
check("joining copy is truthful and names the supported sign-in routes",
  body.includes("Membership is purchased in the CGA Athletics iPhone app") && body.includes("email and password"));
check("gateway carries privacy, terms, subscription and support links",
  ["/privacy","/terms","/subscription","/support"].every(href => body.includes(`href="${href}"`)));
check("no workers.dev address anywhere", !body.includes("workers.dev"));
check("no muse.ai address anywhere", !body.includes("muse.ai"));
check("no form on the page", !body.includes("<form"));
check("no script on the page", !body.includes("<script"));

// (b) Nothing of the app exists on the apex host.
for (const path of ["/signin", "/members", "/api/journal", "/app.js", "/style.css", "/favicon.ico"]) {
  const res = await call("https://cgaathletics.fit" + path);
  check(`apex ${path} is 404`, res.status === 404, `got ${res.status}`);
}
const post = await call("https://cgaathletics.fit/", { method: "POST", body: "x" });
check("apex POST / is 404", post.status === 404, `got ${post.status}`);

// (c) www folds into the apex.
const www = await call("https://www.cgaathletics.fit/");
check("www redirects 301 to the apex", www.status === 301 &&
  www.headers.get("Location") === "https://cgaathletics.fit/",
  `got ${www.status} ${www.headers.get("Location")}`);

// (d) The app host behaves exactly as before.
const appRoot = await call("https://app.cgaathletics.fit/");
check("app host signed-out root redirects to its sign-in",
  (appRoot.status === 302 || appRoot.status === 303) &&
  (appRoot.headers.get("Location") ?? "").endsWith("/signin"),
  `got ${appRoot.status} ${appRoot.headers.get("Location")}`);
const appSignin = await call("https://app.cgaathletics.fit/signin");
const signinBody = await appSignin.text();
check("app host sign-in page renders with CGA Athletics identity and both supported routes",
  appSignin.status === 200 && signinBody.includes("Enter your PIN") && signinBody.includes("<h1>CGA Athletics</h1>") &&
  !signinBody.includes("Triphasic Training Log") && signinBody.includes("Email sign-in"));
check("sign-in help links point only at live pages (no /recover on this PR)",
  !signinBody.includes('href="/recover"') && signinBody.includes("https://cgaathletics.fit/support") &&
  signinBody.includes("https://cgaathletics.fit/"));
const form = new FormData();
form.set("pin", JASON_PIN);
const login = await call("https://app.cgaathletics.fit/signin", { method: "POST", body: form });
const cookie = (login.headers.get("Set-Cookie") ?? "").split(";")[0];
check("Jason's PIN signs in on the app host", login.status === 303 && cookie.startsWith("triphasic_session="),
  `got ${login.status}`);
const shell = await call("https://app.cgaathletics.fit/", { headers: { Cookie: cookie } });
const shellBody = await shell.text();
check("Jason's shell loads on the app host", shell.status === 200 &&
  shellBody.includes("program.js") && shellBody.includes("jason"));
const devRoot = await call("https://triphasic-training-log.jason-ayles1179.workers.dev/");
check("workers.dev host unchanged (signed-out redirect)",
  (devRoot.status === 302 || devRoot.status === 303) &&
  (devRoot.headers.get("Location") ?? "").endsWith("/signin"),
  `got ${devRoot.status}`);

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} gateway checks passed`);
process.exit(failed.length ? 1 : 0);

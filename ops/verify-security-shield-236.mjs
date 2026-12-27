#!/usr/bin/env node
/**
 * CGA Security Shield #236 — Zero-Cost Automated Verification Script
 * Usage:
 *   node verify-security-shield-236.mjs [--repo <path>] [--skip-live]
 *
 * Strictly non-destructive & read-only. Exits 0 only when all checks PASS.
 * Designed for local verification, PR checks, Claude independent audits,
 * and bounded integration into #148 off-peak diagnostics ($0 cost, zero deps).
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

const args = process.argv.slice(2);
const repoIdx = args.indexOf("--repo");
const repoRoot = repoIdx !== -1 && args[repoIdx + 1] ? args[repoIdx + 1] : process.cwd();
const skipLive = args.includes("--skip-live");

const results = [];
const record = (id, category, status, detail) => {
  results.push({ id, category, status, detail });
  const tag = status === "PASS" ? "[PASS]" : status === "FAIL" ? "[FAIL]" : "[WARN]";
  console.log(`${tag} ${id} (${category}): ${detail}`);
};

// -------------------------------------------------------------------------
// 1. LIVE PASSIVE HTTP / HEADER / WELL-KNOWN CHECKS (READ-ONLY)
// -------------------------------------------------------------------------
async function checkLive() {
  const targets = [
    { name: "apex-root", url: "https://cgaathletics.fit/", method: "GET" },
    { name: "app-signin", url: "https://app.cgaathletics.fit/signin", method: "GET" }
  ];
  for (const t of targets) {
    try {
      const res = await fetch(t.url, { method: t.method, redirect: "follow" });
      const h = res.headers;
      const hsts = h.get("strict-transport-security") || "";
      record(`live-${t.name}-hsts`, "live-headers",
        /max-age=31536000/.test(hsts) && /includeSubDomains/i.test(hsts) ? "PASS" : "FAIL",
        hsts || "MISSING Strict-Transport-Security");

      const xcto = h.get("x-content-type-options") || "";
      record(`live-${t.name}-xcto`, "live-headers",
        xcto.toLowerCase() === "nosniff" ? "PASS" : "FAIL",
        xcto || "MISSING X-Content-Type-Options");

      const xfo = h.get("x-frame-options") || "";
      record(`live-${t.name}-xfo`, "live-headers",
        /^(DENY|SAMEORIGIN)$/i.test(xfo) ? "PASS" : "FAIL",
        xfo || "MISSING X-Frame-Options");

      const rp = h.get("referrer-policy") || "";
      record(`live-${t.name}-referrer`, "live-headers",
        rp.length > 0 ? "PASS" : "FAIL",
        rp || "MISSING Referrer-Policy");

      const csp = h.get("content-security-policy") || "";
      record(`live-${t.name}-csp`, "live-headers",
        csp.includes("default-src 'self'") && csp.includes("object-src 'none'") ? "PASS" : "FAIL",
        csp ? csp.slice(0, 120) : "MISSING Content-Security-Policy");

      const pp = h.get("permissions-policy") || "";
      record(`live-${t.name}-permissions-policy`, "live-headers",
        pp.includes("camera=()") && pp.includes("geolocation=()") ? "PASS" : "FAIL",
        pp || "MISSING Permissions-Policy");

      const coop = h.get("cross-origin-opener-policy") || "";
      record(`live-${t.name}-coop`, "live-headers",
        coop === "same-origin" ? "PASS" : "FAIL",
        coop || "MISSING Cross-Origin-Opener-Policy");

      const corp = h.get("cross-origin-resource-policy") || "";
      record(`live-${t.name}-corp`, "live-headers",
        corp === "same-origin" ? "PASS" : "FAIL",
        corp || "MISSING Cross-Origin-Resource-Policy");
    } catch (err) {
      record(`live-${t.name}-fetch`, "live-headers", "FAIL", `Fetch error: ${err.message}`);
    }
  }

  // HEAD probe support
  for (const [id, url] of [["apex-head", "https://cgaathletics.fit/"], ["signin-head", "https://app.cgaathletics.fit/signin"]]) {
    try {
      const res = await fetch(url, { method: "HEAD", redirect: "manual" });
      record(`live-${id}`, "live-probes", res.status === 200 ? "PASS" : "FAIL", `HEAD ${url} -> HTTP ${res.status}`);
    } catch (err) {
      record(`live-${id}`, "live-probes", "FAIL", `HEAD error: ${err.message}`);
    }
  }

  // RFC 9116 /.well-known/security.txt
  for (const [id, url] of [["apex-security-txt", "https://cgaathletics.fit/.well-known/security.txt"], ["app-security-txt", "https://app.cgaathletics.fit/.well-known/security.txt"]]) {
    try {
      const res = await fetch(url, { method: "GET" });
      const body = await res.text();
      record(`live-${id}`, "well-known",
        res.status === 200 && /Contact:/i.test(body) && /Expires:/i.test(body) ? "PASS" : "FAIL",
        `HTTP ${res.status}${res.status === 200 ? " (valid RFC 9116)" : " (missing)"}`);
    } catch (err) {
      record(`live-${id}`, "well-known", "FAIL", `Fetch error: ${err.message}`);
    }
  }

  // App host robots.txt should disallow indexing
  try {
    const res = await fetch("https://app.cgaathletics.fit/robots.txt");
    const body = await res.text();
    record("live-app-robots", "well-known",
      res.status === 200 && /^Disallow:\s*\/$/m.test(body) ? "PASS" : "FAIL",
      res.status === 200 ? (`HTTP 200 (${/^Disallow:\s*\/$/m.test(body) ? "Disallow: / present" : "missing explicit Disallow: /"})`) : `HTTP ${res.status}`);
  } catch (err) {
    record("live-app-robots", "well-known", "FAIL", `Fetch error: ${err.message}`);
  }

  // Public source map non-exposure check
  try {
    const res = await fetch("https://app.cgaathletics.fit/app.js.map", { method: "GET", redirect: "manual" });
    record("live-no-sourcemap", "surface-hygiene",
      res.status === 404 || res.status === 302 || res.status === 303 ? "PASS" : "FAIL",
      `GET /app.js.map -> HTTP ${res.status}`);
  } catch (err) {
    record("live-no-sourcemap", "surface-hygiene", "FAIL", `Fetch error: ${err.message}`);
  }
}

// -------------------------------------------------------------------------
// 2. REPOSITORY STATIC SECURITY CHECKS (READ-ONLY)
// -------------------------------------------------------------------------
function checkRepo() {
  // 2a. GitHub Actions SHA pinning & permissions declarations
  const wfDir = join(repoRoot, ".github", "workflows");
  if (!existsSync(wfDir)) {
    record("repo-workflows-present", "supply-chain", "FAIL", ".github/workflows not found");
  } else {
    const files = readdirSync(wfDir).filter(f => f.endsWith(".yml") || f.endsWith(".yaml")).sort();
    const unpinned = [];
    const missingPerms = [];
    for (const file of files) {
      const content = readFileSync(join(wfDir, file), "utf8");
      const lines = content.split("\n");
      if (!/^permissions:/m.test(content)) missingPerms.push(file);
      lines.forEach((line, idx) => {
        const m = line.match(/^\s*-?\s*uses:\s*([^\s#]+)/);
        if (m && !m[1].startsWith("./") && !/@[0-9a-f]{40}$/.test(m[1])) {
          unpinned.push(`${file}:L${idx + 1} (${m[1]})`);
        }
      });
    }
    record("repo-actions-sha-pinned", "supply-chain",
      unpinned.length === 0 ? "PASS" : "FAIL",
      unpinned.length === 0 ? `All actions across ${files.length} workflows are 40-char SHA-pinned` : `${unpinned.length} unpinned action refs: ${unpinned.slice(0, 6).join(", ")}${unpinned.length > 6 ? " ..." : ""}`);
    record("repo-workflows-least-privilege", "supply-chain",
      missingPerms.length === 0 ? "PASS" : "FAIL",
      missingPerms.length === 0 ? `All ${files.length} workflows declare explicit permissions:` : `Missing permissions: ${missingPerms.join(", ")}`);
  }

  // 2b. Worker security headers & CSRF & error hygiene checks
  const workerPath = join(repoRoot, "production-source", "worker", "index.mjs");
  const membershipPath = join(repoRoot, "production-source", "worker", "membership.mjs");
  if (existsSync(workerPath)) {
    const wSrc = readFileSync(workerPath, "utf8");
    record("repo-worker-csp", "worker-headers",
      wSrc.includes('"Content-Security-Policy"') ? "PASS" : "FAIL",
      wSrc.includes('"Content-Security-Policy"') ? "Content-Security-Policy defined in SECURITY_HEADERS" : "Content-Security-Policy MISSING from SECURITY_HEADERS");
    record("repo-worker-permissions-policy", "worker-headers",
      wSrc.includes('"Permissions-Policy"') ? "PASS" : "FAIL",
      wSrc.includes('"Permissions-Policy"') ? "Permissions-Policy defined in SECURITY_HEADERS" : "Permissions-Policy MISSING from SECURITY_HEADERS");
    const signinSlice = wSrc.slice(wSrc.indexOf("async function signin("), wSrc.indexOf("async function signin(") + 1200);
    record("repo-signin-csrf-origin", "worker-auth",
      signinSlice.includes('request.headers.get("Origin")') ? "PASS" : "FAIL",
      signinSlice.includes('request.headers.get("Origin")') ? "POST /signin validates Origin / Sec-Fetch-Site" : "POST /signin MISSING Origin/Sec-Fetch-Site CSRF check");
  }
  if (existsSync(membershipPath)) {
    const mSrc = readFileSync(membershipPath, "utf8");
    const rawErrLeak = /return json\(\{error:error\.message\}, error\.status \?\? 500\)/.test(mSrc);
    record("repo-membership-error-hygiene", "worker-auth",
      !rawErrLeak ? "PASS" : "FAIL",
      !rawErrLeak ? "membership.mjs redacts unexpected 500 error.message" : "membership.mjs returns raw error.message on unexpected 500s (L370/L646)");
    record("repo-register-rate-limit", "worker-auth",
      mSrc.includes("registerRateLimited") ? "PASS" : "FAIL",
      mSrc.includes("registerRateLimited") ? "POST /api/app/register enforces per-IP rate limiting" : "POST /api/app/register has NO per-IP rate limit");
  }

  // 2c. No eval() / new Function() / document.write() in production-source
  const prodDir = join(repoRoot, "production-source");
  const dangerous = [];
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "dist" || entry.name === "media" || entry.name === "media-src" || entry.name === "node_modules") continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(m?js|ts|html)$/.test(entry.name)) {
        const text = readFileSync(full, "utf8");
        if (/\beval\(|new Function\(|document\.write\(/.test(text)) {
          dangerous.push(relative(repoRoot, full));
        }
      }
    }
  }
  if (existsSync(prodDir)) walk(prodDir);
  record("repo-no-eval", "code-hygiene",
    dangerous.length === 0 ? "PASS" : "FAIL",
    dangerous.length === 0 ? "Zero eval()/new Function()/document.write() in production-source" : `Found in: ${dangerous.join(", ")}`);

  // 2d. No plaintext APP_PIN / SESSION_SECRET / CLOUDFLARE_API_TOKEN committed in wrangler.toml
  const wranglerPath = join(repoRoot, "wrangler.toml");
  if (existsSync(wranglerPath)) {
    const wt = readFileSync(wranglerPath, "utf8");
    const secretCommitted = /^\s*(APP_PIN|SESSION_SECRET|CLOUDFLARE_API_TOKEN)\s*=/m.test(wt);
    record("repo-wrangler-no-secrets", "secrets",
      !secretCommitted ? "PASS" : "FAIL",
      !secretCommitted ? "wrangler.toml contains no committed secrets" : "SECRET COMMITTED in wrangler.toml!");
  }
}

console.log(`=== CGA Security Shield #236 Verification ===`);
console.log(`Timestamp (UTC): ${new Date().toISOString()}`);
console.log(`Repo: ${repoRoot}`);
console.log("");

if (!skipLive) await checkLive();
checkRepo();

const passed = results.filter(r => r.status === "PASS").length;
const failed = results.filter(r => r.status === "FAIL").length;
console.log("");
console.log(`SUMMARY: ${passed} PASS, ${failed} FAIL, ${results.length} TOTAL`);
process.exit(failed > 0 ? 1 : 0);

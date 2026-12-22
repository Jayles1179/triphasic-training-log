#!/usr/bin/env node
// CGA Athletics Security & Reachability Triage Agent (Issue #196, advisory).
//
// Deterministic-only, $0, read-only. It scans added lines in changed files,
// combines repository-owned Semgrep results and traces a simple
// Entry -> Policy -> Sink path. It never edits code, merges, dismisses a
// finding, calls an external AI service or reads AI provider keys. PR-head
// files are read as data only and are never imported or executed.

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MARKER = "<!-- security-triage-agent -->";

const CODE_EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".html", ".json", ".yml", ".yaml"]);

const SINK_PATTERNS = [
  { category: "code_exec", label: "Dynamic code execution", regex: /\beval\s*\(|\bnew\s+Function\s*\(/ },
  { category: "dom_xss", label: "DOM HTML sink", regex: /\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|document\.write\s*\(/ },
  { category: "sql", label: "D1/SQL query", regex: /\.prepare\s*\(|\.exec\s*\(|env\.DB\b/ },
  { category: "state_mutation", label: "State mutation", regex: /client_submission_id|INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM/i },
  { category: "network", label: "Outbound fetch / HTTP client", regex: /\bfetch\s*\(|XMLHttpRequest|\baxios\b/ },
  { category: "webhook", label: "Webhook / signed notification handler", regex: /webhook|signedPayload|verifyAppleJws|hub\.verify_token|apple\/notifications/i },
  { category: "auth_token", label: "Auth / OAuth token handling", regex: /access_token|refresh_token|Authorization|SESSION_SECRET|pin_hash|session_hash|sealToken/i },
];

const ROUTE_PATTERNS = [
  /url\.pathname\s*===\s*["'`]([^"'`]+)["'`]/,
  /url\.pathname\.startsWith\(\s*["'`]([^"'`]+)["'`]/,
  /pathname\s*===\s*["'`]([^"'`]+)["'`]/,
  /case\s+["'`](\/[^"'`]*)["'`]\s*:/,
];

const GUARD_PATTERNS = {
  auth: [/if\s*\(\s*!account\b/, /if\s*\(\s*!auth\.account\b/, /\baccountForRequest\s*\(/, /\bintegrationGate\s*\(/, /Sign-in required/, /\bstatus\s*:\s*401\b/, /,\s*401\s*\)/],
  signature: [/verifyAppleJws|verifyApple|signedPayload|constantTimeEqual|hub\.verify_token|crypto\.subtle\.verify/i],
  origin: [/request\.headers\.get\(\s*["']Origin["']\s*\)|request\.headers\.get\(\s*["']Content-Type["']|allowedOrigin|previewReferer/i],
  validation: [/\bvalid[A-Z]\w*\s*\(/, /\bisValid\b|\bvalidate[A-Z]\w*\s*\(/, /checked\.ok|valid\.ok/, /\.every\s*\(\s*valid/, /Number\.isInteger|Number\.isSafeInteger/, /\/\^.*\$\/\.test\s*\(/, /\.includes\s*\(/, /\bsafeRecord\b|\bsafeString\b|\bsanitize\w*/, /typeof\s+\w+\s*===/],
  secret: [/sealToken|SESSION_SECRET|APP_PIN|constantTimeEqual|crypto\.subtle|HMAC/, /\bhash\b/i],
  webhook: [/verifyAppleJws|signedPayload|constantTimeEqual|hub\.verify_token|subscription_id|Forbidden/i],
};

function short(text, max = 240) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function safeInline(text) {
  return short(text, 400)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/`/g, "'");
}

function codeFence(code) {
  const clean = String(code ?? "").replace(/\r/g, "");
  const longest = (clean.match(/`+/g) ?? []).reduce((max, run) => Math.max(max, run.length), 0);
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}text\n${clean}\n${fence}`;
}

function parseArgs(argv) {
  const args = { root: process.cwd(), base: "origin/main", diffFile: null, semgrep: null, semgrepError: null, output: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      i += 1;
      if (i >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[i];
    };
    if (arg === "--root") args.root = path.resolve(next());
    else if (arg === "--base") args.base = next();
    else if (arg === "--diff-file") args.diffFile = path.resolve(next());
    else if (arg === "--semgrep") args.semgrep = path.resolve(next());
    else if (arg === "--semgrep-error") args.semgrepError = path.resolve(next());
    else if (arg === "--output") args.output = path.resolve(next());
    else if (arg === "--help" || arg === "-h") args.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return args;
}

function decodeGitPath(raw) {
  let text = String(raw ?? "").trim();
  if (!text || text === "/dev/null") return null;
  if (text.startsWith('"') && text.endsWith('"')) {
    const bytes = [];
    const body = text.slice(1, -1);
    for (let i = 0; i < body.length; i += 1) {
      const ch = body[i];
      if (ch !== "\\") {
        for (const byte of Buffer.from(ch, "utf8")) bytes.push(byte);
        continue;
      }
      const next = body[i + 1];
      if (next === undefined) break;
      if (/[0-7]/.test(next)) {
        const oct = body.slice(i + 1, i + 4);
        if (oct.length === 3 && /^[0-7]{3}$/.test(oct)) {
          bytes.push(parseInt(oct, 8));
          i += 3;
          continue;
        }
      }
      const map = { n: 10, t: 9, r: 13, b: 8, f: 12, v: 11, a: 7, "\\": 92, '"': 34 };
      if (Object.prototype.hasOwnProperty.call(map, next)) {
        bytes.push(map[next]);
        i += 1;
        continue;
      }
      for (const byte of Buffer.from(next, "utf8")) bytes.push(byte);
      i += 1;
    }
    text = Buffer.from(bytes).toString("utf8");
  }
  return text;
}

// Parse a unified diff. Hunk line counts are tracked so an added line whose
// content looks like a file header (for example `++ b/README`, shown as
// `+++ b/README`) is counted as content, never as a new file. Quoted git
// paths are decoded, and --text plus core.quotePath=false are used in gitDiff.
export function parseDiff(text) {
  const added = new Map();
  const hunkHeader = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
  let current = null;
  let lineNo = 0;
  let oldRemaining = 0;
  let newRemaining = 0;
  let inHunk = false;
  for (const line of String(text ?? "").split(/\r?\n/)) {
    if (inHunk && (newRemaining > 0 || oldRemaining > 0)) {
      let consumed = true;
      if (line.startsWith("+")) {
        if (current) added.get(current).add(lineNo);
        lineNo += 1;
        newRemaining -= 1;
      } else if (line.startsWith("-")) {
        oldRemaining -= 1;
      } else if (line.startsWith(" ")) {
        lineNo += 1;
        oldRemaining -= 1;
        newRemaining -= 1;
      } else if (line.startsWith("\\")) {
        // "\ No newline at end of file" does not consume hunk counts.
      } else {
        consumed = false;
      }
      if (consumed) {
        if (newRemaining <= 0 && oldRemaining <= 0) inHunk = false;
        continue;
      }
      inHunk = false;
    } else if (inHunk) {
      inHunk = false;
    }
    if (line.startsWith("diff --git ")) {
      current = null;
      continue;
    }
    if (line.startsWith("+++ ")) {
      const decoded = decodeGitPath(line.slice(4));
      if (decoded) {
        const clean = decoded.startsWith("b/") ? decoded.slice(2) : decoded;
        current = clean;
        if (!added.has(current)) added.set(current, new Set());
      } else {
        current = null;
      }
      continue;
    }
    if (line.startsWith("--- ")) continue;
    const hunk = line.match(hunkHeader);
    if (hunk) {
      const oldCount = hunk[2] === undefined ? 1 : Number(hunk[2]);
      const newCount = hunk[4] === undefined ? 1 : Number(hunk[4]);
      lineNo = Number(hunk[3]);
      oldRemaining = oldCount;
      newRemaining = newCount;
      inHunk = oldRemaining > 0 || newRemaining > 0;
    }
  }
  const files = [...added.entries()].filter(([, set]) => set.size > 0).map(([file]) => file);
  return { added, files };
}

function safeResolve(root, file) {
  const rel = String(file ?? "").replace(/\\/g, "/");
  if (!rel || path.isAbsolute(rel)) return null;
  const rootFull = path.resolve(root);
  const full = path.resolve(rootFull, rel);
  if (full !== rootFull && !full.startsWith(rootFull + path.sep)) return null;
  try {
    const realRoot = realpathSync(rootFull);
    const realFull = realpathSync(full);
    if (realFull !== realRoot && !realFull.startsWith(realRoot + path.sep)) return null;
    if (!statSync(realFull).isFile()) return null;
    return realFull;
  } catch {
    return null;
  }
}

function readLines(root, file, cache) {
  const full = safeResolve(root, file);
  if (!full) return [];
  if (cache.has(full)) return cache.get(full);
  let lines = [];
  try {
    lines = readFileSync(full, "utf8").split(/\r?\n/);
  } catch {
    lines = [];
  }
  cache.set(full, lines);
  return lines;
}

function isComment(line) {
  return /^\s*(\/\/|\*|\/\*)/.test(line);
}

export function detectSink(line) {
  return SINK_PATTERNS.filter((pattern) => pattern.regex.test(line));
}

function semgrepCategory(result) {
  const text = `${result?.check_id ?? ""} ${result?.extra?.message ?? ""} ${JSON.stringify(result?.extra?.metadata ?? {})}`.toLowerCase();
  if (/sql|sqli|d1|database|query.*injection/.test(text)) return "sql";
  if (/xss|innerhtml|outerhtml|html-injection|dom/.test(text)) return "dom_xss";
  if (/eval|code-injection|function-constructor|dynamic-code/.test(text)) return "code_exec";
  if (/ssrf|fetch|url|request-forgery/.test(text)) return "network";
  if (/webhook|signature|signedpayload/.test(text)) return "webhook";
  if (/token|secret|credential|auth/.test(text)) return "auth_token";
  return "generic";
}

function loadSemgrep(args) {
  if (args.semgrepError) {
    try {
      const text = readFileSync(args.semgrepError, "utf8").trim();
      if (text) return { ran: false, results: [], reason: text.replace(/^Semgrep scan did not run:\s*/i, "") };
    } catch { /* fall through to result file */ }
  }
  if (!args.semgrep) return { ran: false, results: [], reason: "no Semgrep result file was provided" };
  try {
    const data = JSON.parse(readFileSync(args.semgrep, "utf8"));
    if (!data || !Array.isArray(data.results)) throw new Error("result file has no results array");
    if (Array.isArray(data.errors) && data.errors.length > 0) {
      const first = data.errors[0]?.message ?? data.errors[0] ?? "unknown scanner error";
      return { ran: false, results: [], reason: `Semgrep reported ${data.errors.length} error(s): ${short(first, 200)}` };
    }
    return { ran: true, results: data.results };
  } catch (error) {
    return { ran: false, results: [], reason: `Semgrep output was unreadable: ${error.message}` };
  }
}

function collectCandidates({ diff, semgrep, linesFor }) {
  const candidates = new Map();
  const push = (candidate) => {
    const key = `${candidate.file}:${candidate.line}`;
    const existing = candidates.get(key);
    if (!existing) {
      candidates.set(key, candidate);
      return;
    }
    if (candidate.semgrep) existing.semgrep = candidate.semgrep;
    if (existing.category === "generic" && candidate.category !== "generic") existing.category = candidate.category;
  };

  for (const [file, addedLines] of diff.added.entries()) {
    if (file === "scripts/reachability-triage.mjs" || file.startsWith(".github/security-triage/")) continue;
    if (!addedLines?.size) continue;
    const ext = path.extname(file).toLowerCase();
    if (ext && !CODE_EXTENSIONS.has(ext)) continue;
    const lines = linesFor(file);
    if (!lines.length) continue;
    for (const lineNo of addedLines) {
      const code = lines[lineNo - 1];
      if (code === undefined) continue;
      const matches = detectSink(code);
      if (!matches.length) continue;
      const primary = matches[0];
      push({
        category: primary.category,
        label: primary.label,
        file,
        line: lineNo,
        code: code.trim().slice(0, 400),
        message: `Changed line matches ${primary.label.toLowerCase()} pattern.`,
      });
    }
  }

  // Never drop a Semgrep result silently. A result that is not matched to the
  // parsed merge-base diff is still listed, and is always needs_human_review.
  for (const result of semgrep.results || []) {
    const rawPath = String(result?.path ?? "").replace(/^\.\//, "");
    const rawLine = Number(result?.start?.line ?? 0);
    const file = rawPath || "(unknown file)";
    const line = rawLine > 0 ? rawLine : 1;
    const added = diff.added.get(rawPath);
    const inDiff = Boolean(rawPath && rawLine > 0 && added && added.has(rawLine));
    const lines = rawPath ? linesFor(rawPath) : [];
    const code = lines[line - 1]?.trim().slice(0, 400) ?? String(result?.extra?.lines ?? "").trim().slice(0, 400);
    const category = semgrepCategory(result);
    const candidate = {
      category,
      label: category === "generic" ? "Semgrep finding" : SINK_PATTERNS.find((p) => p.category === category)?.label ?? "Semgrep finding",
      file,
      line,
      code,
      message: result?.extra?.message ?? "Semgrep rule matched this changed line.",
      semgrep: { check_id: result?.check_id ?? "", severity: result?.extra?.severity ?? "info", message: result?.extra?.message ?? "" },
    };
    if (!inDiff) {
      candidate.outsideDiff = true;
      candidate.message = `${candidate.message} (not matched to the parsed merge-base diff; needs human review)`;
    }
    push(candidate);
  }
  return [...candidates.values()];
}

function findEntry({ file, line, lines }) {
  if (file.startsWith("production-source/web/") || file.startsWith("ios-app/www/")) {
    return { type: "browser", label: "browser UI", file, line: 1 };
  }
  const start = Math.max(0, line - 80);
  const end = Math.min(lines.length, line + 1);
  for (let i = end - 1; i >= start; i -= 1) {
    const text = lines[i];
    for (const pattern of ROUTE_PATTERNS) {
      const match = text.match(pattern);
      if (match && match[1]) return { type: "route", label: `HTTP route ${match[1]}`, file, line: i + 1 };
    }
  }
  for (let i = end - 1; i >= start; i -= 1) {
    const text = lines[i];
    if (/export\s+default\s*\{|async\s+fetch\s*\(|\bfetch\s*\(\s*request/.test(text)) {
      return { type: "handler", label: "Worker request handler", file, line: i + 1 };
    }
  }
  return null;
}

function firstMatch(context, patterns) {
  for (const { file, line, text } of context) {
    if (isComment(text)) continue;
    for (const pattern of patterns) {
      if (pattern.test(text)) return { file, line, text: text.trim().slice(0, 180) };
    }
  }
  return null;
}

function extractStatement(lines, index) {
  if (index < 0 || index >= lines.length) return "";
  let text = lines[index];
  for (let next = index + 1; next < lines.length && next <= index + 8; next += 1) {
    const trimmed = text.trimEnd();
    if (trimmed.endsWith(";") || trimmed.endsWith("{") || trimmed.endsWith("}")) break;
    text += ` ${lines[next]}`;
  }
  return text;
}

function isQuotedLiteralAtEnd(text, quote) {
  if (!text.startsWith(quote)) return false;
  let i = 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\") { i += 2; continue; }
    if (ch === quote) return i === text.length - 1;
    i += 1;
  }
  return false;
}

function isStaticLiteralExpression(text) {
  const trimmed = String(text ?? "").trim();
  for (const quote of ['"', "'"]) {
    if (isQuotedLiteralAtEnd(trimmed, quote)) return true;
  }
  if (trimmed.startsWith("`") && isQuotedLiteralAtEnd(trimmed, "`") && !trimmed.slice(1, -1).includes("${")) return true;
  return false;
}

function isEscapedSlot(expr) {
  const text = String(expr ?? "").trim();
  const match = text.match(/^(?:esc|escapeHTML|escapeHtml|escHtml|sanitize)\s*\(/);
  if (!match) return false;
  let depth = 0;
  let quote = null;
  for (let i = match[0].length - 1; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") { i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") { quote = ch; continue; }
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return i === text.length - 1;
    }
  }
  return false;
}

function classifyDomValue(raw) {
  const text = String(raw ?? "").trim().replace(/[;,\s]+$/, "");
  if (!text) return "unknown";
  if (isStaticLiteralExpression(text)) return "static";
  if (text.startsWith("`")) {
    let end = -1;
    for (let i = 1; i < text.length; i += 1) {
      if (text[i] === "\\") { i += 1; continue; }
      if (text[i] === "`") { end = i; break; }
    }
    if (end === -1) return "unknown";
    const inner = text.slice(1, end);
    const rest = text.slice(end + 1).trim();
    if (rest) return /^(\+|\.concat\b)/.test(rest) ? "dynamic" : "unknown";
    const interpolations = [];
    let idx = 0;
    while (true) {
      const start = inner.indexOf("${", idx);
      if (start === -1) break;
      let depth = 1;
      let j = start + 2;
      for (; j < inner.length; j += 1) {
        if (inner[j] === "{") depth += 1;
        else if (inner[j] === "}") { depth -= 1; if (depth === 0) break; }
      }
      if (depth !== 0) return "unknown";
      interpolations.push(inner.slice(start + 2, j));
      idx = j + 1;
    }
    if (!interpolations.length) return "static";
    const escaped = interpolations.every((expr) => isEscapedSlot(expr));
    return escaped ? "escaped" : "dynamic";
  }
  if (isQuotedLiteralAtEnd(text, '"') || isQuotedLiteralAtEnd(text, "'")) return "static";
  if (text.includes("+") || /\.concat\s*\(/.test(text)) return "dynamic";
  if (text.startsWith('"') || text.startsWith("'") || text.startsWith("`")) return "dynamic";
  return "unknown";
}

function extractSqlLiterals(statement) {
  const out = [];
  for (let i = 0; i < statement.length; i += 1) {
    const quote = statement[i];
    if (quote !== '"' && quote !== "'" && quote !== "`") continue;
    let j = i + 1;
    let body = "";
    while (j < statement.length) {
      const ch = statement[j];
      if (ch === "\\") { body += statement.slice(j, j + 2); j += 2; continue; }
      if (ch === quote) break;
      body += ch;
      j += 1;
    }
    if (j < statement.length && statement[j] === quote) {
      out.push({ quote, body });
      i = j;
    }
  }
  return out;
}

function firstCallArgument(statement, openIndex) {
  let depth = 1;
  let quote = null;
  let text = "";
  for (let i = openIndex; i < statement.length; i += 1) {
    const ch = statement[i];
    if (quote) {
      text += ch;
      if (ch === "\\") { text += statement[i + 1] ?? ""; i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") { quote = ch; text += ch; continue; }
    if (ch === "(") { depth += 1; text += ch; continue; }
    if (ch === ")") { depth -= 1; if (depth === 0) break; text += ch; continue; }
    if (ch === "," && depth === 1) break;
    text += ch;
  }
  return text.trim();
}

function prepareFirstArgument(statement) {
  const match = statement.match(/\.(?:prepare|exec)\s*\(/);
  if (!match || match.index === undefined) return null;
  return firstCallArgument(statement, match.index + match[0].length);
}

function analyzeCandidate({ candidate, lines }) {
  const guards = [];
  const notes = [];
  const statement = extractStatement(lines, candidate.line - 1);
  const contextStart = Math.max(0, candidate.line - 70);
  const contextEnd = Math.min(lines.length, candidate.line + 10);
  const context = lines.slice(contextStart, contextEnd).map((text, i) => ({ file: candidate.file, line: contextStart + i + 1, text }));
  const add = (kind, description, match) => {
    if (match) guards.push({ kind, description, file: match.file, line: match.line, evidence: match.text });
  };
  const isBrowser = candidate.file.startsWith("production-source/web/") || candidate.file.startsWith("ios-app/www/");

  if (!isBrowser) {
    add("auth", "Authentication/sign-in gate found in the path", firstMatch(context, GUARD_PATTERNS.auth));
    add("signature", "Signature/token verification found in the path", firstMatch(context, GUARD_PATTERNS.signature));
    add("origin", "Origin/content-type policy check found", firstMatch(context, GUARD_PATTERNS.origin));
    add("validation", "Input validation/allow-list check found", firstMatch(context, GUARD_PATTERNS.validation));
  }

  // Properties are judged only on the finding's own statement, never on
  // neighbouring lines. A guard must be proven for this statement.
  const properties = {
    sqlDynamic: false, sqlBound: false, sqlStatic: false,
    dom: null, network: null, codeExec: null, secret: false, tokenLeak: false,
  };

  if (candidate.category === "sql" || candidate.category === "state_mutation") {
    const argument = prepareFirstArgument(statement);
    const hasBind = /\.bind\s*\(/.test(statement);
    properties.sqlStatic = argument !== null && isStaticLiteralExpression(argument);
    properties.sqlDynamic = argument !== null && !properties.sqlStatic && (argument.includes("${") || argument.includes("+"));
    properties.sqlBound = hasBind;
    if (properties.sqlStatic) guards.push({ kind: "static_sql", description: "Static/constant SQL argument", file: candidate.file, line: candidate.line, evidence: candidate.code });
    else if (argument === null) notes.push("No prepare()/exec() call with a readable first argument; treat the query as unverified.");
    else if (properties.sqlDynamic && hasBind) notes.push("SQL statement combines a dynamic query argument with .bind(); needs a human check.");
    else if (properties.sqlDynamic) notes.push("SQL query argument is dynamic; needs a human check.");
    else notes.push("SQL query argument is not a fixed literal; needs a human check.");
  }

  if (candidate.category === "dom_xss") {
    let raw = null;
    const assign = statement.match(/\.(?:innerHTML|outerHTML)\s*=\s*([\s\S]*)$/);
    const write = statement.match(/document\.write\s*\(([\s\S]*)$/);
    const insert = statement.match(/insertAdjacentHTML\s*\(\s*[^,]+,\s*([\s\S]*)$/);
    if (assign) raw = assign[1];
    else if (write) raw = write[1].replace(/\)\s*$/, "");
    else if (insert) raw = insert[1].replace(/\)\s*$/, "");
    properties.dom = classifyDomValue(raw ?? "");
    if (properties.dom === "static") guards.push({ kind: "static_html", description: "Static HTML literal", file: candidate.file, line: candidate.line, evidence: candidate.code });
    if (properties.dom === "escaped") guards.push({ kind: "escaped_html", description: "Template values escaped through esc()/escapeHTML()", file: candidate.file, line: candidate.line, evidence: candidate.code });
    if (properties.dom === "dynamic") notes.push("innerHTML receives a non-literal or unescaped value; check its construction and escaping.");
    if (properties.dom === "unknown") notes.push("innerHTML value could not be proven static or escaped on this statement.");
  }

  if (candidate.category === "network") {
    const call = statement.match(/\b(?:fetch|axios)(?:\.\w+)?\s*\(([\s\S]*)$/);
    if (!call) {
      properties.network = "unknown";
    } else {
      const arg = call[1].trim();
      const literal = arg.match(/^(["'`])((?:\\[\s\S]|(?!\1)[\s\S])*)\1/);
      if (!literal) {
        properties.network = arg.includes("+") || arg.includes("${") || /\.concat\s*\(/.test(arg) ? "dynamic" : "unknown";
      } else {
        const quote = literal[1];
        const body = literal[2];
        const rest = arg.slice(literal[0].length).trim();
        if (quote === "`" && body.includes("${")) properties.network = "dynamic";
        else if (rest.startsWith("+") || /^\.concat\b/.test(rest)) properties.network = "dynamic";
        else if (rest === "" || rest.startsWith(",") || rest.startsWith(")")) properties.network = "fixed";
        else properties.network = "unknown";
      }
    }
  }

  if (candidate.category === "code_exec") {
    const call = statement.match(/(?:\beval\s*\(|new\s+Function\s*\()([\s\S]*)$/);
    if (!call) {
      properties.codeExec = "unknown";
    } else {
      const arg = call[1].trim().replace(/\)\s*;?\s*$/, "").replace(/,\s*$/, "").trim();
      properties.codeExec = isStaticLiteralExpression(arg) ? "static" : "dynamic";
    }
  }

  if (candidate.category === "auth_token") {
    const statementContext = [{ file: candidate.file, line: candidate.line, text: statement }];
    properties.secret = Boolean(firstMatch(statementContext, GUARD_PATTERNS.secret));
    properties.tokenLeak = /console\.(?:log|error|warn)\s*\([^)]*(?:token|secret|Authorization|pin)/i.test(statement) || /json\s*\([^)]*(?:access_token|refresh_token|session_hash|pin_hash)/i.test(statement);
    if (properties.secret) guards.push({ kind: "secret_handling", description: "Secret/token sealing or constant-time comparison found", file: candidate.file, line: candidate.line, evidence: candidate.code });
  }

  if (candidate.category === "webhook") {
    const signature = firstMatch(context, GUARD_PATTERNS.webhook);
    if (signature) guards.push({ kind: "signature", description: "Webhook verification/refusal check found", file: signature.file, line: signature.line, evidence: signature.text });
  }

  return { guards, notes, properties };
}

export function decideVerdict(candidate, entry, analysis) {
  const p = analysis.properties;
  if (candidate.outsideDiff) return "needs_human_review";
  if (!entry) return "needs_human_review";

  // guarded is allowed only when the finding's own statement proves it:
  // HTML fixed literal or every slot exactly one esc()-type call; SQL first
  // prepare()/exec() argument fixed literal; fetch/eval first argument fixed
  // literal. Everything else is never guarded; nearby guards are hints only.
  switch (candidate.category) {
    case "dom_xss":
      if (p.dom === "static" || p.dom === "escaped") return "guarded";
      if (p.dom === "dynamic") return "likely_reachable";
      return "needs_human_review";
    case "sql":
      if (p.sqlStatic) return "guarded";
      if (p.sqlDynamic && p.sqlBound) return "needs_human_review";
      if (p.sqlDynamic) return "likely_reachable";
      return "needs_human_review";
    case "network":
      if (p.network === "fixed") return "guarded";
      if (p.network === "dynamic") return "likely_reachable";
      return "needs_human_review";
    case "code_exec":
      if (p.codeExec === "static") return "guarded";
      if (p.codeExec === "dynamic") return "likely_reachable";
      return "needs_human_review";
    case "state_mutation":
      if (p.sqlDynamic && !p.sqlBound) return "likely_reachable";
      return "needs_human_review";
    case "auth_token":
      if (p.tokenLeak) return "likely_reachable";
      return "needs_human_review";
    case "webhook":
    default:
      return "needs_human_review";
  }
}

function renderReport({ findings, diff, semgrep, base, commit }) {
  const counts = { likely_reachable: 0, needs_human_review: 0, guarded: 0 };
  for (const finding of findings) counts[finding.verdict] += 1;
  const lines = [
    MARKER,
    "# Security & Reachability Triage (advisory)",
    "",
    "Deterministic-only static analysis. No external AI API calls and no AI provider keys are read. Advisory only: this report does not block a merge and does not auto-dismiss findings.",
    "",
    `- Changed files: ${diff.files.length}`,
    `- Merge base: ${safeInline(base || "not provided")}`,
    `- PR head commit: ${safeInline(commit)}`,
    semgrep.ran ? `- Semgrep scan ran: ${semgrep.results.length} result(s).` : `- Semgrep scan did not run: ${safeInline(semgrep.reason)}.`,
    `- Findings: ${findings.length} (likely_reachable ${counts.likely_reachable}, needs_human_review ${counts.needs_human_review}, guarded ${counts.guarded})`,
    "",
    "## Findings",
    "",
  ];
  if (!findings.length) {
    lines.push("No changed-line findings from the deterministic sink scan or Semgrep.");
    if (!semgrep.ran) lines.push("Semgrep scan did not run, so this is not a clean bill of health.");
    lines.push("");
  } else if (!semgrep.ran) {
    lines.push("Semgrep scan did not run, so this is not a clean bill of health.");
    lines.push("");
  }
  findings.forEach((finding, index) => {
    const entry = finding.entry ? `${safeInline(finding.entry.label)} at \`${safeInline(finding.entry.file)}:${finding.entry.line}\`` : "No runtime entry found by the static scan";
    const guards = finding.analysis.guards.length
      ? finding.analysis.guards.map((guard) => `${safeInline(guard.description)} at \`${safeInline(guard.file)}:${guard.line}\` — \`${safeInline(guard.evidence)}\``).join("; ")
      : "No concrete guard found in the changed context.";
    lines.push(
      `### ${index + 1}. ${safeInline(finding.label)} — \`${finding.verdict}\``,
      "",
      `- **Sink:** \`${safeInline(finding.file)}:${finding.line}\` — ${safeInline(finding.message)}`,
      `- **Entry:** ${entry}`,
      `- **Policy / guards:** ${guards}`,
      ...finding.analysis.notes.map((note) => `- **Note:** ${safeInline(note)}`),
      ...(finding.semgrep ? [`- **Semgrep:** \`${safeInline(finding.semgrep.check_id)}\` (${safeInline(finding.semgrep.severity)}) — ${safeInline(finding.semgrep.message)}`] : []),
      "",
      codeFence(finding.code),
      "",
    );
  });
  lines.push(
    "## Limits",
    "",
    "- This is not a SAST replacement or proof of exploitability.",
    "- It scans changed files against the merge base only; unchanged code is out of scope.",
    "- Semgrep is pinned and uses repository-owned rules; the deterministic sink scan also runs on its own.",
    "- A static trace cannot prove every path is guarded. `needs_human_review` stays open until a reviewer confirms it.",
    "- Deterministic-only: no paid AI service, no API-key injection, no schedule and no extra subscription.",
  );
  return `${lines.join("\n")}\n`;
}

function gitDiff(root, base) {
  if (!base) throw new Error("--base or --diff-file is required");
  return execFileSync("git", ["-C", root, "-c", "core.quotePath=false", "diff", "--unified=0", "--no-color", "--no-ext-diff", "--no-textconv", "--text", "--diff-filter=ACMR", `${base}...HEAD`], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function runAnalysis(args) {
  const root = path.resolve(args.root);
  const diff = args.diffFile ? parseDiff(readFileSync(args.diffFile, "utf8")) : parseDiff(gitDiff(root, args.base));
  const cache = new Map();
  const linesFor = (file) => readLines(root, file, cache);
  const semgrep = loadSemgrep(args);
  const candidates = collectCandidates({ diff, semgrep, linesFor });
  const findings = candidates.map((candidate) => {
    const lines = linesFor(candidate.file);
    const entry = findEntry({ file: candidate.file, line: candidate.line, lines });
    const analysis = analyzeCandidate({ candidate, lines });
    return { ...candidate, entry, analysis, verdict: decideVerdict(candidate, entry, analysis) };
  });
  let commit = "unknown";
  try {
    commit = execFileSync("git", ["-C", root, "rev-parse", "--short", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch { /* data-only worktree may omit git metadata */ }
  const report = renderReport({ findings, diff, semgrep, base: args.base, commit });
  if (args.output) {
    mkdirSync(path.dirname(args.output), { recursive: true });
    writeFileSync(args.output, report, "utf8");
  }
  console.log(report);
  return report;
}

function writeFailure(args, error) {
  const report = `${MARKER}\n# Security & Reachability Triage (advisory)\n\n**Triage scan did not run:** ${safeInline(error?.message ?? error)}\n\nNo conclusion can be drawn from this run.\n`;
  if (args?.output) {
    try {
      mkdirSync(path.dirname(args.output), { recursive: true });
      writeFileSync(args.output, report, "utf8");
    } catch { /* keep stdout report */ }
  }
  console.log(report);
}

function main() {
  let args = { output: null };
  try {
    args = parseArgs(process.argv.slice(2));
    if (args.help) {
      console.log("Usage: node scripts/reachability-triage.mjs [--root DIR] [--base REF] [--diff-file FILE] [--semgrep FILE] [--semgrep-error FILE] [--output FILE]");
      return;
    }
    runAnalysis(args);
  } catch (error) {
    writeFailure(args, error);
    process.exitCode = 1;
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) main();

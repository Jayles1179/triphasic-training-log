#!/usr/bin/env node
// CGA Athletics Security & Reachability Triage Agent (Issue #174 / advisory).
// $0, read-only, non-blocking. It combines Semgrep JSON findings with a
// deterministic Entry -> Service -> Policy -> Sink scan of changed files.
// If ANTHROPIC_API_KEY or OPENAI_API_KEY is present in the environment, it
// optionally enriches traces; without a key it runs deterministic-only.
// It never edits code, never merges, and never auto-dismisses a finding.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MARKER = "<!-- security-triage-agent -->";
export const ALLOWED_VERDICTS = ["likely_reachable", "guarded", "unreachable", "needs_human_review"];
const VERDICT_RANK = { unreachable: 0, guarded: 1, needs_human_review: 2, likely_reachable: 3 };

const CODE_EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".html", ".json", ".yml", ".yaml"]);

const SINK_PATTERNS = [
  { category: "code_exec", label: "Dynamic code execution", regex: /\beval\s*\(|\bnew\s+Function\s*\(|\bFunction\s*\(/ },
  { category: "dom_xss", label: "DOM HTML sink", regex: /\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|dangerouslySetInnerHTML|document\.write\s*\(/ },
  { category: "sql", label: "D1/SQL query", regex: /\.prepare\s*\(|\.exec\s*\(|env\.DB\b|\b(?:SELECT|INSERT|UPDATE|DELETE)\b.*\b(?:FROM|INTO|SET)\b/i },
  { category: "state_mutation", label: "State mutation / idempotency key", regex: /client_submission_id|INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|\.run\s*\(/i },
  { category: "network", label: "Outbound fetch / HTTP client", regex: /\bfetch\s*\(|\bXMLHttpRequest\b|\baxios\b/ },
  { category: "webhook", label: "Webhook / signed notification handler", regex: /webhook|signedPayload|verifyAppleJws|hub\.verify_token|apple\/notifications/i },
  { category: "auth_token", label: "Auth / OAuth token handling", regex: /access_token|refresh_token|Authorization|SESSION_SECRET|pin_hash|session_hash|sealToken|stravaState\s*\(/i },
];

const ROUTE_PATTERNS = [
  /url\.pathname\s*===\s*["'`]([^"'`]+)["'`]/,
  /url\.pathname\.startsWith\(\s*["'`]([^"'`]+)["'`]/,
  /url\.pathname\.match\(\s*\/\^?\\?\/([^/]+)\/?/,
  /\bpathname\s*===\s*["'`]([^"'`]+)["'`]/,
  /case\s+["'`](\/[^"'`]*)["'`]\s*:/,
];

const FUNCTION_PATTERNS = [
  /^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/,
  /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\()/,
  /^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/,
];

const HELP_PATTERNS = [/--help/, /^-h$/];

function log(...args) {
  console.error(...args);
}

function parseArgs(argv) {
  const args = { root: process.cwd(), base: "origin/main", semgrep: null, diffFile: null, output: null, postReport: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      i += 1;
      if (i >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[i];
    };
    if (arg === "--root") args.root = path.resolve(next());
    else if (arg === "--base") args.base = next();
    else if (arg === "--semgrep") args.semgrep = path.resolve(next());
    else if (arg === "--diff-file") args.diffFile = path.resolve(next());
    else if (arg === "--output") args.output = path.resolve(next());
    else if (arg === "--post-report") args.postReport = path.resolve(next());
    else if (HELP_PATTERNS.some((re) => re.test(arg))) args.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return args;
}

// ---------- Diff parsing ----------

export function parseDiff(text) {
  const added = new Map();
  const files = [];
  const seen = new Set();
  let current = null;
  let newLine = 0;
  for (const raw of String(text || "").split(/\r?\n/)) {
    if (raw.startsWith("diff --git ")) {
      current = null;
      continue;
    }
    if (raw.startsWith("+++ ")) {
      const target = raw.slice(4).trim();
      if (target === "/dev/null") {
        current = null;
        continue;
      }
      let file = target;
      if (file.startsWith("b/")) file = file.slice(2);
      if (file.startsWith("\"") && file.endsWith("\"")) file = file.slice(1, -1).replace(/\\"/g, "\"");
      current = file;
      if (!seen.has(file)) {
        seen.add(file);
        files.push(file);
      }
      if (!added.has(file)) added.set(file, new Set());
      continue;
    }
    if (raw.startsWith("@@ ")) {
      const match = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
      if (match) newLine = Number(match[1]);
      continue;
    }
    if (current === null) continue;
    if (raw.startsWith("+") && !raw.startsWith("+++")) {
      added.get(current).add(newLine);
      newLine += 1;
    } else if (raw.startsWith("-") && !raw.startsWith("---")) {
      // Deleted line: no new-file line increment.
    } else if (raw.startsWith(" ")) {
      newLine += 1;
    }
  }
  return { added, files };
}

function getGitDiff(root, base) {
  try {
    return execFileSync("git", ["-C", root, "diff", "--unified=0", `${base}...HEAD`, "--"], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch (error) {
    log(`diff unavailable for ${base}...HEAD: ${error.message}`);
    return "";
  }
}

// ---------- File / function / call-path context ----------

const lineCache = new Map();

function safeResolve(root, file) {
  const full = path.resolve(root, file);
  const rootFull = path.resolve(root);
  if (full !== rootFull && !full.startsWith(rootFull + path.sep)) return null;
  return full;
}

function getLines(root, file) {
  const full = safeResolve(root, file);
  if (!full) return [];
  if (lineCache.has(full)) return lineCache.get(full);
  let lines = [];
  try {
    lines = readFileSync(full, "utf8").split(/\r?\n/);
  } catch {
    lines = [];
  }
  lineCache.set(full, lines);
  return lines;
}

function listFiles(root, dir, extensions) {
  const out = [];
  const base = safeResolve(root, dir);
  if (!base || !existsSync(base)) return out;
  const walk = (current, rel) => {
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      const childAbs = path.join(current, entry.name);
      if (entry.isDirectory()) walk(childAbs, childRel);
      else if (entry.isFile() && (!extensions || extensions.has(path.extname(entry.name)))) out.push(childRel);
    }
  };
  walk(base, dir.replace(/\\/g, "/").replace(/\/$/, ""));
  return out.sort();
}

function lineOfRoute(line) {
  for (const pattern of ROUTE_PATTERNS) {
    const match = line.match(pattern);
    if (match && match[1]) return match[1];
  }
  return null;
}

function isComment(line) {
  return /^\s*(\/\/|\*|\/\*)/.test(line);
}

function buildFunctionIndex(root) {
  const workerFiles = [
    ...listFiles(root, "production-source/worker", new Set([".mjs", ".js", ".ts"])),
    ...listFiles(root, "production-source/src", new Set([".mjs", ".js", ".ts", ".tsx"])),
    ...listFiles(root, "production-source/web", new Set([".mjs", ".js"])),
  ];
  const allFiles = [...new Set(workerFiles)];
  const defs = [];
  for (const file of allFiles) {
    const lines = getLines(root, file);
    const fileDefs = [];
    lines.forEach((line, index) => {
      if (isComment(line)) return;
      let name = null;
      for (const pattern of FUNCTION_PATTERNS) {
        const match = line.match(pattern);
        if (match && match[1]) {
          name = match[1];
          break;
        }
      }
      if (!name && /^\s*(?:async\s+)?fetch\s*\(/.test(line)) name = "fetch";
      if (name && !["if", "for", "while", "switch", "catch"].includes(name)) {
        fileDefs.push({ file, name, start: index + 1, end: lines.length, exported: /^\s*export\s/.test(line) });
      }
    });
    for (let i = 0; i < fileDefs.length; i += 1) {
      fileDefs[i].end = i + 1 < fileDefs.length ? fileDefs[i + 1].start - 1 : lines.length;
      defs.push(fileDefs[i]);
    }
  }
  return { defs, files: allFiles };
}

function enclosingDef(defs, file, line) {
  const matches = defs.filter((def) => def.file === file && def.start <= line && line <= def.end);
  if (!matches.length) return null;
  return matches.sort((a, b) => b.start - a.start)[0];
}

function buildCallerMap(root, defs, files) {
  const callers = new Map(); // "file:name:start" -> [{callerDef, callLine}]
  const fileLines = new Map(files.map((file) => [file, getLines(root, file)]));
  const defsByName = new Map();
  for (const def of defs) {
    if (!defsByName.has(def.name)) defsByName.set(def.name, []);
    defsByName.get(def.name).push(def);
  }
  for (const def of defs) {
    const lines = fileLines.get(def.file) || [];
    const calledLines = new Map(); // name -> first call line
    for (let lineNo = def.start; lineNo <= def.end && lineNo <= lines.length; lineNo += 1) {
      const text = lines[lineNo - 1];
      if (isComment(text)) continue;
      const callPattern = /(?:^|[^\w$.])([A-Za-z_$][\w$]*)\s*\(/g;
      let match;
      while ((match = callPattern.exec(text)) !== null) {
        const name = match[1];
        if (["if", "for", "while", "switch", "catch", "function", "return", "new", "typeof", "await", "super"].includes(name)) continue;
        if (name !== def.name && !calledLines.has(name)) calledLines.set(name, lineNo);
      }
    }
    for (const [name, callLine] of calledLines.entries()) {
      for (const target of defsByName.get(name) || []) {
        if (target.file !== def.file && !files.includes(target.file)) continue;
        const key = `${target.file}:${target.name}:${target.start}`;
        if (!callers.has(key)) callers.set(key, []);
        callers.get(key).push({ caller: def, callLine });
      }
    }
  }
  return callers;
}

function routeInRange(lines, fromLine, toLine) {
  const start = Math.max(1, fromLine);
  const end = Math.min(lines.length, toLine);
  for (let lineNo = end; lineNo >= start; lineNo -= 1) {
    const route = lineOfRoute(lines[lineNo - 1]);
    if (route) return { route, line: lineNo };
  }
  return null;
}

function findEntryFor({ root, defs, callers, file, line, linesByFile }) {
  const isWorker = file.startsWith("production-source/worker/") || file.startsWith("production-source/src/");
  const isWeb = file.startsWith("production-source/web/") || file.startsWith("ios-app/www/");
  const lines = linesByFile(file);

  if (isWeb) {
    return {
      type: "browser_ui",
      description: "Browser UI entry (member-facing page script; input/DOM/storage/API data in the browser)",
      file,
      line,
      callChain: [],
    };
  }
  if (!isWorker) {
    return null;
  }

  const def = enclosingDef(defs, file, line);
  const sameFileRoute = def ? routeInRange(lines, def.start, Math.min(def.end, line)) : routeInRange(lines, Math.max(1, line - 160), line);
  if (sameFileRoute) {
    return {
      type: "http_route",
      description: `Worker HTTP route \`${sameFileRoute.route}\``,
      file,
      line: sameFileRoute.line,
      route: sameFileRoute.route,
      callChain: def ? [{ file, line: def.start, function: def.name }] : [],
    };
  }

  if (def && (def.name === "fetch" || (def.exported && /Routes?$|Route$|Handler$/i.test(def.name)))) {
    return {
      type: "worker_entry",
      description: def.name === "fetch" ? "Worker HTTP `fetch` entry" : `Exported Worker handler \`${def.name}\``,
      file,
      line: def.start,
      callChain: [],
    };
  }

  // Walk callers up to 3 hops looking for an HTTP route, Worker fetch handler,
  // exported route module, or the scheduled cron entry.
  if (def) {
    const queue = [{ def, depth: 0, chain: [] }];
    const visited = new Set();
    while (queue.length) {
      const { def: current, depth, chain } = queue.shift();
      if (depth >= 3) continue;
      const key = `${current.file}:${current.name}:${current.start}`;
      if (visited.has(key)) continue;
      visited.add(key);
      const refs = callers.get(key) || [];
      for (const ref of refs) {
        const caller = ref.caller;
        const callerLines = linesByFile(caller.file);
        const nextChain = [{ file: current.file, line: current.start, function: current.name }, ...chain];
        const windowStart = Math.max(caller.start, ref.callLine - 40);
        const windowEnd = Math.min(caller.end, ref.callLine + 10);
        const localRoute = routeInRange(callerLines, windowStart, ref.callLine) || routeInRange(callerLines, windowStart, windowEnd);
        if (localRoute) {
          return {
            type: "http_route",
            description: `Worker HTTP route \`${localRoute.route}\``,
            file: caller.file,
            line: localRoute.line,
            route: localRoute.route,
            callChain: [{ file: caller.file, line: ref.callLine, function: caller.name }, ...nextChain],
          };
        }
        if (caller.name === "fetch" || caller.name === "scheduled" || /Routes?$|Route$|Handler$/i.test(caller.name)) {
          return {
            type: caller.name === "scheduled" ? "cron" : "worker_entry",
            description: caller.name === "scheduled"
              ? "Cloudflare Worker scheduled (cron) entry"
              : caller.name === "fetch"
                ? "Worker HTTP `fetch` entry"
                : `Exported Worker handler \`${caller.name}\``,
            file: caller.file,
            line: ref.callLine,
            callChain: [{ file: caller.file, line: ref.callLine, function: caller.name }, ...nextChain],
          };
        }
        queue.push({ def: caller, depth: depth + 1, chain: nextChain });
      }
    }
  }

  return {
    type: "runtime_unresolved",
    description: "Runtime worker code, but the static call-path scan found no HTTP/UI/webhook/cron entry. Confirm whether a route or export calls it.",
    file,
    line,
    unresolved: true,
    callChain: def ? [{ file, line: def.start, function: def.name }] : [],
  };
}

// ---------- Context and guard detection ----------

function contextFor({ root, file, line, entry }) {
  const out = [];
  const seen = new Set();
  const addLine = (f, n, text) => {
    const key = `${f}:${n}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ file: f, line: n, text });
  };
  const addRange = (f, from, to) => {
    const lines = getLines(root, f);
    const start = Math.max(1, from);
    const end = Math.min(lines.length, to);
    for (let n = start; n <= end; n += 1) addLine(f, n, lines[n - 1]);
  };

  addRange(file, Math.max(1, line - 25), Math.min(getLines(root, file).length, line + 5));
  if (entry && entry.file === file && entry.line <= line) {
    addRange(file, entry.line, line);
  }
  if (entry && entry.callChain && entry.callChain.length) {
    const firstCall = entry.file === file ? entry.callChain[0] : entry.callChain[0];
    if (firstCall && entry.file === firstCall.file) {
      addRange(entry.file, Math.max(1, entry.line - 5), Math.max(entry.line, firstCall.line + 2));
    }
    for (const step of entry.callChain) {
      const lines = getLines(root, step.file);
      addRange(step.file, Math.max(1, step.line - 30), Math.min(lines.length, step.line + 2));
    }
  } else if (entry && entry.file !== file) {
    addRange(entry.file, Math.max(1, entry.line - 15), entry.line + 10);
  }
  return out;
}

function statementSegment(lines, startIndex, maxLines = 12) {
  const out = [];
  const end = Math.min(lines.length, startIndex + maxLines);
  for (let index = startIndex; index < end; index += 1) {
    const text = lines[index];
    out.push(text);
    if (/;\s*(?:\/\/.*)?$/.test(text) || /\.(?:run|all|first|raw)\s*\([^)]*\)\s*;/.test(text)) break;
    if (index > startIndex && /^\s*(?:async\s+)?(?:function|const|let|var|return|if|for|while|switch|\/\/)\b/.test(text)) {
      out.pop();
      break;
    }
  }
  return out.join("\n");
}

function firstMatch(lines, pattern) {
  for (const { file, line, text } of lines) {
    if (isComment(text)) continue;
    if (pattern.test(text)) return { file, line, text: text.trim().slice(0, 180) };
  }
  return null;
}

function analyzeGuards({ root, candidate, entry, context }) {
  const guards = [];
  const notes = [];
  const isBrowser = candidate.file.startsWith("production-source/web/") || candidate.file.startsWith("ios-app/www/");
  const add = (kind, description, match) => {
    if (match) guards.push({ kind, description, file: match.file, line: match.line, evidence: match.text });
  };
  const authPatterns = [
    /if\s*\(\s*!account\b/,
    /if\s*\(\s*!auth\.account\b/,
    /\baccountForRequest\s*\(/,
    /\bintegrationGate\s*\(/,
    /\brequireAccount\b/,
    /Sign-in required/,
    /\bstatus":?\s*401\b/,
    /,\s*401\s*\)/,
    /\bpreviewReferer\s*\(/,
  ];
  if (!isBrowser) {
    add("auth", "Authentication/sign-in gate found in the path", firstMatch(context, authPatterns[0]) ||
      firstMatch(context, authPatterns[1]) || firstMatch(context, authPatterns[2]) ||
      firstMatch(context, authPatterns[3]) || firstMatch(context, authPatterns[4]) ||
      firstMatch(context, /Sign-in required|,\s*401\s*\)|\bstatus":?\s*401\b/) || firstMatch(context, /previewReferer/));

    add("signature", "Signature/token verification found in the path", firstMatch(context,
      /verifyAppleJws|verifyApple|signedPayload|signature|crypto\.subtle\.verify|hub\.verify_token|constantTimeEqual/i));

    add("origin", "Origin / content-type / preview policy check found", firstMatch(context,
      /request\.headers\.get\(\s*["']Origin["']\s*\)|request\.headers\.get\(\s*["']Content-Type["']|previewReferer\s*\(|allowedOrigin/i));

    const validationPatterns = [
      /\bvalid[A-Z]\w*\s*\(/,
      /\bisValid\b|\bvalidate[A-Z]\w*\s*\(/,
      /checked\.ok|valid\.ok/,
      /\.every\s*\(\s*valid/,
      /Number\.isInteger|Number\.isSafeInteger/,
      /\/\^.*\$\/\.test\s*\(/,
      /\.includes\s*\(/,
      /\.length\s*>\s*\d+/,
      /\bsafeRecord\b|\bsafeString\b|\bsanitize\w*/,
      /typeof\s+\w+\s*===/,
    ];
    for (const pattern of validationPatterns) {
      const match = firstMatch(context, pattern);
      if (match) {
        guards.push({ kind: "validation", description: "Input validation / allow-list check found in the path", file: match.file, line: match.line, evidence: match.text });
        break;
      }
    }
  }

  const sinkLines = getLines(root, candidate.file);
  const sinkStart = Math.max(0, candidate.line - 1);
  const segment = statementSegment(sinkLines, sinkStart, 12);
  const properties = {
    sqlDynamic: false,
    sqlBound: false,
    sqlStatic: false,
    dom: null,
    network: null,
    codeExec: null,
    secret: false,
    tokenLeak: false,
  };

  if (candidate.category === "sql" || candidate.category === "state_mutation") {
    const sqlSegment = statementSegment(sinkLines, sinkStart, 12);
    const dynamicInterpolation = /\$\{/.test(sqlSegment);
    const bindMatch = firstMatch(sinkLines.slice(sinkStart, Math.min(sinkLines.length, sinkStart + 12)).map((text, i) => ({ file: candidate.file, line: sinkStart + i + 1, text })), /\.bind\s*\(/);
    const staticMatch = firstMatch(sinkLines.slice(sinkStart, Math.min(sinkLines.length, sinkStart + 3)).map((text, i) => ({ file: candidate.file, line: sinkStart + i + 1, text })), /\.prepare\s*\(\s*(?:[A-Z][A-Z0-9_]*\s*\)|["'`][^'"`$]*["'`]\s*\))/);
    properties.sqlDynamic = dynamicInterpolation;
    properties.sqlBound = Boolean(bindMatch);
    properties.sqlStatic = Boolean(staticMatch);
    if (staticMatch) {
      guards.push({ kind: "static_sql", description: "Static/constant SQL statement (no query interpolation)", file: staticMatch.file, line: staticMatch.line, evidence: staticMatch.text });
    } else if (bindMatch && !dynamicInterpolation) {
      guards.push({ kind: "parameterized_sql", description: "Parameterized SQL query with ? placeholders and `.bind()`", file: bindMatch.file, line: bindMatch.line, evidence: bindMatch.text });
    } else if (bindMatch && dynamicInterpolation) {
      notes.push("SQL template interpolation plus `.bind()` needs a human check that every interpolated identifier is a fixed allow-list value.");
    } else if (dynamicInterpolation || /\.prepare\s*\(\s*[^"'`]/.test(sqlSegment)) {
      notes.push("SQL query is built dynamically or passed a variable without visible `.bind()` parameterization.");
    }
  }

  if (candidate.category === "dom_xss") {
    const domSegment = statementSegment(sinkLines, sinkStart, 12);
    const interpolationCount = (domSegment.match(/\$\{/g) || []).length;
    const escapedCount = (domSegment.match(/\$\{\s*(?:esc|escapeHTML|escapeHtml|escHtml|sanitize)\s*\(/g) || []).length;
    const staticString = /\.innerHTML\s*=\s*(?:""|''|``|"[^$`]*"|'[^$`]*')\s*;/.test(domSegment) ||
      /\.innerHTML\s*=\s*`[^`$]*`\s*;/.test(domSegment);
    if (staticString) properties.dom = "static";
    else if (interpolationCount > 0 && escapedCount === interpolationCount) properties.dom = "escaped";
    else if (/\$\{[^}]+\}/.test(domSegment) && escapedCount < interpolationCount) properties.dom = "unescaped_interpolation";
    else if (/\.innerHTML\s*=\s*[A-Za-z_$][\w$]*\s*;/.test(domSegment)) properties.dom = "variable";
    else properties.dom = "unknown";
    if (properties.dom === "static") guards.push({ kind: "static_html", description: "Static HTML literal", file: candidate.file, line: candidate.line, evidence: candidate.code });
    if (properties.dom === "escaped") guards.push({ kind: "escaped_html", description: "Template values escaped through esc()/escapeHTML()", file: candidate.file, line: candidate.line, evidence: candidate.code });
    if (properties.dom === "variable" || properties.dom === "unknown") notes.push("innerHTML receives a non-literal value; check its construction and escaping.");
  }

  if (candidate.category === "network") {
    const fetchSegment = statementSegment(sinkLines, sinkStart, 5);
    const fixedTarget = /fetch\s*\(\s*["'`]\//.test(fetchSegment) ||
      /fetch\s*\(\s*["'`]https?:\/\//.test(fetchSegment) ||
      /fetch\s*\(\s*new\s+URL\s*\(\s*["'`]/.test(fetchSegment) ||
      /fetch\s*\(\s*(?:STRAVA_API|[A-Z][A-Z0-9_]*)\b/.test(fetchSegment);
    const dynamicTarget = /searchParams|request\.|location\.|\burl\.(?:pathname|search|href)|\bbody\.|\.value\b/.test(fetchSegment);
    if (fixedTarget && !dynamicTarget) properties.network = "fixed";
    else if (dynamicTarget) properties.network = "dynamic";
    else properties.network = "unknown";
    if (properties.network === "fixed") guards.push({ kind: "fixed_target", description: "Fetch target is literal/fixed", file: candidate.file, line: candidate.line, evidence: candidate.code });
    if (properties.network === "unknown") notes.push("Fetch target is a variable; confirm host allow-listing.");
  }

  if (candidate.category === "code_exec") {
    const segmentCode = statementSegment(sinkLines, sinkStart, 3);
    if (/request\.|searchParams|\bbody\b|params|input|location|localStorage/.test(segmentCode)) properties.codeExec = "dynamic";
    else if (/(?:eval|Function)\s*\(\s*["'`]/.test(segmentCode)) properties.codeExec = "static";
    else properties.codeExec = "unknown";
  }

  if (candidate.category === "auth_token") {
    properties.secret = Boolean(firstMatch(context, /sealToken|SESSION_SECRET|APP_PIN|constantTimeEqual|crypto\.subtle|HMAC|hash/i));
    properties.tokenLeak = /console\.(?:log|error|warn)\s*\([^)]*(?:token|secret|Authorization|pin)/i.test(segment) ||
      /json\s*\([^)]*(?:access_token|refresh_token|session_hash|pin_hash)/i.test(segment);
    if (properties.secret) guards.push({ kind: "secret_handling", description: "Secret/token sealing or constant-time comparison found", file: candidate.file, line: candidate.line, evidence: candidate.code });
  }

  if (candidate.category === "webhook") {
    const signature = firstMatch(context, /verifyAppleJws|signedPayload|signature|constantTimeEqual|hub\.verify_token|subscription_id|Forbidden/i);
    if (signature) guards.push({ kind: "signature", description: "Webhook verification / refusal check found", file: signature.file, line: signature.line, evidence: signature.text });
  }

  return { guards, notes, properties };
}

// ---------- Verdict ----------

export function decideVerdict(candidate, entry, analysis) {
  const kinds = new Set(analysis.guards.map((guard) => guard.kind));
  const hasAuth = kinds.has("auth") || kinds.has("signature") || kinds.has("origin");
  const hasValidation = kinds.has("validation");
  const p = analysis.properties;

  if (!entry) return "unreachable";
  if (entry.type === "runtime_unresolved") return "needs_human_review";

  switch (candidate.category) {
    case "sql":
      if (p.sqlStatic) return "guarded";
      if (p.sqlBound && !p.sqlDynamic) return "guarded";
      if (p.sqlDynamic && !p.sqlBound) return "likely_reachable";
      if (p.sqlDynamic && p.sqlBound) return "needs_human_review";
      if (!p.sqlBound) return hasValidation ? "needs_human_review" : "likely_reachable";
      return "needs_human_review";
    case "state_mutation":
      if (p.sqlStatic || (p.sqlBound && !p.sqlDynamic)) {
        if (hasAuth && hasValidation) return "guarded";
        if (!hasAuth) return "likely_reachable";
        return "needs_human_review";
      }
      if (p.sqlDynamic && !p.sqlBound) return "likely_reachable";
      return hasAuth && hasValidation ? "needs_human_review" : "likely_reachable";
    case "dom_xss":
      if (p.dom === "static" || p.dom === "escaped") return "guarded";
      if (p.dom === "unescaped_interpolation") return "likely_reachable";
      return "needs_human_review";
    case "network":
      if (p.network === "fixed") return "guarded";
      if (p.network === "dynamic") return "likely_reachable";
      return "needs_human_review";
    case "code_exec":
      if (p.codeExec === "static") return "guarded";
      if (p.codeExec === "dynamic") return "likely_reachable";
      return "needs_human_review";
    case "webhook":
      return kinds.has("signature") || kinds.has("auth") || kinds.has("validation") ? "guarded" : "needs_human_review";
    case "auth_token":
      if (p.tokenLeak) return "likely_reachable";
      if (p.secret && (hasAuth || kinds.has("secret_handling"))) return "guarded";
      return "needs_human_review";
    default:
      if (hasAuth && hasValidation) return "guarded";
      if (entry.route && /api\//.test(entry.route) && !hasAuth) return "needs_human_review";
      return "needs_human_review";
  }
}

// ---------- Candidate collection ----------

function detectSink(line) {
  const matches = [];
  for (const pattern of SINK_PATTERNS) {
    if (pattern.regex.test(line)) matches.push(pattern);
  }
  return matches;
}

function semgrepCategory(result) {
  const id = String(result.check_id || "").toLowerCase();
  const message = String(result.extra?.message || "").toLowerCase();
  const metadata = JSON.stringify(result.extra?.metadata || {}).toLowerCase();
  const text = `${id} ${message} ${metadata}`;
  if (/sql|sqli|query|injection/.test(text) && /sql|query|d1|database/.test(text)) return "sql";
  if (/xss|innerhtml|outerhtml|html-injection|dom/.test(text)) return "dom_xss";
  if (/eval|code-injection|function-constructor|dynamic-code/.test(text)) return "code_exec";
  if (/ssrf|fetch|url|request-forgery/.test(text)) return "network";
  if (/webhook|signature|signedpayload/.test(text)) return "webhook";
  if (/token|secret|credential|auth/.test(text)) return "auth_token";
  return "generic";
}

function gatherCandidates({ root, diff, semgrep, fileLines }) {
  const candidates = new Map();
  const push = (candidate) => {
    const key = `${candidate.file}:${candidate.line}`;
    if (candidates.has(key)) {
      const existing = candidates.get(key);
      existing.sources = [...new Set([...existing.sources, ...candidate.sources])];
      if (candidate.semgrep) existing.semgrep = candidate.semgrep;
      if (existing.category === "generic" && candidate.category !== "generic") existing.category = candidate.category;
      return;
    }
    candidates.set(key, candidate);
  };

  // Deterministic grep on added lines in changed files. The agent's own rule
  // definitions and message strings are scanner configuration, not app sinks.
  for (const [file, addedLines] of diff.added.entries()) {
    if (file === "scripts/reachability-triage.mjs") continue;
    if (!addedLines || addedLines.size === 0) continue;
    const lines = fileLines(file);
    if (!lines.length) continue;
    const ext = path.extname(file).toLowerCase();
    if (ext && !CODE_EXTENSIONS.has(ext) && !file.startsWith("production-source/worker/")) continue;
    for (const lineNo of [...addedLines].sort((a, b) => a - b)) {
      const code = lines[lineNo - 1];
      if (code === undefined || isComment(code)) continue;
      // Pattern-definition lines are scanner configuration, not application sinks.
      if (/\bregex\s*:|new\s+RegExp\s*\(|\bRegExp\s*\(/.test(code)) continue;
      const matches = detectSink(code);
      if (!matches.length) continue;
      // Keep one primary sink per line: the most specific security category.
      const primary = matches[0];
      push({
        source: "grep",
        sources: ["grep"],
        ruleId: null,
        category: primary.category,
        label: primary.label,
        file,
        line: lineNo,
        code: code.trim().slice(0, 400),
        severity: "info",
        message: `Changed line matches ${primary.label.toLowerCase()} pattern.`,
      });
    }
  }

  // Semgrep findings, limited to changed lines when the diff has added lines
  // for that file so pre-existing noise does not hide new risk.
  for (const result of semgrep.results || []) {
    const file = String(result.path || "").replace(/^\.\//, "");
    if (!file) continue;
    const line = Number(result.start?.line || 0);
    if (!line) continue;
    const added = diff.added.get(file);
    if (added && added.size > 0 && !added.has(line)) continue;
    const lines = fileLines(file);
    const code = lines[line - 1]?.trim().slice(0, 400) || String(result.extra?.lines || "").trim().slice(0, 400);
    const category = semgrepCategory(result);
    push({
      source: "semgrep",
      sources: ["semgrep"],
      ruleId: result.check_id || "semgrep",
      category,
      label: category === "generic" ? "Semgrep finding" : SINK_PATTERNS.find((p) => p.category === category)?.label || "Semgrep finding",
      file,
      line,
      code,
      severity: result.extra?.severity || "info",
      message: result.extra?.message || "Semgrep rule matched this changed line.",
      semgrep: {
        check_id: result.check_id || "",
        severity: result.extra?.severity || "info",
        message: result.extra?.message || "",
      },
    });
  }
  return [...candidates.values()];
}

// ---------- Optional LLM enrichment ----------

function extractJson(text) {
  const cleaned = String(text || "").replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) throw new Error("LLM response did not contain a JSON object");
  return JSON.parse(cleaned.slice(start, end + 1));
}

function sanitizeCitations(citations, root) {
  const out = [];
  for (const citation of Array.isArray(citations) ? citations : []) {
    const file = String(citation?.file || "");
    const line = Number(citation?.line || 0);
    if (!file || !Number.isInteger(line) || line < 1) continue;
    const lines = getLines(root, file);
    if (!lines.length || line > lines.length) continue;
    out.push({ file, line });
  }
  return out.slice(0, 8);
}

async function enrichWithLLM(findings, env, root) {
  const anthropic = env.ANTHROPIC_API_KEY;
  const openai = env.OPENAI_API_KEY;
  if (env.TRIAGE_DISABLE_LLM === "1") return { mode: "deterministic-only", note: "LLM enrichment disabled by TRIAGE_DISABLE_LLM=1." };
  if (!anthropic && !openai) return { mode: "deterministic-only", note: "No ANTHROPIC_API_KEY or OPENAI_API_KEY in env; deterministic-only mode." };
  if (!findings.length) return { mode: "deterministic-only", note: "No findings to enrich." };

  const schema = `Return ONLY JSON matching: {"enrichments":[{"file":"path","line":123,"verdict":"likely_reachable|guarded|unreachable|needs_human_review","entry":"...","policy":"...","sink":"...","rationale":"...","citations":[{"file":"path","line":123}]}]}`;
  const system = `You are a read-only security reachability reviewer. Trace Entry -> Service -> Policy -> Sink for each finding. Never claim a path is safe without a concrete guard/citation. Prefer needs_human_review over false safe. Only cite files and line numbers present in the supplied evidence. ${schema}`;
  const payload = JSON.stringify({
    findings: findings.slice(0, 25).map((finding) => ({
      file: finding.file,
      line: finding.line,
      category: finding.category,
      deterministic_verdict: finding.verdict,
      code: finding.code,
      message: finding.message,
      entry: finding.entry ? { type: finding.entry.type, description: finding.entry.description, file: finding.entry.file, line: finding.entry.line } : null,
      guards: finding.analysis.guards.map((guard) => ({ kind: guard.kind, file: guard.file, line: guard.line })),
    })),
  });

  try {
    let text;
    if (anthropic) {
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": anthropic, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({
          model: env.TRIAGE_ANTHROPIC_MODEL || "claude-3-5-haiku-latest",
          max_tokens: 1800,
          system,
          messages: [{ role: "user", content: payload }],
        }),
      });
      if (!response.ok) throw new Error(`Anthropic API returned HTTP ${response.status}`);
      const data = await response.json();
      text = (data.content || []).map((part) => part.text || "").join("\n");
    } else {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${openai}` },
        body: JSON.stringify({
          model: env.TRIAGE_OPENAI_MODEL || "gpt-4o-mini",
          response_format: { type: "json_object" },
          messages: [{ role: "system", content: system }, { role: "user", content: payload }],
        }),
      });
      if (!response.ok) throw new Error(`OpenAI API returned HTTP ${response.status}`);
      const data = await response.json();
      text = data.choices?.[0]?.message?.content || "";
    }
    const parsed = extractJson(text);
    const enrichments = new Map();
    for (const item of Array.isArray(parsed.enrichments) ? parsed.enrichments : []) {
      const file = String(item?.file || "");
      const line = Number(item?.line || 0);
      const verdict = ALLOWED_VERDICTS.includes(item?.verdict) ? item.verdict : null;
      if (!file || !Number.isInteger(line) || !verdict) continue;
      enrichments.set(`${file}:${line}`, {
        verdict,
        entry: String(item.entry || "").slice(0, 300),
        policy: String(item.policy || "").slice(0, 300),
        sink: String(item.sink || "").slice(0, 300),
        rationale: String(item.rationale || "").slice(0, 700),
        citations: sanitizeCitations(item.citations, root),
        provider: anthropic ? "anthropic" : "openai",
      });
    }
    // Never let an optional LLM downgrade deterministic risk to a safer claim.
    for (const finding of findings) {
      const enrichment = enrichments.get(`${finding.file}:${finding.line}`);
      if (!enrichment) continue;
      finding.llm = enrichment;
      if (VERDICT_RANK[enrichment.verdict] > VERDICT_RANK[finding.verdict]) {
        finding.deterministicVerdict = finding.verdict;
        finding.verdict = enrichment.verdict;
        finding.verdictSource = "LLM-assisted escalation";
      }
    }
    return { mode: "llm-enriched", note: `LLM enrichment used (${anthropic ? "anthropic" : "openai"}); deterministic verdicts are never downgraded.` };
  } catch (error) {
    return { mode: "deterministic-only", note: `LLM enrichment skipped: ${error.message}` };
  }
}

// ---------- Markdown report ----------

function codeFence(code) {
  const clean = String(code || "").replace(/\r/g, "");
  return clean.includes("```") ? `\`\`\`\`text\n${clean}\n\`\`\`\`` : `\`\`\`text\n${clean}\n\`\`\``;
}

function short(text, max = 220) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function renderReport({ findings, diff, semgrep, envNote, base, commit }) {
  const counts = {
    likely_reachable: 0,
    needs_human_review: 0,
    guarded: 0,
    unreachable: 0,
  };
  for (const finding of findings) counts[finding.verdict] += 1;
  const mode = envNote.mode;
  const lines = [];
  lines.push(MARKER);
  lines.push("# Security & Reachability Triage (advisory)");
  lines.push("");
  lines.push(`**Commit:** \`${commit || "unknown"}\` · **Base:** \`${base}\` · **Mode:** ${mode}`);
  lines.push(`**Changed files scanned:** ${diff.files.length} · **Findings:** ${findings.length} (likely_reachable: ${counts.likely_reachable}, needs_human_review: ${counts.needs_human_review}, guarded: ${counts.guarded}, unreachable: ${counts.unreachable})`);
  lines.push("");
  lines.push("> Advisory only. Read-only analysis: this agent never merges, never changes code, never auto-dismisses findings, and never blocks this pull request yet. `guarded` is a static heuristic, not proof; `needs_human_review` stays open until a reviewer confirms the trace.");
  lines.push("");
  lines.push(`**Static inputs:** Semgrep results: ${(semgrep.results || []).length}; Semgrep errors: ${(semgrep.errors || []).length}. ${envNote.note}`);
  lines.push("");

  if (!findings.length) {
    lines.push("## Findings");
    lines.push("");
    lines.push("No changed-line findings from Semgrep or the sensitive-sink scan. This is not a clean bill of health: review the changed files and the Semgrep scope manually.");
    lines.push("");
  } else {
    lines.push("## Findings");
    lines.push("");
    const ordered = [...findings].sort((a, b) => {
      const rank = VERDICT_RANK[b.verdict] - VERDICT_RANK[a.verdict];
      if (rank !== 0) return rank;
      return `${a.file}:${a.line}`.localeCompare(`${b.file}:${b.line}`);
    });
    const shown = ordered.slice(0, 35);
    shown.forEach((finding, index) => {
      lines.push(`### ${index + 1}. \`${finding.verdict}\` — \`${finding.file}:${finding.line}\``);
      lines.push("");
      lines.push(`- **Sink (${finding.category} / ${finding.label}):** \`${short(finding.code, 180)}\``);
      if (finding.semgrep) {
        lines.push(`- **Semgrep:** \`${finding.semgrep.check_id}\` (${finding.semgrep.severity}) — ${short(finding.semgrep.message, 240)}`);
      }
      if (finding.entry) {
        lines.push(`- **Entry:** ${finding.entry.description} at \`${finding.entry.file}:${finding.entry.line}\``);
        if (finding.entry.callChain && finding.entry.callChain.length > 1) {
          const chain = finding.entry.callChain.map((step) => `\`${step.file}:${step.line}\` (${step.function || "call"})`).join(" → ");
          lines.push(`- **Call path:** ${chain}`);
        }
      } else {
        lines.push("- **Entry:** none found by the static entry scan (file is outside the Worker/browser runtime or no route/handler reaches it).");
      }
      if (!finding.entry) {
        lines.push("- **Policy / guards found:** not evaluated (no runtime entry or call path found).");
      } else if (finding.analysis.guards.length) {
        const guardText = finding.analysis.guards.map((guard) => `${guard.description} at \`${guard.file}:${guard.line}\``).join("; ");
        lines.push(`- **Policy / guards found:** ${guardText}`);
      } else {
        lines.push("- **Policy / guards found:** none in the scanned call-path context.");
      }
      if (finding.entry && finding.analysis.notes.length) {
        lines.push(`- **Manual note:** ${finding.analysis.notes.join(" ")}`);
      }
      if (finding.llm) {
        lines.push(`- **LLM-assisted trace (${finding.llm.provider}, non-authoritative):** verdict \`${finding.llm.verdict}\`${finding.llm.entry ? `; entry: ${short(finding.llm.entry, 160)}` : ""}${finding.llm.policy ? `; policy: ${short(finding.llm.policy, 160)}` : ""}${finding.llm.sink ? `; sink: ${short(finding.llm.sink, 160)}` : ""}. ${short(finding.llm.rationale, 280)}`);
        if (finding.llm.citations.length) {
          lines.push(`- **LLM citations:** ${finding.llm.citations.map((c) => `\`${c.file}:${c.line}\``).join(", ")}`);
        }
        if (finding.verdictSource) lines.push(`- **Verdict note:** ${finding.verdictSource} (deterministic was \`${finding.deterministicVerdict}\`; LLM cannot downgrade).`);
      }
      lines.push("");
      lines.push("<details><summary>Evidence at the changed line</summary>");
      lines.push("");
      lines.push(`\`${finding.file}:${finding.line}\``);
      lines.push(codeFence(finding.code));
      lines.push("</details>");
      lines.push("");
    });
    if (ordered.length > shown.length) {
      lines.push(`_${ordered.length - shown.length} additional lower-priority findings omitted from the comment to keep it readable; run \`node scripts/reachability-triage.mjs\` locally for the full detail._`);
      lines.push("");
    }
  }

  lines.push("## Changed files");
  lines.push("");
  if (diff.files.length) {
    for (const file of diff.files.slice(0, 60)) lines.push(`- \`${file}\``);
    if (diff.files.length > 60) lines.push(`- … ${diff.files.length - 60} more`);
  } else {
    lines.push("- No changed files found in the diff.");
  }
  lines.push("");
  if ((semgrep.errors || []).length) {
    lines.push("## Semgrep errors");
    lines.push("");
    for (const error of semgrep.errors.slice(0, 10)) lines.push(`- ${short(error.message || error.type || JSON.stringify(error), 220)}`);
    lines.push("");
  }
  lines.push("## Triage guidance");
  lines.push("");
  lines.push("- `likely_reachable`: untrusted input appears to reach a sensitive sink without an auth, validation, signature or parameterization guard.");
  lines.push("- `needs_human_review`: the static trace is incomplete or the guard cannot be proven; treat it as open, not safe.");
  lines.push("- `guarded`: a concrete guard was found in the scanned path; still verify business logic and edge cases.");
  lines.push("- `unreachable`: no runtime entry or call path was found; confirm the file is not deployed.");
  lines.push("");
  return lines.join("\n");
}

// ---------- GitHub comment upsert ----------

async function githubApi(url, token, options = {}) {
  const response = await fetch(`https://api.github.com${url}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "cga-security-triage-agent",
      ...(options.headers || {}),
    },
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`GitHub API ${url} returned HTTP ${response.status}: ${detail.slice(0, 200)}`);
  }
  return response.status === 204 ? null : response.json();
}

async function upsertComment(reportPath, env) {
  const token = env.GITHUB_TOKEN || env.GH_TOKEN;
  const repo = env.GITHUB_REPOSITORY;
  const issue = env.PR_NUMBER;
  if (!token || !repo || !issue) {
    log("post skipped: GITHUB_TOKEN, GITHUB_REPOSITORY and PR_NUMBER are required");
    return { posted: false, reason: "missing env" };
  }
  if (!existsSync(reportPath)) {
    log(`post skipped: report not found at ${reportPath}`);
    return { posted: false, reason: "missing report" };
  }
  const body = readFileSync(reportPath, "utf8");
  const withMarker = body.includes(MARKER) ? body : `${MARKER}\n${body}`;
  let existing = [];
  for (let page = 1; page <= 10; page += 1) {
    const batch = await githubApi(`/repos/${repo}/issues/${issue}/comments?per_page=100&page=${page}`, token);
    if (!Array.isArray(batch)) break;
    existing = existing.concat(batch);
    if (batch.length < 100) break;
  }
  const match = existing.find((comment) => String(comment.body || "").includes(MARKER));
  if (match) {
    await githubApi(`/repos/${repo}/issues/comments/${match.id}`, token, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: withMarker }),
    });
    return { posted: true, action: "updated", commentId: match.id };
  }
  const created = await githubApi(`/repos/${repo}/issues/${issue}/comments`, token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body: withMarker }),
  });
  return { posted: true, action: "created", commentId: created?.id };
}

// ---------- Main ----------

async function runAnalysis(args) {
  const root = args.root;
  const diffText = args.diffFile ? readFileSync(args.diffFile, "utf8") : getGitDiff(root, args.base);
  const diff = parseDiff(diffText);
  const semgrepPath = args.semgrep || (existsSync(path.join(root, "semgrep.json")) ? path.join(root, "semgrep.json") : null);
  let semgrep = { results: [], errors: [] };
  if (semgrepPath && existsSync(semgrepPath)) {
    try {
      const parsed = JSON.parse(readFileSync(semgrepPath, "utf8"));
      semgrep = { results: Array.isArray(parsed.results) ? parsed.results : [], errors: Array.isArray(parsed.errors) ? parsed.errors : [] };
    } catch (error) {
      semgrep = { results: [], errors: [{ message: `Semgrep JSON could not be parsed: ${error.message}` }] };
    }
  }
  if (!diff.files.length && semgrep.results.length) {
    for (const result of semgrep.results) {
      const file = String(result.path || "").replace(/^\.\//, "");
      if (file && !diff.files.includes(file)) {
        diff.files.push(file);
        if (!diff.added.has(file)) diff.added.set(file, new Set());
      }
    }
  }

  const fileLines = (file) => getLines(root, file);
  const { defs, files: runtimeFiles } = buildFunctionIndex(root);
  const callers = buildCallerMap(root, defs, runtimeFiles);
  const candidates = gatherCandidates({ root, diff, semgrep, fileLines });

  const findings = [];
  for (const candidate of candidates) {
    const linesByFile = (file) => getLines(root, file);
    const entry = findEntryFor({ root, defs, callers, file: candidate.file, line: candidate.line, linesByFile });
    const context = contextFor({ root, file: candidate.file, line: candidate.line, entry });
    const analysis = analyzeGuards({ root, candidate, entry, context });
    const verdict = decideVerdict(candidate, entry, analysis);
    findings.push({ ...candidate, entry, analysis, verdict });
  }

  const envNote = await enrichWithLLM(findings, process.env, root);
  const commit = (() => {
    try {
      return execFileSync("git", ["-C", root, "rev-parse", "--short", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
      return "unknown";
    }
  })();
  const report = renderReport({ findings, diff, semgrep, envNote, base: args.base, commit });
  if (args.output) {
    mkdirSync(path.dirname(args.output), { recursive: true });
    writeFileSync(args.output, report, "utf8");
  }
  console.log(report);
  return { report, findings, diff, semgrep };
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`reachability-triage: ${error.message}`);
    process.exit(1);
  }
  if (args.help) {
    console.log("Usage: node scripts/reachability-triage.mjs [--root DIR] [--base origin/main] [--semgrep semgrep.json] [--diff-file mock.diff] [--output report.md] [--post-report report.md]");
    return;
  }
  if (args.postReport) {
    try {
      const result = await upsertComment(args.postReport, process.env);
      log(JSON.stringify({ security_triage_comment: result }));
    } catch (error) {
      log(`security-triage comment skipped: ${error.message}`);
    }
    return; // advisory mode: never fail the workflow
  }
  try {
    await runAnalysis(args);
  } catch (error) {
    // Advisory mode: report the failure as a comment-friendly report and keep exit code 0.
    const fallback = `${MARKER}\n# Security & Reachability Triage (advisory)\n\nThe triage script could not complete: ${short(error.message, 300)}\n\nNo conclusion can be drawn from this run. Please inspect the workflow logs.\n`;
    if (args.output) {
      try {
        mkdirSync(path.dirname(args.output), { recursive: true });
        writeFileSync(args.output, fallback, "utf8");
      } catch { /* ignore */ }
    }
    console.log(fallback);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().then(() => process.exit(0)).catch((error) => {
    console.error(`reachability-triage: ${error.message}`);
    process.exit(0); // advisory mode
  });
}

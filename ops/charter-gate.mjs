// Charter gate (Dot's bounce, automated) — tracking issue #285.
// Pure evaluation is exported for tests; CLI mode reads the PR through the
// GitHub API, posts one PUSHBACK comment naming the smallest fix when the
// 4-line handoff is incomplete, strips `audit:pass` on synchronize (any new
// commit voids the PASS), and exits 1 on pushback. It never merges, never
// approves, and silence never opens a gate: the trusted required status
// remains governance-guard on the default branch.
const REQUIRED = [
  ['What changed', /what changed\s*:\s*\S/i],
  ['Proof it works', /proof it works\s*:\s*\S/i],
  ['Files touched', /files touched\s*:\s*\S/i],
  ['How to test', /how to test\s*:\s*\S/i],
];
const MEDIA = [
  ['What is shipping and where', /what is shipping and where\s*:\s*\S/i],
  ['iPhone preview link', /iphone preview link\s*:\s*\S/i],
  ['Rights and form-safety check', /rights and form-safety check\s*:\s*\S/i],
  ['How to verify on device', /how to verify on device\s*:\s*\S/i],
];
const stripComments = (s) => String(s || '').replace(/<!--[\s\S]*?-->/g, '');

export function evaluateCharterGate({ body = '', labels = [] } = {}) {
  const text = stripComments(body);
  const missing = REQUIRED.filter(([, re]) => !re.test(text)).map(([n]) => n);
  const labelSet = new Set(labels);
  const codexLabels = ['media-asset', 'dev-support'].filter((l) => labelSet.has(l));
  const builderCodex = /builder\s*:\s*codex/i.test(text);
  const problems = [];
  if (missing.length) problems.push(`missing handoff line(s): ${missing.join(', ')}`);
  if (builderCodex && codexLabels.length !== 1) {
    problems.push('unlabeled Codex PR: add exactly one of `media-asset` or `dev-support`');
  }
  if (codexLabels.length > 1) problems.push('Codex PR has both labels: keep exactly one');
  if (labelSet.has('media-asset')) {
    const mediaMissing = MEDIA.filter(([, re]) => !re.test(text)).map(([n]) => n);
    if (mediaMissing.length) problems.push(`missing media line(s): ${mediaMissing.join(', ')}`);
  }
  return { pass: problems.length === 0, problems };
}

async function api(path, opts = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...opts,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (!res.ok && res.status !== 404) throw new Error(`${opts.method || 'GET'} ${path} -> ${res.status}`);
  return res.status === 404 ? null : res.json();
}

async function main() {
  const repo = process.env.GITHUB_REPOSITORY;
  const pr = process.env.PR_NUMBER;
  const action = process.env.EVENT_ACTION;
  if (!repo || !pr) throw new Error('GITHUB_REPOSITORY and PR_NUMBER required');
  if (action === 'synchronize') {
    await api(`/repos/${repo}/issues/${pr}/labels/${encodeURIComponent('audit:pass')}`, { method: 'DELETE' });
  }
  const pull = await api(`/repos/${repo}/pulls/${pr}`);
  const labels = (pull.labels || []).map((l) => l.name);
  const { pass, problems } = evaluateCharterGate({ body: pull.body || '', labels });
  if (pass) { console.log('charter-gate: handoff complete, Dot gate-pass to Claude'); return; }
  const marker = '<!-- charter-gate-pushback -->';
  const comments = await api(`/repos/${repo}/issues/${pr}/comments?per_page=100`);
  const already = (comments || []).some((c) => c.body.includes(marker) && c.body.includes(pull.head.sha));
  if (!already) {
    await api(`/repos/${repo}/issues/${pr}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body: `${marker}\n**PUSHBACK (Dot, charter #285)** on \`${pull.head.sha}\`: ${problems.join('; ')}.\nSmallest fix: complete the line(s) above in the PR description, tied to this exact SHA. Status returns to the builder; Claude does not audit until the handoff is complete.` }),
    });
  }
  console.error(`charter-gate PUSHBACK: ${problems.join('; ')}`);
  process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}

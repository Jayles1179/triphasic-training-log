// Read-only external canary. No credentials, query data, payloads or raw errors are retained.
import { pathToFileURL } from 'node:url';

const ORIGIN = 'https://app.cgaathletics.fit';
const TARGETS = Object.freeze([
  { label: 'app_entry', path: '/', status: 302 },
  { label: 'exercise_registry', path: '/exercise-videos.js', status: 200 },
  { label: 'signed_out_session', path: '/api/app/me', status: 401 },
]);

function correctResponse(target, response) {
  if (response.status !== target.status) return false;
  if (target.label === 'app_entry') {
    const location = response.headers.get('location');
    if (!location) return false;
    try {
      const url = new URL(location, ORIGIN);
      return url.origin === ORIGIN && !url.username && !url.password && url.pathname === '/signin';
    } catch { return false; }
  }
  if (target.label === 'exercise_registry') {
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    return ['text/javascript', 'application/javascript'].includes(type);
  }
  return true;
}

export async function probe({ fetcher = fetch, now = () => performance.now() } = {}) {
  return Promise.all(TARGETS.map(async target => {
    const start = now();
    let result = 'unreachable';
    let httpStatus = null;
    try {
      const response = await fetcher(ORIGIN + target.path, {
        method: 'GET', redirect: 'manual', credentials: 'omit',
        signal: AbortSignal.timeout(12000),
        headers: { 'Cache-Control': 'no-cache' },
      });
      httpStatus = response.status;
      result = correctResponse(target, response) ? 'passed' : 'contract_failed';
      // We only use the response status and the allowlisted contract headers.
      void response.body?.cancel().catch(() => {});
    } catch (err) {
      result = err?.name === 'TimeoutError' ? 'timeout' : 'unreachable';
    }
    return { check: target.label, result, httpStatus, durationMs: Math.max(0, Math.round((now() - start) / 10) * 10) };
  }));
}

export async function runCanary({ fetcher, now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  timestamp = () => new Date().toISOString() } = {}) {
  const first = await probe({ fetcher, now });
  const failed = first.filter(x => x.result !== 'passed');
  if (failed.length === 0) return { checkedAt: timestamp(), state: 'passed', samples: [first] };
  await sleep(15000);
  const second = await probe({ fetcher, now });
  const stillFailed = second.some(x => x.result !== 'passed' && failed.some(f => f.check === x.check));
  return { checkedAt: timestamp(), state: stillFailed ? 'confirmed_failure' : 'inconclusive', samples: [first, second] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await runCanary();
  console.log(JSON.stringify(result));
  process.exitCode = { passed: 0, confirmed_failure: 1, inconclusive: 2 }[result.state];
}

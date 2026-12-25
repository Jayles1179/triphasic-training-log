import assert from 'node:assert/strict';

const origin = process.argv[2] ?? 'http://127.0.0.1:8765';
if (new URL(origin).hostname !== '127.0.0.1') {
  throw new Error('Run only against the local disposable preview.');
}
const pin = process.env.APP_PIN ?? 'test-pin';
const endpoint = origin + '/api/journal';
// The preview supplies a session cookie to requests that arrive without one;
// this header opts out so the smoke can see the gate as a signed-out visitor.
const noAuth = { headers: { 'x-preview-no-auth': '1' } };

// --- The PIN gate ---
const unauthenticated = await fetch(endpoint, noAuth);
assert.equal(unauthenticated.status, 401);
assert.deepEqual(await unauthenticated.json(), { error: 'Sign-in required' });
const gatedShell = await fetch(origin + '/', { ...noAuth, redirect: 'manual' });
assert.equal(gatedShell.status, 302);
assert.match(gatedShell.headers.get('location') ?? '', /\/signin$/);
const signinForm = await fetch(origin + '/signin', noAuth);
assert.equal(signinForm.status, 200);
assert.match(await signinForm.text(), /<form method="post" action="\/signin">/);

const wrongPin = await fetch(origin + '/signin', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ pin: 'not-the-pin' }),
  redirect: 'manual'
});
assert.equal(wrongPin.status, 401);
assert.match(await wrongPin.text(), /That PIN didn't match/);

const signin = await fetch(origin + '/signin', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ pin }),
  redirect: 'manual'
});
assert.equal(signin.status, 303);
const setCookie = signin.headers.get('set-cookie') ?? '';
assert.match(setCookie, /^triphasic_session=[A-Za-z0-9_-]+; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=34560000/);
const cookie = setCookie.split(';')[0];
const auth = { headers: { Cookie: cookie } };

// --- The journal, behind the gate ---
const shell = await fetch(origin + '/', auth);
assert.equal(shell.status, 200);
const shellHTML = await shell.text();
assert.match(shellHTML, /name="journal-account" content="jason"/);
const context = shellHTML.match(/<meta name="journal-context" content="([A-Za-z0-9_-]{43})">/)?.[1];
assert.match(context ?? '', /^[A-Za-z0-9_-]{43}$/, 'served disposable journal context');
const unbound = await fetch(endpoint, auth);
assert.equal(unbound.status, 409);
assert.equal((await unbound.json()).code, 'JOURNAL_CONTEXT_CHANGED');
const journalAuth = { headers: { Cookie: cookie, 'X-CGA-Journal-Context': context } };
const read = async () => {
  const response = await fetch(endpoint, journalAuth);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('X-CGA-Journal-Revision') ?? '', /^[A-Za-z0-9_-]{43}$/, 'server-issued journal revision');
  return response;
};
const patch = async body => {
  const before = await read();
  const revision = before.headers.get('X-CGA-Journal-Revision');
  await before.text();
  return fetch(endpoint, {
    method: 'PATCH',
    headers: { ...journalAuth.headers, Origin: origin, 'Content-Type': 'application/json', 'X-CGA-Journal-Revision': revision },
    body: JSON.stringify(body)
  });
};

assert.deepEqual(await (await read()).json(), { sessions: {}, conditioning: {} });

const first = await patch({
  sessions: { '0-0': { sets: { squat: {
    0: { load: '215', value: '3', rpe: '7', done: true }, 1: { load: '220' }
  } } } }
});
assert.equal(first.status, 200);
const second = await patch({
  sessions: { '0-0': { finished: '2026-11-25T21:15:00.000Z', sets: { squat: { 0: { rpe: '6.5' } } } } },
  conditioning: { '2026-11-25': { activity: 'Run', minutes: '20', week: 0 } }
});
assert.equal(second.status, 200);
const result = await (await read()).json();
assert.deepEqual(result.sessions['0-0'].sets.squat, {
  0: { load: '215', value: '3', rpe: '6.5', done: true }, 1: { load: '220' }
});
assert.equal(result.conditioning['2026-11-25'].activity, 'Run');
assert.equal((await patch({ unexpected: true })).status, 400);
assert.equal((await patch({ sessions: { '0-0': { finished: null } } })).status, 200);
const reopened = await (await read()).json();
assert.equal(reopened.sessions['0-0'].finished, undefined);
assert.equal(reopened.sessions['0-0'].sets.squat['0'].done, true);
console.log('PASS: PIN gate (401 signed out, wrong PIN rejected, sign-in cookie issued), Worker shell, journal writes, merged changes, retained draft, validation and reopening');

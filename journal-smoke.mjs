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
assert.match(setCookie, /^triphasic_session=[A-Za-z0-9_-]+; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=15552000/);
const cookie = setCookie.split(';')[0];
const auth = { headers: { Cookie: cookie } };

// --- The journal, behind the gate ---
const patch = body => fetch(endpoint, {
  method: 'PATCH',
  headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: cookie },
  body: JSON.stringify(body)
});

const shell = await fetch(origin + '/', auth);
assert.equal(shell.status, 200);
assert.match(await shell.text(), /name="journal-account" content="jason"/);
assert.deepEqual(await (await fetch(endpoint, auth)).json(), { sessions: {}, conditioning: {} });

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
const result = await (await fetch(endpoint, auth)).json();
assert.deepEqual(result.sessions['0-0'].sets.squat, {
  0: { load: '215', value: '3', rpe: '6.5', done: true }, 1: { load: '220' }
});
assert.equal(result.conditioning['2026-11-25'].activity, 'Run');
assert.equal((await patch({ unexpected: true })).status, 400);
assert.equal((await patch({ sessions: { '0-0': { finished: null } } })).status, 200);
const reopened = await (await fetch(endpoint, auth)).json();
assert.equal(reopened.sessions['0-0'].finished, undefined);
assert.equal(reopened.sessions['0-0'].sets.squat['0'].done, true);
console.log('PASS: PIN gate (401 signed out, wrong PIN rejected, sign-in cookie issued), Worker shell, journal writes, merged changes, retained draft, validation and reopening');

const trainerCheckinTable = `CREATE TABLE IF NOT EXISTS trainer_checkins (
  user_id TEXT NOT NULL, entry_id TEXT NOT NULL, program TEXT NOT NULL,
  session_key TEXT NOT NULL, created_at TEXT NOT NULL, profile TEXT NOT NULL, plan TEXT NOT NULL,
  PRIMARY KEY (user_id, entry_id)
)`;
const trainerOption = (options, value) => typeof value === "string" && Object.hasOwn(options, value);
const validTrainerEntry = value => object(value) &&
  ((Object.keys(value).length === 12 && !Object.hasOwn(value, "illness")) ||
    (Object.keys(value).length === 13 && Object.hasOwn(value, "illness") && ["none", "above", "below", "unknown"].includes(value.illness))) &&
  typeof value.id === "string" && /^[a-f0-9-]{36}$/.test(value.id) &&
  typeof value.program === "string" && Object.hasOwn(trainerPrograms, value.program) &&
  typeof value.sessionKey === "string" && sessionKeys.test(value.sessionKey) &&
  trainerOption(trainerFit, value.fit) && trainerOption(trainerBarrier, value.barrier) &&
  trainerOption(trainerFocus, value.focus) && trainerOption(trainerGoals, value.goal) &&
  typeof value.exerciseKey === "string" && (value.exerciseKey === "" || exerciseKeys.test(value.exerciseKey)) &&
  (value.minutes === null || (Number.isInteger(value.minutes) && value.minutes >= 0 && value.minutes <= 240)) &&
  ["exercise","change","direction"].every(field =>
    typeof value[field] === "string" && value[field].length <= (field === "exercise" ? 120 : 500));

function trainerScreeningContext(account) {
  return account?.member ? {
    status: account.screenStatus ?? "unscreened",
    coachCleared: !!account.coachCleared,
    birthYear: account.birthYear ?? null,
    over45: account.birthYear ? (new Date().getFullYear() - account.birthYear) >= 45 : false,
    underage: !!account.underage
  } : null;
}

function trainerWorkoutSummary(program, key, entry, kind, screening) {
  const elapsed = entry.workoutElapsedMs ?? entry.circuitElapsedMs;
  const minutes = Number(entry.duration ?? entry.minutes) || (elapsed > 0 ? Math.max(1, Math.round(elapsed / 60000)) : 0);
  const rpeLimit = trainerPrescribedRpeLimit(program, key, entry, screening);
  const exercises = Object.entries(entry.sets ?? {}).flatMap(([id, rows]) => {
    const sets = Object.values(rows ?? {}).filter(row => row?.value !== "" && numeric(row?.value))
      .map(row => ({value:row.value, load:row.load ?? "", rpe:row.rpe ?? "",
        cap:trainerSavedRpeLimit(row) ?? rpeLimit}));
    return sets.length ? [{id, cap:rpeLimit, sets}] : [];
  });
  const score = [
    ...["Rounds","Reps","Time in seconds"].flatMap((label, index) => {
      const value = entry[["scoreRounds","scoreReps","scoreSeconds"][index]];
      return value !== "" && numeric(value) ? [`${label} ${value}`] : [];
    }),
    ...(entry.modality || entry.activity ? [entry.modality || entry.activity] : [])
  ].join(" · ");
  return {program, key, kind, date:entry.finished, minutes, exercises, score,
    effort:Number(entry.avgRpe ?? entry.rpe) || null, band:entry.band ?? "", note:entry.note ?? "", rpeLimit};
}

async function trainerWorkouts(env, account) {
  const screening = trainerScreeningContext(account);
  // Member IDs and the colon-delimited journal keys are issued by the Worker.
  // Include journals of past programs even if that program is no longer assigned.
  const rows = await env.DB.prepare(
    "SELECT user_id, data FROM training_logs WHERE user_id = ? OR (user_id >= ? AND user_id < ?)"
  ).bind(account.id, account.id + ":", account.id + ";").all();
  const workouts = [];
  for (const row of rows.results) {
    const program = row.user_id === account.id ? (account.home ?? account.program)
      : row.user_id.slice(account.id.length + 1);
    if (!Object.hasOwn(trainerPrograms, program)) continue;
    let journal;
    try { journal = JSON.parse(row.data); } catch { continue; }
    for (const [field, kind] of [["sessions","workout"], ["conditioning","conditioning"]]) {
      for (const [key, entry] of Object.entries(journal?.[field] ?? {})) {
        if (date(entry?.finished)) workouts.push(trainerWorkoutSummary(program, key, entry, kind, screening));
      }
    }
  }
  return workouts.sort((a,b) => b.date.localeCompare(a.date));
}

async function trainerRecord(env, account) {
  await env.DB.prepare(trainerCheckinTable).run();
  const [record, workouts, entitlements] = await Promise.all([
    env.DB.prepare(`SELECT entry_id, program, session_key, created_at, profile, plan
      FROM trainer_checkins WHERE user_id = ? ORDER BY created_at DESC, entry_id DESC`).bind(account.id).all(),
    trainerWorkouts(env, account),
    account.member ? memberEntitlements(env, account.id) : [account.program]
  ]);
  const checkins = record.results.map(row => ({
    id:row.entry_id, program:row.program, sessionKey:row.session_key, date:row.created_at,
    profile:JSON.parse(row.profile), plan:JSON.parse(row.plan)
  }));
  return {checkins, workouts, entitlements};
}

async function trainerAPI(request,env,account,url,resolved) {
  if (request.method === "GET") return json(await trainerRecord(env, account));
  if (request.method !== "POST") return json({error:"Method not allowed"}, 405);
  if (request.headers.get("Origin") !== url.origin ||
      request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
    return json({error:"Invalid request"}, 403);
  }
  const source = await request.text();
  if (textEncoder.encode(source).length > 8192) return json({error:"Check-in is too large"}, 413);
  let entry;
  try { entry = JSON.parse(source); } catch { return json({error:"Invalid JSON"}, 400); }
  if (!validTrainerEntry(entry)) return json({error:"Invalid check-in fields"}, 400);
  if(resolved?.kind!=="one"||entry.program!==resolved.program||!journalSlotForProgram(entry.sessionKey,resolved.program))
    return json({error:"Open this program before saving a check-in."},409);

  const {fit, barrier, focus, goal, minutes} = entry;
  const profile = {fit, barrier, focus, goal, minutes, illness:entry.illness ?? null,
    exerciseKey:entry.exerciseKey, exercise:entry.exercise.trim(),
    change:entry.change.trim(), direction:entry.direction.trim()};
  const workouts = await trainerWorkouts(env, account);
  let about = null;
  try {
    const row = await env.DB.prepare("SELECT profile FROM member_profiles WHERE user_id = ?").bind(account.id).first();
    if (row) about = JSON.parse(row.profile);
  } catch { /* profile table optional for a first check-in */ }
  const screening = trainerScreeningContext(account);
  const plan = trainerPlan(profile, resolved.program, workouts, {profile:about, screening});
  await env.DB.prepare(trainerCheckinTable).run();
  // A retry after a network interruption uses the same ID and records only once.
  const values=[account.id,entry.id,resolved.program,entry.sessionKey,new Date().toISOString(),JSON.stringify(profile),JSON.stringify(plan)];
  const condition=account.member?`EXISTS(SELECT 1 FROM accounts a JOIN entitlements e ON e.user_id=a.user_id
     WHERE a.user_id=?1 AND a.session_hash=?8 AND a.disabled=0 AND a.underage=0 AND e.program=?3)`:"1";
  if(account.member)values.push(cookieValue(request,SESSION_COOKIE));
  await env.DB.prepare(`INSERT INTO trainer_checkins
    (user_id,entry_id,program,session_key,created_at,profile,plan)
    SELECT ?1,?2,?3,?4,?5,?6,?7 WHERE ${condition}
    ON CONFLICT(user_id,entry_id) DO NOTHING`).bind(...values).run();
  return json(await trainerRecord(env, account));
}

async function trainerRecordPage(request, env, account, url) {
  if (request.method !== "GET") return json({error:"Method not allowed"}, 405);
  let subject = account;
  const member = url.searchParams.get("member");
  if (member) {
    if (account.id !== "jason") return json({error:"Not found"}, 404);
    await ensureAccounts(env);
    const row = await env.DB.prepare("SELECT user_id, program, display_name FROM accounts WHERE user_id = ?")
      .bind(member).first();
    if (!row) return json({error:"Not found"}, 404);
    subject = memberFromRow(row);
  }
  const record = await trainerRecord(env, subject);
  const back = member ? '<a href="/members">Back to members</a>' : '<a href="/">Back to training</a>';
  return new Response(`<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Training record · CGA Athletics</title><link rel="stylesheet" href="/style.css">
</head><body><main class="shell"><section class="panel trainer-history">
<p>${back}</p><h1>${member ? esc(subject.name) + " · " : "Your "}training record</h1>
${trainerHistoryHTML(record,esc)}
</section></main></body></html>`, {headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
}

// ---- PIVOT (Adapt. Align. Advance.) server record and follow-up ------------
// One deterministic pathway shared with the browser engine (web/pivot.js).
// Nothing is written until the member confirms; follow-ups are stored with a
// unique event id so they appear once, survive retries and span devices.
const pivotEventsTable = `CREATE TABLE IF NOT EXISTS pivot_events (
  user_id TEXT NOT NULL, event_id TEXT NOT NULL, kind TEXT NOT NULL, program TEXT NOT NULL,
  target_program TEXT, reason TEXT NOT NULL, input TEXT NOT NULL, bridge INTEGER NOT NULL DEFAULT 0,
  unload_carry INTEGER NOT NULL DEFAULT 0, confirmed_at TEXT NOT NULL, due_at TEXT NOT NULL,
  superseded_by TEXT, followup_answer TEXT, followup_at TEXT, followup_result TEXT, dismissed_at TEXT,
  PRIMARY KEY (user_id, event_id)
)`;
const pivotEventOut = row => ({
  id: row.event_id, kind: row.kind, program: row.program, targetProgram: row.target_program ?? null,
  reason: row.reason, input: JSON.parse(row.input || "{}"), bridge: !!row.bridge, unloadCarry: !!row.unload_carry,
  confirmedAt: row.confirmed_at, dueAt: row.due_at, supersededBy: row.superseded_by ?? null,
  followupAnswer: row.followup_answer ?? null, followupAt: row.followup_at ?? null,
  followupResult: row.followup_result ? JSON.parse(row.followup_result) : null, dismissedAt: row.dismissed_at ?? null
});
async function pivotContextFor(request, env, account) {
  const resolved = account.member ? await resolveMemberProgram(request, env, account) : {kind: "one", program: account.program ?? "rpe"};
  if (resolved.kind !== "one") return {error: "Program not available", status: 403};
  const [workouts, entitlements, profile] = await Promise.all([
    trainerWorkouts(env, account),
    account.member ? memberEntitlements(env, account.id) : Promise.resolve([resolved.program]),
    (async () => {
      try {
        const row = await env.DB.prepare("SELECT profile FROM member_profiles WHERE user_id = ?").bind(account.id).first();
        return row ? JSON.parse(row.profile) : {};
      } catch { return {}; }
    })()
  ]);
  const year = new Date().getFullYear();
  const age = account.birthYear ? year - account.birthYear : (profile?.birthYear ? year - profile.birthYear : null);
  const screening = account.member ? {
    status: account.screenStatus ?? "unscreened", coachCleared: !!account.coachCleared,
    birthYear: account.birthYear ?? null, over45: age != null && age >= 45,
    underage: !!account.underage, notApplicable: false
  } : null;
  // Recent check-ins so the server enforces the pain rule itself (audit FAIL).
  let checkins = [];
  try {
    const rows = await env.DB.prepare(`SELECT entry_id, program, session_key, created_at, profile, plan
      FROM trainer_checkins WHERE user_id = ? ORDER BY created_at DESC, entry_id DESC LIMIT 6`).bind(account.id).all();
    checkins = rows.results.map(row => ({id: row.entry_id, program: row.program, sessionKey: row.session_key,
      date: row.created_at, profile: JSON.parse(row.profile), plan: JSON.parse(row.plan)}));
  } catch { /* no check-in table yet */ }
  // Protect any unfinished session, on any day and in any program (audit FAIL).
  let activeWorkout = false;
  try {
    if (account.member) activeWorkout = (await accountWorkoutRows(env, account)).some(row => row.state !== "idle");
    else {
      const row = await env.DB.prepare("SELECT data FROM training_logs WHERE user_id = ?").bind(account.id).first();
      activeWorkout = row ? persistedWorkoutState(JSON.parse(row.data)) !== "idle" : false;
    }
  } catch { activeWorkout = true; }
  return {program: resolved.program, workouts, entitlements, profile, screening, age, checkins, activeWorkout, now: Date.now()};
}
async function pivotEvents(env, userId) {
  return (await env.DB.prepare("SELECT * FROM pivot_events WHERE user_id = ? ORDER BY confirmed_at DESC, event_id DESC")
    .bind(userId).all()).results.map(pivotEventOut);
}
async function recordPivotConfirm(env, userId, entry) {
  await env.DB.prepare(pivotEventsTable).run();
  await env.DB.prepare(`INSERT INTO pivot_events
    (user_id, event_id, kind, program, target_program, reason, input, bridge, unload_carry, confirmed_at, due_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, event_id) DO NOTHING`)
    .bind(userId, entry.id, entry.kind, entry.program, entry.targetProgram, entry.reason, JSON.stringify(entry.input),
      entry.bridge ? 1 : 0, entry.unloadCarry ? 1 : 0, entry.confirmedAt, entry.dueAt).run();
  // A newer confirmed decision supersedes older unanswered follow-ups.
  await env.DB.prepare(`UPDATE pivot_events SET superseded_by = ?
    WHERE user_id = ? AND event_id <> ? AND superseded_by IS NULL AND followup_answer IS NULL
      AND dismissed_at IS NULL AND confirmed_at <= ?`)
    .bind(entry.id, userId, entry.id, entry.confirmedAt).run();
}
// One-time signed cookie left by a successful PIVOT switch confirmation.
// GET /api/pivot/switch trades it (same account, same active program, recent
// stored switch event) for the bridge or continued-unload choice, then clears
// it. A deep link without this cookie never changes training state.
const PIVOT_SWITCH_COOKIE = "cga_pivot_switch";
const PIVOT_SWITCH_MAX_AGE = 900;
async function pivotSwitchCookie(secret, accountId, program, type, eventId) {
  const signature = await sessionCookieValue(secret, JSON.stringify(["pivot-switch-v1", accountId, program, type, eventId]));
  return `${PIVOT_SWITCH_COOKIE}=${eventId}.${type}.${signature}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${PIVOT_SWITCH_MAX_AGE}`;
}
async function pivotSwitchConsume(request, env, account, url) {
  if (request.method !== "GET") return json({error: "Method not allowed"}, 405);
  const clear = `${PIVOT_SWITCH_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
  const no = () => Response.json({ok: false}, {headers: {...responseHeaders, "Set-Cookie": clear}});
  if (!account.member) return no();
  const raw = cookieValue(request, PIVOT_SWITCH_COOKIE);
  if (!raw || raw.length > 200) return no();
  const [eventId, type, signature] = raw.split(".");
  if (!/^[a-f0-9-]{36}$/.test(eventId ?? "") || !["bridge", "unload-carry"].includes(type) || !/^[A-Za-z0-9_-]{43}$/.test(signature ?? "")) return no();
  const resolved = await resolveMemberProgram(request, env, account);
  if (resolved.kind !== "one") return no();
  const expected = await sessionCookieValue(env.SESSION_SECRET, JSON.stringify(["pivot-switch-v1", account.id, resolved.program, type, eventId]));
  if (!constantTimeEqual(signature, expected)) return no();
  await env.DB.prepare(pivotEventsTable).run();
  const row = await env.DB.prepare("SELECT * FROM pivot_events WHERE user_id = ? AND event_id = ?").bind(account.id, eventId).first();
  const confirmedAt = Date.parse(row?.confirmed_at ?? "");
  const valid = row && row.kind === "switch" && row.target_program === resolved.program &&
    (type === "bridge" ? !!row.bridge : !!row.unload_carry) &&
    Number.isFinite(confirmedAt) && Date.now() - confirmedAt >= -60000 && Date.now() - confirmedAt <= PIVOT_SWITCH_MAX_AGE * 1000;
  if (!valid) return no();
  return Response.json({ok: true, type, program: resolved.program, eventId},
    {headers: {...responseHeaders, "Set-Cookie": clear}});
}
async function pivotAPI(request, env, account, url) {
  await env.DB.prepare(pivotEventsTable).run();
  const context = await pivotContextFor(request, env, account);
  if (context.error) return json({error: context.error}, context.status);
  if (request.method === "GET") return json({version: cgaPivot.VERSION, events: await pivotEvents(env, account.id)});
  if (request.method !== "POST") return json({error: "Method not allowed"}, 405);
  if (request.headers.get("Origin") !== url.origin ||
      request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
    return json({error: "Invalid request"}, 403);
  }
  const source = await request.text();
  if (textEncoder.encode(source).length > 8192) return json({error: "Request is too large"}, 413);
  let payload;
  try { payload = JSON.parse(source); } catch { return json({error: "Invalid JSON"}, 400); }
  if (payload?.action === "confirm") {
    const checked = cgaPivot.validateConfirm(payload, context);
    if (checked.error) return json({error: checked.error}, 400);
    const entry = checked.entry;
    // A switch is recorded only by POST /programs after the program switch succeeds.
    if (entry.kind === "switch") return json({error: "Confirm the program switch on the program page."}, 400);
    await recordPivotConfirm(env, account.id, entry);
    return json({version: cgaPivot.VERSION, events: await pivotEvents(env, account.id)});
  }
  if (payload?.action === "followup") {
    const sub = cgaPivot.followUpSubmission(payload);
    if (sub.error) return json({error: sub.error}, 400);
    const row = await env.DB.prepare("SELECT * FROM pivot_events WHERE user_id = ? AND event_id = ?")
      .bind(account.id, sub.eventId).first();
    if (!row) return json({error: "Follow-up not found"}, 404);
    if (row.superseded_by) return json({error: "This follow-up was replaced."}, 409);
    if (row.dismissed_at) return json({error: "This follow-up is closed."}, 409);
    if (row.followup_answer) {
      return row.followup_answer === sub.answer
        ? json({version: cgaPivot.VERSION, events: await pivotEvents(env, account.id), result: JSON.parse(row.followup_result)})
        : json({error: "Follow-up already answered."}, 409);
    }
    const route = cgaPivot.followUpRoute(sub.answer, context, pivotEventOut(row));
    if (!route.ok) return json({error: route.error}, 400);
    await env.DB.prepare(`UPDATE pivot_events SET followup_answer = ?, followup_at = ?, followup_result = ?
      WHERE user_id = ? AND event_id = ? AND followup_answer IS NULL`)
      .bind(sub.answer, new Date().toISOString(), JSON.stringify(route), account.id, sub.eventId).run();
    return json({version: cgaPivot.VERSION, events: await pivotEvents(env, account.id), result: route});
  }
  if (payload?.action === "dismiss") {
    const sub = cgaPivot.dismissSubmission(payload);
    if (sub.error) return json({error: sub.error}, 400);
    await env.DB.prepare(`UPDATE pivot_events SET dismissed_at = ?
      WHERE user_id = ? AND event_id = ? AND followup_answer IS NULL AND dismissed_at IS NULL`)
      .bind(new Date().toISOString(), account.id, sub.eventId).run();
    return json({version: cgaPivot.VERSION, events: await pivotEvents(env, account.id)});
  }
  return json({error: "Invalid PIVOT action."}, 400);
}

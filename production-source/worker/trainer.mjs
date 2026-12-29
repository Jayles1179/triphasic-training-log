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
  const counts = row => !row?.skipped && (row?.done === true || (entry.finished && row?.done !== false));
  const rated = row => numeric(row?.rpe) && Number(row.rpe) > 0;
  let ratedLeftOut = false;
  const exercises = Object.entries(entry.sets ?? {}).flatMap(([id, rows]) => {
    const sets = Object.values(rows ?? {}).filter(row => {
      if (counts(row) && row?.value !== "" && numeric(row?.value)) return true;
      if (rated(row)) ratedLeftOut = true;
      return false;
    }).map(row => ({value:row.value, load:row.load ?? "", rpe:row.rpe ?? "",
      cap:trainerSavedRpeLimit(row) ?? rpeLimit}));
    return sets.length ? [{id, cap:rpeLimit, sets}] : [];
  });
  const savedEffort = Number(entry.avgRpe ?? entry.rpe) || null;
  let effort = savedEffort;
  if (ratedLeftOut) {
    const efforts = exercises.flatMap(exercise => exercise.sets).map(set => Number(set.rpe))
      .filter(rpe => Number.isFinite(rpe) && rpe > 0);
    effort = efforts.length ? Math.round((efforts.reduce((total, rpe) => total + rpe, 0) / efforts.length) * 10) / 10 : null;
  }
  const score = [
    ...["Rounds","Reps","Time in seconds"].flatMap((label, index) => {
      const value = entry[["scoreRounds","scoreReps","scoreSeconds"][index]];
      return value !== "" && numeric(value) ? [`${label} ${value}`] : [];
    }),
    ...(entry.modality || entry.activity ? [entry.modality || entry.activity] : [])
  ].join(" · ");
  return {program, key, kind, date:entry.finished, minutes, exercises, score,
    effort, band:entry.band ?? "", note:entry.note ?? "", rpeLimit};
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

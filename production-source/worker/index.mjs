const mediaTypes = {
  ".js":"text/javascript; charset=utf-8",
  ".css":"text/css; charset=utf-8",
  "/":"text/html; charset=utf-8"
};
const sessionKeys = /^(?:[0-9]|[1-3][0-9]|4[0-7])-[0-4]$/; // week 0-47 (six 8-week cycles, 2026-12-13), day 0-4 (day 4 is the RPE template's circuit day, v12)
const dateKeys = /^\d{4}-\d{2}-\d{2}$/;
const exerciseKeys = /^[a-z][a-z0-9:-]{0,110}$/;
const setKeys = /^\d{1,2}$/;
const text = value => typeof value === "string" && value.length <= 12000;
const numeric = value => (typeof value === "number" || (typeof value === "string" &&
  /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value))) && Number.isFinite(Number(value));
const metric = value => value === "" || numeric(value);
const date = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(value);
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const members = (value, accepts) => object(value) && Object.entries(value)
  .every(([key, entry]) => accepts(key, entry));
const dictionary = (value, keys, check) => members(value, (key, entry) => keys.test(key) && (entry === null || check(entry)));
const safeRecord = (value, fields) => members(value, (key, entry) =>
  Object.hasOwn(fields, key) && (entry === null || fields[key](entry)));
const set = value => safeRecord(value, {load:metric, value:metric, rpe:metric, done:value=>typeof value==="boolean",
  // "Couldn't do this set" records a skipped set; skipped is never counted as done.
  skipped:value=>typeof value==="boolean",
  // Time Under Tension (REC-TUT-001): accumulated seconds under tension for
  // the set, written by the tempo bar. Additive; other programs never write it.
  tutSeconds:value => metric(value) && Number(value) >= 0 && Number(value) <= 3600});
const exercise = value => dictionary(value, setKeys, set);
const preFlightZones = ["Recover","Manage","Steady","Sharp","Go"];
const preFlightTags = ["Low Sleep","Sore / Beat Up","Work Shift","Short on Time"];
const validPreFlight = value => {
  if (!object(value) || Object.keys(value).length!==5 ||
      !["readiness_score","zone","tags","skipped","timestamp"].every(key=>Object.hasOwn(value,key)) ||
      typeof value.skipped!=="boolean" || !date(value.timestamp) || !Number.isFinite(Date.parse(value.timestamp)) ||
      !Array.isArray(value.tags) || value.tags.length>4 || new Set(value.tags).size!==value.tags.length ||
      !value.tags.every(tag=>preFlightTags.includes(tag))) return false;
  if (value.skipped) return value.readiness_score===null && value.zone===null && value.tags.length===0;
  const n=value.readiness_score;
  return Number.isInteger(n) && n>=1 && n<=10 && value.zone===preFlightZones[Math.floor((n-1)/2)] &&
    (n<=4 || value.tags.length===0);
};
// Replace each validated preFlight atomically after the standard merge patch.
// Unlike RFC 7396 json_patch, json_set preserves the two literal nulls on skip.
// Only regex-validated session keys reach the SQL paths; all data is bound.
// Groups keep the SQLite function argument count below 100 even on offline sync.
function journalPatchExpression(base,patch) {
  let expression=`json_patch(${base}, ?2)`;
  const paths=Object.entries(patch.sessions ?? {}).filter(([,record])=>record?.preFlight)
    .map(([key])=>`$.sessions."${key}".preFlight`);
  for(let i=0;i<paths.length;i+=40){
    const args=paths.slice(i,i+40).map(path=>`'${path}', json_extract(?2, '${path}')`);
    expression=`json_set(${expression}, ${args.join(", ")})`;
  }
  return expression;
}
const session = value => safeRecord(value, {
  preFlight:validPreFlight,
  sets:value => dictionary(value, exerciseKeys, exercise),
  swaps:value => dictionary(value, exerciseKeys, entry => typeof entry === "string" && exerciseKeys.test(entry)),
  note:text, duration:metric, finished:date, workoutStartedAt:numeric, workoutElapsedMs:numeric, volumeVersion:numeric, cycleVersion:value => value === 1,
  // Workout pause/save stamps (REC-TIMER-001): paused-at and
  // last-activity timestamps mirror the workout clock's numeric
  // fields; autoPaused marks a stale session frozen on restore.
  workoutPausedAt:numeric, workoutLastActiveAt:numeric,
  workoutAutoPaused:value => typeof value === "boolean",
  // Auto-stop cap stamps (REC-TIMER-002).
  workoutPlannedMin:numeric,
  workoutAutoStopped:value => typeof value === "boolean",
  // RPE-template session stamps (optional; only the rpe program writes
  // them). The field set stays closed for everyone: unknown fields are
  // still rejected.
  readiness:value => metric(value) && Number(value) >= 1 && Number(value) <= 10,
  band:value => ["high", "mid", "low"].includes(value),
  anchor:value => ["squat", "press", "hinge", "conditioning"].includes(value),
  downgrade:value => typeof value === "string" && /^(high|mid|low)(>(high|mid|low))+$/.test(value),
  // Conditioning modality (v2): only rpe conditioning records carry it —
  // the modality the Day 4 mini-day was trained on.
  modality:value => ["treadmill", "bike", "rower"].includes(value),
  block:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 99,
  blockWeek:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 4,
  // Session average RPE: the finish flow stamps the mean of the session's
  // logged set RPEs beside the duration, on every program's records. A
  // plain metric in RPE range; records finished before the stamp existed
  // simply don't carry it.
  avgRpe:value => metric(value) && Number(value) >= 1 && Number(value) <= 10,
  // Effective session RPE limit saved by the app when a workout finishes
  // (covers device-local settings such as IGNITION's novice limit of 6).
  rpeLimit:value => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 10,
  // Adaptive Readiness stamps (RPE v5; only the rpe program writes them).
  // The check-in's three measurements stay distinct fields; sleepHours is
  // optional (absent or null when not entered); fatigue is a bounded list
  // of flagged areas, each sore or pain. computedScore is the formula's
  // 3-30 output after the sleep adjustment; computedBand is the band the
  // check-in produced, stamped once and never overwritten. adaptations
  // lists every fatigue easing applied at deploy; whyLine is the sentence
  // shown with it. The field set stays closed for everyone.
  checkin:value => safeRecord(value, {
    workdayRpe:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 10,
    energy:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 10,
    soreness:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 10,
    sleepHours:value => metric(value) && Number(value) >= 0 && Number(value) <= 12,
    // The check-in's "neck check" (2026-12-13): a head cold is recorded;
    // whole-body illness never deploys a day, so it is never stored.
    illness:value => value === "above",
    fatigue:value => Array.isArray(value) && value.length <= 9 && value.every(flag => safeRecord(flag, {
      area:value => ["quads", "hamstrings", "lowback", "chest", "shoulders", "upperback", "grip", "calves", "fullbody"].includes(value),
      kind:value => ["sore", "pain"].includes(value)
    }))
  }),
  computedScore:value => metric(value) && Number(value) >= 3 && Number(value) <= 30,
  computedBand:value => ["high", "mid", "low"].includes(value),
  occupationalTier:value=>Number.isInteger(value)&&value>=1&&value<=4,
  occupationalScore:value=>typeof value==="number"&&Number.isFinite(value)&&value>=0&&value<=100,
  occupationalCheckin:value=>typeof value==="string"&&/^[a-f0-9-]{36}$/.test(value),
  occupationalHold:value=>typeof value==="boolean",
  occupationalDate:value=>typeof value==="string"&&dateKeys.test(value),
  // Readiness Rubric v2 stamp from the daily check-in (task 35): the score,
  // its tier and (FURNACE only) the downgrade-only level limit. Named
  // readinessScore: "readiness" is the older 1-10 RPE-template field.
  readinessScore:value => safeRecord(value, {
    version:value => value === "readiness-v2",
    total:value => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100,
    tier:value => Number.isInteger(value) && value >= 1 && value <= 4,
    baseTier:value => Number.isInteger(value) && value >= 1 && value <= 4,
    overrides:value => Array.isArray(value) && value.length <= 8 && value.every(item => ["acute_pain", "feeling_sick", "two_zero_pillars", "one_zero_pillar", "occupational_zero", "subjective_objective_conflict", "rpe_feedback"].includes(item)),
    limit:value => ["high", "mid", "low"].includes(value),
    limited:value => typeof value === "boolean",
    restRecommended:value => typeof value === "boolean",
    jobTier:value => [1, 2, 3].includes(value),
    jobTierAssumed:value => typeof value === "boolean",
    notice:value => typeof value === "string" && value.length <= 120
  }),
  // Furnace stamps (v1; only furnace records write them). The deployed
  // circuit and its format, the circuit timer's clock fields (numeric,
  // mirroring the workout clock's), and the journaled score — rounds
  // and/or reps for AMRAP and capped for-time finishes, total reps for
  // EMOM and intervals, a finish time in seconds for for-time. The
  // field set stays closed for everyone.
  circuit:value => ["ember", "anvil", "kindling", "bellows", "slag", "coal-bed", "draft", "scorch", "hearth", "wildfire"].includes(value),
  format:value => ["amrap", "emom", "fortime", "intervals"].includes(value),
  // Conjugate stamps (v1; only conjugate records write them). The ME
  // outcome — the rotation variation trained, its top load and reps,
  // and the called/derived result — the DE wave week and the bests
  // the wave ran off, the setup weak-point picks, and Week 8's
  // confirmed tested bests. The field set stays closed for everyone.
  meLift:value => ["conj-box-squat", "conj-deficit-deadlift", "conj-good-morning", "conj-front-squat",
    "conj-pin-squat", "conj-rack-pull", "conj-good-morning-wide", "conj-test-squat",
    "conj-floor-press", "conj-close-grip-bench", "conj-pin-press", "conj-incline-press",
    "conj-board-press", "conj-paused-bench", "conj-close-grip-incline", "conj-test-bench",
    "conj-test-deadlift"].includes(value),
  meTopLoad:value => metric(value) && Number(value) > 0 && Number(value) <= 2000,
  // The top-set stamp records actual logged reps, not the planned ME
  // target (which stays 1/3/5). Match the member result input's 0–100,
  // quarter-rep step; a successful top set necessarily has at least 1.
  // Otherwise an above-target set prevents the entire Finish PATCH.
  meTopReps:value => metric(value) && Number(value) >= 1 && Number(value) <= 100 && Number.isInteger(Number(value) * 4),
  meResult:value => ["clean", "grinder", "missed", "shutdown"].includes(value),
  deWaveWeek:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 8,
  maxesUsed:value => safeRecord(value, {
    squat:value => metric(value) && Number(value) > 0 && Number(value) <= 2000,
    bench:value => metric(value) && Number(value) > 0 && Number(value) <= 2000,
    deadlift:value => metric(value) && Number(value) > 0 && Number(value) <= 2000
  }),
  weakPoints:value => safeRecord(value, {
    squat:value => ["none", "halfway", "forward"].includes(value),
    bench:value => ["none", "chest", "lockout"].includes(value),
    deadlift:value => ["none", "floor", "lockout"].includes(value)
  }),
  testedMaxes:value => safeRecord(value, {
    squat:value => metric(value) && Number(value) > 0 && Number(value) <= 2000,
    bench:value => metric(value) && Number(value) > 0 && Number(value) <= 2000,
    deadlift:value => metric(value) && Number(value) > 0 && Number(value) <= 2000
  }),
  circuitStartedAt:numeric, circuitElapsedMs:numeric,
  scoreRounds:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 99,
  scoreReps:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 99999,
  scoreSeconds:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 3600,
  adaptations:value => Array.isArray(value) && value.length <= 6 && value.every(entry => safeRecord(entry, {
    slot:value => ["squat", "hinge", "press", "pull", "carry", "finisher"].includes(value),
    step:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 4,
    kind:value => ["sore", "pain"].includes(value),
    reason:value => typeof value === "string" && value.length > 0 && value.length <= 80
  })),
  whyLine:value => typeof value === "string" && value.length > 0 && value.length <= 400
});
const conditioning = value => safeRecord(value, {
  plan:text, activity:text, minutes:metric, miles:metric, rpe:metric, note:text, finished:date,
  week:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) < 48
});
const validPatch = value => members(value, (key, entry) =>
  key === "sessions" ? dictionary(entry, sessionKeys, session) :
  key === "conditioning" ? dictionary(entry, dateKeys, conditioning) :
  // Optional program stamps (v23): journal.js stamps the saved document
  // with the loaded program module's name and version so the backend
  // record says which program produced it. Strings only, still closed
  // to every other root field.
  (key === "program" || key === "programVersion") &&
    typeof entry === "string" && entry.length > 0 && entry.length <= 64);

const responseHeaders = {"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const json = (body, status = 200) => Response.json(body, {status, headers:responseHeaders});
const maxPatchBytes = 512 * 1024;

// --- PIN gate (Cloudflare hosting) ---------------------------------------
// Identity no longer comes from ChatGPT Sites. The app has a small fixed
// set of accounts, each with its own PIN (a Worker secret), its own row in
// training_logs, and its own program. A correct PIN signs in once and the
// worker sets a long-lived session cookie whose value is an HMAC of the
// account id under env.SESSION_SECRET (also a secret); the cookie therefore
// names the account on every later request, and /api/journal only ever
// touches that account's row. Neither secret ever appears in source. An
// account whose PIN secret is unset is skipped entirely — it cannot sign
// in and its cookies do not validate — so the gate fails closed per
// account, and if SESSION_SECRET is unset nothing validates at all.
// Since v37 the session is sliding: every response to a request that
// carries a valid cookie re-issues it at full length (see
// withRenewedSession at the bottom of this file), so the 400 days run
// from the member's last visit, not from their sign-in.
// Jason's account id stays "jason" and his PIN stays APP_PIN, so his
// existing cookie (HMAC of "jason") keeps working unchanged.
const ACCOUNTS = [
  {id:"jason", pinEnv:"APP_PIN", program:"triphasic"},
  {id:"megan", pinEnv:"MEGAN_PIN", program:"megan"},
  {id:"rpe", pinEnv:"RPE_PIN", program:"rpe"},
  {id:"cga-production-test", pinEnv:"CGA_TEST_PIN", program:"rpe"}
];
// Per-program shell text: the served page loads the account's program
// module and carries its titles. The triphasic values reproduced the
// pre-multi-account page byte for byte until v30, when Jason's program
// was renamed Forged in these fills (title, brand, brand label, blurb).
const PROGRAM_PAGES = {
  triphasic:{script:"program.js", title:"Forged Training Log",
    description:"Log and progress your 8-week strength and power cycles.",
    eyebrow:"8-WEEK TRAINING CYCLES", heading:"Strength &amp; Power",
    blurb:"Eccentric, isometric and concentric phases, then power, an unload and a retest — repeated in 8-week cycles with fresh accessories.",
    brand:'FORGED<span class="brand-light"> TRAINING</span>', brandLabel:"Forged Training workouts",
    themeColor:"#090D13", attrs:' data-program="triphasic"'},
  megan:{script:"program-megan.js", title:"Megan's Training Log",
    description:"Log and progress your 8-week toning and strength program.",
    eyebrow:"8-WEEK TRAINING PLAN", heading:"Tone & Strength",
    blurb:"Foundation, build and peak, then unload — three lifting days plus treadmill work.",
    brand:'TRIPHASIC<span class="brand-light"> / TRAINING LOG</span>', brandLabel:"Triphasic workouts",
    themeColor:"#090D13", attrs:' data-program="megan" data-theme="graphite-dark"'},
  rpe:{script:"program-rpe.js", title:"RPE Training Log",
    description:"Full-body strength training that adjusts to how you feel each day.",
    eyebrow:"RELATABLE TRAINING", heading:"Strength That Adapts",
    blurb:"Full-body strength that fits the day you’re having. A quick check-in adjusts the workout to your energy, and an effort limit helps you train at the right level.",
    brand:'RPE<span class="brand-light"> TRAINING</span>', brandLabel:"RPE Training workouts",
    themeColor:"#090D13", attrs:' data-program="rpe" data-theme="graphite-dark"'},
  athlete:{script:"program-athlete.js", title:"Athlete Training Log",
    description:"Power and strength for athletes: fast lifts, jumps and one main lift a day, adjusted to how you feel.",
    eyebrow:"ATHLETE TRAINING TEMPLATE", heading:"Built for Sport",
    blurb:"Total-body sessions built around fast lifts (cleans and snatches), jumps and one main lift that changes each day. A quick check-in on how you feel picks today's level, and the fast lifts stay light enough to move quickly with good form.",
    brand:'ATHLETE<span class="brand-light"> TRAINING</span>', brandLabel:"Athlete Training workouts",
    themeColor:"#090D13", attrs:' data-program="athlete" data-theme="graphite-dark"'},
  furnace:{script:"program-furnace.js", title:"Furnace Training Log",
    description:"Timed total-body circuits. How you feel today sets how long the clock runs.",
    eyebrow:"FURNACE TRAINING TEMPLATE", heading:"Beat the Clock",
    blurb:"Total-body circuits against the clock. Your check-in sets the clock: 20 minutes on a strong day, 15 on a medium day, 10 on an easy day. Every circuit keeps a score — beat it over time and you're getting fitter.",
    brand:'FURNACE<span class="brand-light"> TRAINING</span>', brandLabel:"Furnace Training workouts",
    themeColor:"#090D13", attrs:' data-program="furnace" data-theme="graphite-dark"'},
  functional:{script:"program-functional.js", title:"Functional Performance Training Log",
    description:"Eight weeks of single-leg strength, power in every direction, better movement and conditioning.",
    eyebrow:"8-WEEK FUNCTIONAL PERFORMANCE", heading:"Move Strong. Move Well.",
    blurb:"Three full-body sessions and optional conditioning. A thorough warm-up, quick power work, paired strength exercises and core stability — adjusted to how you feel.",
    brand:'FUNCTIONAL<span class="brand-light"> PERFORMANCE</span>', brandLabel:"Functional Performance workouts",
    themeColor:"#090D13", attrs:' data-program="functional" data-theme="graphite-dark"'},
  essentials:{script:"program-essentials.js", title:"Foundry Strength Training Log",
    description:"Eight weeks of full-body strength for adults who are new to lifting or getting back into it.",
    eyebrow:"8-WEEK STRENGTH FOUNDATION", heading:"Strength That Fits Your Life",
    blurb:"Two strength days with a rest day between, and an optional third when you feel recovered. Four basic movements — squat, hinge, push, pull — in 15–30 minutes, adjusted to how you feel.",
    brand:'FOUNDRY<span class="brand-light"> STRENGTH</span>', brandLabel:"Foundry Strength workouts",
    themeColor:"#090D13", attrs:' data-program="essentials" data-theme="graphite-dark"'},
  alloy:{script:"program-alloy.js", title:"Alloy Training Log",
    description:"Eight weeks of strength and fitness together: a heavy lift, power work and a short cardio finisher, plus an interval cardio day.",
    eyebrow:"8-WEEK HYBRID TEMPLATE", heading:"Strong and Fit. Same Program.",
    blurb:"Three strength-and-cardio sessions and an optional cardio day. Power first, one heavy lift, a single-leg pair, then a short race-style finisher — your check-in picks today's level.",
    brand:'ALLOY<span class="brand-light"> TRAINING</span>', brandLabel:"Alloy Training workouts",
    themeColor:"#090D13", attrs:' data-program="alloy" data-theme="graphite-dark"'},
  ignition:{script:"program-ignition.js", title:"IGNITION Training Log",
    description:"Eight weeks to get faster and more explosive: each heavy set is paired with a jump, throw or sprint drill. Weeks 4 and 8 are lighter recovery weeks.",
    eyebrow:"8-WEEK STRENGTH + POWER", heading:"Build Strength. Move with Purpose.",
    blurb:"Three strength-and-speed sessions and optional easy recovery. A heavy set, then a fast jump, throw or sprint, with full rest between. Your daily check-in adjusts the work to your experience and recovery.",
    brand:'IGNITION<span class="brand-light"> TRAINING</span>', brandLabel:"IGNITION workouts",
    themeColor:"#090D13", attrs:' data-program="ignition" data-theme="graphite-dark"'},
  cobalt:{script:"program-cobalt.js", title:"COBALT Training Log",
    description:"Eight weeks of muscle building: three full-body sessions where every exercise works the muscle in its stretched position, plus an easy Zone 2 day. Week 4 is a lighter bridge week; week 8 unloads and retests.",
    eyebrow:"8-WEEK MUSCLE BUILDING", heading:"Build Muscle Where It Counts.",
    blurb:"Three full-body sessions and an optional easy cardio day. One main lift taken deep, two stretch-focused pairs, three sets at most — more legs and back than mirror muscles. Your check-in picks today's level.",
    brand:'COBALT<span class="brand-light"> TRAINING</span>', brandLabel:"COBALT workouts",
    themeColor:"#090D13", attrs:' data-program="cobalt" data-theme="graphite-dark"'},
  tut:{script:"program-tut.js", title:"PULSE Training Log",
    description:"PULSE is eight weeks of controlled strength training. Follow the on-screen Tempo Line for every lowering, pause and lift.",
    eyebrow:"PULSE · 8-WEEK TEMPO BLOCK", heading:"Own Every Second",
    blurb:"Build strength with controlled reps. PULSE times each lowering, pause and lift; your daily check-in adjusts the workout to how you feel.",
    brand:'PULSE<span class="brand-light"> TRAINING</span>', brandLabel:"PULSE workouts",
    themeColor:"#090D13", attrs:' data-program="tut" data-theme="graphite-dark"'},
  conjugate:{script:"program-conjugate.js", title:"Tempered Training Log",
    description:"For experienced lifters: two heavy days and two fast days each week. The heavy lift changes every week, and fast days use set percentages of your tested best.",
    eyebrow:"TEMPERED TRAINING TEMPLATE", heading:"Heavy & Speed",
    blurb:"Four lifting days — two heavy, two fast — plus an optional extra day. Heavy days build to one hard set on a lift that changes every week; fast days use lighter set percentages of your tested best, moved quickly. Your check-in keeps the day safe; it never moves it.",
    brand:'TEMPERED<span class="brand-light"> TRAINING</span>', brandLabel:"Tempered Training workouts",
    themeColor:"#090D13", attrs:' data-program="conjugate" data-theme="graphite-dark"'}
};
// The member-template registry: the programs a member account can be
// granted, in the order the station and the program picker list them.
// One registry drives the station's create-form picker and grant/revoke
// toggles, the "Your programs" picker, and entitlement validation, so a
// future template joins by adding one entry here (plus its
// PROGRAM_PAGES fill and module). Jason's own program (triphasic /
// Forged) is NOT a member template and never appears here.
const MEMBER_PROGRAMS = [
  {id:"rpe", name:"RPE Training", station:"RPE template — readiness-based full-body training"},
  {id:"athlete", name:"Athlete", station:"Athlete template — power & athleticism for sport"},
  {id:"furnace", name:"FURNACE", station:"FURNACE template — timed total-body circuits"},
  {id:"conjugate", name:"Tempered", station:"Tempered template — heavy & speed barbell training"},
  {id:"functional", name:"Functional Performance", station:"Functional Performance — unilateral strength, power & movement quality"},
  {id:"essentials", name:"Foundry Strength", station:"Foundry Strength — entry-level full-body strength"},
  {id:"alloy", name:"ALLOY", station:"ALLOY — hybrid strength + engine (8 weeks)"},
  {id:"ignition", name:"IGNITION", station:"IGNITION — strength + explosive power (8 weeks)"},
  {id:"cobalt", name:"COBALT", station:"COBALT — stretch-focused muscle building (8 weeks)"},
  {id:"tut", name:"PULSE", station:"PULSE — eight-week controlled strength training with the Tempo Line"}
];
const memberProgram = id => MEMBER_PROGRAMS.find(program => program.id === id) ?? null;
const SESSION_COOKIE = "triphasic_session";
const PROGRAM_COOKIE = "triphasic_program";
// Stay signed in (Jason, 2026-12-14): a member enters the PIN once and is
// not asked again until their service is renewed (the station issues a
// new PIN) or they are given a new program — both end the session on
// purpose (see resetMemberSession). 400 days is the longest any browser
// keeps a cookie, and the sliding renewal below re-issues it on every
// visit, so a member who trains even once a year never sees the PIN.
const SESSION_MAX_AGE = 34560000; // 400 days, renewed on every visit
const textEncoder = new TextEncoder();

function constantTimeEqual(a, b) {
  const left = textEncoder.encode(String(a ?? ""));
  const right = textEncoder.encode(String(b ?? ""));
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  return diff === 0;
}
const base64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
async function sessionCookieValue(secret, accountId) {
  const key = await crypto.subtle.importKey("raw", textEncoder.encode(secret),
    {name:"HMAC", hash:"SHA-256"}, false, ["sign"]);
  return base64url(await crypto.subtle.sign("HMAC", key, textEncoder.encode(accountId)));
}
// Page proof binds authenticated member/session and exact program; not a credential.
const JOURNAL_CONTEXT_HEADER="X-CGA-Journal-Context", JOURNAL_REVISION_HEADER="X-CGA-Journal-Revision", ACCOUNT_CONTEXT_HEADER="X-CGA-Account-Context";
async function journalContextFor(request,env,account,program){
 return sessionCookieValue(env.SESSION_SECRET,JSON.stringify(["journal-context-v1",account.id,program,cookieValue(request,SESSION_COOKIE)]));
}
async function checkedJournalContext(request,env,account,program){
 const supplied=request.headers.get(JOURNAL_CONTEXT_HEADER);
 if(!supplied||!/^[A-Za-z0-9_-]{43}$/.test(supplied))return null;
 const expected=await journalContextFor(request,env,account,program);
 return constantTimeEqual(supplied,expected)?expected:null;
}
async function accountContextFor(request,env,account){
 return journalContextFor(request,env,account,"account");
}
async function checkedAccountContext(request,env,account,formProof){
 const supplied=formProof===undefined?request.headers.get(ACCOUNT_CONTEXT_HEADER):formProof;
 if(typeof supplied!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(supplied))return false;
 return constantTimeEqual(supplied,await accountContextFor(request,env,account));
}
const accountContextError=()=>json({error:"Account context changed. Return to the same signed-in account before saving.",code:"ACCOUNT_CONTEXT_CHANGED"},409);
async function journalRevision(env,context,data){
 return sessionCookieValue(env.SESSION_SECRET,JSON.stringify(["journal-revision-v1",context,data]));
}
const journalSlotForProgram=(key,program)=>sessionKeys.test(key)&&(program==="rpe"||!key.endsWith("-4"));
const journalContextError=()=>json({error:"Training context changed. Reload the same account and program to reconnect your saved edits.",code:"JOURNAL_CONTEXT_CHANGED"},409);
const journalRevisionError=()=>json({error:"The saved log changed. Your unsent edits must be reconciled before syncing.",code:"JOURNAL_REVISION_CHANGED"},409);
function cookieValue(request, name) {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}
// The account a request belongs to, from its session cookie — or null.
// Only accounts whose PIN secret is set can match; member accounts (see
// the account station below) match through their stored session hash.
async function accountForRequest(request, env) {
  if (!env.SESSION_SECRET) return null;
  const value = cookieValue(request, SESSION_COOKIE);
  if (value === null) return null;
  for (const account of ACCOUNTS) {
    if (!env[account.pinEnv]) continue;
    if (constantTimeEqual(value, await sessionCookieValue(env.SESSION_SECRET, account.id))) return account;
  }
  return memberForSession(env, value);
}
// The app shell for one account: its id and program are injected (the
// front end reads them from the meta tags), and the program script tag
// and page text point at the account's program. The theme hook is part
// of the same fill: each program names its browser theme-color. FORGED
// carries data-program="triphasic" (Performance Graphite pilot, #298);
// TONE and the ten other programs carry data-program="<id>"
// data-theme="graphite-dark" (shared Performance Graphite foundation,
// #299; TONE uses Iron Blue #269FD9). The header brand is part
// of the fill too (RPE v3): the RPE shell's brand reads "RPE TRAINING";
// Megan's fill carries the original brand markup, so her shell stays
// byte for byte what it was; Jason's fill carries the FORGED brand
// since v30. The triphasic values (empty attrs, #0C1828) otherwise
// reproduce the pre-theme shell byte for byte.
function shellFor(account, fill = {}) {
  const page = PROGRAM_PAGES[account.program] ?? PROGRAM_PAGES.triphasic;
  return assets["/"]
    // The journal id is a device-side namespace (the local cache and
    // settings keys), never sent back to the server. Account ids are
    // slugs and program ids are registry keys, so the suffixed form
    // ("member:athlete") is attribute-safe as it stands.
    .replace("__JOURNAL_ACCOUNT__", fill.journalId ?? account.id)
    .replace('<meta name="journal-account"',()=>fill.journalContext
      ? '<meta name="journal-context" content="'+esc(fill.journalContext)+'">\n<meta name="journal-account"'
      : '<meta name="journal-account"')
    // A member whose name-based ID was replaced (Batch 4) gets one extra
    // meta naming the old and new account IDs, so the app moves its
    // device cache (journal, drafts, settings) to the new keys.
    .replace('<meta name="journal-account"', () => fill.movedFrom
      ? `<meta name="account-moved" content="${fill.movedFrom}>${account.id}">\n<script>${deviceCacheMoveScript(fill.movedFrom, account.id)}</script>\n<meta name="journal-account"`
      : '<meta name="journal-account"')
    .replace('<meta name="journal-account"',()=>fill.accountContext
      ? '<meta name="account-context" content="'+esc(fill.accountContext)+'">\n<meta name="journal-account"'
      : '<meta name="journal-account"')
    .replace('<meta name="journal-account"',()=>fill.workoutRecoveryMeta??(fill.recoveryOnly?'<meta name="workout-recovery-only" content="true">\n<meta name="journal-account"':'<meta name="journal-account"'))
    .replace("__SCREENING__", () => esc(fill.screening ?? ""))
    .replace("__RISK_ACK__", () => esc(fill.riskAck ?? '{"active":false}'))
    .replace("__LEGAL_ACCEPTANCE__", () => esc(fill.legalAcceptance ?? '{"active":false}'))
    .replace("__PROGRAMS_LINK__", fill.programsLink ?? "")
    .replace("__PROGRAM_ID__", account.program)
    .replace("__PROGRAM_SCRIPT__", page.script)
    .replace("__THEME_COLOR__", page.themeColor)
    .replace("__HTML_ATTRS__", page.attrs)
    .replace("__BRAND_LABEL__", page.brandLabel)
    .replace("__BRAND__", page.brand)
    .replace("__APP_TITLE__", page.title)
    .replace("__APP_DESCRIPTION__", page.description)
    .replace("__HERO_EYEBROW__", page.eyebrow)
    .replace("__HERO_HEADING__", page.heading)
    .replace("__HERO_BLURB__", page.blurb);
}
const signinPage = (failed, message = "That PIN didn't match. Try again.") => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0C1828">
<title>Sign in · CGA Athletics</title>
<style>
:root{color-scheme:dark;font:16px/1.48 system-ui,-apple-system,sans-serif}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0C1828;color:#f5f7fa;padding:20px}
main{width:min(340px,100%);background:#14263B;border:1px solid #45607A;border-radius:10px;padding:24px 22px}
h1{font-size:1.25rem;margin:0 0 6px;letter-spacing:-.02em}
p{color:#B8CADB;margin:0 0 16px;font-size:.94rem}
.error{color:#ff998a}
label{display:grid;gap:6px;color:#B8CADB;font-size:.9rem;margin-bottom:14px}
input{color:#f5f7fa;background:#102236;border:1px solid #7993AC;border-radius:5px;padding:10px;min-height:47px;font-size:1.05rem;width:100%}
button{width:100%;min-height:47px;border-radius:6px;border:1px solid #7CC4FF;background:#7CC4FF;color:#0B1A2B;font:inherit;font-weight:750;cursor:pointer}
.app-signin{margin-top:18px;border-top:1px solid #45607A;padding-top:14px;color:#B8CADB;font-size:.92rem}
.app-signin summary{cursor:pointer;margin-bottom:12px}
.signin-links{margin:16px 0 0;padding-top:12px;border-top:1px solid #45607A;display:flex;flex-wrap:wrap;gap:12px;font-size:.9rem}
.signin-links a{color:#7CC4FF}
</style>
</head>
<body>
<main>
<h1>CGA Athletics</h1>
<p>Enter your PIN, or sign in with the email and password you created in the CGA Athletics app.</p>
${failed ? `<p class="error" role="alert">${message}</p>` : ""}
<form method="post" action="/signin">
<label>PIN<input name="pin" type="password" autocomplete="current-password" required autofocus></label>
<button type="submit">Sign in</button>
</form>
<div class="app-signin">
<p><strong>Email sign-in</strong> — for accounts created in the CGA Athletics app.</p>
<form method="post" action="/signin">
<label>Email<input name="email" type="email" autocomplete="username" required></label>
<label>Password<input name="password" type="password" autocomplete="current-password" required></label>
<button type="submit">Sign in with email</button>
</form>
</div>
<nav class="signin-links" aria-label="Account help"><a href="/recover">Forgot password or recovery code</a><a href="https://cgaathletics.fit/support">Support</a><a href="https://cgaathletics.fit/">Home</a></nav>
</main>
</body>
</html>`;
// --- Sign-in attempt limit (Batch 1, 2026-12-21) ------------------------
// A PIN is 6 digits and sign-in has no username, so without a limit a
// script could walk the PIN space. Failed attempts are counted per client
// in a fixed 15-minute window; the 11th failure in a window answers 429
// until it ends. The client key is an HMAC of the connecting IP under
// SESSION_SECRET: no raw IP is ever stored. Only failures write, a
// success never touches the table, and a request with no
// CF-Connecting-IP (the local preview) is not limited. Rows older than a
// day are pruned on write, so the table stays a few rows. $0, D1 only.
const SIGNIN_WINDOW_MS = 15 * 60 * 1000;
const SIGNIN_MAX_FAILURES = 10;
let signinTableEnsured = false;
// Issue #310 audit FAIL: one ordinary IPv6 connection can use a whole /64,
// so IPv6 sources are grouped by /64 before hashing. IPv4 stays per address;
// IPv4-mapped IPv6 (::ffff:a.b.c.d) is treated as that IPv4 address.
// Returns null for input that is not an IP address.
function rateLimitAddress(value) {
  if (typeof value !== "string") return null;
  let ip = value.trim().toLowerCase();
  if (!ip) return null;
  if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
  const zone = ip.indexOf("%");
  if (zone !== -1) ip = ip.slice(0, zone);
  const ipv4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const parts = ipv4.slice(1).map(Number);
    if (parts.some(part => part > 255)) return null;
    return parts.join(".");
  }
  if (!ip.includes(":")) return null;
  const dotted = ip.match(/^(.*:)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (dotted) {
    const quad = dotted[2].split(".").map(Number);
    if (quad.some(part => part > 255)) return null;
    ip = dotted[1] + ((quad[0] << 8) | quad[1]).toString(16) + ":" + ((quad[2] << 8) | quad[3]).toString(16);
  }
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const parse = text => text === "" ? [] : text.split(":").map(group => /^[0-9a-f]{1,4}$/.test(group) ? parseInt(group, 16) : NaN);
  const left = parse(halves[0]);
  const right = halves.length === 2 ? parse(halves[1]) : [];
  if ([...left, ...right].some(Number.isNaN)) return null;
  let groups;
  if (halves.length === 2) {
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    groups = [...left, ...Array(missing).fill(0), ...right];
  } else {
    if (left.length !== 8) return null;
    groups = left;
  }
  if (groups[0] === 0 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0 && groups[4] === 0 && groups[5] === 0xffff) {
    return [groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join(".");
  }
  return "ipv6:" + groups.slice(0, 4).map(group => group.toString(16).padStart(4, "0")).join(":") + "::/64";
}
async function signinClientKey(request, env) {
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip || !env.SESSION_SECRET) return null;
  return sessionCookieValue(env.SESSION_SECRET, "signin-ip:" + (rateLimitAddress(ip) ?? ip.trim().toLowerCase()));
}
async function ensureSigninTable(env) {
  if (signinTableEnsured) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS signin_attempts (
    client_key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, failures INTEGER NOT NULL)`).run();
  signinTableEnsured = true;
}
async function signinLocked(env, key, now = Date.now()) {
  if (!key) return false;
  await ensureSigninTable(env);
  const row = await env.DB.prepare("SELECT window_start, failures FROM signin_attempts WHERE client_key = ?")
    .bind(key).first();
  return Boolean(row && now - row.window_start < SIGNIN_WINDOW_MS && row.failures >= SIGNIN_MAX_FAILURES);
}
async function recordSigninFailure(env, key, now = Date.now()) {
  if (!key) return;
  await ensureSigninTable(env);
  await env.DB.prepare(`INSERT INTO signin_attempts (client_key, window_start, failures) VALUES (?1, ?2, 1)
    ON CONFLICT(client_key) DO UPDATE SET
      failures = CASE WHEN ?2 - window_start >= ?3 THEN 1 ELSE failures + 1 END,
      window_start = CASE WHEN ?2 - window_start >= ?3 THEN ?2 ELSE window_start END`)
    .bind(key, now, SIGNIN_WINDOW_MS).run();
  await env.DB.prepare("DELETE FROM signin_attempts WHERE window_start < ?").bind(now - 24 * 60 * 60 * 1000).run();
}
const signinLockedResponse = () => new Response(signinPage(true, "Too many attempts. Wait 15 minutes, then try again."),
  {status:429, headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8", "Retry-After":String(SIGNIN_WINDOW_MS / 1000)}});

async function signin(request, env, url) {
  if (request.method === "GET" || request.method === "HEAD") {
    // Already signed in (Jason, 2026-12-14): the website's "Members —
    // enter with your PIN" door, and any bookmark or Home Screen icon
    // saved from it, opens /signin. A member whose session is still good
    // goes straight into the app instead of being asked for the PIN.
    let current = null;
    try { current = await accountForRequest(request, env); } catch { current = null; }
    if (current) return new Response(null, {status:303, headers:{...responseHeaders, "Location":"/"}});
    return new Response(request.method === "HEAD" ? null : signinPage(false), {headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
  }
  if (request.method !== "POST") return json({error:"Method not allowed"}, 405);
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) return json({error:"Invalid request"}, 403);
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return json({error:"Invalid request"}, 403);
  const candidates = ACCOUNTS.filter(account => env[account.pinEnv]);
  if (!env.SESSION_SECRET) return json({error:"Sign-in is not configured"}, 503);
  const clientKey = await signinClientKey(request, env);
  let locked = false;
  try { locked = await signinLocked(env, clientKey); } catch { locked = false; }
  if (locked) return signinLockedResponse();
  const failed = async () => {
    try { await recordSigninFailure(env, clientKey); } catch {}
    return new Response(signinPage(true), {status:401, headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
  };
  let pin = "";
  let form = null;
  try {
    form = await request.formData();
    pin = form.get("pin") ?? "";
  } catch {
    pin = "";
  }
  // App Store members sign in on the web with their app email + password.
  if (form?.get("email")) {
    let app = null;
    try { app = await appWebLogin(env, form.get("email"), form.get("password") ?? ""); } catch { app = null; }
    if (!app) return failed();
    const headers = new Headers({...responseHeaders, "Location":"/",
      "Set-Cookie":SESSION_COOKIE + "=" + app.sessionHash + "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=" + SESSION_MAX_AGE});
    const clear = await attributionClaim(env, request, app.userId);
    if (clear) headers.append("Set-Cookie", clear);
    return new Response(null, {status:303, headers});
  }
  // Compare against every configured account's PIN (no early exit, so the
  // timing does not say which account a near-miss belonged to).
  let matched = null;
  for (const account of candidates) {
    if (constantTimeEqual(pin, env[account.pinEnv])) matched ??= account;
  }
  // Then the member accounts issued from the station, by PIN hash.
  if (!matched) {
    try {
      matched = await memberForPin(env, String(pin));
    } catch {
      matched = null;
    }
  }
  if (!matched) return failed();
  // A member's session value is the one stored on their row: it changes
  // when the coach renews them (new PIN) or grants a new program, which
  // is what asks them for the PIN once more.
  const sessionValue = matched.member && matched.sessionHash ? matched.sessionHash :
    await sessionCookieValue(env.SESSION_SECRET, matched.id);
  const cookie = SESSION_COOKIE + "=" + sessionValue +
    "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=" + SESSION_MAX_AGE;
  return new Response(null, {status:303, headers:{...responseHeaders, "Location":"/", "Set-Cookie":cookie}});
}

// --- Program picker (member entitlements) ---------------------------------
// A member holding more than one program chooses between them here.
// The page is worker-served on the sign-in page's pattern; each card is
// a link to /programs?p=<id>, which validates the entitlement again,
// sets the signed selection cookie, and lands the member in the app —
// no PIN re-entry. A member with one program never sees this page, and
// a member whose grants have all been revoked gets the plain
// no-programs page at "/" instead of an error.
const pickerStyle = `
:root{color-scheme:dark;--brand:#65B8F4;font:16px/1.48 system-ui,-apple-system,sans-serif}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0C1828;color:#f5f7fa;padding:20px}
main{width:min(420px,100%)}
h1{font-size:1.3rem;margin:0 0 6px;letter-spacing:-.02em}
p{color:#B8CADB;margin:0 0 16px;font-size:.94rem}
.card{display:block;background:#14263B;border:1px solid #45607A;border-radius:10px;padding:18px;margin:0 0 12px;color:#f5f7fa;text-decoration:none}
.card strong{display:block;font-size:1.08rem;color:var(--brand);letter-spacing:.04em;margin:0 0 4px}
.card span{color:#B8CADB;font-size:.92rem}
.card em{display:block;font-style:normal;color:#8fa0b8;font-size:.82rem;margin-top:6px}
.card em.unfinished-workout{color:#ffd166;font-weight:700}
.card.recommended{border-color:var(--brand);box-shadow:0 0 0 1px var(--brand) inset}
.badge{display:inline-block;background:var(--brand);color:#0B1A2B;font-size:.72rem;font-weight:800;letter-spacing:.06em;border-radius:999px;padding:2px 9px;margin:0 0 6px}
h2{font-size:1rem;margin:22px 0 2px;color:#f5f7fa}
.cat-blurb{margin:0 0 10px;font-size:.88rem}
.finder-link{display:block;text-align:center;background:var(--brand);color:#0B1A2B;font-weight:800;border-radius:10px;padding:14px;text-decoration:none;margin:0 0 6px}
details.glossary{background:#14263B;border:1px solid #45607A;border-radius:10px;padding:12px 16px;margin:22px 0 0}
details.glossary summary{cursor:pointer;font-weight:700}
details.glossary dt{font-weight:700;margin-top:10px;color:#f5f7fa}
details.glossary dd{margin:2px 0 0;color:#B8CADB;font-size:.9rem}
form.finder fieldset{border:1px solid #45607A;border-radius:10px;padding:12px 14px;margin:0 0 14px}
form.finder legend{font-weight:700;padding:0 6px}
form.finder label{display:flex;gap:10px;align-items:center;padding:7px 0;color:#f5f7fa;font-size:.95rem}
form.finder input[type=checkbox],form.finder input[type=radio]{accent-color:var(--brand);width:20px;height:20px;flex-shrink:0}
.intake{background:#14263B;border:1px solid #45607A;border-radius:16px;padding:16px;margin:16px 0}
.intake h2{font-size:1.1rem;margin:0 0 12px}
.intake fieldset{min-width:0}
.intake label.field{display:grid;gap:5px;padding:0;margin:8px 0}
.intake input[type=number],.intake select{min-width:0;width:100%;min-height:46px;font:inherit;color:#f5f7fa;background:#0C1828;border:1px solid #66819E;border-radius:8px;padding:8px 10px}
.intake .intake-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.intake .intake-choices label{border:1px solid #45607A;border-radius:8px;padding:10px;margin:5px 0;min-height:44px}
.intake .metric{display:none}.intake:has(input[name=units][value=metric]:checked) .metric{display:block}.intake:has(input[name=units][value=metric]:checked) .imperial{display:none}
.intake .note{font-size:.82rem;margin:6px 0 12px}
.intake input:focus-visible,.intake select:focus-visible,.intake button:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
form.finder button{width:100%;min-height:48px;border:0;border-radius:10px;background:var(--brand);color:#0B1A2B;font:inherit;font-weight:800;cursor:pointer}
.reasons{margin:8px 0 0;padding-left:18px;color:#B8CADB;font-size:.92rem}
a{color:#7CC4FF}
`;
// The program library, organized (Jason, 2026-12-18): one shared
// catalog (web/onboarding-match.js) puts every template in exactly one
// goal-based category with its level, weekly shape, session length and
// equipment, so the picker shows the whole library in a clear order.
const programCard = (id, {recommended = false, held = true, unfinished = null} = {}) => {
  const entry = memberProgram(id);
  const page = PROGRAM_PAGES[id];
  const detail = cgaProgramMatch.DETAILS[id];
  const meta = detail ? `<em>${esc(detail.level)} · ${esc(detail.week)} · ${esc(detail.minutes)} · ${esc(detail.equipment)}</em>` : "";
  const open = unfinished && Number.isInteger(unfinished.week) && Number.isInteger(unfinished.day)
    ? `<em class="unfinished-workout">Unfinished workout: Week ${unfinished.week + 1}, Day ${unfinished.day + 1} — open to finish or reset</em>` : "";
  const inner = `${recommended ? '<span class="badge">RECOMMENDED FOR YOU</span>' : ""}<strong>${esc(entry?.name ?? page?.title ?? id)}</strong><span>${esc(page?.description ?? "")}</span>${meta}${open}`;
  const href = unfinished && Number.isInteger(unfinished.week) && Number.isInteger(unfinished.day)
    ? `/programs?p=${encodeURIComponent(id)}&week=${unfinished.week}&day=${unfinished.day}`
    : `/programs?p=${encodeURIComponent(id)}`;
  return held
    ? `<a class="card${recommended ? " recommended" : ""}" href="${href}">${inner}</a>`
    : `<div class="card">${inner}<em>Not switched on for your account yet — ask Jason.</em></div>`;
};
const glossaryHTML = () => `<details class="glossary"><summary>Words you’ll see, in plain English</summary><dl>
${cgaProgramMatch.GLOSSARY.map(([term, meaning]) => `<dt>${esc(term)}</dt><dd>${esc(meaning)}</dd>`).join("")}
</dl></details>`;
const pickerPage = (account, entitlements, recommended = null, unfinished = {}) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0C1828">
<title>Your programs · CGA Athletics</title>
<style>${pickerStyle}</style>
</head>
<body>
<main>
<h1>Your programs</h1>
<p>${account.name ? `${esc(account.name)}, you` : "You"} have ${entitlements.length >= MEMBER_PROGRAMS.length ? "every CGA program" : "more than one training program"}. Pick the one you want to train today — you can switch any time from the “My programs” link inside. Each program keeps its own training history.</p>
<a class="finder-link" href="/programs/find">Find my program · About you</a>
${recommended && entitlements.includes(recommended) ? programCard(recommended, {recommended:true,unfinished:unfinished[recommended]}) : ""}
${cgaProgramMatch.CATEGORIES.map(category => {
  const ids = category.programs.filter(id => entitlements.includes(id) && id !== recommended);
  return ids.length ? `<h2>${esc(category.name)}</h2><p class="cat-blurb">${esc(category.blurb)}</p>${ids.map(id => programCard(id, {unfinished:unfinished[id]})).join("")}` : "";
}).join("")}
${entitlements.filter(id => !cgaProgramMatch.categoryOf(id) && id !== recommended).map(id => programCard(id, {unfinished:unfinished[id]})).join("")}
${glossaryHTML()}
</main>
</body>
</html>`;
// The finder retains the old read-only four-answer URLs for the coach and
// existing links. The new intake submits privately by POST, and saves only
// the signed-in member's own profile after an explicit action.
const intakeForm = (account,p={},accountProof="") => {
  const R = cgaProfileRules, M = cgaProgramMatch, L = R.LABELS;
  const val = v => esc(v ?? "");
  const checked = (a,b) => a === b ? " checked" : "";
  const select = (name,label,options,value) => `<label class="field">${esc(label)}<select name="${name}" required><option value="">Choose one</option>${options.map(([id,label])=>`<option value="${esc(id)}"${String(value) === String(id) ? " selected" : ""}>${esc(label)}</option>`).join("")}</select></label>`;
  const units = p.units === "metric" ? "metric" : "imperial";
  const height = p.heightCm ? R.cmToFtIn(p.heightCm) : {};
  const year = new Date().getFullYear();
  return `<form class="finder intake" method="post" action="/programs/profile-match">
    <input type="hidden" name="accountContext" value="${esc(accountProof)}">
    <h2>About you</h2><p class="note">Choose the details that fit your life. Height and weight are optional coaching context.</p>
    <fieldset><legend>Your profile</legend>
      <label class="field">Birth year (for age)<input required name="birthYear" type="number" inputmode="numeric" min="${year-100}" max="${year-13}" value="${val(p.birthYear)}" placeholder="e.g. 1990"></label>
      <div aria-label="Units"><label><input type="radio" name="units" value="imperial"${checked(units,"imperial")}> lb · ft/in</label><label><input type="radio" name="units" value="metric"${checked(units,"metric")}> kg · cm</label></div>
      <div class="imperial"><div class="intake-grid"><label class="field">Height (ft)<input name="heightFt" type="number" inputmode="numeric" min="3" max="7" value="${val(height.ft)}" placeholder="ft"></label><label class="field">Height (in)<input name="heightIn" type="number" inputmode="numeric" min="0" max="11" value="${val(height.in)}" placeholder="in"></label></div>
      <label class="field">Weight (lb)<input name="weightLb" type="number" inputmode="decimal" min="66" max="662" step="any" value="${val(p.weightKg ? R.kgToLb(p.weightKg) : null)}" placeholder="Optional"></label></div>
      <div class="metric"><label class="field">Height (cm)<input name="heightCm" type="number" inputmode="decimal" min="120" max="230" step="any" value="${val(p.heightCm)}" placeholder="Optional"></label><label class="field">Weight (kg)<input name="weightKg" type="number" inputmode="decimal" min="30" max="300" step="any" value="${val(p.weightKg)}" placeholder="Optional"></label></div>
    </fieldset>
    <fieldset class="intake-choices"><legend>What are you training for?</legend>${M.PATHWAYS.map(([id,label])=>`<label><input type="radio" name="pathway" value="${esc(id)}"${checked(p.pathway,id)} required> ${esc(label)}</label>`).join("")}
      ${select("sport","Sport (if applicable)",M.SPORTS,p.sport ?? "none")}
    </fieldset>
    <fieldset class="intake-choices"><legend>What’s your main goal?</legend><p class="note">Choose up to three.</p>${R.GOALS.map(id=>`<label><input type="checkbox" name="goals" value="${esc(id)}"${(p.goals ?? []).includes(id)?" checked":""}> ${esc(L.goals[id])}</label>`).join("")}</fieldset>
    <fieldset><legend>Life and training</legend>
      ${select("experience","How much lifting have you done?",R.EXPERIENCE.map(id=>[id,L.experience[id]]),p.experience)}
      ${select("jobTier","How physical is your work or daily life?",[1,2,3].map(id=>[id,L.jobTier[id]]),p.jobTier)}
      ${select("equipment","Where will you train?",R.EQUIPMENT.map(id=>[id,L.equipment[id]]),p.equipment)}
      ${select("daysPerWeek","Days available each week",Array.from({length:7},(_,i)=>[i+1,`${i+1} day${i?"s":""}`]),p.daysPerWeek)}
      ${select("minutes","How much time do you have?",[[20,"20 minutes or less"],[30,"30 minutes"],[45,"45 minutes"],[60,"60 minutes or more"]],p.minutes)}
    </fieldset>
    <fieldset class="intake-choices"><legend>Any areas to work around?</legend>${["none","lower_back","knee","shoulder","hip","other"].map(id=>`<label><input type="checkbox" name="limitations" value="${esc(id)}"${(p.limitations ?? []).includes(id)?" checked":""}> ${esc(L.limitations[id])}</label>`).join("")}</fieldset>
    <p class="note">${account.member ? "Your answers are saved privately to your profile. You can edit them any time." : "Preview only — no profile is saved."} CGA's existing safety screening and effort caps still apply.</p>
    <button type="submit">${account.member ? "Save &amp; find my program" : "Preview my program"}</button>
  </form>`;
};

const finderPage = (account, entitlements, answers, result, profile = {}, accountProof = "") => {
  const limitChoices = [["none","None"],["lower_back","Lower back"],["knee","Knee"],["shoulder","Shoulder"],["hip","Hip"],["other","Other"]];
  const needsLimits = result?.ok && (result.missingLimitations || result.limitationsKnown === false);
  const limitPrompt = needsLimits ? (answers
    ? `<form class="finder-limits" method="get" action="/programs/find">
      <fieldset><legend>Any areas to work around?</legend>
      ${["goal","experience","equipment","time"].map(key => `<input type="hidden" name="${key}" value="${esc(answers[key] ?? "")}">`).join("")}
      ${limitChoices.map(([value,label]) => `<label><input type="radio" name="limitations" value="${esc(value)}" required> ${esc(label)}</label>`).join("")}</fieldset>
      <p class="note">Limitations are not answered yet. Choose None or any that apply so CGA Coach can check higher-demand programs.</p>
      <button type="submit">Show my match</button></form>`
    : `<p class="note">Limitations are not answered yet. <a href="/programs/find">Answer the limitations question</a> so CGA Coach can check higher-demand programs.</p>`) : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0C1828">
<title>Find my program · CGA Athletics</title>
<style>${pickerStyle}</style>
</head>
<body>
<main>
${result?.ok ? `<h1>Your best fit</h1>
<p>Based on your answers. You can train any program you have — this is where we’d start.</p>
${programCard(result.program, {recommended:true, held:entitlements.includes(result.program)})}
<ul class="reasons">${result.reasons.map(reason => `<li>${esc(reason)}</li>`).join("")}</ul>
${limitPrompt}
<h2>Also a good fit</h2>
${result.alternatives.map(id => programCard(id, {held:entitlements.includes(id)})).join("")}
<p><a href="/programs/find">Answer again</a> · <a href="/programs">See all programs</a></p>` : `<h1>Find my program</h1>
<p>Strength that fits your sport, work, goals and schedule.</p>
${result && !result.ok ? `<p role="alert"><strong>${esc(result.error)}</strong></p>` : ""}
${intakeForm(account,profile,accountProof)}
<p><a href="/programs">See all programs</a></p>`}
${glossaryHTML()}
</main>
</body>
</html>`;
};
const noProgramsPage = account => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0C1828">
<title>No programs yet · CGA Athletics</title>
<style>${pickerStyle}</style>
</head>
<body>
<main>
<h1>No programs yet</h1>
<p>Your account is signed in, but no training program is switched on for it yet. Programs are set up in person by Jason — ask him, and he’ll switch yours on. Nothing is wrong with your PIN.</p>
<p><a href="/trainer-record">Your training record</a></p>
</main>
</body>
</html>`;

// --- Member safety screening + age gate (Phase 1, Card 1) ------------------
// A member's screening state rides into the shell as JSON (the front
// end's screening.js reads it from the meta tag and enforces the caps):
// the status, the coach-clearance flag, the stored birth YEAR (the only
// birth data ever stored — the full date is entered on the member's
// device, the age computed there, and only the year is submitted), and
// the 45+ flag derived from that year. An account under the age-gate
// hold never reaches the shell at all: it gets the blocked page below
// and its journal API calls are refused, because CGA programs are
// adult-only in Phases 0–1.
const screeningFillFor = account => JSON.stringify({
  status: account.screenStatus ?? "unscreened",
  coachCleared: !!account.coachCleared,
  birthYear: account.birthYear ?? null,
  over45: account.birthYear ? (new Date().getFullYear() - account.birthYear) >= 45 : false
});
const underagePage = account => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0C1828">
<title>Adults only · CGA Athletics</title>
<style>${pickerStyle}</style>
</head>
<body>
<main>
<h1>Adults only</h1>
<p>The birth date entered for this account puts it under 18, and CGA Athletics programs are for adults. The account is on hold — talk to Jason in person and he’ll sort it out. Nothing is wrong with your PIN.</p>
<p>You can still <a href="https://cgaathletics.fit/support">contact CGA Support</a> about your account, subscription or deletion.</p>
</main>
</body>
</html>`;
// POST /api/screening: the member's attestation. The seven PAR-Q+
// answers arrive as booleans; the outcome is the PAR-Q+'s own rule —
// any "yes" is pending_clearance until the coach clears it at the
// station, all "no" is cleared. Only the outcome, the birth year and
// the attestation time are stored, never the answers themselves. A
// coach clearance already given is never undone by re-attesting.
async function screeningSubmit(request, env, account) {
  if (request.method !== "POST") return json({error:"Method not allowed"}, 405);
  if(request.headers.get("Origin")!==new URL(request.url).origin||request.headers.get("Content-Type")?.split(";")[0]!=="application/json")return json({error:"Invalid request"},403);
  if(account.underage)return json({error:"Account held by the age gate"},403);
  let body = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const year = new Date().getFullYear();
  const birthYear = Number(body?.birthYear);
  const answers = body?.answers;
  if (!Number.isInteger(birthYear) || birthYear < 1900 || birthYear > year ||
      !Array.isArray(answers) || answers.length !== 7 ||
      !answers.every(answer => typeof answer === "boolean") ||
      body?.attested !== true) {
    return json({error:"Invalid screening submission"}, 400);
  }
  await ensureAccounts(env);
  // The device computed the exact age from the full birth date; the
  // year alone also proves the hold whenever the gap is 17 or less.
  if (body?.underage === true || year - birthYear <= 17) {
    await env.DB.prepare("UPDATE accounts SET birth_year = ?, underage = 1 WHERE user_id = ? AND underage = 0")
      .bind(birthYear, account.id).run();
    return json({ok:true, status:"underage"});
  }
  if(year-birthYear===18&&body?.underage!==false)return json({error:"Confirm whether you are already 18 before screening."},400);
  const status = account.coachCleared ? "cleared"
    : answers.some(Boolean) ? "pending_clearance" : "cleared";
  const updated=await env.DB.prepare(
    "UPDATE accounts SET birth_year = ?, screen_status = ?, screened_at = ? WHERE user_id = ? AND underage = 0 RETURNING user_id")
    .bind(birthYear,status,new Date().toISOString(),account.id).first();
  if(!updated)return json({error:"Account held by the age gate"},403);
  // An app member's assessment answer follows their current screening state.
  if (account.source === "app" && typeof appRefreshAssessment === "function") await appRefreshAssessment(env, account.id);
  return json({ok:true, status});
}
// The program a member is pointed to first: an App Store member's latest
// assessment result, otherwise the account's home program.
async function recommendedProgram(env, account) {
  if (account.source === "app") {
    try {
      const row = await env.DB.prepare("SELECT program FROM onboarding_assessments WHERE user_id = ?").bind(account.id).first();
      if (row?.program && memberProgram(row.program)) return row.program;
    } catch { /* no assessment table yet */ }
  }
  // For web members the saved intake is the recommendation shown in the
  // program picker. This does not change the selected program or grants.
  if (account.member && !account.underage) {
    try {
      const profile = await finderProfile(env,account);
      if (profile.pathway && profile.minutes) {
        const match = cgaProgramMatch.profileMatch(profile, undefined, {screening:screeningContextFor(account)});
        if (match.ok && memberProgram(match.program)) return match.program;
      }
    } catch { /* fall back to the existing home program */ }
  }
  return memberProgram(account.home) ? account.home : null;
}
const screeningContextFor = account => account?.member ? {
  status:account.screenStatus ?? "unscreened", coachCleared:!!account.coachCleared,
  birthYear:account.birthYear ?? null,
  over45:account.birthYear ? (new Date().getFullYear() - account.birthYear) >= 45 : false,
  underage:!!account.underage
} : {status:"not_applicable", notApplicable:true, coachCleared:false, birthYear:null, over45:null, underage:false};
async function finderProfile(env, account) {
  if (!account.member) return {};
  await ensureMembership(env);
  const row = await env.DB.prepare("SELECT profile FROM member_profiles WHERE user_id = ?").bind(account.id).first();
  if (row) { try { return JSON.parse(row.profile); } catch {} }
  const assessment = await env.DB.prepare("SELECT answers FROM onboarding_assessments WHERE user_id = ?").bind(account.id).first();
  let profile = {};
  if (assessment) { try { profile = cgaProfileRules.fromAssessment(JSON.parse(assessment.answers)) ?? {}; } catch {} }
  if (account.birthYear && !profile.birthYear) profile.birthYear = account.birthYear;
  return profile;
}
const finderResponse = html => new Response(html,{headers:{...responseHeaders,"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}});
async function finderProfileRoute(request, env, account, url) {
  if (request.method !== "POST") return json({error:"Method not allowed"},405);
  if (request.headers.get("Origin") !== url.origin) return json({error:"Invalid request origin"},403);
  if (account.member && account.underage) return finderResponse(underagePage(account));
  if (previewReferer(request)) return json({error:"Control-room previews are read-only"},403);
  const R = cgaProfileRules;
  let data;
  try { data = await request.formData(); } catch { return json({error:"Invalid profile submission"},400); }
  if(!await checkedAccountContext(request,env,account,data.get("accountContext")))return accountContextError();
  const num = key => {const v=data.get(key);return v == null || v === "" ? null : Number(v);};
  const units = data.get("units");
  const metric = units === "metric";
  const ft = num("heightFt"), inch = num("heightIn");
  const height = metric ? num("heightCm") : ft == null ? null : R.ftInToCm(ft,inch ?? 0);
  const lb = num("weightLb");
  const limitations = data.getAll("limitations").filter(value => R.LIMITS.includes(value));
  const profile = {units,birthYear:num("birthYear"),heightCm:height,weightKg:metric ? num("weightKg") : lb == null ? null : R.lbToKg(lb),
    pathway:data.get("pathway"),sport:data.get("sport"),experience:data.get("experience"),goals:data.getAll("goals"),
    jobTier:num("jobTier"),equipment:data.get("equipment"),daysPerWeek:num("daysPerWeek"),minutes:num("minutes"),
    ...(limitations.length ? {limitations} : {})};
  const entitlements = account.member ? await memberEntitlements(env,account.id) : [];
  const valid = R.validate(profile);
  const incomplete = !profile.pathway || !profile.sport || !profile.minutes;
  const badHeight = !metric && ((ft != null && (!Number.isInteger(ft) || ft < 3 || ft > 7)) || (inch != null && (!Number.isInteger(inch) || inch < 0 || inch > 11)) || (ft == null && inch != null));
  const result = !valid.ok ? valid : incomplete ? {ok:false,error:"Complete the training pathway, sport and session length."} :
    badHeight ? {ok:false,error:"Check your height."} : cgaProgramMatch.profileMatch(profile, undefined, {screening:screeningContextFor(account)});
  if(valid.ok&&account.member&&Number.isInteger(profile.birthYear)&&new Date().getFullYear()-profile.birthYear<=17){
    await env.DB.prepare("UPDATE accounts SET birth_year=?, underage=1 WHERE user_id=? AND underage=0").bind(profile.birthYear,account.id).run();
    return finderResponse(underagePage(account));
  }
  if (result.ok && account.member) {
    await ensureMembership(env);
    const normalized = R.normalize(profile);
    await env.DB.prepare(`INSERT INTO member_profiles (user_id,profile,updated_at) VALUES (?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET profile=excluded.profile,updated_at=excluded.updated_at`)
      .bind(account.id, JSON.stringify(normalized), new Date().toISOString()).run();
  }
  return finderResponse(finderPage(account,entitlements,null,result,profile,await accountContextFor(request,env,account)));
}
async function finderRoute(request, env, account, url) {
  if (request.method !== "GET") return json({error:"Method not allowed"}, 405);
  // Members see their own programs as links; a coach/test account can
  // preview the finder (every card then reads "not switched on").
  const entitlements = account.member ? await memberEntitlements(env, account.id) : [];
  const answers = Object.fromEntries(["goal", "experience", "equipment", "time"].map(key => [key, url.searchParams.get(key)]));
  const asked = Object.values(answers).some(Boolean);
  if (account.member && account.underage) return finderResponse(underagePage(account));
  const saved = await finderProfile(env,account);
  const profile = asked ? {} : saved;
  const screening = screeningContextFor(account);
  const requestedLimitations = url.searchParams.getAll("limitations")
    .flatMap(value => value.split(",")).map(value => value.trim()).filter(value => cgaProfileRules.LIMITS.includes(value));
  const matchContext = {screening, birthYear:saved.birthYear ?? account?.birthYear ?? null,
    limitations:requestedLimitations.length ? requestedLimitations : saved.limitations ?? null,
    experience:saved.experience, equipment:saved.equipment, goals:saved.goals,
    daysPerWeek:saved.daysPerWeek, minutes:saved.minutes};
  const result = asked ? cgaProgramMatch.quickMatch(answers, matchContext) :
    url.searchParams.get("personal") === "1" && profile.pathway && profile.minutes ? cgaProgramMatch.profileMatch(profile, undefined, {screening}) : null;
  return finderResponse(finderPage(account,entitlements,answers,result,profile,await accountContextFor(request,env,account)));
}
// Persisted unfinished workouts hold selection across the same owner's
// indexed journal IDs. No switch changes any training history.
function persistedWorkoutState(data){
 if(!object(data))return "unknown";
 if(data.sessions===undefined)return "idle";
 if(!object(data.sessions)||Object.values(data.sessions).some(record=>!object(record)))return "unknown";
 return Object.values(data.sessions).some(record=>!record.finished&&(
  record.workoutStartedAt!=null||record.workoutPausedAt!=null||record.workoutElapsedMs!=null||
  record.circuitStartedAt!=null||record.circuitElapsedMs!=null||record.scoreRounds!=null||record.scoreReps!=null||record.scoreSeconds!=null||
  object(record.sets)&&Object.values(record.sets).some(group=>object(group)&&Object.values(group).some(entry=>object(entry)&&Object.keys(entry).length))))?"open":"idle";
}
function workoutSlots(data){
 if(!object(data)||!object(data.sessions))return [];
 return Object.entries(data.sessions).filter(([,record])=>persistedWorkoutState({sessions:{slot:record}})==="open")
  .map(([slot])=>{const match=/^(\d+)-(\d+)$/.exec(slot);return {slot,week:match?Number(match[1]):null,day:match?Number(match[2]):null};})
  .sort((a,b)=>(a.week??999)-(b.week??999)||(a.day??999)-(b.day??999)||a.slot.localeCompare(b.slot));
}
async function accountWorkoutRows(env,account,granted=null){
 const all=granted??await memberEntitlements(env,account.id);
 // Ignore unknown grants (a retired program id cannot block training).
 const known=[...new Set(all.filter(id=>memberProgram(id)))];
 const ids=known.map(id=>journalIdFor(account,id));
 const programFor=new Map(ids.map((id,index)=>[id,known[index]]));
 if(!ids.length)return [];
 const {results}=await env.DB.prepare(`SELECT user_id,data FROM training_logs WHERE user_id IN (${ids.map(()=>"?").join(",")})`).bind(...ids).all();
 return results.map(row=>{
  let state="unknown",slots=[];
  try{const data=JSON.parse(row.data);state=persistedWorkoutState(data);if(state==="open")slots=workoutSlots(data);}catch{}
  return {userId:row.user_id,program:programFor.get(row.user_id),state,slots};
 });
}
async function accountWorkoutState(env,account,target){
 const rows=await accountWorkoutRows(env,account);
 const targetId=journalIdFor(account,target);
 let targetOpen=false,otherOpen=false;const openWorkouts=[],targetWorkouts=[];
 for(const row of rows){
  if(row.userId===targetId){
   if(row.state==="open"){targetOpen=true;targetWorkouts.push(...row.slots);}
   if(row.state==="unknown")otherOpen=true;
  }else if(row.state!=="idle"){
   otherOpen=true;
   if(row.state==="open")for(const slot of row.slots)openWorkouts.push({...slot,program:row.program,name:memberProgram(row.program)?.name??row.program});
  }
 }
 openWorkouts.sort((a,b)=>(a.week??999)-(b.week??999)||(a.day??999)-(b.day??999)||a.program.localeCompare(b.program));
 return {targetOpen,otherOpen,openWorkouts,targetWorkouts};
}
async function pickerWorkouts(env,account,entitlements){
 const rows=await accountWorkoutRows(env,account,entitlements),unfinished={};
 for(const row of rows)if(row.program&&row.state==="open"&&row.slots.length)unfinished[row.program]=row.slots[0];
 return unfinished;
}
const unfinishedLabel=slot=>slot&&Number.isInteger(slot.week)&&Number.isInteger(slot.day)?`Week ${slot.week+1}, Day ${slot.day+1}`:"an unfinished workout";
const recoveryHref=slot=>slot&&Number.isInteger(slot.week)&&Number.isInteger(slot.day)?`/programs?p=${encodeURIComponent(slot.program)}&week=${slot.week}&day=${slot.day}`:"/programs";
function confirmProgramPage(account,program,context,entitlements,openSlot=null){
 const name=memberProgram(program)?.name??program;
 const opens=openSlot&&Number.isInteger(openSlot.week)&&Number.isInteger(openSlot.day);
 const heading=opens?`Open ${esc(name)} · ${esc(unfinishedLabel(openSlot))}?`:`Switch to ${esc(name)}?`;
 const intro=opens?`Your existing training history stays with its original program. This opens your unfinished workout so you can finish or reset it.`:`Your existing training history stays with its original program. Finish or reset any unfinished workout before switching.`;
 const slotInputs=opens?`<input type="hidden" name="week" value="${openSlot.week}"><input type="hidden" name="day" value="${openSlot.day}">`:"";
 const buttonLabel=opens?`Open ${esc(unfinishedLabel(openSlot))}`:"Confirm program";
 // Only exact current-owner keys; never enumerate other browser storage,
 // read the target draft or transmit any local cache. Server authorization
 // still decides; this advisory cannot see a disconnected other device.
 const keys=[...new Set([...entitlements,account.home])].filter(id=>id!==program&&memberProgram(id))
  .map(id=>"triphasic-training-journal-v2:"+journalIdFor(account,id));
 const scopedKeys=JSON.stringify(keys).replace(/</g,"\\u003c");
 return finderResponse(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${opens?`Open ${esc(unfinishedLabel(openSlot))}`:"Confirm program"} · CGA Athletics</title><style>${pickerStyle}</style></head><body><main><h1>${heading}</h1><p>${intro}</p><form id="confirm-program" method="post" action="/programs"><input type="hidden" name="p" value="${esc(program)}"><input type="hidden" name="context" value="${esc(context)}">${slotInputs}<button type="submit">${buttonLabel}</button><p id="program-local-status" role="status" aria-live="polite" hidden></p></form><a class="finder-link" href="/programs">Back to programs</a><a class="finder-link" href="/">Return to workout</a>
 <script>
 (()=>{"use strict";const keys=${scopedKeys},form=document.getElementById("confirm-program"),button=form.querySelector("button"),status=document.getElementById("program-local-status");
 const record=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
 function canonical(v,depth=0){
  if(depth>25)throw Error("uncertain");
  if(Array.isArray(v))return v.map(x=>canonical(x,depth+1));
  if(record(v))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k],depth+1)]));
  return v;
 }
 const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
 function check(){
  try{
   for(const key of keys){
    const raw=localStorage.getItem(key);if(raw===null)continue;
    if(raw.length>2*1024*1024)return "unknown";
    const cache=JSON.parse(raw);
    if(!record(cache)||!record(cache.state)||!record(cache.base))return "unknown";
    if(cache.pendingJournalResets!=null&&!record(cache.pendingJournalResets))return "unknown";
    if(cache.conflict===true||Object.keys(cache.pendingJournalResets??{}).length)return "dirty";
    const ses=cache.state.sessions??{},base=cache.base.sessions??{};
    if(!record(ses)||!record(base)||!record(cache.state.conditioning??{})||!record(cache.base.conditioning??{}))return "unknown";
    for(const r of Object.values(ses)){
      if(!record(r))return "unknown";
      if(!r.finished&&(r.workoutStartedAt!=null||r.workoutPausedAt!=null||r.workoutElapsedMs!=null||r.circuitStartedAt!=null||r.circuitElapsedMs!=null||Object.values(r.sets??{}).some(group=>record(group)&&Object.keys(group).length)))return "dirty";
    }
    if(!equal(ses,base)||!equal(cache.state.conditioning??{},cache.base.conditioning??{}))return "dirty";
   }
   return "";
  }catch{return "unknown";}
 }
 function refresh(){
   const reason=check();button.disabled=!!reason;status.hidden=!reason;
   status.textContent=reason==="dirty"?"Another workout or unsynced edits are saved on this device. Return to that workout, finish or reset it, and let it sync before switching. Your saved edits have not been changed.":reason==="unknown"?"Saved edits could not be checked on this device. Return to your workout or contact CGA Support before switching. Your saved edits have not been changed.":"";
   if(reason==="unknown"){
    const a=document.createElement("a");a.href="https://cgaathletics.fit/support";a.textContent=" Contact CGA Support.";status.append(a);
   }
   return reason;
 }
 form.addEventListener("submit",event=>{if(refresh())event.preventDefault();});
 addEventListener("storage",event=>{if(event.key===null||keys.includes(event.key))refresh();});
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh();});refresh();
 })();
 </script></main></body></html>`);
}
function programSwitchHeld(request,activity=null){
 const open=activity?.openWorkouts?.[0];
 const message=open?`Finish or reset ${open.name} ${unfinishedLabel(open)} before switching programs.`:"Finish or reset the unfinished workout before switching programs.";
 if(request.headers.get("Accept")?.includes("application/json")&&!request.headers.get("Accept")?.includes("text/html"))return json({error:message,...(open?{recovery:{program:open.program,name:open.name,week:open.week,day:open.day,href:recoveryHref(open)}}:{})},409);
 const direct=open?`<a class="finder-link" href="${esc(recoveryHref(open))}">Open ${esc(open.name)} ${esc(unfinishedLabel(open))} to finish or reset it</a>`:"";
 return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Workout in progress · CGA Athletics</title><style>${pickerStyle}</style></head><body><main><h1>Workout in progress</h1><p>${esc(message)} Your program and saved history have not changed.</p>${direct}<a class="finder-link" href="/">Return to workout</a><a class="finder-link" href="/programs">Back to programs</a><a class="finder-link" href="https://cgaathletics.fit/support">Contact CGA Support</a></main></body></html>`,{status:409,headers:{...responseHeaders,"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}});
}
async function programsRoute(request,env,account,url){
 if(!["GET","POST"].includes(request.method))return json({error:"Method not allowed"},405);
 if(!account.member)return Response.redirect(new URL("/",url));
 if(account.underage)return request.method==="GET"?finderResponse(underagePage(account)):json({error:"Account held by the age gate"},403);
 const resolved=await resolveMemberProgram(request,env,account);
 if(resolved.kind==="inactive")return request.method==="GET"?Response.redirect(new URL("/",url)):json({error:"Membership not available"},403);
 const entitlements=resolved.entitlements;
 const switchProof=wanted=>journalContextFor(request,env,account,JSON.stringify(["switch",resolved.kind==="one"?resolved.program:resolved.kind,wanted]));
 if(request.method==="POST"){
  if(request.headers.get("Origin")!==url.origin||request.headers.get("Content-Type")?.split(";")[0]!=="application/x-www-form-urlencoded")return json({error:"Invalid request"},403);
  let form;try{form=await request.formData();}catch{return json({error:"Invalid program selection"},400);}
  const wanted=form.get("p"),proof=form.get("context");
  if(typeof wanted!=="string"||!memberProgram(wanted)||!entitlements.includes(wanted))return json({error:"Program not available"},403);
  if(typeof proof!=="string"||proof.length!==43||!constantTimeEqual(proof,await switchProof(wanted)))return journalContextError();
  let activity=null;
  if(resolved.kind==="one"&&resolved.program!==wanted){
   activity=await accountWorkoutState(env,account,wanted);
   // A member can return to an existing unfinished workout even if another
   // older program also has an unfinished record. No first selection lockout.
   if(activity.otherOpen&&!activity.targetOpen)return programSwitchHeld(request,activity);
  }
  let openSlot=null;
  const weekRaw=form.get("week"),dayRaw=form.get("day");
  if(typeof weekRaw==="string"&&/^\d{1,2}$/.test(weekRaw)&&typeof dayRaw==="string"&&/^\d{1,2}$/.test(dayRaw)){
   const slot={week:Number(weekRaw),day:Number(dayRaw)};
   activity??=await accountWorkoutState(env,account,wanted);
   if(activity.targetWorkouts.some(item=>item.week===slot.week&&item.day===slot.day))openSlot=slot;
  }
  const cookie=PROGRAM_COOKIE+"="+wanted+"."+await sessionCookieValue(env.SESSION_SECRET,`program:${account.id}:${wanted}`)+"; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age="+SESSION_MAX_AGE;
  const location=openSlot?`/?week=${openSlot.week}&day=${openSlot.day}`:"/";
  return new Response(null,{status:303,headers:{...responseHeaders,"Location":location,"Set-Cookie":cookie}});
 }
 const wanted=url.searchParams.get("p");
 if(wanted){
  if(memberProgram(wanted)&&entitlements.includes(wanted)){
   const weekRaw=url.searchParams.get("week"),dayRaw=url.searchParams.get("day");
   let openSlot=null;
   if(typeof weekRaw==="string"&&/^\d{1,2}$/.test(weekRaw)&&typeof dayRaw==="string"&&/^\d{1,2}$/.test(dayRaw)){
    const activity=await accountWorkoutState(env,account,wanted),slot={week:Number(weekRaw),day:Number(dayRaw)};
    if(activity.targetWorkouts.some(item=>item.week===slot.week&&item.day===slot.day))openSlot=slot;
   }
   return confirmProgramPage(account,wanted,await switchProof(wanted),entitlements,openSlot);
  }
  return Response.redirect(new URL("/programs",url));
 }
 if(entitlements.length<2)return Response.redirect(new URL("/",url));
 return finderResponse(pickerPage(account,entitlements,await recommendedProgram(env,account),await pickerWorkouts(env,account,entitlements)));
}

async function journal(request,env,userId,url,memberContext=null,account=null){
 const respond=async raw=>{
  const body=raw==null?{sessions:{},conditioning:{}}:JSON.parse(raw);
  return memberContext?Response.json(body,{headers:{...responseHeaders,[JOURNAL_REVISION_HEADER]:await journalRevision(env,memberContext.scope,raw)}}):json(body);
 };
 if(request.method==="GET"){
  const row=await env.DB.prepare("SELECT data FROM training_logs WHERE user_id = ?").bind(userId).first();
  return respond(row?.data??null);
 }
  if (request.method !== "PATCH") return json({error:"Method not allowed"}, 405);
  if (request.headers.get("Origin") !== url.origin ||
      request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
    return json({error:"Invalid request"}, 403);
  }
  const reader = request.body?.getReader();
  if (!reader) return json({error:"Missing request body"}, 400);
  const decoder = new TextDecoder();
  let source = "";
  let bytes = 0;
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxPatchBytes) {
      await reader.cancel();
      return json({error:"Journal update is too large"}, 413);
    }
    source += decoder.decode(value, {stream:true});
  }
  let patch;
  try {
    patch = JSON.parse(source + decoder.decode());
  } catch {
    return json({error:"Invalid JSON"}, 400);
  }
  if (!validPatch(patch)) return json({error:"Invalid journal fields"}, 400);
  // New-workout gates (inactive by default; #216 risk acknowledgment, #294
  // versioned terms/privacy acceptance). Existing history and resumes pass.
  const riskGate = await riskAckJournalStartGate(env, account, userId, patch);
  if (riskGate) return json(riskGate, 403);
  const legalGate = await legalAcceptanceJournalStartGate(env, account, userId, patch);
  if (legalGate) return json(legalGate, 403);
  if(memberContext){
   if((Object.hasOwn(patch,"program")&&patch.program!==memberContext.program)||Object.keys(patch.sessions??{}).some(key=>!journalSlotForProgram(key,memberContext.program)))return json({error:"Invalid program or workout slot"},400);
   const revision=request.headers.get(JOURNAL_REVISION_HEADER);
   if(!revision||!/^[A-Za-z0-9_-]{43}$/.test(revision))return journalRevisionError();
   const current=await env.DB.prepare("SELECT data FROM training_logs WHERE user_id = ?").bind(userId).first();
   const raw=current?.data??null,expected=await journalRevision(env,memberContext.scope,raw);
   if(!constantTimeEqual(revision,expected)){
    // Lost ACK: only an exact effective no-op may succeed on a stale revision.
    if(raw!=null){
     const simulated=await env.DB.prepare(`SELECT ${journalPatchExpression("?1",patch)} AS data`).bind(raw,JSON.stringify(patch)).first();
     if(simulated?.data===raw)return respond(raw);
    }
    return journalRevisionError();
   }
   // Existing unfinished journals can be recovered, not used to launch another workout.
   let starting=false;
   if(memberContext.member&&object(patch.sessions)){
    const before=raw==null?{}:JSON.parse(raw);
    const simulated=await env.DB.prepare(`SELECT ${journalPatchExpression("?1",patch)} AS data`).bind(raw??"{}",JSON.stringify(patch)).first();
    const after=JSON.parse(simulated.data);
    starting=Object.keys(patch.sessions).some(key=>persistedWorkoutState({sessions:{[key]:before.sessions?.[key]??{}}})!=="open"&&persistedWorkoutState({sessions:{[key]:after.sessions?.[key]??{}}})==="open");
   }
   // Re-check the authoritative account/session/grant in the same write,
   // including a concurrent age hold or entitlement revocation.
   const insert=`INSERT INTO training_logs(user_id,data) SELECT ?1,${journalPatchExpression("'{}'",patch)} WHERE `;
   const update=` ON CONFLICT(user_id) DO UPDATE SET data=${journalPatchExpression("training_logs.data",patch)} WHERE training_logs.data IS ?3 RETURNING data`;
   let required=memberContext.member?`EXISTS(SELECT 1 FROM accounts a JOIN entitlements e ON e.user_id=a.user_id
      WHERE a.user_id=?4 AND a.session_hash=?5 AND a.disabled=0 AND a.underage=0 AND e.program=?6)`:"1";
   const params=[userId,JSON.stringify(patch),raw];
   if(memberContext.member)params.push(memberContext.accountId,memberContext.sessionValue,memberContext.program);
   if(starting){
    // Atomic across program rows: deny a new workout while another saved
    // program is unfinished or unreadable, including concurrent starts.
    params.push(memberContext.home);
    required+=` AND NOT EXISTS(SELECT 1 FROM training_logs other JOIN entitlements access ON access.user_id=?4 AND access.program IN (${MEMBER_PROGRAMS.map(program=>`'${program.id}'`).join(",")}) AND other.user_id=CASE WHEN access.program=?7 THEN ?4 ELSE ?4||':'||access.program END WHERE other.user_id<>?1 AND CASE
     WHEN NOT json_valid(other.data) THEN 1
     WHEN json_type(other.data)<>'object' OR (json_type(other.data,'$.sessions') IS NOT NULL AND json_type(other.data,'$.sessions')<>'object') THEN 1
     ELSE EXISTS(SELECT 1 FROM json_each(other.data,'$.sessions') r WHERE CASE WHEN r.type<>'object' THEN 1 ELSE (NOT COALESCE(json_extract(r.value,'$.finished'),0) AND (
      json_extract(r.value,'$.workoutStartedAt') IS NOT NULL OR json_extract(r.value,'$.workoutPausedAt') IS NOT NULL OR json_extract(r.value,'$.workoutElapsedMs') IS NOT NULL OR json_extract(r.value,'$.circuitStartedAt') IS NOT NULL OR json_extract(r.value,'$.circuitElapsedMs') IS NOT NULL OR json_extract(r.value,'$.scoreRounds') IS NOT NULL OR json_extract(r.value,'$.scoreReps') IS NOT NULL OR json_extract(r.value,'$.scoreSeconds') IS NOT NULL OR EXISTS(SELECT 1 FROM json_each(r.value,'$.sets') g JOIN json_each(CASE WHEN g.type='object' THEN g.value ELSE '{}' END) entry WHERE entry.type='object' AND EXISTS(SELECT 1 FROM json_each(CASE WHEN entry.type='object' THEN entry.value ELSE '{}' END))))) END) END)`;
   }
   const saved=await env.DB.prepare(insert+required+update).bind(...params).first();
   if(!saved){
    if(starting){
     const activity=await accountWorkoutState(env,{id:memberContext.accountId,home:memberContext.home},memberContext.program);
     if(activity.otherOpen){
      const open=activity.openWorkouts?.[0];
      const message=open?`Finish or reset ${open.name} ${unfinishedLabel(open)} before starting a new workout.`:"Finish or reset another unfinished workout before starting a new workout.";
      return json({error:message,code:"WORKOUT_RECOVERY_REQUIRED",...(open?{recovery:{program:open.program,name:open.name,week:open.week,day:open.day,href:recoveryHref(open)}}:{})},409);
     }
    }
    return journalRevisionError();
   }
   return respond(saved.data);
  }
  const row = await env.DB.prepare(`
    INSERT INTO training_logs (user_id, data) VALUES (?1, ${journalPatchExpression("'{}'",patch)})
    ON CONFLICT(user_id) DO UPDATE SET data = ${journalPatchExpression("training_logs.data",patch)}
    RETURNING data
  `).bind(userId, JSON.stringify(patch)).first();
  return json(JSON.parse(row.data));
}

// --- Achievements (trophies, v39) ----------------------------------------
// GET /api/achievements lists the signed-in journal's trophies; POST adds
// awards. Achievements live in their own table, never in a training_logs
// row (the Sunday-baselines scan reads every training_logs row as a
// journal) and never in the journal document, so the journal format and
// members' logged history are untouched. The table is created on first
// use, like feedback. One award is keyed (journal id, session key, trophy
// id) with INSERT OR IGNORE, and a second unique index on (journal id,
// trophy id) means a trophy can only ever be held once however a session
// is re-finished, edited or re-synced. Awards are only accepted for a
// session the stored journal shows as finished, and nothing here deletes
// or rewrites a row: trophies are retained permanently. The trophy
// thresholds themselves live in web/trophies.js; the worker validates the
// shape of an id, not its meaning.
const ACHIEVEMENT_TABLE = `CREATE TABLE IF NOT EXISTS achievements (
  user_id TEXT NOT NULL, session_key TEXT NOT NULL, trophy_id TEXT NOT NULL, awarded_at TEXT NOT NULL,
  PRIMARY KEY (user_id, session_key, trophy_id))`;
const ACHIEVEMENT_INDEX = `CREATE UNIQUE INDEX IF NOT EXISTS achievements_one_per_trophy
  ON achievements (user_id, trophy_id)`;
const validAward = value => object(value) && typeof value.sessionKey === "string" &&
  /^\d{1,2}-\d$/.test(value.sessionKey) && typeof value.trophyId === "string" &&
  /^[a-z]{2,12}-\d{1,8}$/.test(value.trophyId);
async function achievements(request,env,userId,url,memberContext=null){
  const program=memberContext?.program??null;
  await env.DB.prepare(ACHIEVEMENT_TABLE).run();
  await env.DB.prepare(ACHIEVEMENT_INDEX).run();
  const list = async () => {
    const {results} = await env.DB.prepare(
      "SELECT session_key, trophy_id, awarded_at FROM achievements WHERE user_id = ? ORDER BY awarded_at, trophy_id")
      .bind(userId).all();
    return json({trophies:results.map(row => ({sessionKey:row.session_key, trophyId:row.trophy_id, awardedAt:row.awarded_at}))});
  };
  if (request.method === "GET") return list();
  if (request.method !== "POST") return json({error:"Method not allowed"}, 405);
  if (request.headers.get("Origin") !== url.origin ||
      request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
    return json({error:"Invalid request"}, 403);
  }
  const source = await request.text();
  if (textEncoder.encode(source).length > 16384) return json({error:"Awards are too large"}, 413);
  let body;
  try {
    body = JSON.parse(source);
  } catch {
    return json({error:"Invalid JSON"}, 400);
  }
  if (!object(body) || !Array.isArray(body.awards) || body.awards.length > 64 || !body.awards.every(award=>validAward(award)&&(!program||journalSlotForProgram(award.sessionKey,program)))) {
    return json({error:"Invalid award fields"}, 400);
  }
  const row = await env.DB.prepare("SELECT data FROM training_logs WHERE user_id = ?").bind(userId).first();
  const sessions = row ? (JSON.parse(row.data).sessions ?? {}) : {};
  const now = new Date().toISOString();
  let refused = 0;
  for (const award of body.awards) {
    if (!sessions[award.sessionKey]?.finished) { refused++; continue; }
    if(memberContext?.member){
      const path='$.sessions."'+award.sessionKey+'".finished';
      await env.DB.prepare(`INSERT OR IGNORE INTO achievements(user_id,session_key,trophy_id,awarded_at)
        SELECT ?1,?2,?3,?4 WHERE EXISTS(SELECT 1 FROM accounts a JOIN entitlements e ON e.user_id=a.user_id
          WHERE a.user_id=?5 AND a.session_hash=?6 AND a.disabled=0 AND a.underage=0 AND e.program=?7)
          AND EXISTS(SELECT 1 FROM training_logs WHERE user_id=?1 AND json_extract(data,?8) IS NOT NULL)`)
        .bind(userId,award.sessionKey,award.trophyId,now,memberContext.accountId,memberContext.sessionValue,program,path).run();
    } else {
      await env.DB.prepare("INSERT OR IGNORE INTO achievements (user_id, session_key, trophy_id, awarded_at) VALUES (?, ?, ?, ?)")
        .bind(userId,award.sessionKey,award.trophyId,now).run();
    }
  }
  const listed = await list();
  const payload = await listed.json();
  return json({...payload, refused});
}

// --- Legacy client survey submissions ------------------------------------
// POST /api/feedback stores one survey submission per call under the
// signed-in account. Older clients can still submit their original five
// answers and a brief opinion. Existing responses appear in Members.
const FEEDBACK_OPTIONS = {
  feel:["Smooth","About right","Too much tapping"],
  match:["Yes","Mostly","No"],
  goal:["Clearly","Somewhat","Not yet"],
  length:["Too long","About right","Too short"],
  rest:["Too long","About right","Too short"]
};
const FEEDBACK_TABLE = `CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL, created_at TEXT NOT NULL,
  answers TEXT NOT NULL, opinion TEXT NOT NULL DEFAULT '')`;
const validFeedback = value => {
  if (!object(value)) return false;
  const {answers, opinion} = value;
  if (!object(answers)) return false;
  if (!Object.entries(answers).every(([key, entry]) =>
    Object.hasOwn(FEEDBACK_OPTIONS, key) && FEEDBACK_OPTIONS[key].includes(entry))) return false;
  if (opinion !== undefined && (typeof opinion !== "string" || opinion.length > 500)) return false;
  return Object.keys(answers).length > 0 || (opinion ?? "").trim().length > 0;
};
async function feedback(request, env, userId, url) {
  if (request.method !== "POST") return json({error:"Method not allowed"}, 405);
  if (request.headers.get("Origin") !== url.origin ||
      request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
    return json({error:"Invalid request"}, 403);
  }
  const source = await request.text();
  if (textEncoder.encode(source).length > 8192) return json({error:"Feedback is too large"}, 413);
  let body;
  try {
    body = JSON.parse(source);
  } catch {
    return json({error:"Invalid JSON"}, 400);
  }
  if (!validFeedback(body)) return json({error:"Invalid feedback fields"}, 400);
  await env.DB.prepare(FEEDBACK_TABLE).run();
  // A double tap or a retry after a lost reply is one submission (#295).
  const answers = JSON.stringify(body.answers), opinion = (body.opinion ?? "").trim();
  await env.DB.prepare(`INSERT INTO feedback (user_id, created_at, answers, opinion) SELECT ?, ?, ?, ?
    WHERE NOT EXISTS (SELECT 1 FROM feedback WHERE user_id = ? AND answers = ? AND opinion = ? AND created_at > ?)`)
    .bind(userId, new Date().toISOString(), answers, opinion, userId, answers, opinion, new Date(Date.now() - 600000).toISOString()).run();
  return json({ok:true});
}

// --- Member accounts (the account station) --------------------------------
// Beyond the three fixed accounts, the owner issues member accounts from
// /members: each person gets their own account id, their own PIN, one
// member template to start (their home program), and their own journal
// row per program. Since Dec 3 a member can hold several templates at
// once — the entitlements set below — granted and revoked per program
// from the station, one program per purchase. Member rows live in
// an `accounts` table the worker creates on first use — no console step.
// A member PIN is stored only as an HMAC of the PIN under SESSION_SECRET
// (the "pin:" prefix keeps it domain-separated from the session HMAC),
// and the row also stores the account's session-cookie value, so a
// request resolves to a member in one lookup. Disabled members fail
// both lookups, which signs them out everywhere at once. A member PIN
// can never collide with a fixed account's PIN or another member's:
// uniquePin checks both before a PIN is issued.
let accountsEnsured = false;
let memberIdMigrationTried = false;
async function ensureAccounts(env) {
  if (accountsEnsured) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS accounts (
    user_id TEXT PRIMARY KEY, pin_hash TEXT NOT NULL, session_hash TEXT NOT NULL,
    program TEXT NOT NULL, display_name TEXT NOT NULL,
    created_at TEXT NOT NULL, disabled INTEGER NOT NULL DEFAULT 0)`).run();
  await env.DB.prepare("CREATE UNIQUE INDEX IF NOT EXISTS accounts_pin_hash ON accounts (pin_hash)").run();
  await env.DB.prepare("CREATE UNIQUE INDEX IF NOT EXISTS accounts_session_hash ON accounts (session_hash)").run();
  // Screening (Phase 1, Card 1): birth year, screening status, the
  // attestation time, the coach-clearance flag, and the age-gate hold.
  // Columns are added in place; existing rows default to unscreened,
  // which is the truth for every member issued before the gate existed.
  const accountColumns = await env.DB.prepare("PRAGMA table_info(accounts)").all();
  const haveColumn = name => accountColumns.results.some(row => row.name === name);
  if (!haveColumn("birth_year")) await env.DB.prepare("ALTER TABLE accounts ADD COLUMN birth_year INTEGER").run();
  if (!haveColumn("screen_status")) await env.DB.prepare("ALTER TABLE accounts ADD COLUMN screen_status TEXT NOT NULL DEFAULT 'unscreened'").run();
  if (!haveColumn("screened_at")) await env.DB.prepare("ALTER TABLE accounts ADD COLUMN screened_at TEXT").run();
  if (!haveColumn("coach_cleared")) await env.DB.prepare("ALTER TABLE accounts ADD COLUMN coach_cleared INTEGER NOT NULL DEFAULT 0").run();
  if (!haveColumn("underage")) await env.DB.prepare("ALTER TABLE accounts ADD COLUMN underage INTEGER NOT NULL DEFAULT 0").run();
  // Adult eligibility (Issue #294): set only by an explicit eligibility
  // confirmation at a trusted entry point. Existing rows default to 0 and are
  // never back-filled: no retroactive attestation. Legacy members keep their
  // access, support, cancellation and deletion rights.
  if (!haveColumn("age_eligible")) await env.DB.prepare("ALTER TABLE accounts ADD COLUMN age_eligible INTEGER NOT NULL DEFAULT 0").run();
  if (!haveColumn("adult_attested_at")) await env.DB.prepare("ALTER TABLE accounts ADD COLUMN adult_attested_at TEXT").run();
  // Account deletion resume state (Issue #294): set when a password-confirmed
  // deletion starts; lets a retry after a partial database failure finish
  // with the same session even if the login row is already gone. Both are
  // removed with the account row at the end.
  if (!haveColumn("deletion_started_at")) await env.DB.prepare("ALTER TABLE accounts ADD COLUMN deletion_started_at TEXT").run();
  if (!haveColumn("strava_revoke_id")) await env.DB.prepare("ALTER TABLE accounts ADD COLUMN strava_revoke_id TEXT").run();
  // Entitlements (Dec 3): the set of member templates each member
  // account has been granted — one program per purchase, granted and
  // revoked by Jason from the station. The accounts.program column
  // keeps its original meaning: the member's FIRST program (their
  // "home" program), which is also the key their original journal row
  // lives under. The table is created once; the first time it appears,
  // every existing member's home program is backfilled as their initial
  // entitlement, so nobody loses the program they already have. The
  // backfill runs only at creation — a later revocation is never
  // resurrected by it.
  const entitlementsTable = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'entitlements'").first();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS entitlements (
    user_id TEXT NOT NULL, program TEXT NOT NULL, granted_at TEXT NOT NULL,
    PRIMARY KEY (user_id, program))`).run();
  if (!entitlementsTable) {
    await env.DB.prepare(`INSERT OR IGNORE INTO entitlements (user_id, program, granted_at)
      SELECT user_id, program, created_at FROM accounts`).run();
  }
  // Every-program access (mandate priority 6, 2026-12-19). A member given
  // "every program" used to receive only the templates that existed that
  // day, so a template added later (IGNITION, COBALT) never reached them,
  // and members issued before the library held a single program. The
  // all_access flag means "every current AND future CGA program". The
  // first time the column appears, every active member who holds at least
  // one program is moved onto it (legacy PIN members included). Disabled
  // members and accounts whose last program was revoked are left as they
  // are. Nothing is ever removed, journals are untouched (the home program
  // and its journal row keep their key), and screening, the age gate and
  // App Store membership gating still apply on every request.
  if (!haveColumn("all_access")) {
    await env.DB.prepare("ALTER TABLE accounts ADD COLUMN all_access INTEGER NOT NULL DEFAULT 0").run();
    await env.DB.prepare(`UPDATE accounts SET all_access = 1 WHERE disabled = 0
      AND EXISTS (SELECT 1 FROM entitlements WHERE entitlements.user_id = accounts.user_id)`).run();
  }
  await syncAllAccess(env);
  accountsEnsured = true;
  // Never on the request path's failure path: a failed move is logged
  // and retried on the next isolate start, and the request carries on.
  if (env.MIGRATE_MEMBER_IDS === "1" && !memberIdMigrationTried) {
    memberIdMigrationTried = true;
    try { await migrateNameMemberIds(env); } catch (error) { console.error("member ID migration deferred", String(error?.message ?? error).slice(0, 200)); }
  }
}
// --- Name-based member ID migration (Batch 4, 2026-12-21) ---------------
// Members issued before Batch 3 have a slug of their name as user_id, so
// the name sat in every training record. This moves each such account to
// a random m- ID across every table with a user_id (or owner_id) column,
// journal rows keyed "<id>:<program>" included. The old->new pair is
// kept in member_id_aliases (a restricted table, only read to move the
// member's device cache and never shown) and is written FIRST, so an
// interrupted run resumes with the same new ID; every UPDATE is
// idempotent. Sessions keep working: the session hash is stored on the
// row, not derived from the ID. Turned on in production by
// MIGRATE_MEMBER_IDS = "1" in wrangler.toml [vars]; once nothing is left
// to move it costs one SELECT per isolate start.
const isPrivateMemberId = id => /^m-[0-9a-f]{12}$/.test(id) || id.startsWith("app-");
// One query: every table whose CREATE text (ALTER-added columns
// included) has a user_id or owner_id column. Workers Free allows 50 D1
// queries per invocation, so no per-table PRAGMA calls.
async function memberIdTables(env) {
  const tables = await env.DB.prepare(
    "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL").all();
  const found = [];
  for (const {name, sql} of tables.results) {
    if (name.startsWith("sqlite_") || name.startsWith("_cf_") || name === "member_id_aliases" ||
      name === "signin_attempts" || !/^[a-z_][a-z0-9_]*$/.test(name)) continue;
    for (const column of ["user_id", "owner_id"]) {
      if (new RegExp(`[(,\\s"]${column}["\\s]`).test(sql)) found.push([name, column]);
    }
  }
  return found;
}
const memberIdMatch = column => `(${column} = ?2 OR substr(${column}, 1, length(?2) + 1) = ?2 || ':')`;
async function migrateNameMemberIds(env) {
  const accounts = (await env.DB.prepare("SELECT user_id FROM accounts").all()).results.map(row => row.user_id);
  const legacy = accounts.filter(id => !isPrivateMemberId(id));
  if (!legacy.length) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS member_id_aliases (
    old_id TEXT PRIMARY KEY, new_id TEXT NOT NULL UNIQUE, migrated_at TEXT NOT NULL)`).run();
  const taken = new Set([...ACCOUNTS.map(account => account.id), ...accounts]);
  const tables = await memberIdTables(env);
  for (const oldId of legacy) {
    await env.DB.prepare("INSERT OR IGNORE INTO member_id_aliases (old_id, new_id, migrated_at) VALUES (?, ?, ?)")
      .bind(oldId, newMemberId(taken), new Date().toISOString()).run();
    const {new_id:newId} = await env.DB.prepare("SELECT new_id FROM member_id_aliases WHERE old_id = ?").bind(oldId).first();
    taken.add(newId);
    // One query finds which tables hold the ID; only those are updated,
    // one UPDATE each (the exact ID and "<id>:<program>" rows together).
    // D1 refuses a compound SELECT of more than about five terms, so the
    // count runs five tables at a time.
    const counted = [];
    for (let start = 0; start < tables.length; start += 5) {
      const chunk = await env.DB.prepare(tables.slice(start, start + 5).map(([table, column], offset) =>
        `SELECT ${start + offset} AS i, count(*) AS n FROM ${table} WHERE ${memberIdMatch(column)}`).join(" UNION ALL "))
        .bind(newId, oldId).all();
      counted.push(...chunk.results);
    }
    const statements = counted.filter(row => row.n > 0)
      .map(row => tables[row.i])
      .sort((a, b) => (a[0] === "accounts") - (b[0] === "accounts"))
      .map(([table, column]) => env.DB.prepare(
        `UPDATE ${table} SET ${column} = ?1 || substr(${column}, length(?2) + 1) WHERE ${memberIdMatch(column)}`)
        .bind(newId, oldId));
    if (!statements.length) continue;
    // daily_readiness_results has a composite foreign key into
    // daily_readiness_checkins, so moving one before the other breaks it
    // mid-batch. D1 checks deferred keys at the end of the batch instead.
    statements.unshift(env.DB.prepare("PRAGMA defer_foreign_keys = true"));
    if (typeof env.DB.batch === "function") await env.DB.batch(statements);
    else for (const statement of statements) await statement.run();
  }
}
// Runs before every deferred app script: each localStorage key holding
// the old account ID as a ":"-delimited segment (journal, drafts, workout
// cursor, achievements, readiness, settings; program journals are
// "<id>:<program>") is copied to the same key with the new ID, unless the
// new key already exists, and the old key is removed. Unsynced edits
// therefore follow the member to the new ID instead of being stranded.
const deviceCacheMoveScript = (oldId, newId) => `(function(){try{var o=${JSON.stringify(oldId)},n=${JSON.stringify(newId)},s=localStorage,k=[],i;for(i=0;i<s.length;i++)k.push(s.key(i));k.forEach(function(key){var p=key.split(":"),j=p.indexOf(o);if(j<1)return;p[j]=n;var t=p.join(":");if(s.getItem(t)===null)s.setItem(t,s.getItem(key));s.removeItem(key);});}catch(e){}})();`;
async function movedFromId(env, userId) {
  if (!/^m-[0-9a-f]{12}$/.test(userId)) return null;
  try {
    const row = await env.DB.prepare("SELECT old_id FROM member_id_aliases WHERE new_id = ?").bind(userId).first();
    return row && /^[a-z0-9-]+$/.test(row.old_id) ? row.old_id : null;
  } catch {
    return null;
  }
}
// Materialize every registry program for all-access members. Idempotent
// (INSERT OR IGNORE), so it is safe on every isolate start; a new template
// reaches all-access members with the deploy that adds it.
async function syncAllAccess(env, userId = null) {
  const now = new Date().toISOString();
  for (const program of MEMBER_PROGRAMS) {
    await env.DB.prepare(`INSERT OR IGNORE INTO entitlements (user_id, program, granted_at)
      SELECT user_id, ?, ? FROM accounts WHERE all_access = 1 AND disabled = 0${userId ? " AND user_id = ?" : ""}`)
      .bind(...(userId ? [program.id, now, userId] : [program.id, now])).run();
  }
}
async function setAllAccess(env, userId, on) {
  await env.DB.prepare("UPDATE accounts SET all_access = ? WHERE user_id = ?").bind(on ? 1 : 0, userId).run();
  if (on) await syncAllAccess(env, userId);
}
const pinHash = (secret, pin) => sessionCookieValue(secret, "pin:" + pin);
const memberFromRow = row => row ? {
  id: row.user_id, home: row.program, name: row.display_name, member: true,
  birthYear: row.birth_year ?? null,
  screenStatus: row.screen_status ?? "unscreened",
  screenedAt: row.screened_at ?? null,
  coachCleared: !!row.coach_cleared,
  underage: !!row.underage,
  source: row.source ?? "coach"
} : null;
async function memberForPin(env, pin) {
  await ensureAccounts(env);
  const row = await env.DB.prepare(
    "SELECT * FROM accounts WHERE pin_hash = ? AND disabled = 0")
    .bind(await pinHash(env.SESSION_SECRET, pin)).first();
  const member = memberFromRow(row);
  return member ? {...member, sessionHash: row.session_hash} : null;
}
// End a member's session on every device (Jason, 2026-12-14): a fresh,
// unguessable session value replaces the stored one, so the cookie they
// hold no longer matches and their next visit asks for the PIN once.
// Used when their service is renewed (new PIN) and when they are given a
// new program — the only times a member is asked for the PIN again.
async function resetMemberSession(env, id) {
  await env.DB.prepare("UPDATE accounts SET session_hash = ? WHERE user_id = ?")
    .bind(await sessionCookieValue(env.SESSION_SECRET, `session:${id}:${crypto.randomUUID()}`), id).run();
}
async function memberForSession(env, value) {
  await ensureAccounts(env);
  const row = await env.DB.prepare(
    "SELECT * FROM accounts WHERE session_hash = ? AND disabled = 0")
    .bind(value).first();
  return memberFromRow(row);
}
// The member's granted programs, in registry order (a granted program
// that has left the registry keeps its place at the end, by grant date,
// so its journal stays reachable rather than vanishing).
async function memberEntitlements(env, userId) {
  await ensureAccounts(env);
  const rows = await env.DB.prepare(
    "SELECT program FROM entitlements WHERE user_id = ? ORDER BY granted_at, program")
    .bind(userId).all();
  const granted = rows.results.map(row => row.program);
  return [...MEMBER_PROGRAMS.map(program => program.id).filter(id => granted.includes(id)),
    ...granted.filter(id => !memberProgram(id))];
}
// The training_logs key for one (member, program): the home program
// keeps the bare account id — the row the member has always had, byte
// for byte — and every further program gets its own suffixed row, so
// journals stay isolated per program and a revoked program's row is
// simply left in place, ready to be restored by a re-grant.
const journalIdFor = (account, program) =>
  program === account.home ? account.id : `${account.id}:${program}`;
// The member's current program, resolved per request: the entitlement
// set is read fresh from the database on every call, so a revocation
// lands on the very next request. One entitlement needs no selection;
// with several, the selection rides in its own cookie — the program id
// plus an HMAC of "program:<account>:<program>" under SESSION_SECRET,
// the same derivation family as the session cookie — and is honored
// only while it names a program the member actually holds.
async function resolveMemberProgram(request, env, account) {
  // App Store members (source 'app') train only while their verified
  // Apple membership is entitled; their journals are kept either way.
  if (account.source === "app" && !(await membershipFor(env, account.id)).entitled) {
    return {kind:"inactive", entitlements:[]};
  }
  const entitlements = await memberEntitlements(env, account.id);
  if (!entitlements.length) return {kind:"none", entitlements};
  if (entitlements.length === 1) return {kind:"one", program:entitlements[0], entitlements};
  const raw = cookieValue(request, PROGRAM_COOKIE);
  if (raw) {
    const dot = raw.lastIndexOf(".");
    const program = dot > 0 ? raw.slice(0, dot) : "";
    const proof = dot > 0 ? raw.slice(dot + 1) : "";
    if (program && entitlements.includes(program) &&
        constantTimeEqual(proof, await sessionCookieValue(env.SESSION_SECRET,
          `program:${account.id}:${program}`))) {
      return {kind:"one", program, entitlements};
    }
  }
  // App Store members hold every program (2026-12-18). With no confirmed
  // picker choice yet, open their home program — the one that owns their
  // journal history — never a changed recommendation. "My programs" shows
  // the recommendation and performs a confirmed switch.
  if (account.source === "app") {
    if (account.home && entitlements.includes(account.home)) return {kind:"one", program:account.home, entitlements};
    const recommended = await recommendedProgram(env, account);
    if (recommended && entitlements.includes(recommended)) return {kind:"one", program:recommended, entitlements};
  }
  return {kind:"picker", entitlements};
}
const esc = value => String(value).replace(/[&<>"']/g, ch =>
  ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[ch]));
function newPin() {
  const limit = 4294967296 - (4294967296 % 900000);
  let n;
  do {
    n = crypto.getRandomValues(new Uint32Array(1))[0];
  } while (n >= limit);
  return String(100000 + (n % 900000));
}
async function uniquePin(env) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const pin = newPin();
    if (ACCOUNTS.some(account => env[account.pinEnv] && constantTimeEqual(pin, env[account.pinEnv]))) continue;
    const hash = await pinHash(env.SESSION_SECRET, pin);
    const clash = await env.DB.prepare("SELECT user_id FROM accounts WHERE pin_hash = ?").bind(hash).first();
    if (!clash) return {pin, hash};
  }
  return null;
}
// Internal member IDs (Batch 3, 2026-12-21): random, never derived from
// the member's name. The ID keys the journal rows, entitlements,
// readiness and every other training record, and it is written into the
// app shell, so a name-based slug put the member's full name into all of
// them. "m-" + 12 random hex digits (48 bits); the display name stays
// only in accounts.display_name. Existing IDs are left as they are.
function newMemberId(taken) {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    const id = "m-" + [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
    if (!taken.has(id)) return id;
  }
}
const SURVEY_LABELS = {feel:"Feel", match:"Energy match", goal:"Goal progress", length:"Session length", rest:"Rest times"};
const membersPage = (members, entitlements, survey, notice, numbers) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0C1828">
<title>Members · CGA Athletics</title>
<style>
:root{color-scheme:dark;font:16px/1.48 system-ui,-apple-system,sans-serif}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:#0C1828;color:#f5f7fa;padding:20px}
main{width:min(600px,100%);margin:0 auto;background:#14263B;border:1px solid #45607A;border-radius:10px;padding:24px 22px}
h1{font-size:1.3rem;margin:0 0 6px;letter-spacing:-.02em}
h2{font-size:1.02rem;margin:26px 0 8px}
p{color:#B8CADB;margin:0 0 14px;font-size:.94rem}
a{color:#7CC4FF}
.notice{background:#263E56;border-left:3px solid #7CC4FF;padding:12px 14px;border-radius:3px;color:#f5f7fa;margin:0 0 16px}
.notice strong{font-size:1.2rem;letter-spacing:.06em}
label{display:grid;gap:6px;color:#B8CADB;font-size:.9rem;margin-bottom:12px}
input{color:#f5f7fa;background:#102236;border:1px solid #7993AC;border-radius:5px;padding:10px;min-height:47px;font-size:1.05rem;width:100%}
button{min-height:44px;border-radius:6px;border:1px solid #7CC4FF;background:#7CC4FF;color:#0B1A2B;font:inherit;font-weight:750;cursor:pointer;padding:8px 16px}
button.quiet{background:transparent;color:#7CC4FF}
.programs{display:grid;gap:8px;margin-bottom:14px}
.programs label{display:flex;gap:8px;align-items:flex-start;margin:0}
.programs input{width:auto;min-height:0;margin-top:3px}
label.check{display:flex;gap:8px;align-items:flex-start;color:#f5f7fa}
label.check input{width:auto;min-height:0;margin-top:3px}
.member{border-top:1px solid #45607A;padding:12px 0}
.member-head{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:baseline}
.member-head strong{font-size:1.02rem}
.member-head span{color:#B8CADB;font-size:.86rem}
.member-actions{display:flex;gap:8px;margin-top:8px}
.member-actions form{margin:0}
.survey-row{border-top:1px solid #45607A;padding:10px 0;font-size:.92rem}
.survey-row span{color:#B8CADB}
.survey-row p{margin:4px 0 0;color:#f5f7fa}
.empty{color:#B8CADB;font-size:.94rem}
</style>
</head>
<body>
<main>
<h1>Members</h1>
<p>Issue and manage member accounts. Each member signs in with their own PIN. Programs are granted one at a time, per purchase — grant or revoke them on each member's row — and every program keeps its own journal. <a href="/">Back to the app</a></p>
${notice ? `<p class="notice">${notice}</p>` : ""}
<h2>Add a member</h2>
<form method="post" action="/members">
<input type="hidden" name="action" value="create">
<label>Person's name<input name="name" type="text" maxlength="60" required autocomplete="off"></label>
<p>Starting program (their home program — the one they open first):</p>
<div class="programs" role="radiogroup" aria-label="Training program">
${MEMBER_PROGRAMS.map((program, index) => `<label><input type="radio" name="program" value="${program.id}"${index === 0 ? " checked" : ""}> ${esc(program.station)}</label>`).join("\n")}
</div>
<label class="check"><input type="checkbox" name="all" value="1" checked> Give access to every program (they can switch any time from “My programs”)</label>
<label class="check"><input type="checkbox" name="adult" value="1" required> I confirm this person is 18 or older</label>
<button type="submit">Create account &amp; issue PIN</button>
</form>
<h2>Password reset (email accounts)</h2>
<form method="post" action="/members">
<input type="hidden" name="action" value="passwordreset">
<label>Account email<input name="email" type="email" maxlength="254" required autocomplete="off"></label>
<label>Identity check recorded<input name="identity" type="text" maxlength="300" required minlength="3" placeholder="How you verified the member (for example, photo ID on a video call)"></label>
<button type="submit">Issue single-use reset link</button>
</form>
<p>Send a reset link only after a documented identity check. It expires in 30 minutes and works once. Only its hash and your identity-check note are stored.</p>
<h2>Member accounts</h2>
${members.length ? members.map(member => {
  const held = entitlements.get(member.user_id) ?? [];
  const heldNames = held.map(id => memberProgram(id)?.name ?? id);
  const screenText = member.underage ? "AGE GATE HOLD — under 18"
    : member.screen_status === "cleared" ? (member.coach_cleared ? "screened · coach cleared" : "screened · cleared")
    : member.screen_status === "pending_clearance" ? "screening PENDING clearance — capped"
    : "UNSCREENED — capped";
  const ageText = member.birth_year ? ` · born ${member.birth_year}${(new Date().getFullYear() - member.birth_year) >= 45 ? " · 45+" : ""}` : "";
  return `<div class="member">
<div class="member-head"><strong>${esc(member.display_name)}</strong><span>id ${esc(member.user_id)} · programs: ${member.all_access ? "every program (new programs included) · " : ""}${heldNames.length ? esc(heldNames.join(" · ")) : "none yet"} · since ${esc(String(member.created_at).slice(0, 10))} · ${member.disabled ? "disabled" : "active"} · ${esc(screenText)}${esc(ageText)}</span></div>
<p><a href="/trainer-record?member=${encodeURIComponent(member.user_id)}">View training record</a></p>
<div class="member-actions">
${MEMBER_PROGRAMS.some(program => !held.includes(program.id)) ? `<form method="post" action="/members"><input type="hidden" name="action" value="grantall"><input type="hidden" name="user_id" value="${esc(member.user_id)}"><button type="submit">Grant every program</button></form>` : ""}
${MEMBER_PROGRAMS.map(program => held.includes(program.id)
  ? `<form method="post" action="/members"><input type="hidden" name="action" value="revoke"><input type="hidden" name="user_id" value="${esc(member.user_id)}"><input type="hidden" name="program" value="${program.id}"><button type="submit" class="quiet">Revoke ${esc(program.name)}</button></form>`
  : `<form method="post" action="/members"><input type="hidden" name="action" value="grant"><input type="hidden" name="user_id" value="${esc(member.user_id)}"><input type="hidden" name="program" value="${program.id}"><button type="submit" class="quiet">Grant ${esc(program.name)}</button></form>`).join("")}
</div>
<div class="member-actions">
<form method="post" action="/members"><input type="hidden" name="action" value="newpin"><input type="hidden" name="user_id" value="${esc(member.user_id)}"><button type="submit" class="quiet">New PIN (renewal)</button></form>
<form method="post" action="/members"><input type="hidden" name="action" value="${member.disabled ? "enable" : "disable"}"><input type="hidden" name="user_id" value="${esc(member.user_id)}"><button type="submit" class="quiet">${member.disabled ? "Enable" : "Disable"}</button></form>
</div>
<div class="member-actions">
${member.screen_status !== "cleared" || !member.coach_cleared ? `<form method="post" action="/members"><input type="hidden" name="action" value="screenclear"><input type="hidden" name="user_id" value="${esc(member.user_id)}"><button type="submit" class="quiet">Clear screening</button></form>` : ""}
${member.screen_status !== "unscreened" || member.coach_cleared ? `<form method="post" action="/members"><input type="hidden" name="action" value="screenreset"><input type="hidden" name="user_id" value="${esc(member.user_id)}"><button type="submit" class="quiet">Reset screening</button></form>` : ""}
</div></div>`;
}).join("") : '<p class="empty">No member accounts yet.</p>'}
<h2>Sunday numbers</h2>
${numbers ?? '<p class="empty">No journal data yet.</p>'}
<h2>Previous survey responses</h2>
${survey.length ? survey.map(row => {
  let answers = {};
  try { answers = JSON.parse(row.answers); } catch { answers = {}; }
  const parts = Object.entries(answers).map(([key, value]) => `${SURVEY_LABELS[key] ?? key}: ${value}`).join(" · ");
  return `<div class="survey-row"><span>${esc(String(row.created_at).slice(0, 10))} · ${esc(row.user_id)}</span>${parts ? `<br>${esc(parts)}` : ""}${row.opinion ? `<p>“${esc(row.opinion)}”</p>` : ""}</div>`;
}).join("") : '<p class="empty">No survey answers yet.</p>'}
</main>
</body>
</html>`;
async function membersStation(request, env) {
  await ensureAccounts(env);
  await env.DB.prepare(FEEDBACK_TABLE).run();
  let notice = "";
  if (request.method === "POST") {
    let form = null;
    try {
      form = await request.formData();
    } catch {
      form = null;
    }
    const action = form?.get("action") ?? "";
    if (action === "create") {
      const name = String(form.get("name") ?? "").trim().slice(0, 60);
      const adultConfirmed = form?.get("adult") === "1";
      // The program picker offers the registry's templates; the first
      // is the default (and the fallback for anything unexpected). The
      // chosen program becomes the member's home program and their
      // initial entitlement.
      const program = memberProgram(String(form.get("program") ?? ""))?.id ?? MEMBER_PROGRAMS[0].id;
      if (!adultConfirmed) {
        notice = "Confirm the person is 18 or older before creating an account.";
      } else if (!name) {
        notice = "A name is needed to create an account.";
      } else {
        const existing = await env.DB.prepare("SELECT user_id FROM accounts").all();
        const taken = new Set([...ACCOUNTS.map(account => account.id),
          ...existing.results.map(row => row.user_id)]);
        const id = newMemberId(taken);
        const issued = await uniquePin(env);
        if (!issued) {
          notice = "Could not generate a unique PIN — try again.";
        } else {
          const createdAt = new Date().toISOString();
          await env.DB.prepare(`INSERT INTO accounts
            (user_id, pin_hash, session_hash, program, display_name, created_at, disabled, age_eligible, adult_attested_at)
            VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?)`)
            .bind(id, issued.hash, await sessionCookieValue(env.SESSION_SECRET, id),
              program, name, createdAt, createdAt).run();
          await env.DB.prepare(
            "INSERT INTO entitlements (user_id, program, granted_at) VALUES (?, ?, ?)")
            .bind(id, program, createdAt).run();
          // Every program (Jason, 2026-12-18), unless the box is cleared.
          const everyProgram = form.get("all") === "1";
          if (everyProgram) await setAllAccess(env, id, true);
          notice = `Account created for ${esc(name)} (member ID <code>${id}</code>)${everyProgram ? " with every program" : ""} — their PIN is <strong>${issued.pin}</strong>. Give it to them now; it is not stored and will not be shown again.`;
        }
      }
    } else if (action === "grantall") {
      // Every program in one tap (Jason, 2026-12-18). Like any new
      // program, it asks for the PIN once — only if something was added.
      const id = String(form.get("user_id") ?? "");
      const row = await env.DB.prepare("SELECT user_id, display_name FROM accounts WHERE user_id = ?").bind(id).first();
      if (!row) {
        notice = "That account no longer exists.";
      } else {
        const before = (await env.DB.prepare("SELECT program FROM entitlements WHERE user_id = ?").bind(id).all()).results.map(r => r.program);
        const now = new Date().toISOString();
        await setAllAccess(env, id, true);
        const added = MEMBER_PROGRAMS.filter(program => !before.includes(program.id));
        if (added.length) await resetMemberSession(env, id);
        notice = added.length ? `${esc(row.display_name)} now has every program. On their next visit they enter their PIN once, then pick from “My programs.”`
          : `${esc(row.display_name)} already has every program.`;
      }
    } else if (action === "grant" || action === "revoke") {
      const id = String(form.get("user_id") ?? "");
      const program = String(form.get("program") ?? "");
      const row = await env.DB.prepare("SELECT user_id, display_name FROM accounts WHERE user_id = ?").bind(id).first();
      const entry = memberProgram(program);
      if (!row) {
        notice = "That account no longer exists.";
      } else if (!entry) {
        notice = "That program isn't on the list.";
      } else if (action === "grant") {
        const held = await env.DB.prepare("SELECT 1 AS held FROM entitlements WHERE user_id = ? AND program = ?")
          .bind(id, program).first();
        await env.DB.prepare(
          "INSERT OR IGNORE INTO entitlements (user_id, program, granted_at) VALUES (?, ?, ?)")
          .bind(id, program, new Date().toISOString()).run();
        // A new program asks for the PIN once (Jason, 2026-12-14).
        if (!held) await resetMemberSession(env, id);
        notice = held ? `${esc(row.display_name)} already has ${esc(entry.name)}.` :
          `${esc(row.display_name)} now has ${esc(entry.name)}. On their next visit they enter their PIN once, then it opens.`;
      } else {
        // Revoking ends access on the member's next request (the
        // entitlement set is read fresh every time). The program's
        // journal row is left untouched: grant it again and their
        // history is right where they left it. Revoking the LAST
        // program is allowed — the account then signs in to a plain
        // "no programs yet" page until a program is granted again.
        // A revoked program ends every-program access for this member (the
        // rest stay granted as rows), so the revocation is never undone by
        // the all-access sync and future programs are granted by hand.
        await env.DB.prepare("UPDATE accounts SET all_access = 0 WHERE user_id = ?").bind(id).run();
        await env.DB.prepare("DELETE FROM entitlements WHERE user_id = ? AND program = ?")
          .bind(id, program).run();
        notice = `${esc(row.display_name)} no longer has ${esc(entry.name)}. Their journal in it is kept, and comes back if you grant it again.`;
      }
    } else if (action === "screenclear" || action === "screenreset") {
      if(request.headers.get("Origin")!==new URL(request.url).origin)return json({error:"Invalid request"},403);
      const id = String(form.get("user_id") ?? "");
      const row = await env.DB.prepare("SELECT user_id, display_name FROM accounts WHERE user_id = ?").bind(id).first();
      if (!row) {
        notice = "That account no longer exists.";
      } else if (action === "screenclear") {
        // Coach clearance: the status becomes cleared and the flag
        // lifts every cap, including the 45+ ceiling. It also releases
        // an age-gate hold when the hold was a data-entry mistake —
        // the birth year on file stays visible above for the check.
        await env.DB.prepare(
          "UPDATE accounts SET screen_status = 'cleared', coach_cleared = 1, underage = 0 WHERE user_id = ?")
          .bind(id).run();
        notice = `${esc(row.display_name)} is cleared — their training caps are lifted.`;
      } else {
        await env.DB.prepare(
          "UPDATE accounts SET screen_status = 'unscreened', screened_at = NULL, coach_cleared = 0 WHERE user_id = ?")
          .bind(id).run();
        notice = `${esc(row.display_name)}'s screening is reset — they attest again in the app, capped until then.`;
      }
    } else if (action === "passwordreset") {
      try { notice = await ownerIssuePasswordReset(env, form); }
      catch { notice = "Could not issue a reset link right now."; }
    } else if (action === "newpin" || action === "disable" || action === "enable") {
      const id = String(form.get("user_id") ?? "");
      const row = await env.DB.prepare("SELECT user_id, display_name FROM accounts WHERE user_id = ?").bind(id).first();
      if (!row) {
        notice = "That account no longer exists.";
      } else if (action === "newpin") {
        const issued = await uniquePin(env);
        if (!issued) {
          notice = "Could not generate a unique PIN — try again.";
        } else {
          await env.DB.prepare("UPDATE accounts SET pin_hash = ? WHERE user_id = ?").bind(issued.hash, id).run();
          // Renewal (Jason, 2026-12-14): the new PIN signs them out
          // everywhere; they enter it once and stay signed in again.
          await resetMemberSession(env, id);
          notice = `New PIN for ${esc(row.display_name)} — <strong>${issued.pin}</strong>. Give it to them now; it will not be shown again. Their old PIN no longer works, and they enter this one once on their next visit.`;
        }
      } else {
        await env.DB.prepare("UPDATE accounts SET disabled = ? WHERE user_id = ?")
          .bind(action === "disable" ? 1 : 0, id).run();
        if (action === "enable") await syncAllAccess(env, id);
        notice = action === "disable" ?
          `${esc(row.display_name)}'s account is disabled — they are signed out everywhere.` :
          `${esc(row.display_name)}'s account is enabled again.`;
      }
    }
  } else if (request.method !== "GET") {
    return json({error:"Method not allowed"}, 405);
  }
  const list = await env.DB.prepare(
    "SELECT user_id, display_name, program, created_at, disabled, birth_year, screen_status, screened_at, coach_cleared, underage, all_access FROM accounts ORDER BY created_at").all();
  const grants = await env.DB.prepare(
    "SELECT user_id, program FROM entitlements ORDER BY granted_at, program").all();
  const entitlements = new Map();
  for (const row of grants.results) {
    const held = entitlements.get(row.user_id) ?? [];
    held.push(row.program);
    entitlements.set(row.user_id, held);
  }
  for (const [userId, held] of entitlements) {
    entitlements.set(userId, [...MEMBER_PROGRAMS.map(program => program.id).filter(id => held.includes(id)),
      ...held.filter(id => !memberProgram(id))]);
  }
  const survey = await env.DB.prepare(
    "SELECT user_id, created_at, answers, opinion FROM feedback ORDER BY id DESC LIMIT 20").all();
  // Sunday numbers (Phase 1, Card 2): three of the four baselines are
  // computable from the journal documents alone and are rendered live
  // here by the shared baselines module (web/baselines.js, inlined by
  // the build). Rep prediction needs the program tables, so it is
  // computed by scripts/sunday-baselines.mjs over journal exports and
  // reported in the master record instead.
  const journalRows = await env.DB.prepare("SELECT user_id, data FROM training_logs").all();
  const homeOf = new Map(list.results.map(member => [member.user_id, member.program]));
  const journals = [];
  for (const row of journalRows.results) {
    let doc = null;
    try { doc = JSON.parse(row.data); } catch { doc = null; }
    if (!doc) continue;
    let program = {jason:"triphasic", megan:"megan", rpe:"rpe"}[row.user_id];
    let userId = row.user_id;
    if (!program) {
      const colon = row.user_id.indexOf(":");
      userId = colon > 0 ? row.user_id.slice(0, colon) : row.user_id;
      program = colon > 0 ? row.user_id.slice(colon + 1) : (homeOf.get(userId) ?? "");
    }
    journals.push({userId, program, doc});
  }
  const baselines = cgaBaselines(journals, {
    accounts: list.results.map(member => ({userId: member.user_id, createdAt: member.created_at})),
    now: new Date().toISOString()
  });
  const pct = value => value === null ? "—" : `${Math.round(value)}%`;
  const numbers = `<div class="survey-row"><span>RPE gap (RPE journals)</span><br>${
    baselines.rpeGap.value === null ? "No RPE sets logged yet."
      : `Average ${baselines.rpeGap.value.toFixed(2)} under the cap across ${baselines.rpeGap.sets} sets (bar: ≤ 1.0)`}</div>
<div class="survey-row"><span>Session completion</span><br>${baselines.sessionCompletion.finished} of ${baselines.sessionCompletion.started} started sessions finished (${pct(baselines.sessionCompletion.pct)})</div>
<div class="survey-row"><span>Retention to date</span><br>${
    baselines.retention.eligible
      ? `${baselines.retention.retained} of ${baselines.retention.eligible} members 7+ days old trained in the last 7 days (${pct(baselines.retention.pct)})`
      : `No member account is 7 days old yet (${baselines.retention.accounts} accounts, ${baselines.retention.activeAccounts} with a finished session)`}</div>
<div class="survey-row"><span>Rep prediction</span><br>Computed from journal exports by the Sunday baselines script — see the master record.</div>`;
  return new Response(membersPage(list.results, entitlements, survey.results, notice, numbers),
    {headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
}

// --- Control room (owner-only template browser + notes) -------------------
// Jason asked for a room where he can graze every program's template and
// jot the changes he wants. /control is gated exactly like /members:
// only Jason's session opens it (everyone else 404s, signed-out visitors
// go to /signin). The page is chrome — a program switcher, a band picker
// for the readiness templates, and a notes pad — around a live preview:
// an iframe whose document is the app's own shell for a throwaway
// "preview-<program>" account, rendered by the real program module. The
// preview shell carries a preview-mode meta and a boot script (below);
// journal.js sees the meta and keeps the preview's journal entirely in
// memory, so nothing in the preview can read or write any account's log.
// The templates themselves stay read-only here — there is no edit
// affordance; program changes keep shipping through code. The one thing
// the room writes is Jason's own notes, in their own table.
const NOTES_TABLE = `CREATE TABLE IF NOT EXISTS control_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  program TEXT NOT NULL, context TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL, created_at TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0)`;
// The switcher list: Jason's own program, every member template from
// the entitlements registry (MEMBER_PROGRAMS above — a new template
// joins the room by joining the registry and the week table below), and
// Megan's program. "template" marks the readiness-check-in programs,
// whose previews deploy at a chosen band; the week counts are the
// program modules' own shapes, stated once here for the seed builder.
const CONTROL_WEEKS = {triphasic:17, rpe:16, athlete:8, furnace:17, megan:8, conjugate:8, functional:8, essentials:8, alloy:8, ignition:8, cobalt:8, tut:8};
const CONTROL_PROGRAMS = [
  {id:"triphasic", name:"Forged", template:false},
  ...MEMBER_PROGRAMS.map(program => ({id:program.id, name:program.name, template:true})),
  {id:"megan", name:"Megan's program", template:false}
].map(entry => ({...entry, weeks:CONTROL_WEEKS[entry.id]}));
const controlProgram = id => CONTROL_PROGRAMS.find(program => program.id === id) ?? null;
// Requests the app makes from inside a preview iframe carry the preview
// URL as their Referer. The journal layer already refuses to sync from a
// preview; this is the server-side backstop, so even a regressed client
// cannot write a real journal or a survey row out of the control room.
const previewReferer = request => {
  try {
    return new URL(request.headers.get("Referer") ?? "").pathname.startsWith("/control/");
  } catch {
    return false;
  }
};
// The preview's boot script, inlined by the worker into preview shells
// only (it runs before the app's deferred scripts). It seeds two things:
// the template's device settings under the preview account — a neutral
// demo profile, Intermediate with the full equipment list, seeded once
// so the setup panel's own controls can graze other profiles after —
// and, for the readiness templates, a journal seed in which every slot
// already carries a deployed check-in at the chosen band, with the
// rotation position the template would have reached by then stamped the
// way the real Deploy tap stamps it (the anchor for RPE/Athlete, the
// circuit for Furnace — the id lists mirror the modules' rotation
// orders; the content itself renders from the real modules). The
// check-in recipes score 26 / 18 / 9 — squarely inside HIGH / MID / LOW,
// clear of the caps and the Novice boundary nudge at any experience.
function previewBootScript(entry, band) {
  const checkins = {
    high:{workdayRpe:3, energy:9, soreness:2},
    mid:{workdayRpe:5, energy:6, soreness:5},
    low:{workdayRpe:8, energy:3, soreness:8}
  };
  const scores = {high:26, mid:18, low:9};
  const anchorOrders = {rpe:["squat", "press", "hinge"], athlete:["squat", "hinge", "press"], functional:["squat", "hinge", "press"], essentials:["squat", "hinge", "press"], alloy:["squat", "hinge", "press"], ignition:["squat", "hinge", "press"], cobalt:["squat", "hinge", "press"], tut:["squat", "hinge", "press"]};
  const circuits = ["ember", "anvil", "kindling", "bellows", "slag",
    "coal-bed", "draft", "scorch", "hearth", "wildfire"];
  const gear = {
    rpe:{cables:true, dipBars:true, stabilityBall:true, medicineBall:true, kettlebells:true,
      treadmill:true, bands:true, pullUp:true},
    athlete:{cables:true, dipBars:true, stabilityBall:true, kettlebells:true, treadmill:true,
      bands:true, pullUp:true, plyoBox:true, medBalls:true},
    furnace:{plyoBox:true, medBalls:true},
    essentials:{cables:false, dipBars:false, stabilityBall:false, kettlebells:false, treadmill:true,bands:false,pullUp:false,plyoBox:false,medBalls:false},
    functional:{cables:true, dipBars:true, stabilityBall:true, kettlebells:true, treadmill:true,bands:true,pullUp:true,plyoBox:true,medBalls:true},
    ignition:{cables:true, dipBars:true, stabilityBall:true, kettlebells:true, treadmill:true,bands:true,pullUp:true,plyoBox:true,medBalls:true},
    alloy:{cables:true, dipBars:true, stabilityBall:true, kettlebells:true, treadmill:true,bands:true,pullUp:true,plyoBox:true,medBalls:true},
    cobalt:{cables:true, dipBars:true, stabilityBall:true, kettlebells:true, treadmill:true, bands:true, pullUp:true},
    conjugate:{cables:true, dipBars:true, stabilityBall:true, kettlebells:true, treadmill:true,
      bands:true, pullUp:true, plyoBox:true, medBalls:true},
    tut:{cables:true, dipBars:true, stabilityBall:true, kettlebells:true, treadmill:true,
      bands:true, pullUp:true, plyoBox:true, medBalls:true}
  };
  const settingsKeys = {rpe:"triphasic-rpe-settings:", athlete:"triphasic-athlete-settings:",
    furnace:"triphasic-furnace-settings:", conjugate:"triphasic-conjugate-settings:", functional:"triphasic-functional-settings:", essentials:"triphasic-essentials-settings:", alloy:"triphasic-alloy-settings:", ignition:"triphasic-ignition-settings:", cobalt:"triphasic-cobalt-settings:", tut:"triphasic-tut-settings:"};
  const settings = entry.template
    ? {key:settingsKeys[entry.id], value:{experience:"intermediate",
        gear:gear[entry.id], conditioningModality:"treadmill",
        ...(entry.id === "rpe" ? {appleHealth:false} : {}),
        // Conjugate previews carry demo bests and one weak-point pick
        // per lift, so the speed waves show real loads and the
        // accessory emphasis is visible in the room.
        ...(entry.id === "conjugate" ? {maxes:{squat:315, bench:225, deadlift:405},
          maxKinds:{squat:"single", bench:"single", deadlift:"single"},
          weakPoints:{squat:"halfway", bench:"lockout", deadlift:"floor"}} : {})}}
    : null;
  const config = {
    template:entry.template, weeks:entry.weeks, band:band ?? null,
    anchorOrder:anchorOrders[entry.id] ?? null,
    circuits:entry.id === "furnace" ? circuits : null,
    checkin:band ? checkins[band] : null,
    score:band ? scores[band] : null,
    settings
  };
  return `window.__PREVIEW__ = ${JSON.stringify(config)};
(function () {
  var P = window.__PREVIEW__;
  var account = document.querySelector('meta[name="journal-account"]').content;
  try {
    // Control Room activity is temporary: every load clears preview-scoped
    // device state (settings, achievements, density) before reseeding the
    // demo profile, so refresh/exit never carries testing activity over.
    for (var i = localStorage.length - 1; i >= 0; i--) {
      var stored = localStorage.key(i);
      if (stored && (stored.includes(account) || stored === "cga-workout-density-v1")) localStorage.removeItem(stored);
    }
  } catch (e) { /* storage unavailable */ }
  if (P.settings) {
    try {
      var key = P.settings.key + account;
      localStorage.setItem(key, JSON.stringify(P.settings.value));
    } catch (e) { /* storage unavailable — the module's defaults apply */ }
  }
  var sessions = {};
  if (P.template) {
    var k = 0;
    for (var w = 0; w < P.weeks; w++) {
      for (var d = 0; d < 4; d++) {
        var record = {sets:{}, note:"", band:P.band, computedBand:P.band,
          computedScore:P.score, checkin:P.checkin};
        if (P.anchorOrder && d < 3) { record.anchor = P.anchorOrder[k % 3]; k++; }
        if (P.circuits) { record.circuit = P.circuits[k % P.circuits.length]; k++; }
        sessions[w + "-" + d] = record;
      }
    }
  }
  window.__PREVIEW_SEED__ = {
    state:{sessions:sessions, conditioning:{}, week:0, day:0},
    base:{sessions:JSON.parse(JSON.stringify(sessions)), conditioning:{}},
    legacyImported:true
  };
})();`;
}
function previewShell(entry, band) {
  // The base element matters: the shell's script and stylesheet tags are
  // relative, and at the preview's own URL they would resolve under
  // /control/preview/ — the base points them back at the app root, where
  // the worker serves the real files.
  return shellFor({id:"preview-" + entry.id, program:entry.id})
    .replace("</head>", '<base href="/">\n<meta name="preview-mode" content="control-room">\n</head>')
    .replace("</body>", `<script>\n${previewBootScript(entry, band)}\n</script>\n</body>`);
}
const controlPage = (entry, band, notes, notice) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0C1828">
<title>Control Room · CGA Athletics</title>
<style>
:root{color-scheme:dark;font:16px/1.48 system-ui,-apple-system,sans-serif}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:#0C1828;color:#f5f7fa;padding:20px}
main{width:min(760px,100%);margin:0 auto}
h1{font-size:1.3rem;margin:0 0 6px;letter-spacing:-.02em}
h2{font-size:1.02rem;margin:26px 0 8px}
p{color:#B8CADB;margin:0 0 14px;font-size:.94rem}
a{color:#7CC4FF}
.notice{background:#263E56;border-left:3px solid #7CC4FF;padding:12px 14px;border-radius:3px;color:#f5f7fa;margin:0 0 16px}
.tabs{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}
.tabs a{display:inline-block;padding:9px 14px;border:1px solid #45607A;border-radius:999px;color:#f5f7fa;text-decoration:none;font-weight:650}
.tabs a[aria-current="page"]{background:#7CC4FF;border-color:#7CC4FF;color:#0B1A2B}
.bands{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 14px}
.bands span{color:#B8CADB;font-size:.9rem}
.bands a{display:inline-block;padding:7px 12px;border:1px solid #45607A;border-radius:999px;color:#f5f7fa;text-decoration:none;font-weight:650;font-size:.9rem}
.bands a[aria-current="true"]{background:#7CC4FF;border-color:#7CC4FF;color:#0B1A2B}
iframe.preview{width:100%;height:min(820px,82vh);border:1px solid #45607A;border-radius:10px;background:#0C1828}
label{display:grid;gap:6px;color:#B8CADB;font-size:.9rem;margin-bottom:12px}
input,textarea{color:#f5f7fa;background:#102236;border:1px solid #7993AC;border-radius:5px;padding:10px;font:inherit;width:100%}
textarea{min-height:76px;resize:vertical}
button{min-height:44px;border-radius:6px;border:1px solid #7CC4FF;background:#7CC4FF;color:#0B1A2B;font:inherit;font-weight:750;cursor:pointer;padding:8px 16px}
button.quiet{background:transparent;color:#7CC4FF}
.note{border-top:1px solid #45607A;padding:12px 0}
.note-head{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:baseline}
.note-head strong{font-size:.98rem}
.note-head span{color:#B8CADB;font-size:.86rem}
.note p{margin:6px 0 0;color:#f5f7fa;white-space:pre-wrap}
.note.done p,.note.done .note-head strong{text-decoration:line-through;color:#B8CADB}
.note-actions{display:flex;gap:8px;margin-top:8px}
.note-actions form{margin:0}
.empty{color:#B8CADB;font-size:.94rem}
</style>
</head>
<body>
<main>
<h1>Control Room</h1>
<p>Graze every program's template — the real workouts, rendered live by the app itself — and jot the changes you want. The preview is read-only: nothing tapped in it is saved or logged. <a href="/">Back to the app</a> · <a href="/members">Members</a> · <a href="/control/business">Business</a></p>
${notice ? `<p class="notice">${notice}</p>` : ""}
<nav class="tabs" aria-label="Programs">${CONTROL_PROGRAMS.map(program => `
<a href="/control?program=${program.id}${program.template && band ? `&amp;band=${band}` : ""}"${program.id === entry.id ? ' aria-current="page"' : ""}>${esc(program.name)}</a>`).join("")}
</nav>
${entry.template ? `<div class="bands"><span>Readiness band</span>${["high", "mid", "low"].map(option => `
<a href="/control?program=${entry.id}&amp;band=${option}"${option === band ? ' aria-current="true"' : ""}>${option.toUpperCase()}</a>`).join("")}
</div>` : ""}
<iframe class="preview" title="${esc(entry.name)} template preview" src="/control/preview/${entry.id}${entry.template ? `?band=${band}` : ""}"></iframe>
<p>The ${esc(entry.name)} template${entry.template ? `, deployed at the ${band.toUpperCase()} band on the demo profile (Intermediate, full equipment)` : ""}. Week, day, experience and equipment controls inside the preview all work — they change only the preview. Template changes themselves still ship through code; note what you want below.</p>
<h2>Modification notes — ${esc(entry.name)}</h2>
<form method="post" action="/control">
<input type="hidden" name="action" value="add">
<input type="hidden" name="program" value="${entry.id}">
<input type="hidden" name="band" value="${entry.template ? band : ""}">
<label>Where (week / day / tier)<input name="context" type="text" maxlength="120" value="${esc(entry.name)}${entry.template ? ` · ${band.toUpperCase()} band` : ""}"></label>
<label>Note<textarea name="text" maxlength="2000" required placeholder="What should change, and why"></textarea></label>
<button type="submit">Save note</button>
</form>
${notes.length ? notes.map(note => `<div class="note${note.done ? " done" : ""}">
<div class="note-head"><strong>${esc(note.context || entry.name)}</strong><span>${esc(String(note.created_at).slice(0, 10))}${note.done ? " · done" : ""}</span></div>
<p>${esc(note.text)}</p>
<div class="note-actions">
<form method="post" action="/control"><input type="hidden" name="action" value="done"><input type="hidden" name="id" value="${note.id}"><input type="hidden" name="program" value="${entry.id}"><input type="hidden" name="band" value="${entry.template ? band : ""}"><button type="submit" class="quiet">${note.done ? "Reopen" : "Mark done"}</button></form>
<form method="post" action="/control"><input type="hidden" name="action" value="delete"><input type="hidden" name="id" value="${note.id}"><input type="hidden" name="program" value="${entry.id}"><input type="hidden" name="band" value="${entry.template ? band : ""}"><button type="submit" class="quiet">Delete</button></form>
</div></div>`).join("") : '<p class="empty">No notes on this program yet.</p>'}
</main>
</body>
</html>`;
async function controlRoom(request, env, url) {
  if (url.pathname.startsWith("/control/preview/")) {
    if (request.method !== "GET") return json({error:"Method not allowed"}, 405);
    const entry = controlProgram(url.pathname.slice("/control/preview/".length));
    if (!entry) return new Response("Not found", {status:404, headers:responseHeaders});
    const band = entry.template &&
      ["high", "mid", "low"].includes(url.searchParams.get("band") ?? "")
      ? url.searchParams.get("band") : "high";
    return new Response(previewShell(entry, entry.template ? band : null),
      {headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
  }
  await env.DB.prepare(NOTES_TABLE).run();
  let notice = "";
  let selected = controlProgram(url.searchParams.get("program") ?? "") ?? CONTROL_PROGRAMS[0];
  let band = ["high", "mid", "low"].includes(url.searchParams.get("band") ?? "")
    ? url.searchParams.get("band") : "high";
  if (request.method === "POST") {
    let form = null;
    try {
      form = await request.formData();
    } catch {
      form = null;
    }
    const action = form?.get("action") ?? "";
    selected = controlProgram(String(form?.get("program") ?? "")) ?? selected;
    band = ["high", "mid", "low"].includes(String(form?.get("band") ?? ""))
      ? String(form.get("band")) : band;
    if (action === "add") {
      const noteText = String(form.get("text") ?? "").trim().slice(0, 2000);
      const context = String(form.get("context") ?? "").trim().slice(0, 120);
      if (!noteText) {
        notice = "Write the note first — an empty note doesn't say what to change.";
      } else {
        await env.DB.prepare(
          "INSERT INTO control_notes (program, context, text, created_at, done) VALUES (?, ?, ?, ?, 0)")
          .bind(selected.id, context, noteText, new Date().toISOString()).run();
        notice = "Note saved.";
      }
    } else if (action === "done" || action === "delete") {
      const id = Number(form.get("id"));
      if (Number.isInteger(id) && id > 0) {
        if (action === "done") {
          await env.DB.prepare("UPDATE control_notes SET done = 1 - done WHERE id = ?").bind(id).run();
        } else {
          await env.DB.prepare("DELETE FROM control_notes WHERE id = ?").bind(id).run();
        }
      }
    }
  } else if (request.method !== "GET") {
    return json({error:"Method not allowed"}, 405);
  }
  const list = await env.DB.prepare(
    "SELECT id, context, text, created_at, done FROM control_notes WHERE program = ? ORDER BY id DESC LIMIT 100")
    .bind(selected.id).all();
  return new Response(controlPage(selected, band, list.results, notice),
    {headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
}

// --- CGA Athletics gateway (cgaathletics.fit) ------------------------------
// Everything sits under Jason's domain. The apex serves the public
// gateway page and nothing else — a one-way street on the domain itself:
// no sign-in, no API, no data behind the page. The app lives on
// app.cgaathletics.fit, which is this same worker under a custom domain,
// so the workers.dev address never appears anywhere a member would look.
// The page links to member sign-in and public guides and
// makes no external requests: the CGA badge rides inside it as a data
// URI (the v2 logo resized to 512 px), and the type is the system stack.
const gatewayPage = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0C1828">
<meta name="description" content="CGA Athletics — structured strength training for real life, busy adults, athletes and beginners. Explore free training guides."><link rel="canonical" href="https://cgaathletics.fit/">
<title>CGA Athletics</title>
<style>
:root{color-scheme:dark;--cga-paper:#0C1828;--cga-surface:#14263B;--cga-raised:#1E344B;--cga-line:#45607A;--cga-ink:#f5f7fa;--cga-muted:#B8CADB;--cga-brand:#65B8F4;--cga-accent:#7CC4FF;--cga-onAccent:#0B1A2B;--cga-space-8:8px;--cga-space-16:16px;--cga-space-24:24px;--cga-space-32:32px;--cga-radius-12:12px;font:16px/1.55 system-ui,-apple-system,sans-serif}
*{box-sizing:border-box}body{margin:0;background:var(--cga-paper);color:var(--cga-ink);padding:24px 20px 44px}
main{width:min(960px,100%);margin:0 auto}
.hero{text-align:left;padding:24px 0 8px;border-top:2px solid var(--cga-brand)}
.hero img{width:88px;height:auto;border-radius:50%;display:block;margin-bottom:24px}
h1{font-size:clamp(2.4rem,7vw,4.2rem);line-height:1.04;letter-spacing:-.055em;margin:0 0 12px}
.tagline{color:var(--cga-accent);font-weight:750;letter-spacing:.1em;font-size:.8rem;margin:0 0 12px}
.lede{color:var(--cga-muted);max-width:54ch;margin:0;font-size:1.06rem}
h2{font-size:1.4rem;letter-spacing:-.025em;margin:32px 0 8px}
.intro{color:var(--cga-muted);margin:0 0 20px;max-width:68ch}
.card{background:var(--cga-surface);border:1px solid var(--cga-line);border-radius:var(--cga-radius-12);padding:20px;margin:0 0 12px}
.card h3{margin:0 0 8px;font-size:1.12rem;line-height:1.3}
.card h3 span{color:var(--cga-accent);margin-right:10px;font-variant-numeric:tabular-nums}
.card p{color:var(--cga-muted);margin:0 0 16px;max-width:76ch}
.facts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:0;padding-top:12px;border-top:1px solid var(--cga-line)}
.facts div{min-width:0;overflow-wrap:anywhere}
.facts dt{color:var(--cga-muted);font-size:.72rem;text-transform:uppercase;letter-spacing:.07em}
.facts dd{margin:3px 0 0;font-size:.9rem;color:var(--cga-ink)}
.member-entry{background:var(--cga-surface);border:1px solid var(--cga-line);border-radius:12px;padding:20px;margin:24px 0 32px}
.member-entry h2{margin:0 0 8px;font-size:1.15rem}
.door{display:flex;align-items:center;justify-content:center;min-height:50px;text-align:center;background:var(--cga-accent);color:var(--cga-onAccent);font-weight:750;text-decoration:none;border-radius:10px;padding:14px 20px;margin:16px 0 12px}
.door:focus-visible{outline:3px solid var(--cga-ink);outline-offset:4px}
.member-note{color:var(--cga-muted);margin:0 0 6px;font-size:.92rem}
footer{color:var(--cga-muted);margin-top:40px;padding-top:20px;border-top:1px solid var(--cga-line);font-size:.85rem}
footer .brandline{color:var(--cga-ink);font-weight:700;letter-spacing:.08em;margin:0 0 4px}
footer p{margin:0}
footer nav{display:flex;flex-wrap:wrap;gap:12px;margin-top:8px}
footer a{color:var(--cga-accent)}
@media(max-width:520px){.facts{grid-template-columns:1fr;gap:10px}.card{padding:16px}.member-entry{padding:16px}}
@media(min-width:760px){body{padding:40px 32px 56px}.hero{padding-top:36px}.member-entry{max-width:620px}.door{max-width:390px}}
</style>
</head>
<body>
<main>
<section class="hero">
<img src="data:image/jpeg;base64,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" alt="CGA Athletics logo">
<h1>CGA ATHLETICS</h1>
<p class="tagline">WHERE STRENGTH FINDS PURPOSE</p>
<p class="lede">Strength for real life. Follow a structured plan, adjust it to the day you’re having, and see your progress — one workout at a time.</p>
</section>
<section class="member-entry">
<h2>Already a member?</h2>
<p class="member-note">Sign in at the CGA Athletics app with your PIN, or with the email and password you created in the app. Your sign-in opens your own program and training journal.</p>
<a class="door" href="https://app.cgaathletics.fit/signin">Members — sign in</a>
<p class="member-note">New to CGA? Membership is purchased in the CGA Athletics iPhone app after the adult age check and short assessment. This page does not take sign-ups or payment.</p>
</section>
<section class="member-entry"><h2>Find strength that fits your life</h2><p class="member-note">New to CGA? Explore free training guides for your goals, schedule and experience.</p><a class="door" href="/learn">Explore training guides</a><p><a style="color:var(--cga-accent)" href="/refer">Share CGA with a friend</a></p></section>
<h2>The training on offer</h2>
<p class="intro">Ten structured plans available to CGA Athletics members, from your first strength workout to athletic performance. Your next session is ready when you are. CGA Coach helps you review adjustments when time, equipment or recovery get in the way.</p>
<div class="card">
<h3><span>01</span>Readiness Training</h3>
<p>Training that adjusts to the day you’re having. Before each session you rate how ready you feel — high, mid, or low — and the workout scales to match: heavier lifts swap for lighter ones, loads and rest times shift, and the effort cap keeps you honest. Same plan, three gears.</p>
<dl class="facts">
<div><dt>Built around</dt><dd>How you feel that day</dd></div>
<div><dt>Sessions</dt><dd>3–4 a week · 45–60 min, scaled</dd></div>
<div><dt>Extras</dt><dd>Loads adjust set by set</dd></div>
</dl>
</div>
<div class="card">
<h3><span>02</span>Athlete</h3>
<p>Readiness-based power &amp; strength for adult athletes in sport — college competitors and experienced adults. Olympic lifts and jumps are sprinkled through total-body sessions, the same readiness check-in scales each day, and the power work stays capped so speed and positions never turn into grinding.</p>
<dl class="facts">
<div><dt>Built around</dt><dd>Power &amp; athleticism</dd></div>
<div><dt>Sessions</dt><dd>3–4 a week · 60 min</dd></div>
<div><dt>Extras</dt><dd>Optional conditioning day</dd></div>
</dl>
</div>
<div class="card">
<h3><span>03</span>ALLOY</h3>
<p>Strength and fitness together over eight weeks. Each session pairs a heavy lift and power work with a short cardio finisher, plus a readiness-scaled engine day — the Norwegian 4×4 when fresh, Zone 2 when middling, an easy session when running low. Weeks 4 and 8 unload.</p>
<dl class="facts"><div><dt>Built around</dt><dd>Hybrid strength + engine</dd></div><div><dt>Sessions</dt><dd>3–4 a week · 45–60 min</dd></div><div><dt>Extras</dt><dd>Readiness-scaled engine day</dd></div></dl>
</div>
<div class="card">
<h3><span>04</span>Tempered</h3>
<p>Heavy days and speed days in the same week, for experienced lifters. The heavy lift changes every week — a box squat, a floor press, a deadlift variation — so it never goes stale, and the speed work is waved off your tested bests. The accessories are programmed like they matter, because here they do most of the work.</p>
<dl class="facts">
<div><dt>Built around</dt><dd>Heavy + speed barbell work</dd></div>
<div><dt>Sessions</dt><dd>4–5 a week · 60+ min</dd></div>
<div><dt>Extras</dt><dd>Optional extra work day</dd></div>
</dl>
</div>
<div class="card">
<h3><span>05</span>FURNACE</h3>
<p>Total-body circuits against the clock — AMRAP, EMOM, for-time and interval formats built from light dumbbells, kettlebells, bodyweight work and jumps. The readiness check-in sets the tier, and the tier sets the clock: 20, 15 or 10 minutes. Every circuit keeps score, so when it comes around again, the mark to beat is your own.</p>
<dl class="facts">
<div><dt>Built around</dt><dd>The clock &amp; the score</dd></div>
<div><dt>Sessions</dt><dd>10–20 min, 3–5 a week</dd></div>
<div><dt>Extras</dt><dd>A different circuit every session</dd></div>
</dl>
</div>
<div class="card">
<h3><span>06</span>COBALT</h3>
<p>Build muscle over eight weeks with three full-body sessions where every exercise loads the muscle in its stretched position, at most three sets, and more legs and back than mirror muscles. An easy Zone 2 day supports recovery between muscle days.</p>
<dl class="facts"><div><dt>Built around</dt><dd>Stretch-focused muscle building</dd></div><div><dt>Sessions</dt><dd>3–4 a week · 40–55 min</dd></div><div><dt>Extras</dt><dd>Easy Zone 2 cardio day</dd></div></dl>
</div>
<div class="card">
<h3><span>07</span>Functional Performance</h3>
<p>Eight weeks of single-leg strength, movement quality, athletic power and trunk stability, with effort scaled to your readiness. Three full-body sessions and optional conditioning each week.</p>
<dl class="facts"><div><dt>Built around</dt><dd>Movement quality &amp; athleticism</dd></div><div><dt>Sessions</dt><dd>3–4 a week · 45 min</dd></div><div><dt>Extras</dt><dd>Low-impact alternatives</dd></div></dl>
</div>
<div class="card">
<h3><span>08</span>Foundry Strength</h3>
<p>Start here if you’re new to lifting or getting back to it. Build full-body strength over eight weeks with two nonconsecutive sessions per week, an optional third, and effort scaled to your readiness.</p>
<dl class="facts"><div><dt>Built around</dt><dd>Time-efficient strength</dd></div><div><dt>Sessions</dt><dd>2–3 a week · 15–30 min</dd></div><div><dt>Extras</dt><dd>Optional easy conditioning</dd></div></dl>
</div>
<div class="card">
<h3><span>09</span>PULSE</h3>
<p>Eight weeks of controlled strength training. An on-screen Tempo Line guides every lowering, pause and lift so you can focus on movement quality rather than watching the clock.</p>
<dl class="facts"><div><dt>Built around</dt><dd>Tempo &amp; time under tension</dd></div><div><dt>Sessions</dt><dd>2–3 a week · 30–45 min</dd></div><div><dt>Extras</dt><dd>Tempo bar on every set</dd></div></dl>
</div>
<div class="card">
<h3><span>10</span>IGNITION</h3>
<p>Develop strength and explosive intent through paired sets: a controlled strength lift followed by a speed movement, with full recovery between them. Eight weeks, readiness-scaled; weeks 4 and 8 unload.</p>
<dl class="facts"><div><dt>Built around</dt><dd>Strength + power</dd></div><div><dt>Sessions</dt><dd>3–4 a week · 45–60 min</dd></div><div><dt>Extras</dt><dd>Grounded alternatives</dd></div></dl>
</div>
<footer>
<p class="brandline">CGA ATHLETICS</p>
<p>cgaathletics.fit</p>
<nav aria-label="Legal and support"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/subscription">Subscription</a><a href="/support">Support</a></nav>
</footer>
</main>
</body>
</html>`;

// --- Static asset caching (Batch 2, 2026-12-21) --------------------------
// app.js, style.css, the program scripts and the rest used to go out with
// "private, no-store": about 815 KB (≈207 KB compressed) downloaded on
// every app open, and each file request also ran the account lookup (and
// the session-renewal lookup) against D1. They are public and the same
// for everyone, so now they answer before any account work with
// "no-cache" plus a strong content-hash ETag: the browser keeps its copy
// and revalidates; an unchanged file is an empty 304. A deploy that
// changes a file changes its ETag, so nobody keeps stale code.
// The member shell ("/") and the custom-training page stay no-store.
function isStaticAssetRequest(request, url) {
  return (request.method === "GET" || request.method === "HEAD") &&
    typeof assetEtags !== "undefined" && Object.hasOwn(assetEtags, url.pathname);
}
function staticAssetResponse(request, url) {
  const etag = assetEtags[url.pathname];
  const headers = {"Cache-Control":"public, no-cache", "ETag":etag, "X-Content-Type-Options":"nosniff",
    "Content-Type":mediaTypes[url.pathname.slice(url.pathname.lastIndexOf("."))]};
  const sent = request.headers.get("If-None-Match");
  if (sent && sent.split(",").some(tag => tag.trim().replace(/^W\//, "") === etag)) {
    return new Response(null, {status:304, headers});
  }
  return new Response(request.method === "HEAD" ? null : assets[url.pathname], {headers});
}

const worker = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // The gateway hosts answer before anything else: www folds into the
    // apex, the apex root serves the gateway page, and every other apex
    // path is a 404 — nothing of the app exists on the apex host.
    if (url.hostname === "www.cgaathletics.fit") {
      return Response.redirect("https://cgaathletics.fit/", 301);
    }
    if (url.hostname === "cgaathletics.fit") {
      if (url.pathname === "/" && (request.method === "GET" || request.method === "HEAD")) {
        return new Response(request.method === "HEAD" ? null : gatewayPage, {headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
      }
      // Public App Store pages: privacy, terms, subscription terms,
      // support (with its contact form) and account deletion help.
      const publicPage = publicPageResponse(request, env, url);
      if (publicPage) return publicPage;
      return new Response("Not found", {status:404, headers:responseHeaders});
    }
    if ((request.method === "GET" || request.method === "HEAD") && url.pathname === "/.well-known/security.txt") {
      const body = "Contact: https://cgaathletics.fit/support\nCanonical: https://app.cgaathletics.fit/.well-known/security.txt\nPolicy: https://cgaathletics.fit/privacy\nPreferred-Languages: en\nExpires: 2027-12-20T23:59:59.000Z\n";
      return new Response(request.method === "HEAD" ? null : body, {headers:{...responseHeaders, "Content-Type":"text/plain; charset=utf-8"}});
    }
    if ((request.method === "GET" || request.method === "HEAD") && url.pathname === "/robots.txt") {
      return new Response(request.method === "HEAD" ? null : "User-agent: *\nDisallow: /\n", {headers:{...responseHeaders, "Content-Type":"text/plain; charset=utf-8"}});
    }
    if (url.pathname === "/signin") return signin(request, env, url);
    // Static scripts and the stylesheet are public, identical for every
    // member, and served before any account lookup (Batch 2): no D1 read,
    // no session renewal, and a 304 when the browser already holds them.
    if (isStaticAssetRequest(request, url)) return staticAssetResponse(request, url);
    // PWA update metadata (Issue #122): public, non-personal, identical
    // for everyone; served before account work. version.json must never
    // be cached stale, or installed PWAs cannot see a new build.
    if ((request.method === "GET" || request.method === "HEAD") &&
        (url.pathname === "/version.json" || url.pathname === "/manifest.webmanifest") &&
        typeof assets !== "undefined" && Object.hasOwn(assets, url.pathname)) {
      return new Response(request.method === "HEAD" ? null : assets[url.pathname], {headers: {
        "Cache-Control": url.pathname === "/version.json" ? "no-store" : "public, no-cache",
        "Content-Type": url.pathname === "/version.json" ? "application/json" : "application/manifest+json",
        "X-Content-Type-Options": "nosniff"}});
    }
    // Web membership consent screen and Stripe webhook (test mode only;
    // off by default without Worker secrets).
    const webBillingResponse = await webBillingRoutes(request, env, url);
    if (webBillingResponse) return webBillingResponse;
    // Account recovery pages (/recover, /recover/owner) — public pages.
    const recoveryResponse = await accountRecoveryRoutes(request, env, url);
    if (recoveryResponse) return recoveryResponse;
    // The iOS app's API, Apple's server notifications and the app's
    // one-time training handoff.
    const membershipResponse = await membershipRoutes(request, env, url);
    if (membershipResponse) return membershipResponse;
    const account = await accountForRequest(request, env);
    // Connected equipment and trackers: the page, imports and the
    // (off-until-configured) Strava routes — worker/connected.mjs.
    const connectedResponse = await connectedRoutes(request, env, account, url, ctx);
    if (connectedResponse) return connectedResponse;
    // Custom training is a separate account-scoped local module; existing
    // program journals, entitlement routing and screening are untouched.
    if (url.pathname === "/library" || url.pathname === "/builder" ||
        url.pathname === "/workouts" || url.pathname.startsWith("/workout/") ||
        url.pathname === "/custom-training.html") {
      if (!account) return Response.redirect(new URL("/signin", url));
      if (request.method !== "GET") return new Response("Method not allowed", {status:405, headers:responseHeaders});
      if (account.member) {
        if (account.underage) return new Response(underagePage(account), {headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
        // Free-text custom prescriptions cannot enforce the existing RPE
        // cap, so require coach clearance rather than bypass screening.
        if (account.screenStatus !== "cleared" || !account.coachCleared) {
          return new Response("Custom training requires coach clearance. Return to your assigned program.", {status:403,headers:responseHeaders});
        }
        const resolved = await resolveMemberProgram(request, env, account);
        if (resolved.kind !== "one") return Response.redirect(new URL("/",url));
      }
      return new Response(assets["/custom-training.html"].replace("__CUSTOM_ACCOUNT__",esc(account.id)), {headers:{...responseHeaders,"Content-Type":"text/html; charset=utf-8"}});
    }
    if (url.pathname === "/programs/profile-match") {
      if (!account) return Response.redirect(new URL("/signin", url));
      try { return await finderProfileRoute(request,env,account,url); }
      catch { return json({error:"Programs temporarily unavailable"},503); }
    }
    if (url.pathname === "/programs/find") {
      if (!account) return Response.redirect(new URL("/signin", url));
      try {
        return await finderRoute(request, env, account, url);
      } catch {
        return json({error:"Programs temporarily unavailable"}, 503);
      }
    }
    if (url.pathname === "/programs") {
      if (!account) return Response.redirect(new URL("/signin", url));
      try {
        return await programsRoute(request, env, account, url);
      } catch {
        return json({error:"Programs temporarily unavailable"}, 503);
      }
    }
    // Every-program access, live evidence (mandate priority 6): aggregate
    // counts only, no member identities, readable only by the owner and the
    // production test account (fixed accounts, never members), GET only.
    if (url.pathname === "/api/ops/access-check") {
      if (!account) return json({error:"Sign-in required"}, 401);
      if (account.member || !["jason","cga-production-test"].includes(account.id)) return json({error:"Not available"}, 403);
      if (request.method !== "GET") return json({error:"Method not allowed"}, 405);
      try {
        await ensureAccounts(env);
        const columns = (await env.DB.prepare("PRAGMA table_info(accounts)").all()).results.map(row => row.name);
        const row = await env.DB.prepare(`SELECT COUNT(*) AS active,
          COALESCE(SUM(all_access),0) AS every,
          COALESCE(SUM(CASE WHEN all_access = 1 AND (SELECT COUNT(DISTINCT e.program) FROM entitlements e WHERE e.user_id = a.user_id
            AND e.program IN (${MEMBER_PROGRAMS.map(() => "?").join(",")})) < ? THEN 1 ELSE 0 END),0) AS missing
          FROM accounts a WHERE disabled = 0`).bind(...MEMBER_PROGRAMS.map(p => p.id), MEMBER_PROGRAMS.length).first();
        return json({allAccessColumn: columns.includes("all_access"), programs: MEMBER_PROGRAMS.length,
          activeMembers: row.active, everyProgramMembers: row.every, everyProgramMissingATemplate: row.missing},
          200);
      } catch { return json({error:"Unavailable"}, 503); }
    }
    // "About you" (master mandate §1): the signed-in account's own profile
    // only — no id in the request, so no account can read another's. Control
    // room previews are read-only; the age gate holds the account.
    if (url.pathname === "/api/profile") {
      if (!account) return json({error:"Sign-in required"}, 401);
      if (account.member && account.underage) return json({error:"Account held by the age gate"}, 403);
      if(!await checkedAccountContext(request,env,account))return accountContextError();
      try {
        await ensureMembership(env);
        if (request.method === "GET") {
          const row = await env.DB.prepare("SELECT profile, updated_at FROM member_profiles WHERE user_id = ?").bind(account.id).first();
          let prefill = null;
          if (!row) {
            const assessed = await env.DB.prepare("SELECT answers FROM onboarding_assessments WHERE user_id = ?").bind(account.id).first();
            try { prefill = assessed ? cgaProfileRules.fromAssessment(JSON.parse(assessed.answers)) : null; } catch { prefill = null; }
            // The birth year from screening is not asked again either.
            if (Number.isInteger(account.birthYear) && !prefill?.birthYear) prefill = {...(prefill ?? {}), birthYear: account.birthYear};
          }
          return new Response(JSON.stringify({profile: row ? JSON.parse(row.profile) : null, updatedAt: row?.updated_at ?? null, prefill}),
            {status:200, headers:{...responseHeaders, "Content-Type":"application/json", "Cache-Control":"no-store"}});
        }
        if (request.method !== "PUT") return json({error:"Method not allowed"}, 405);
        if(request.headers.get("Origin")!==url.origin||request.headers.get("Content-Type")?.split(";")[0]!=="application/json")return json({error:"Invalid request"},403);
        if (previewReferer(request)) return json({error:"Control-room previews are read-only"}, 403);
        let body = null;
        try { body = await request.json(); } catch { body = null; }
        const checked = cgaProfileRules.validate(body?.profile);
        if (!checked.ok) return json({error:checked.error}, 400);
        const profile = cgaProfileRules.normalize(body.profile);
        if(account.member&&Number.isInteger(profile.birthYear)&&new Date().getFullYear()-profile.birthYear<=17){
          await env.DB.prepare("UPDATE accounts SET birth_year=?, underage=1 WHERE user_id=? AND underage=0").bind(profile.birthYear,account.id).run();
          return json({error:"Account held by the age gate",status:"underage"},403);
        }
        const now = new Date().toISOString();
        await env.DB.prepare(`INSERT INTO member_profiles (user_id, profile, updated_at) VALUES (?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET profile = excluded.profile, updated_at = excluded.updated_at`)
          .bind(account.id, JSON.stringify(profile), now).run();
        return json({profile, updatedAt: now});
      } catch { return json({error:"Profile temporarily unavailable"}, 503); }
    }
    if (url.pathname === "/api/risk-ack") {
      try { return await riskAckRoute(request, env, account, url); }
      catch { return json({error:"Acknowledgment is temporarily unavailable"}, 503); }
    }
    if (url.pathname === "/api/legal-acceptance") {
      try { return await legalAcceptanceRoute(request, env, account, url); }
      catch { return json({error:"Legal acceptance is temporarily unavailable"}, 503); }
    }
    if (url.pathname === "/api/screening") {
      if (!account) return json({error:"Sign-in required"}, 401);
      if (!account.member) return json({error:"Screening is for member accounts"}, 403);
      if(account.underage)return json({error:"Account held by the age gate"},403);
      if(!await checkedAccountContext(request,env,account))return accountContextError();
      if (previewReferer(request)) return json({error:"Control-room previews are read-only"}, 403);
      try {
        return await screeningSubmit(request, env, account);
      } catch {
        return json({error:"Screening temporarily unavailable"}, 503);
      }
    }
    if (url.pathname === "/api/occupational-readiness") {
      if (!account) return json({error:"Sign-in required"},401);
      if (previewReferer(request)) return json({error:"Control-room previews are read-only"},403);
      if (account.member && account.underage) return json({error:"Account held by the age gate"},403);
      if(!await checkedAccountContext(request,env,account))return accountContextError();
      try {
        if(account.member && (await resolveMemberProgram(request,env,account)).kind!=="one")return json({error:"Program not available"},403);
        return await occupationalReadiness.readinessRoute(request,env.DB,account.id,url,json,occupationalReadinessSchema);
      } catch { return json({error:"Readiness temporarily unavailable"},503); }
    }
    if (url.pathname === "/api/journal") {
      if (!account) return json({error:"Sign-in required"}, 401);
      if (previewReferer(request)) return json({error:"Control-room previews are read-only"}, 403);
      if (account.member && account.underage) return json({error:"Account held by the age gate"}, 403);
      try {
        // A member's journal is per program: the request's resolved
        // program picks the row (the home program's row is the bare
        // account id; each further program has its own). No resolved
        // program — none granted, or a choice still to make — means
        // no journal access at all.
        const resolved=account.member?await resolveMemberProgram(request,env,account):{kind:"one",program:account.program};
        if(resolved.kind!=="one")return json({error:"Program not available"},403);
        const context=await checkedJournalContext(request,env,account,resolved.program);
        if(!context)return journalContextError();
        const userId=account.member?journalIdFor(account,resolved.program):account.id;
        return await journal(request,env,userId,url,{context,scope:JSON.stringify([account.id,resolved.program]),program:resolved.program,home:account.home,accountId:account.id,member:!!account.member,sessionValue:cookieValue(request,SESSION_COOKIE)},account);
      } catch {
        return json({error:"Journal temporarily unavailable"}, 503);
      }
    }
    if (url.pathname === "/api/achievements") {
      if (!account) return json({error:"Sign-in required"}, 401);
      if (previewReferer(request)) return json({error:"Control-room previews are read-only"}, 403);
      if (account.member && account.underage) return json({error:"Account held by the age gate"}, 403);
      try {
        // Same program resolution as the journal: achievements belong to
        // the journal id the request resolves to.
        const resolved=account.member?await resolveMemberProgram(request,env,account):{kind:"one",program:account.program};
        if(resolved.kind!=="one")return json({error:"Program not available"},403);
        if(!await checkedJournalContext(request,env,account,resolved.program))return journalContextError();
        const userId=account.member?journalIdFor(account,resolved.program):account.id;
        return await achievements(request,env,userId,url,{program:resolved.program,accountId:account.id,member:!!account.member,sessionValue:cookieValue(request,SESSION_COOKIE)});
      } catch {
        return json({error:"Achievements temporarily unavailable"}, 503);
      }
    }
    if (url.pathname === "/api/trainer" || url.pathname === "/trainer-record") {
      if (!account) return url.pathname === "/trainer-record"
        ? Response.redirect(new URL("/signin", url)) : json({error:"Sign-in required"}, 401);
      if (previewReferer(request)) return json({error:"Control-room previews are read-only"}, 403);
      if (account.underage) return json({error:"Account held by the age gate"}, 403);
      try {
        if(url.pathname==="/api/trainer"){
          const resolved=account.member?await resolveMemberProgram(request,env,account):{kind:"one",program:account.program};
          if(resolved.kind!=="one")return json({error:"Program not available"},403);
          if(!await checkedJournalContext(request,env,account,resolved.program))return journalContextError();
          return await trainerAPI(request,env,account,url,resolved);
        }
        return await trainerRecordPage(request,env,account,url);
      } catch {
        return json({error:"Training record temporarily unavailable"}, 503);
      }
    }
    if (url.pathname === "/api/product-feedback") {
      if (!account) return json({error:"Sign-in required"}, 401);
      if (previewReferer(request)) return json({error:"Control-room previews are read-only"}, 403);
      try {
        return await feedbackRoute(request, env, account.id, url);
      } catch {
        return json({error:"Feedback temporarily unavailable"}, 503);
      }
    }
    if (url.pathname === "/api/feedback") {
      if (!account) return json({error:"Sign-in required"}, 401);
      if (previewReferer(request)) return json({error:"Control-room previews are read-only"}, 403);
      try {
        return await feedback(request, env, account.id, url);
      } catch {
        return json({error:"Feedback temporarily unavailable"}, 503);
      }
    }
    if (url.pathname === "/members") {
      if (!account) return Response.redirect(new URL("/signin", url));
      if (account.id !== "jason") return new Response("Not found", {status:404});
      try {
        return await membersStation(request, env);
      } catch {
        return json({error:"Members temporarily unavailable"}, 503);
      }
    }
    // The preview shell's subresources: the shell's script and
    // stylesheet tags are relative, so from the preview's URL they
    // resolve under /control/preview/ — serve the app's own files there
    // too (the same files the asset fallback below already serves
    // publicly at the root). Program ids are not file names, so this
    // never shadows the gated preview pages handled next.
    if (url.pathname.startsWith("/control/preview/")) {
      const assetPath = "/" + url.pathname.slice("/control/preview/".length);
      if (Object.hasOwn(assets, assetPath) && assetPath !== "/custom-training.html") {
        const type = assetPath.slice(assetPath.lastIndexOf("."));
        return new Response(assets[assetPath],
          {headers:{...responseHeaders, "Content-Type":mediaTypes[type]}});
      }
    }
    if (url.pathname === "/control/business") {
      if (!account) return Response.redirect(new URL("/signin", url));
      if (account.id !== "jason") return new Response("Not found", {status:404});
      try {
        return await businessPageResponse(request, env, url);
      } catch {
        return json({error:"Business dashboard temporarily unavailable"}, 503);
      }
    }
    if (url.pathname === "/control/feedback-review") {
      if (!account) return Response.redirect(new URL("/signin", url));
      if (account.id !== "jason") return new Response("Not found", {status:404});
      if (previewReferer(request)) return new Response("Control-room previews are read-only", {status:403});
      try {
        return await feedbackReviewResponse(request, env, url);
      } catch {
        return json({error:"Feedback review temporarily unavailable"}, 503);
      }
    }
    if (url.pathname === "/control" || url.pathname.startsWith("/control/preview/")) {
      if (!account) return Response.redirect(new URL("/signin", url));
      if (account.id !== "jason") return new Response("Not found", {status:404});
      try {
        return await controlRoom(request, env, url);
      } catch {
        return json({error:"Control room temporarily unavailable"}, 503);
      }
    }
    // First-party exercise photo sheets, delivered as exact binary WebP.
    if (/^\/cga-(photo|photoreal)-[a-z0-9-]+\.webp$/.test(url.pathname) && Object.hasOwn(assets,url.pathname)) {
      if (!["GET","HEAD"].includes(request.method)) return new Response("Method not allowed",{status:405,headers:{Allow:"GET, HEAD"}});
      const bytes=Uint8Array.from(atob(assets[url.pathname]),c=>c.charCodeAt(0));
      const headers={...responseHeaders,"Content-Type":"image/webp","Content-Length":String(bytes.length)};
      return new Response(request.method==="HEAD"?null:bytes,{headers});
    }
    // Owner-created demo clips: serve binary MP4s with byte range support
    // so mobile Safari can seek and start playback without third-party embeds.
    if (/^\/cga-(demo|photoreal)-[a-z0-9-]+\.mp4$/.test(url.pathname) && Object.hasOwn(assets,url.pathname)) {
      if (!["GET","HEAD"].includes(request.method)) return new Response("Method not allowed",{status:405,headers:{Allow:"GET, HEAD"}});
      const bytes=Uint8Array.from(atob(assets[url.pathname]),c=>c.charCodeAt(0));
      const headers={...responseHeaders,"Content-Type":"video/mp4","Accept-Ranges":"bytes","Content-Length":String(bytes.length)};
      const range=request.headers.get("Range");
      if (range) {
        const m=/^bytes=(\d*)-(\d*)$/.exec(range);
        let start=m && m[1] ? Number(m[1]) : m && m[2] ? Math.max(0,bytes.length-Number(m[2])) : NaN;
        let end=m && m[1] && m[2] ? Math.min(Number(m[2]),bytes.length-1) : bytes.length-1;
        if (!m || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start>=bytes.length || end<start)
          return new Response(null,{status:416,headers:{"Content-Range":"bytes */"+bytes.length,"Accept-Ranges":"bytes"}});
        headers["Content-Range"]="bytes "+start+"-"+end+"/"+bytes.length;
        headers["Content-Length"]=String(end-start+1);
        return new Response(request.method==="HEAD"?null:bytes.slice(start,end+1),{status:206,headers});
      }
      return new Response(request.method==="HEAD"?null:bytes,{headers});
    }
    if (!Object.hasOwn(assets, url.pathname)) return new Response("Not found", {status:404});
    if (url.pathname === "/" && !account) {
      return Response.redirect(new URL("/signin", url));
    }
    let content = assets[url.pathname];
    if (url.pathname === "/" && !account.member) {
      content=shellFor(account,{journalContext:await journalContextFor(request,env,account,account.program),accountContext:await accountContextFor(request,env,account)});
    } else if (url.pathname === "/") {
      // The member's landing: an age-gate hold → the blocked page; no
      // grants → the no-programs page; several grants and no valid
      // selection → the picker; otherwise the resolved program's shell,
      // filled with that program's journal id (so the device cache
      // stays per program), the member's screening state, and — only
      // when the member holds more than one program — the My programs
      // link.
      if (account.underage) {
        return new Response(underagePage(account),
          {headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
      }
      let resolved;
      try {
        resolved = await resolveMemberProgram(request, env, account);
      } catch {
        return json({error:"Programs temporarily unavailable"}, 503);
      }
      if (resolved.kind === "inactive") {
        return new Response(membershipInactivePage(account),
          {headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
      }
      if (resolved.kind === "none") {
        return new Response(noProgramsPage(account),
          {headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
      }
      if (resolved.kind === "picker") {
        return new Response(pickerPage(account, resolved.entitlements, await recommendedProgram(env, account), await pickerWorkouts(env, account, resolved.entitlements)),
          {headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
      }
      const workoutState=await accountWorkoutState(env,account,resolved.program);
      const openRecovery=workoutState.openWorkouts?.[0];
      const recoveryMeta=workoutState.otherOpen
        ? `<meta name="workout-recovery-only" content="true">`+(openRecovery?`\n<meta name="workout-recovery-program" content="${esc(openRecovery.program)}">\n<meta name="workout-recovery-name" content="${esc(openRecovery.name)}">\n<meta name="workout-recovery-week" content="${openRecovery.week}">\n<meta name="workout-recovery-day" content="${openRecovery.day}">\n<meta name="workout-recovery-link" content="${esc(recoveryHref(openRecovery))}">`:"")+"\n<meta name=\"journal-account\""
        : '<meta name="journal-account"';
      content = shellFor({id:account.id, program:resolved.program}, {
        journalId:journalIdFor(account,resolved.program),
        journalContext:await journalContextFor(request,env,account,resolved.program),
        accountContext:await accountContextFor(request,env,account),
        movedFrom:await movedFromId(env, account.id),
        screening:screeningFillFor(account),
        riskAck:JSON.stringify(await riskAckMetaFor(env,account)),
        legalAcceptance:JSON.stringify(await legalAcceptanceMetaFor(env,account)),
        recoveryOnly:workoutState.otherOpen,
        workoutRecoveryMeta:recoveryMeta,
        programsLink:resolved.entitlements.length > 1
          ? '<a class="members-link" href="/programs">My programs</a>' : ""
      });
    }
    const type = url.pathname === "/" ? "/" : url.pathname.slice(url.pathname.lastIndexOf("."));
    return new Response(content, {headers:{...responseHeaders, "Content-Type":mediaTypes[type]}});
  }
};

// --- Sliding session renewal (v37) ---------------------------------------
// The session cookie used to be set only at sign-in (and the program
// cookie only at selection), each with the full SESSION_MAX_AGE: a
// member who signed in on day one was signed out at the end of it even if
// they trained every week. Now every response to a request carrying a
// VALID session cookie re-issues the cookie at full length — the value
// the request itself presented (just validated by accountForRequest),
// with the same flags — so the 180 days always run from the last
// visit. No valid cookie, no renewal: the fail-closed account logic is
// untouched, and a response that sets a cookie itself (sign-in,
// program selection) is left exactly as it was — the next ordinary
// request renews. The member program-selection cookie rides the same
// pattern, renewed only when the selection the request presented is
// the one that still resolves for the member. The gateway hosts never
// see app cookies and are skipped outright.
// First-party campaign attribution (Issue #205): bind a visitor's unexpired
// campaign token to the signed-in account once, then clear the cookie, so
// later signed-in requests cost no attribution work. Signs-in and handoff
// responses bind directly and clear the same cookie themselves.
async function withAttributionCookie(request, env, response) {
  const url = new URL(request.url);
  if (url.hostname === "www.cgaathletics.fit" || url.hostname === "cgaathletics.fit") return response;
  if (isStaticAssetRequest(request, url)) return response;
  if (!attributionCookie(request)) return response;
  let account = null;
  try { account = await accountForRequest(request, env); } catch { account = null; }
  if (!account) return response;
  const clear = await attributionClaim(env, request, account.id);
  if (!clear) return response;
  const headers = new Headers(response.headers);
  headers.append("Set-Cookie", clear);
  return new Response(response.body, {status:response.status, statusText:response.statusText, headers});
}
async function withRenewedSession(request, env, response) {
  const url = new URL(request.url);
  if (url.hostname === "www.cgaathletics.fit" || url.hostname === "cgaathletics.fit") return response;
  if (isStaticAssetRequest(request, url)) return response;
  const sessionValue = cookieValue(request, SESSION_COOKIE);
  if (sessionValue === null) return response;
  const setCookie = response.headers.get("Set-Cookie") ?? "";
  if (setCookie.includes(SESSION_COOKIE + "=") || setCookie.includes(PROGRAM_COOKIE + "=")) return response;
  const account = await accountForRequest(request, env);
  if (!account) return response;
  const headers = new Headers(response.headers);
  let renewed = false;
  headers.append("Set-Cookie", SESSION_COOKIE + "=" + sessionValue +
    "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=" + SESSION_MAX_AGE);
  renewed = true;
  if (account.member) {
    const raw = cookieValue(request, PROGRAM_COOKIE);
    if (raw) {
      const dot = raw.lastIndexOf(".");
      const program = dot > 0 ? raw.slice(0, dot) : "";
      let resolved = null;
      try { resolved = await resolveMemberProgram(request, env, account); } catch { resolved = null; }
      if (program && resolved?.kind === "one" && resolved.program === program) {
        headers.append("Set-Cookie", PROGRAM_COOKIE + "=" + raw +
          "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=" + SESSION_MAX_AGE);
        renewed = true;
      }
    }
  }
  if (!renewed) return response;
  return new Response(response.body,
    {status:response.status, statusText:response.statusText, headers});
}
// Security headers on every response (Batch 1, 2026-12-21): HTTPS only
// for a year, no framing by other sites (the Control Room's own template
// previews are same-origin iframes, so SAMEORIGIN), and no full URLs in
// the Referer sent to other sites. Set only where a handler has not.
const SECURITY_HEADERS = {
  "Strict-Transport-Security":"max-age=31536000; includeSubDomains",
  "X-Frame-Options":"SAMEORIGIN",
  "Referrer-Policy":"strict-origin-when-cross-origin",
  "X-Content-Type-Options":"nosniff",
  "Content-Security-Policy":"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: https:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self' https://www.strava.com; frame-src 'self' https://www.youtube-nocookie.com; frame-ancestors 'self'",
  "Permissions-Policy":"camera=(), geolocation=(), payment=(), usb=(), microphone=(self)",
  "Cross-Origin-Opener-Policy":"same-origin",
  "Cross-Origin-Resource-Policy":"same-origin"
};
function withSecurityHeaders(response) {
  if (response.status === 101 || response.webSocket) return response;
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) if (!headers.has(name)) headers.set(name, value);
  return new Response(response.body, {status:response.status, statusText:response.statusText, headers});
}
export default {
  async fetch(request, env, ctx) {
    const response = await worker.fetch(request, env, ctx);
    return withSecurityHeaders(await withRenewedSession(request, env, await withAttributionCookie(request, env, response)));
  },
  // Hourly: tracker data expiry and unfinished Strava work (tracker-hub.mjs).
  // Also the missed-renewal status check (membership.mjs): inactive unless
  // the owner sets the Apple In-App Purchase key secrets in the Worker env.
  async scheduled(controller, env) {
    await trackerMaintenance(env);
    try { await reconcileAppleMemberships(env); } catch { /* never break the maintenance job */ }
    // Bounded missed-webhook catch-up for test-mode web memberships (Refs #305).
    try { await reconcileWebMemberships(env); } catch { /* never break the maintenance job */ }
  }
};

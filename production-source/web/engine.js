// The one conditioning engine for the whole app. Both conditioning surfaces
// read from here: the Saturday session in the workout week (program.js
// getSession day 3) and the Conditioning tab (conditioning.js choicesFor).
// The engine only reads the program tables — weeks, phases, unloadWeek —
// and never writes to the journal. Every recommendation is deterministic:
// the same week always returns the same plans and reason.

// Recovery plans live here so both surfaces share them. Tuples are
// [name, minutes, rpe, steps], the shape conditioning has always used.
const recoveryPlans = [
  ["Recovery walk",15,2,"Use a flat route and walk comfortably."],
  ["Short run–walk",15,3,"Walk 5 min, alternate 1 min gentle jogging and 1 min walking three times, then walk 4 min. Choose the walk if your legs feel heavy."],
  ["Light treadmill walk",20,3,"Walk on the treadmill at an easy pace and keep it conversational throughout — a gentle grade (2–4%) is fine."]
];
const easyTreadmillWalk = ["Easy treadmill walk",20,3,"Walk easy for 5 min, hold a smooth conversational pace for 10 min at a gentle grade (4–6%), then walk easy for 5 min to finish."];
// The one harder session the engine ever offers: six 15-second sprints is
// 90 seconds of hard effort inside a 20-minute session, always with full
// recovery, and only in power weeks where the lifting itself is explosive.
// The efforts run a little longer than the old bike version's 10 seconds
// because a treadmill belt takes a moment to come up to speed.
const alacticTreadmillSprints = ["Alactic treadmill sprints",20,5,"Set the grade to 12–15%. Walk easy for 5 min. Do 6 × (15 sec hard sprint + 85 sec easy walk) — straddle the belt while it speeds up, step on for the sprint, then straddle it again to recover; never jump off a moving belt. Every sprint crisp — stop the set if your speed drops off. Walk easy for 5 min to finish."];

// The week's profile: main-lift volume (total sets × reps across squat,
// bench and deadlift), a load factor (the week's squat and bench top loads
// against the 17-week peaks, averaged), a volume band, and the kind of
// week it is. Bands: high at 80+ reps (the hypertrophy weeks), moderate
// at 34+, low below that (the unload week lands low, at 20).
function weekProfile(weekIndex) {
  const w = weeks[weekIndex];
  const volume = ["squat","bench","dead"].reduce((sum,lift) => sum + w[lift][0]*w[lift][1], 0);
  const peakSquat = Math.max(...weeks.map(week => week.squat[3]));
  const peakBench = Math.max(...weeks.map(week => week.bench[3]));
  const loadFactor = (w.squat[3]/peakSquat + w.bench[3]/peakBench) / 2;
  const band = volume>=80 ? "high" : volume>=34 ? "moderate" : "low";
  const phase = phases.find(p => weekIndex>=p.start && weekIndex<p.end);
  const style = phase?.style ?? "strength";
  const kind = weekIndex===unloadWeek || style==="unloading" ? "recovery" :
    w.phase==="Eccentric" ? "eccentric" :
    w.phase==="Hypertrophy" ? "hypertrophy" :
    style==="power" ? "power" : "strength";
  return {week:weekIndex, phase:w.phase, style, volume, loadFactor, band, kind};
}

// The recommended sessions for a week: [primary, easier, low-impact], each
// a [name, minutes, rpe, steps] tuple, plus one plain sentence naming the
// driver — the phase and, where it decides the dose, the volume or load.
function recommendedConditioning(weekIndex) {
  const profile = weekProfile(weekIndex);
  const n = weekIndex + 1;
  switch (profile.kind) {
    case "recovery":
      return {profile, reason:"Deload week — the lightest lifting of the block, so conditioning stays at recovery pace: short, easy, and finished fresh.",
        plans:[recoveryPlans[0], recoveryPlans[2], recoveryPlans[1]]};
    case "eccentric":
      return {profile, reason:"Eccentric week — five-second descents leave your legs sore for days, so conditioning stays on the treadmill or on foot: no running and no intervals.",
        plans:[
          ["Steady incline walk",25,3,"Walk 5 min easy to warm up, then 15 min at an 8–12% grade at a conversational pace, then 5 min easy to cool down."],
          easyTreadmillWalk,
          ["Easy mobility walk",20,2,"Walk 15 min, then spend 5 min on comfortable ankle and hip mobility."]
        ]};
    case "hypertrophy":
      return {profile, reason:`Hypertrophy week — ${profile.volume} main-lift reps, among the highest-volume weeks in the program — so conditioning is easy Zone 2 and low-impact to protect the lifting.`,
        plans:[
          ["Steady incline walk",25,3,"Walk 5 min easy, keep a conversational pace at an 8–12% grade for 15 min, then 5 min easy. Keep the effort low — this is blood flow, not another workout."],
          easyTreadmillWalk,
          ["Flat walk",20,2,"Walk 20 min on flat ground at an easy, conversational pace."]
        ]};
    case "power":
      return {profile, reason:"Power week — the lifting is low-volume and explosive, so conditioning matches it: a few short sprints with full recovery, and nothing that leaves you dull for the jumps and fast lifts.",
        plans:[alacticTreadmillSprints, easyTreadmillWalk, recoveryPlans[2]]};
    default:
      return {profile, reason:`Strength week — loads sit near the top of the block (about ${Math.round(profile.loadFactor*100)}% of peak) while the rep count stays moderate, so a steady Zone 2 session fits; keep it conversational so Monday's squats stay the priority.`,
        plans:[
          ["Conversational run",25,4,"Walk or jog 5 min, run easily for 15 min, then walk 5 min."],
          ["Aerobic run–walk",25,4,"Walk 5 min, then do 4 × (3 min easy jogging + 1 min walking). Walk 4 min to cool down."],
          ["Steady incline walk",30,4,"Walk 5 min easy, 20 min at a conversational pace at an 8–12% grade, then 5 min easy."]
        ]};
  }
}

// The key a chosen plan is stored under in the day-4 record's swaps,
// mirroring the substitute log keys swapChoices builds for exercise "run".
const conditioningPlanKey = plan => "run:" + plan[0].toLowerCase().replace(/[^a-z0-9]+/g,"-");

// Plan keys stored in day-4 records before the v25 treadmill swap. The
// bike-era plans no longer exist, so a stored choice under an old key
// resolves to the treadmill plan that replaced it — matched by name
// within the week's plan set, so the two "Steady bike" durations each
// land on their own week's incline walk. Internal identifiers only;
// nothing here is ever displayed.
const legacyConditioningPlanKeys = {
  "run:steady-bike": "Steady incline walk",
  "run:alactic-bike-sprints": "Alactic treadmill sprints",
  "run:light-bike": "Light treadmill walk",
  "run:easy-spin": "Easy treadmill walk"
};

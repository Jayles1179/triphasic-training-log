// Megan's program (v1): an 8-week toning + strength block on the shared
// app framework. This module is interface-compatible with program.js —
// it provides the same globals (weeks, phases, days, getSession,
// journalExercises, startingLoads and the small stubs) so app.js,
// journal.js, swaps.js, progression.js and conditioning.js run against
// either program unchanged. The worker serves this file instead of
// program.js for Megan's account.
//
// Design rules baked in (see the design doc in the Megan goal's files):
// no impact work of any kind — her feet stay planted (plantar fasciitis
// and heel spurs); sessions fit 30–45 minutes via supersets; treadmill
// work lives on Day 4 and in the Conditioning tab, outside the lifting
// clock; progression is double progression (top of the range at or under
// the cap, then add 2.5–5 lb), which the detail text states and the
// shared progression module supports between sessions.
const programMeta = {program:"megan", version:"v12"};
const benchmarkExerciseId = null;
const healthExportEnabled = false;

const weeks = [
  {phase:"Foundation", focus:"Find your loads. Week 1 calibrates — leave two or three good reps in the tank on everything."},
  {phase:"Foundation", focus:"Add reps toward the top of each range before you add weight."},
  {phase:"Foundation", focus:"Keep the lifting crisp and finish every day with the rotation and core work."},
  {phase:"Build", focus:"Heavier main lifts, fewer reps. Accessories gain a set."},
  {phase:"Build", focus:"Push the top of each rep range; add load when every set gets there."},
  {phase:"Build", focus:"The last build week — the strongest main-lift loads yet."},
  {phase:"Peak", focus:"The heaviest week of the block. Main lifts at their top loads; accessory volume trimmed to pay for it."},
  {phase:"Unload + retest", focus:"An easy week at about 60% volume. Friday is benchmark day — measure, don't grind."}
];
const phases = [
  {name:"Foundation", style:"tempo", start:0, end:3},
  {name:"Build", style:"strength", start:3, end:6},
  {name:"Peak", style:"strength", start:6, end:7},
  {name:"Unload + Retest", style:"unloading", start:7, end:8}
];
const phaseGroups = [
  ["Foundation · Weeks 1–3",[phases[0]]],
  ["Build & Peak · Weeks 4–7",[phases[1],phases[2]]],
  ["Unload · Week 8",[phases[3]]]
];
const progressLifts = [["goblet-squat",0],["row",1],["kb-deadlift",2]];
const unloadWeek = 7;
const isPowerWeek = () => false;
const legacyUnload = () => false;
const days = [
  {name:"Strength", when:"Monday", short:"Mon", label:"Strength"},
  {name:"Hypertrophy", when:"Wednesday", short:"Wed", label:"Hypertrophy"},
  {name:"Metabolic", when:"Friday", short:"Fri", label:"Metabolic"},
  {name:"Treadmill + core", when:"Saturday", short:"Sat", label:"Treadmill"}
];
const startingLoads = {
  "goblet-squat":"one dumbbell, about 15–25 lb to start",
  "db-bench":"about 10–20 lb per hand",
  "db-rdl":"about 15–25 lb per hand",
  "hip-thrust":"about 25–45 lb across your hips",
  row:"about 15–25 lb per hand",
  press:"about 10–15 lb per hand",
  "split-squat":"bodyweight or 5–10 lb per hand",
  pulldown:"light to moderate cable load",
  "cable-kickback":"light cable load",
  "kb-deadlift":"a moderate bell, about 25–35 lb",
  "cable-row":"moderate cable load",
  lunge:"bodyweight or 5–10 lb per hand",
  farmer:"about 20–35 lb per hand",
  "cable-chop":"light cable load",
  "cable-rotation":"light cable load",
  "cable-lift":"light cable load",
  pallof:"light cable load"
};

const item = (id, name, sets, target, detail, unit = "reps", weighted = false) =>
  ({id, name, sets, target, detail, unit, weighted});
const lift = (id, name, sets, target, detail, cap, perHand = false) =>
  ({...item(id, name, sets, target, detail, "reps", true), cap, perHand, perSide:false});
const core = (id, name, sets, target, detail, unit = "reps", weighted = false) =>
  item(id, name, sets, target, detail, unit, weighted);

// Block helpers: 0 Foundation (weeks 1–3), 1 Build (4–6), 2 Peak (7),
// 3 Unload (8). Caps and the double-progression rule follow the block.
const blockOf = weekIndex => weekIndex <= 2 ? 0 : weekIndex <= 5 ? 1 : weekIndex === 6 ? 2 : 3;
const blockCap = [7, 8, 8, 6];
const progressRule = (range, cap) =>
  `Work in the ${range} rep range, RPE cap ${cap}. When every set reaches the top of the range at or under the cap, add 2.5–5 lb next session.`;
const finisherSets = block => block === 3 ? 1 : 2;

function finishers(dayIndex, block) {
  const sets = finisherSets(block);
  const cap = block === 3 ? 6 : 7;
  const rest = " Rest 45–60 sec.";
  if (dayIndex === 0) return [
    lift("cable-chop","Half-kneeling cable chop",sets,8,
      "Finisher — rotation. Half-kneeling, cable at chest height. Rotate through your trunk and keep your hips still. Reps per side." + rest,cap),
    core("dead-bug","Dead bug",sets,8,
      "Finisher — core. Press your low back into the floor and extend the opposite arm and leg slowly. Reps per side." + rest)
  ];
  if (dayIndex === 1) return [
    lift("cable-rotation","Standing cable rotation",sets,10,
      "Finisher — rotation. Feet planted, cable at chest height. Rotate through your trunk; your hips and feet stay still. Reps per side." + rest,cap),
    lift("pallof","Pallof press",sets,10,
      "Finisher — anti-rotation. Press the cable straight out and resist the pull to turn. Reps per side." + rest,cap)
  ];
  return [
    lift("cable-lift","Cable lift",sets,8,
      "Finisher — rotation. Low-to-high cable lift across your body, trunk doing the turning, feet planted. Reps per side." + rest,cap),
    core("rotation-reach","Side plank with rotation",sets,20,
      "Finisher — core. Reach under your torso slowly, then rotate open. Log seconds per side. Use a bent-knee setup if needed." + rest,"sec")
  ];
}

// The treadmill sessions behind Day 4 and the Conditioning tab: steady
// walks from week 1, a walking-intervals variant from week 3, longer in
// Build and Peak, recovery only in the unload week. All low-impact, all
// in supportive shoes, with the heel guardrails in the step text.
const meganRecoveryPlans = [
  ["Recovery walk",15,2,"Flat route, easy pace, supportive shoes. Stop if your heel complains."],
  ["Easy treadmill walk",20,2,"Flat belt at a conversational pace. The incline stays at zero today."],
  ["Gentle mobility",15,1,"Easy ankle and hip mobility, glute bridges and dead bugs at a relaxed pace."]
];
const steadyWalk = minutes => ["Treadmill walk · steady",minutes,3,
  `Walk ${minutes} min at a conversational pace on a 3–6% incline — flat is fine too; the incline is a dial, not a requirement. Supportive shoes, never barefoot. If your heel is flared today, keep it flat and easy, or leave the walk for another day.`];
const intervalWalk = minutes => ["Treadmill walk · intervals",minutes,4,
  `Warm up 5 min easy, then 6 rounds of 1 min brisk + 2 min easy walking, and cool down easy for the rest of the ${minutes} min. Incline 3–6% as tolerated; drop to flat if your heel complains.`];
const easyWalk = ["Easy treadmill walk",20,2,"Flat belt, conversational pace, supportive shoes. Blood flow, not a workout."];
function meganConditioningPlans(weekIndex) {
  if (weekIndex >= 7) return {plans:meganRecoveryPlans,
    reason:"Unload week — conditioning stays at recovery pace: short, easy, and finished fresh."};
  if (weekIndex <= 1) return {plans:[steadyWalk(20), easyWalk, meganRecoveryPlans[0]],
    reason:"Foundation week — steady treadmill walking builds the base while the lifting loads settle in. Low-impact only."};
  if (weekIndex === 2) return {plans:[intervalWalk(24), steadyWalk(20), meganRecoveryPlans[0]],
    reason:"Foundation week — the first walking intervals arrive: brisk minutes inside an easy walk, still fully low-impact."};
  if (weekIndex <= 5) return {plans:[weekIndex === 4 ? intervalWalk(25) : steadyWalk(25), easyWalk, meganRecoveryPlans[0]],
    reason:"Build week — the lifting is the priority, so the treadmill stays steady Zone 2 work that never steals from it."};
  return {plans:[steadyWalk(30), intervalWalk(24), meganRecoveryPlans[0]],
    reason:"Peak week — the longest steady walk of the block, kept conversational so Friday's lifting stays the hard day."};
}

function getSession(weekIndex, dayIndex, record) {
  const block = blockOf(weekIndex);
  const cap = blockCap[block];
  const base = {...days[dayIndex], optional:dayIndex === 3, focus:weeks[weekIndex].focus};
  const pair = (label, partner, rest) =>
    ` ${label} with ${partner}: alternate sets, rest ${rest} between movements.`;

  if (dayIndex === 0) {
    const squatSets = [3, 4, 4, 2][block], squatTarget = [8, 6, 6, 6][block];
    const pairSets = [3, 3, 3, 2][block];
    const thrustSets = [2, 3, 2, 2][block], thrustTarget = [12, 10, 10, 8][block];
    return {...base, duration:[40, 45, 45, 35][block],
      warmup:"5 min easy treadmill walk, then 2–3 progressively heavier warm-up sets for the goblet squat.",
      exercises:[
        lift("goblet-squat","Goblet squat",squatSets,squatTarget,
          "Hold one dumbbell at your chest, sit between your heels and stand tall. " +
          (block === 3 ? "Easy week: a light load and crisp reps, RPE cap 6. Rest 2 min." :
            progressRule(block === 0 ? "6–8" : "5–6", cap) + " Rest 2–3 min."), cap),
        lift("db-rdl","DB Romanian deadlift",pairSets,[10, 8, 8, 8][block],
          "Keep the dumbbells close and hinge with a flat back." + pair("Superset 1","the DB bench press","60–90 sec") +
          ` RPE cap ${cap}.`, cap, true),
        lift("db-bench","DB bench press",pairSets,[10, 8, 8, 8][block],
          "Press both dumbbells evenly and lower with control." + pair("Superset 1","the DB Romanian deadlift","60–90 sec") +
          ` RPE cap ${cap}. Log load per hand.`, cap, true),
        lift("hip-thrust","Hip thrust",thrustSets,thrustTarget,
          "Barbell or dumbbell across your hips, upper back on the bench. Drive through your whole foot and pause at the top." +
          pair("Superset 2","the side plank","60–90 sec") + ` RPE cap ${cap}.`, cap),
        core("plank","Side plank",2,block === 3 ? 20 : 30,"Hold per side." + pair("Superset 2","the hip thrust","45–60 sec"),"sec"),
        ...finishers(0, block)
      ]};
  }
  if (dayIndex === 1) {
    const rowSets = [3, 4, 4, 2][block];
    const pressSets = [3, 3, 3, 2][block], pressTarget = [8, 8, 6, 6][block];
    const splitSets = [2, 3, 3, 2][block];
    const pullSets = [3, 3, 3, 2][block], pullTarget = [12, 10, 10, 8][block];
    const kickSets = [2, 3, 2, 1][block];
    return {...base, duration:[40, 45, 40, 35][block],
      warmup:"5 min easy treadmill walk, then one light set each of rows and presses.",
      exercises:[
        lift("row","Chest-supported DB row",rowSets,[10, 8, 8, 8][block],
          "Chest on the incline bench, pull to your ribs without shrugging. " +
          (block === 3 ? "Easy week: light and crisp, RPE cap 6. Rest 2 min." :
            progressRule(block === 0 ? "8–10" : "6–8", cap) + " Rest 2 min. Log load per hand."), cap, true),
        lift("press","DB overhead press",pressSets,pressTarget,
          "Press both dumbbells overhead with your ribs down." + pair("Superset 1","the split squat","60–90 sec") +
          ` RPE cap ${cap}. Log load per hand.`, cap, true),
        lift("split-squat","Split squat",splitSets,8,
          "Both feet planted for the whole set; a slight heel lift under your front foot is fine and often feels better. Reps per side." +
          pair("Superset 1","the DB overhead press","60–90 sec") + ` RPE cap ${cap}. Log load per hand.`, cap, true),
        lift("pulldown","Cable lat pulldown",pullSets,pullTarget,
          "Use a comfortable grip and pull to your upper chest." + pair("Superset 2","the cable glute kickback","60–90 sec") +
          ` RPE cap ${cap}.`, cap),
        lift("cable-kickback","Cable glute kickback",kickSets,12,
          "Hinge slightly at the hips and sweep the leg back without arching your back. Reps per side." +
          pair("Superset 2","the cable lat pulldown","60–90 sec") + ` RPE cap ${cap}.`, cap),
        ...finishers(1, block)
      ]};
  }
  if (dayIndex === 2) {
    if (block === 3) {
      // Benchmark day: three measured efforts against week 1, then the
      // usual finishers at one easy set. Benchmark items carry no swaps,
      // like Jason's broad jump.
      return {...base, duration:40,
        warmup:"5 min easy treadmill walk, then build up gradually to each test — a few practice reps, nothing near a max.",
        exercises:[
          {...item("benchmark-goblet","Benchmark · Goblet squat reps",1,10,
            "Use the fixed test load — the heaviest goblet load you held for a full clean set in week 1 — and do as many clean reps as you can, stopping when your form breaks down. The 10 shown is a marker; log the reps you actually get, plus the load.","reps",true)},
          {...item("benchmark-thrust","Benchmark · Hip thrust top set",1,8,
            "Build up in warm-up sets, then take one top set of 8 at the heaviest load you can move cleanly. Log the load and the reps.","reps",true)},
          item("benchmark-plank","Benchmark · Side plank hold",1,90,
            "Hold a side plank as long as you can with straight alignment. The 90 sec shown is a marker; log the seconds you actually held for your best side, and note the other side in the session notes.","sec"),
          ...finishers(2, block)
        ]};
    }
    const pairSets = [3, 3, 3, 2][block];
    const hingeTarget = [10, 10, 8, 8][block];
    return {...base, duration:[40, 40, 40, 35][block],
      warmup:"5 min easy treadmill walk, then a few light practice reps of each movement.",
      exercises:[
        lift("kb-deadlift","Kettlebell deadlift",pairSets,hingeTarget,
          "Bell between your feet, hinge and stand tall — crisp, never a grind." + pair("Superset 1","the push-up","45–60 sec") +
          (block === 0 ? " " + progressRule("8–10", cap) : ` RPE cap ${cap}.`), cap),
        core("push-up","Push-up",pairSets,[10, 10, 8, 8][block],
          "Full range with a straight line from head to heels; elevate your hands to scale the effort." +
          pair("Superset 1","the kettlebell deadlift","45–60 sec")),
        lift("lunge","DB reverse lunge",pairSets,8,
          "Step back and keep your front foot planted and heavy. Reps per side." + pair("Superset 2","the seated cable row","45–60 sec") +
          ` RPE cap ${cap}. Log load per hand.`, cap, true),
        lift("cable-row","Seated cable row",pairSets,[12, 10, 10, 8][block],
          "Use a comfortable neutral grip and pull to your ribs." + pair("Superset 2","the DB reverse lunge","45–60 sec") +
          ` RPE cap ${cap}.`, cap),
        {...item("farmer","Farmer carry",[3, 3, 2, 2][block],[60, 60, 60, 40][block],
          "One dumbbell in each hand. Walk tall with steady steps for the full distance. Rest 60–90 sec.","ft",true), cap},
        ...finishers(2, block)
      ]};
  }
  // Day 4: the week's treadmill session plus a short care circuit. The
  // walk's shape comes from the same table the Conditioning tab reads.
  if (block === 3) {
    return {...base, duration:35, warmup:"Start easy — the first minutes of the walk are the warm-up.",
      exercises:[
        item("treadmill-test","Treadmill test · 15 min at 4% incline",1,15,
          "Set the incline to 4% and walk at a comfortable-hard pace for 15 minutes in supportive shoes. Log the minutes here and write the distance in the session notes below.","min"),
        core("dead-bug","Dead bug",2,8,"Press your low back into the floor and extend the opposite arm and leg slowly. Reps per side. Rest 45–60 sec."),
        core("glute-bridge","Glute bridge",2,10,"Drive through your whole foot and squeeze at the top for a second. Rest 45–60 sec."),
        core("calf","Standing calf raise",2,8,"Gentle and slow, with support for balance. Use a partial range if your heel is tender, and stop if it irritates your heel. Rest 45–60 sec.")
      ]};
  }
  const plan = meganConditioningPlans(weekIndex).plans[0];
  return {...base, duration:plan[1] + 15, warmup:"Start easy — the first minutes of the walk are the warm-up.",
    exercises:[
      item("treadmill-walk",plan[0],1,plan[1],plan[3],"min"),
      core("dead-bug","Dead bug",2,8,"Press your low back into the floor and extend the opposite arm and leg slowly. Reps per side. Rest 45–60 sec."),
      core("glute-bridge","Glute bridge",2,10,"Drive through your whole foot and squeeze at the top for a second. Rest 45–60 sec."),
      core("calf","Standing calf raise",2,8,"Gentle and slow, with support for balance. Use a partial range if your heel is tender, and stop if it irritates your heel. Rest 45–60 sec.")
    ]};
}

// Definitions retained for reading workouts logged under any week of this
// program (stored swaps and earlier drafts render from this list).
const archivedExercises = [
  item("goblet-squat","Goblet squat",3,8,"","reps",true),
  item("db-rdl","DB Romanian deadlift",3,10,"","reps",true),
  item("db-bench","DB bench press",3,10,"","reps",true),
  item("hip-thrust","Hip thrust",2,12,"","reps",true),
  item("plank","Side plank",2,30,"","sec"),
  item("cable-chop","Half-kneeling cable chop",2,8,"","reps",true),
  item("dead-bug","Dead bug",2,8,""),
  item("row","Chest-supported DB row",3,10,"","reps",true),
  item("press","DB overhead press",3,8,"","reps",true),
  item("split-squat","Split squat",2,8,"","reps",true),
  item("pulldown","Cable lat pulldown",3,12,"","reps",true),
  item("cable-kickback","Cable glute kickback",2,12,"","reps",true),
  item("cable-rotation","Standing cable rotation",2,10,"","reps",true),
  item("pallof","Pallof press",2,10,"","reps",true),
  item("kb-deadlift","Kettlebell deadlift",3,10,"","reps",true),
  item("push-up","Push-up",3,10,""),
  item("lunge","DB reverse lunge",3,8,"","reps",true),
  item("cable-row","Seated cable row",3,12,"","reps",true),
  item("farmer","Farmer carry",3,60,"","ft",true),
  item("cable-lift","Cable lift",2,8,"","reps",true),
  item("rotation-reach","Side plank with rotation",2,20,"","sec"),
  item("treadmill-walk","Treadmill walk",1,20,"","min"),
  item("treadmill-test","Treadmill test · 15 min at 4% incline",1,15,"","min"),
  item("glute-bridge","Glute bridge",2,10,""),
  item("calf","Standing calf raise",2,8,""),
  item("benchmark-goblet","Benchmark · Goblet squat reps",1,10,"","reps",true),
  item("benchmark-thrust","Benchmark · Hip thrust top set",1,8,"","reps",true),
  item("benchmark-plank","Benchmark · Side plank hold",1,90,"","sec")
];

function journalExercises(week, day, record) {
  const planned = getSession(week, day, record).exercises;
  const present = new Set(planned.map(exercise => exercise.id));
  const savedIds = new Set(Object.keys(record.sets).map(key => key.split(":")[0]));
  return [...planned, ...archivedExercises.filter(exercise => savedIds.has(exercise.id) && !present.has(exercise.id))];
}

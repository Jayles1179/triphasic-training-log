const weeks = [
  {phase:"Eccentric", focus:"Build control with a five-second descent.", squat:[4,3,185,215], bench:[4,3,145,170], dead:[4,3,6], carry:100, run:20},
  {phase:"Eccentric", focus:"Keep the five-second descent as you adjust the load.", squat:[5,3,200,230], bench:[5,3,155,180], dead:[5,3,7], carry:100, run:25},
  {phase:"Isometric", focus:"Stay braced through a three-second pause.", squat:[4,3,200,230], bench:[4,3,155,180], dead:[4,3,7], carry:100, run:25},
  {phase:"Isometric", focus:"Work up to doubles you can control through the full pause.", squat:[5,2,215,245], bench:[5,2,170,190], dead:[4,3,7.5], carry:100, run:25},
  {phase:"Concentric", focus:"Accelerate every main-lift rep and rehearse the jumps.", squat:[4,3,200,215], bench:[4,3,145,155], dead:[4,3,7], carry:100, run:25},
  {phase:"French Contrast", focus:"Pair heavy squat doubles with explosive jumps.", squat:[3,2,230,245], bench:[4,3,155,170], dead:[4,2,7], carry:100, run:20},
  {phase:"Power", focus:"Progress the squat when all three contrast rounds stay crisp.", squat:[3,2,245,260], bench:[4,2,170,180], dead:[4,1,6], carry:100, run:20},
  {phase:"Power realization", focus:"Finish the Triphasic block with crisp, fast reps and no grinders.", squat:[4,2,215,230], bench:[4,2,155,170], dead:[4,2,6], carry:100, run:20},
  {phase:"Unload + retest", focus:"Use lighter loads and fewer reps per set. Retest your standing broad jump.", squat:[4,2,170,185], bench:[4,2,130,145], dead:[4,1,6], carry:100, run:20},
  {phase:"Hypertrophy", focus:"Build volume with controlled reps and room in reserve.", squat:[4,8,170,190], bench:[4,8,135,150], dead:[4,6,7], carry:100, run:20},
  {phase:"Hypertrophy", focus:"Add a little volume and keep the last set under the effort cap.", squat:[5,8,175,200], bench:[5,8,135,155], dead:[4,6,7.5], carry:100, run:25},
  {phase:"Hypertrophy", focus:"Consolidate volume before moving to heavier sets.", squat:[5,6,190,210], bench:[5,6,145,165], dead:[4,6,8], carry:100, run:25},
  {phase:"Strength", focus:"Build force with heavier, lower-rep working sets.", squat:[4,5,205,225], bench:[4,5,155,175], dead:[4,4,7], carry:100, run:20},
  {phase:"Strength", focus:"Keep every rep controlled as load increases.", squat:[5,4,215,235], bench:[5,4,165,185], dead:[5,3,8], carry:100, run:20},
  {phase:"Strength", focus:"Complete crisp triples and keep at least two reps in reserve.", squat:[5,3,225,245], bench:[5,3,175,190], dead:[4,3,8], carry:100, run:20},
  {phase:"Power", focus:"Reduce load and accelerate every rep.", squat:[4,3,185,205], bench:[4,3,140,160], dead:[4,2,6], carry:100, run:20},
  {phase:"Power", focus:"Use fast doubles to close the block. End each set while bar speed is still high.", squat:[5,2,195,215], bench:[5,2,145,165], dead:[5,2,7], carry:100, run:20}
];
const phases = [
  {name:"Tempo Strength", style:"tempo", start:0, end:2},
  {name:"Strength Capacity", style:"strength", start:2, end:4},
  {name:"Explosive Power", style:"power", start:4, end:8},
  {name:"Unloading", style:"unloading", start:8, end:9},
  {name:"Hypertrophy", style:"tempo", start:9, end:12},
  {name:"Strength", style:"strength", start:12, end:15},
  {name:"Power", style:"power", start:15, end:17}
];
const unloadWeek = 8;
// Program identity (v23): journal.js stamps every saved journal with this
// program's name and version, and shared modules read the optional globals
// below to stay program-agnostic. None of this touches session content.
const programMeta = {program:"triphasic", version:"v40"};
const benchmarkExerciseId = "broad-jump";
const isPowerWeek = week => (week>=4 && week<unloadWeek) || week>=15;
const legacyUnload = (week,record) => week===7 && (record?.finished || Object.keys(record?.sets ?? {}).length) &&
  (record.volumeVersion ?? 0)<3;
const days = [
  {name:"Squat & jump", when:"Monday", short:"Mon"},
  {name:"Press & pull", when:"Wednesday", short:"Wed"},
  {name:"Hinge & strongman", when:"Friday", short:"Fri"},
  {name:"Easy conditioning", when:"Saturday", short:"Sat"}
];
const lift = (id, name, [sets, target, low, high], detail, cap = 8) =>
  ({id, name, sets, target, low, high, detail, cap, unit:"reps", weighted:true});
const startingLoads = {
  lunge:"15–25 lb per hand", row:"25–40 lb per hand", press:"15–25 lb",
  face:"light cable load", pulldown:"light to moderate cable load", farmer:"35–50 lb per hand",
  "step-up":"bodyweight or 10–20 lb per hand", "p-db":"bodyweight or 10–15 lb per hand",
  "kb-swing":"a moderate-heavy bell you can swing crisply"
};
const deadliftStarts = [245,265,275,285,265,275,255,245,215,225,235,245,255,265,275,225,235];

const item = (id, name, sets, target, detail, unit = "reps", weighted = false) =>
  ({id, name, sets, target, detail, unit, weighted});
const benchmark = () => item("broad-jump","Standing broad jump",3,undefined,
  "One attempt per set. Rest 60 sec. Enter decimal feet (7.5 ft = 7 ft 6 in). Use the same surface and shoes for the retest.","ft");
const contrastDrills = [
  item("cmj","Countermovement jump",3,3,"Reset between jumps. Rest 20–30 sec before the next drill."),
  {...item("db-jump","Light DB squat jump",3,3,"10–15 lb per hand or bodyweight. Rest 20–30 sec before the next drill.","reps",true), low:10, high:15},
  item("assisted","Band-assisted vertical jump or pogos",3,3,"Use 3 assisted jumps with a secure, practiced setup or 4 low pogos. Rest 90 sec before the next round.")
];
// The first eight weeks keep every primary lift, power drill, and dose.
// Only one accessory slot per lifting day rotates, using the existing
// swap identities so its logged sets and PRs remain exercise-specific.
// The unload and the subsequent block deliberately remain unchanged.
const triphasicAccessoryRotation = {
  0: { id:"ring-row", keys:[null,"inverted-barbell-row","seated-cable-row","chest-supported-dumbbell-row"] },
  1: { id:"lunge", keys:[null,"dumbbell-split-squat","supported-reverse-lunge","low-dumbbell-step-up"] },
  2: { id:"pulldown", keys:[null,"pull-up","chin-up","single-arm-cable-pulldown"] }
};
function getSession(weekIndex, dayIndex, record) {
  const session = getBaseTriphasicSession(weekIndex,dayIndex,record);
  const rotation = triphasicAccessoryRotation[dayIndex];
  if (!rotation || weekIndex<0 || weekIndex>=8 || legacyUnload(weekIndex,record)) return session;
  const key = rotation.keys[Math.floor(weekIndex/2)];
  if (!key) return session;
  return {...session, exercises:session.exercises.map(exercise =>
    exercise.id===rotation.id ? {...exercise, plannedSwap:rotation.id+":"+key} : exercise)};
}
function getBaseTriphasicSession(weekIndex, dayIndex, record) {
  const n = weekIndex + 1;
  const oldUnload = legacyUnload(weekIndex,record);
  const w = weeks[oldUnload ? unloadWeek : weekIndex];
  const deload = weekIndex===unloadWeek || oldUnload;
  const contrast = n === 6 || n === 7 || n === 16 || n === 17;

  const tempo = n <= 2 ? "Lower 5 sec, then drive up." : n <= 4 ?
    "Lower for about 2 sec, pause 3 sec, then drive up." : isPowerWeek(weekIndex) && !deload ?
      "Control the descent and accelerate up." : n >= 10 && n <= 15 ?
        "Lower under control, then explode up." : "Lower under control and drive up smoothly.";
  const tempoWork = n <= 4;
  const mainCap = deload ? 6 : tempoWork || (n>=10 && n<=11) || n>=16 || n===8 ? 7 : 8;
  const mainLiftDetail = `${tempo} RPE cap ${mainCap}. Rest 90 sec.`;
  const tempoGuidance = "Aim for RPE 6–7. Add 5 lb total (2.5 lb per hand for dumbbells) only after a full-tempo set at RPE 6 or easier. Lower the weight if you shorten the tempo or exceed RPE 7. Log the weight, RPE, and reps that met the full tempo.";
  const base = {...days[dayIndex], optional:dayIndex === 3, focus:w.focus};
  const warmup = "5 min easy movement, then 3–5 progressively heavier warm-up sets for the main lift.";
  const squat = lift("squat","Back squat",w.squat,contrast ?
    `Normal descent. Start each round with ${w.squat[1]} squat reps. Rest 20–30 sec before jumping.` :
    mainLiftDetail, mainCap);
  const bench = lift("bench","Barbell bench press",w.bench,mainLiftDetail,mainCap);
  squat.fastWork = bench.fastWork = isPowerWeek(weekIndex);
  if (tempoWork) {
    squat.tempoGuidance = tempoGuidance;
    bench.tempoGuidance = tempoGuidance;
  }
  const primerLoads = {6:[195,205], 7:[205,215], 16:[165,175], 17:[175,185]};
  const primer = contrast ? {
    ...item("squat-primer","Back squat primer",1,2,"After your warm-up, perform one fast double at RPE 6 or less. Rest 90 sec before Round 1.","reps",true),
    low:primerLoads[n][0], high:primerLoads[n][1], cap:6
  } : null;
  const effort = deload ? 6 : isPowerWeek(weekIndex) ? 7 : 8;
  const supportReps = deload ? 6 : w.phase==="Hypertrophy" ? 10 : 8;
  const support = (id,name,reps,detail,perHand=false) => ({
    ...lift(id,name,[3,reps],detail + ` RPE cap ${effort}. Rest 60 sec.`,effort),
    perHand
  });
  const core = (id,name,seconds,detail) => item(id,name,2,seconds,detail + " Rest 45–60 sec.","sec");
  const qualityWork = n>=5 ? "Keep each rep smooth and leave at least 3 reps in reserve." : "Control the lowering phase.";
  const hamstrings = item("ham-curl","Stability-ball hamstring curl",3,deload ? 6 : 8,
    `${qualityWork} Keep hips steady and use a range you can control. Rest 60 sec.`);
  const inclinePress = support("incline-db","Incline DB bench press",supportReps,"Log load per hand.",true);
  const ringRow = item("ring-row","Ring row",3,supportReps,
    "Adjust your body angle to keep all reps controlled. Rest 60 sec.");
  const rotation = deload ? 20 : 25;
  if (dayIndex === 0) return {...base, duration:deload ? 55 : 70,
    warmup:n === 1 ? "5 min easy movement and a few practice jumps. Test before your squat ramp-up sets." : warmup,
    contrast, practice:n === 5,
    exercises:[...(n >= 10 && n <= 15 ? [item("cmj","Countermovement jump",n >= 13 ? 4 : 3,3,
        "Jump as high as you can on every rep and land softly. Rest 60 sec between sets so every jump stays fresh. Stop the exercise if your jump height clearly drops.")] : []),
      ...(n === 1 ? [benchmark()] : []),
      ...(n === 5 ? [
        item("p-cmj","Practice countermovement jump",2,2,"Easy efforts. Reset between jumps."),
        item("p-db","Practice DB squat jump",2,2,"Bodyweight or 10–15 lb per hand. Keep the landing quiet.","reps",true),
        item("p-pogos","Practice low pogos",2,4,"Keep the hops low. Rest 60 sec before repeating the practice sequence.")
      ] : []), ...(primer ? [primer] : []), squat, ...(contrast ? contrastDrills : []),
      hamstrings, inclinePress, ringRow,
      core("plank","Side plank",deload ? 20 : 30,"Hold per side."),
      item("calf","Standing calf raise",2,deload ? 8 : 12,"Bodyweight. Pause briefly at the top. Rest 45–60 sec.")]};
  if (dayIndex === 1) return {...base, duration:deload ? 50 : 65, warmup,
    exercises:[
      ...(n >= 10 ? [{...item("mb-throw","Medicine-ball wall throw",3,3,
        "Throw hard against a sturdy wall, retrieve the ball, and reset — every rep at max intent. Rest 60 sec.","reps",true), low:8, high:14}] : []),
      bench,
      support("row","Chest-supported DB row",supportReps,"Log load per hand.",true),
      support("lunge","DB reverse lunge",deload ? 4 : 6,"Reps per side. Log DB load per hand.",true),
      support("db-rdl","DB Romanian deadlift",supportReps,"Keep the dumbbells close and log load per hand.",true),
      core("rotation-reach","Side plank with rotation",rotation,"Reach under your torso slowly, then rotate open. Log seconds per side. Use a bent-knee setup if needed.")
    ]};
  if (dayIndex === 2) {
    const [sets,reps,cap] = w.dead;
    const deadlift = lift("deadlift","Deadlift",[sets,reps,deadliftStarts[oldUnload ? unloadWeek : weekIndex]],`Reset each rep on the floor. Target RPE ${[5,6].includes(n) ? "6–7" : deload ? "5–6" : cap}. Rest about 90 sec.`,cap);
    deadlift.fastWork = isPowerWeek(weekIndex);
    const sandbag = {...item("sandbag","Sandbag bear-hug carry",n >= 6 ? 2 : 3,deload ? 50 : 60,
      deload ? "100 lb for 50 ft. Rest 60 sec." :
      (n >= 3 && n <= 5 ? "100 lb for 50–75 ft. Option to use 150 lb for 40–50 ft if all 100 lb trips are steady." :
        "100 lb for 50–75 ft.") + " Rest 60 sec.","ft",true), low:w.carry};
    return {...base,duration:deload ? 55 : 70,
      warmup:deload ? "5 min easy movement and a few practice jumps. Retest before your deadlift ramp-up sets." : warmup,
      exercises:[...(deload || n === 17 ? [benchmark()] : []),deadlift,
        ...(n >= 13 && n <= 15 ? [item("kb-swing","Kettlebell swing",5,5,
          "Ballistic hinge: snap your hips and let the bell float to about chest height. Keep your back flat and your lats tight. Rest 60 sec. Stop the set if your swings slow down.","reps",true)] : []),
        support("step-up","Low step-up",deload ? 4 : 6,(deload ? "Use bodyweight. " : "") + "Reps per side. Lead with the working leg. Log load per hand.",true),
        support("press","Half-kneeling single-arm DB press",supportReps,"Reps per side. Log the weight of the working dumbbell."),
        support("pulldown","Cable lat pulldown",supportReps,"Use a comfortable grip."),
        sandbag,
        {...core("rotation-chop","Half-kneeling medicine-ball chop",rotation,"Move a light medicine ball diagonally with control. Log seconds per side."),
          weighted:true,perHand:false,perSide:false,low:5,medBall:true}
      ]};
  }
  // Day 4 is the week's conditioning session, recommended by the shared
  // engine (engine.js) from the week's phase and lifting volume. The main
  // block keeps the stable "run" id; a plan the user picked on this day is
  // stored in the record's swaps under the plan's key, exactly like an
  // exercise substitute, and wins over the week's primary plan. Records
  // logged before the engine existed carry no such key (or a Saturday
  // exercise swap, which activeExercises still applies) and get the
  // primary plan — their logged sets are untouched either way.
  const cond = recommendedConditioning(weekIndex);
  const chosen = cond.plans.find(plan => conditioningPlanKey(plan)===record?.swaps?.run)
    ?? cond.plans.find(plan => plan[0]===legacyConditioningPlanKeys[record?.swaps?.run])
    ?? cond.plans[0];
  return {...base,duration:chosen[1]+15,warmup:"Start with the first three movements, then settle into the session below.",
    conditioning:{reason:cond.reason, plans:cond.plans, chosen:conditioningPlanKey(chosen)},
    exercises:[
      item("walk-warmup","Brisk treadmill walk",1,5,"Gradually build pace.","min"),
      item("ankle-rock","Standing ankle rock",1,8,"Reps per side. Keep your heel down."),
      item("march","March in place",1,30,"Relax your arms and build a steady rhythm.","sec"),
      item("run",chosen[0],1,chosen[1],chosen[3],"min"),
      item("cooldown","Easy treadmill walk",1,5,"Cool down for 5 min.","min")]};
}


// Definitions retained for reading workouts logged before the current program.
const archivedExercises = [
  item("tibialis","Wall-supported shin raise",2,12,""),
  item("plank","Side plank",2,30,"","sec"),
  item("face","Cable face pull",2,12,"","reps",true),
  item("farmer","DB farmer carry",2,60,"","ft",true),
  item("dead-bug","Dead bug",2,6,""),
  item("press","Half-kneeling single-arm DB press",2,8,"","reps",true),
  item("pulldown","Cable lat pulldown",2,8,"","reps",true),
  item("lunge","DB reverse lunge",2,6,"","reps",true)
];

function journalExercises(week,day,record) {
  const planned = getSession(week,day,record).exercises;
  const present = new Set(planned.map(exercise=>exercise.id));
  const savedIds = new Set(Object.keys(record.sets).map(key=>key.split(":")[0]));
  return [...planned,...archivedExercises.filter(exercise=>savedIds.has(exercise.id) && !present.has(exercise.id))];
}

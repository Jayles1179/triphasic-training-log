const alternative = (name, note, options = {}) => ({name,note,...options});
const db = (name,note) => alternative(name,note,{weighted:true,perHand:true});
const body = (name,note) => alternative(name,note,{weighted:false});
// Performed-movement load semantics. A catalog option replaces the slot's
// exercise, so a single-implement movement must never inherit per-hand or
// per-side flags from the dumbbell or unilateral slot it lands on. Goblet
// squats use one dumbbell or kettlebell (bilateral, total load, reps); goblet
// lunges use one implement and stay genuinely unilateral. Medicine-ball
// lifts/chops use one ball, with a light authored starter and total load.
const performedMovementRules = {
  "Goblet squat": {weighted:true, perHand:false, perSide:false, unit:"reps"},
  "Paused goblet squat": {weighted:true, perHand:false, perSide:false, unit:"reps"},
  "Kettlebell goblet box squat": {weighted:true, perHand:false, perSide:false, unit:"reps"},
  "Goblet reverse lunge": {weighted:true, perHand:false, perSide:true},
  "Goblet lateral lunge": {weighted:true, perHand:false, perSide:true},
  "Goblet carry": {weighted:true, perHand:false},
  "Kettlebell goblet carry": {weighted:true, perHand:false},
  "Standing medicine-ball lift": {weighted:true, perHand:false, low:5, medBall:true},
  "Standing medicine-ball chop": {weighted:true, perHand:false, low:5, medBall:true},
  "Half-kneeling medicine-ball chop": {weighted:true, perHand:false, low:5, medBall:true}
};
const swaps = {
  // IGNITION strength-to-speed pairs. Grounded options never increase impact.
  "ig-squat":[alternative("Goblet squat","Use one light dumbbell, keep the prescribed reserve.",{weighted:true,perHand:false,perSide:false}),db("Dumbbell front squat","Log one dumbbell; keep at least two reps in reserve."),body("Bodyweight box squat","Use a stable bench.")],
  "ig-goblet":[db("Dumbbell front squat","Dumbbells at shoulders."),alternative("Kettlebell goblet box squat","Sit to a stable box.",{weighted:true,perHand:false,perSide:false,needs:"kettlebells"}),body("Bodyweight box squat","Use a stable bench.")],
  "ig-rdl":[db("Dumbbell Romanian deadlift","Log one dumbbell; controlled hinge."),alternative("Trap-bar deadlift","Light, controlled reps.",{weighted:true,perHand:false}),body("Hip hinge drill","No load.")],
  "ig-dbrdl":[alternative("Kettlebell deadlift","One light bell.",{weighted:true,perHand:false,needs:"kettlebells"}),db("Kickstand dumbbell RDL","Rear foot as kickstand."),body("Hip hinge drill","No load.")],
  "ig-bench":[db("Dumbbell bench press","Log one dumbbell."),db("Dumbbell floor press","Control the lowering."),body("Incline push-up","Hands on stable bench.")],
  "ig-dbbench":[db("Neutral-grip dumbbell bench press","Palms face each other."),db("Dumbbell floor press","Control the lowering."),body("Incline push-up","Hands on stable bench.")],
  "ig-box":[body("Sit-to-stand","Use a stable chair."),body("Supported squat","Hold a support."),body("Bodyweight squat","Comfortable range.")],
  "ig-bridge":[body("Staggered glute bridge","Keep hips level."),body("Hip hinge drill","No load."),body("Heel-dig bridge","Press heels down.")],
  "ig-incline":[body("Wall push-up","Higher hands, easy effort."),body("Counter push-up","Stable support."),body("High-incline push-up","Hands high.")],
  "ig-jump":[alternative("Squat to calf raise","No jump; stand briskly.",{weighted:false,plyo:false}),alternative("Snap-down to athletic stance","No flight.",{weighted:false,plyo:false}),alternative("Bodyweight squat","Control the range.",{weighted:false,plyo:false})],
  "ig-rise":[body("Bodyweight squat","Stand briskly, feet stay grounded."),body("Snap-down to athletic stance","Feet stay grounded."),body("Supported squat","Comfortable range.")],
  "ig-squat-easy":[body("Supported squat","Hold a support."),body("Sit-to-stand","Use a stable chair."),body("Bodyweight box squat","Smooth controlled reps.")],
  "ig-swing":[alternative("Broad hip snap","No load; reset every rep.",{weighted:false,perHand:false,powerLoad:false}),body("Hip hinge drill","No load; keep stance stable."),body("Glute bridge","Controlled floor alternative.")],
  "ig-snap":[body("Hip hinge drill","Grounded, brisk rise."),body("Glute bridge","Smooth hip extension."),body("Heel-dig bridge","Controlled hip extension.")],
  "ig-hinge-easy":[body("Glute bridge","Smooth reps."),body("Heel-dig bridge","Press heels down."),body("Staggered glute bridge","Hips level.")],
  "ig-throw":[alternative("Fast incline push-up","Hands stay on a stable bench.",{weighted:false,plyo:false}),alternative("Fast wall push-up","Hands stay on the wall.",{weighted:false,plyo:false}),alternative("Wall push-up","Controlled and comfortable.",{weighted:false,plyo:false})],
  "ig-fastpush":[body("Fast wall push-up","Hands stay on wall."),body("Fast knee push-up","Hands stay on floor."),body("Wall push-up","Controlled, easy.")],
  "ig-wall":[body("Counter push-up","Stable support; easy."),body("High-incline push-up","Higher support."),body("Incline push-up","Controlled lowering.")],
  "ig-lunge":[db("Dumbbell split squat","Log per hand and side."),db("Dumbbell step-up","Stable low step."),body("Supported reverse lunge","Hold a support.")],
  "ig-split":[body("Supported reverse lunge","Hold support."),body("Shallow supported split squat","Reduce range."),body("Supported low step-up","Stable low step.")],
  "ig-row":[db("Chest-supported dumbbell row","Log per hand."),alternative("Bench-supported dumbbell row","Log one dumbbell.",{weighted:true,perHand:false}),body("Prone W raise","No load.")],
  "ig-prone":[body("Prone T raise","Slow."),body("Prone Y raise","Small range."),body("Standing scapular retraction","No load.")],
  "ig-floor":[db("Dumbbell bench press","Use a stable bench."),db("Neutral-grip dumbbell bench press","Palms face each other."),body("Incline push-up","Hands on stable support.")],
  "ig-push":[body("Counter push-up","Stable support."),body("High-incline push-up","Hands high."),body("Incline push-up","Smooth and controlled.")],
  "ig-deadbug":[body("Heel tap dead bug","Keep low back still."),body("Bird dog","Reach slowly."),body("Supine alternating march","Ribs down.")]
,
  // ALLOY (hybrid strength + engine, 2026-12-13). Bodyweight fallback last in every list.
  "al-squat":[alternative("Goblet squat","One dumbbell or kettlebell at the chest; log its weight.",{weighted:true,perHand:false,perSide:false}),alternative("Barbell front squat","Same reps; a lighter load than your back squat.",{weighted:true,perHand:false}),body("Bodyweight box squat","Sit back to a box; stand tall.")],
  "al-goblet":[alternative("Dumbbell front squat","Two dumbbells on the shoulders; log one.",{weighted:true,perHand:true}),alternative("Kettlebell goblet box squat","Sit to a box each rep.",{weighted:true,perHand:false,perSide:false}),body("Bodyweight box squat","Sit back to a box; stand tall.")],
  "al-rdl":[db("Dumbbell Romanian deadlift","Log one dumbbell; hinge until the hamstrings stretch."),alternative("Trap-bar deadlift","Same reps; stand tall at the top.",{weighted:true,perHand:false}),body("Glute bridge","Squeeze at the top; ribs down.")],
  "al-dbrdl":[alternative("Kettlebell deadlift","One kettlebell between the feet.",{weighted:true,perHand:false}),db("Kickstand dumbbell RDL","Rear foot is a kickstand; log one dumbbell."),body("Glute bridge","Squeeze at the top; ribs down.")],
  "al-bench":[db("Dumbbell bench press","Log one dumbbell."),alternative("Barbell floor press","Lie on the floor; pause the elbows down.",{weighted:true,perHand:false}),body("Push-up","Hands on a bench if needed.")],
  "al-dbbench":[db("Neutral-grip dumbbell bench press","Palms face each other."),db("Dumbbell floor press","Pause the elbows on the floor."),body("Push-up","Hands on a bench if needed.")],
  "al-boxsquat":[body("Sit-to-stand","Use a chair; stand without using the hands."),body("Supported squat","Hold a counter for balance."),body("Wall sit","Hold for 20–30 seconds.")],
  "al-bridge":[body("Staggered glute bridge","One heel closer; keep hips level."),body("Hip hinge drill","Hands on hips; push them back."),body("Heel-dig bridge","Press the heels down.")],
  "al-incline":[body("Wall push-up","Hands high on a wall."),body("Counter push-up","Body in one line."),body("High-incline push-up","Use stable support.")],
  "al-boxjump":[alternative("Low box jump","Lower box; jump up, step down.",{weighted:false,plyo:true}),alternative("Bodyweight squat jump","Land quietly and hold.",{weighted:false,plyo:true}),alternative("Snap-down to athletic stance","Feet stay down.",{weighted:false,plyo:false})],
  "al-squatjump":[alternative("Low box jump","Jump up, step down.",{weighted:false,plyo:true}),alternative("Low pogos","Small, quick ankle hops.",{weighted:false,plyo:true}),alternative("Snap-down to athletic stance","Feet stay down.",{weighted:false,plyo:false})],
  "al-snapdown":[body("Squat to calf raise","No jump; fast rise."),body("Bodyweight squat","Stand up fast; sit down slow."),body("Fast standing march","Drive the knee; stay grounded.")],
  "al-march":[body("Seated fast march","Stay grounded."),body("Supported knee drive","Hold a support."),body("Standing controlled march","No jumping.")],
  "al-kbswing":[alternative("Dumbbell swing","Hold one dumbbell by the end.",{weighted:true,perHand:false}),alternative("Kettlebell high pull","Hip drive, high elbow.",{weighted:true,perHand:false}),body("Broad hip snap","Bodyweight hip hinge, snap to tall.")],
  "al-dbswing":[alternative("Kettlebell swing","Hike, snap the hips, float the bell.",{weighted:true,perHand:false}),alternative("Dumbbell hang high pull","Fast pull from the knees.",{weighted:true,perHand:false}),body("Broad hip snap","Bodyweight hip hinge, snap to tall.")],
  "al-mbpass":[alternative("Rotational med-ball throw","Side to the wall; throw from the hips.",{weighted:false,needs:"medBalls"}),body("Fast incline push-up","Hands on a bench; press away fast."),body("Standing fast arm drive","No ball.")],
  "al-plyopush":[body("Hand-release push-up","Lift the hands at the bottom."),body("Fast knee push-up","Press away fast."),body("Fast wall push-up","Press away from the wall fast.")],
  "al-revlunge":[db("Dumbbell split squat","Log per hand and per side."),db("Dumbbell step-up","Use a stable step."),body("Supported reverse lunge","Hold a support.")],
  "al-rfess":[db("Dumbbell split squat","Rear foot on the floor."),db("Dumbbell reverse lunge","Step back softly."),body("Supported split squat","Hold a support.")],
  "al-stepup":[db("Dumbbell lateral step-up","Step up sideways."),db("Dumbbell reverse lunge","Step back softly."),body("Supported low step-up","Use a stable step and support.")],
  "al-supported":[body("Supported reverse lunge","Hold a support."),body("Supported low step-up","Stable step."),body("Shallow supported split squat","Reduce the range.")],
  "al-sldl":[alternative("Kickstand dumbbell RDL","Rear foot as a kickstand.",{weighted:true,perHand:false}),alternative("Supported single-leg dumbbell RDL","Hold a support.",{weighted:true,perHand:false}),body("Single-leg glute bridge","Keep the hips level.")],
  "al-row":[alternative("Single-arm cable row","Use a cable.",{needs:"cables",weighted:true,perHand:false}),alternative("Bench-supported dumbbell row","One dumbbell; log each side.",{weighted:true,perHand:false}),body("Prone W raise","No load.")],
  "al-csrow":[db("Incline chest-supported dumbbell row","Use an incline bench."),db("Bent-over dumbbell row","Neutral spine."),body("Prone W raise","No load.")],
  "al-pulldown":[alternative("Neutral-grip pulldown","Use a cable.",{needs:"cables"}),alternative("Band pulldown","Anchor a band high.",{needs:"bands",weighted:false}),body("Prone Y raise","No load.")],
  "al-pullup":[body("Band-assisted pull-up","Use a band."),body("Chin-up","Stop before grinding."),body("Prone Y raise","No equipment.")],
  "al-prone":[body("Prone T raise","No load; move slowly."),body("Prone Y raise","Small range."),body("Standing scapular retraction","No load; stay tall.")],
  "al-pallof":[alternative("Band Pallof press","Anchor a band at chest height.",{needs:"bands"}),alternative("Half-kneeling cable Pallof press","Cable at chest height.",{needs:"cables"}),body("Dead bug","Keep the low back still.")],
  "al-deadbug":[body("Heel tap dead bug","Keep the low back steady."),body("Bird dog","Reach slowly."),body("Supine alternating march","Ribs down.")],
  "al-sideplank":[body("Bent-knee side plank","Hold per side."),body("Elevated side plank","Forearm on a bench."),body("Side plank with staggered feet","Control the trunk.")],
  "al-fin-carry":[alternative("Bike + farmer carry","0.3 mi bike, then the carry.",{weighted:false}),alternative("Run + suitcase carry","200 m run, then a one-hand carry each side.",{weighted:false}),body("Brisk walk + bodyweight squats","2 min brisk walk, 10 squats.")],
  "al-fin-lunge":[alternative("Step-ups + engine","1 min step-ups, 1 min engine.",{weighted:false}),alternative("Reverse lunges + engine","1 min reverse lunges, 1 min engine.",{weighted:false}),body("Bodyweight squats + brisk walk","1 min each.")],
  "al-fin-wallball":[alternative("Dumbbell thrusters + row","8 light thrusters, row the rest of the minute.",{weighted:false}),alternative("Goblet squat + push press + bike","8 reps, bike the rest of the minute.",{weighted:false}),body("Air squats + row","10 squats, row the rest of the minute.")],
  "al-fin-thruster":[alternative("Wall balls + row","8 wall balls, row the rest of the minute.",{weighted:false,needs:"medBalls"}),alternative("Goblet squat + push press + bike","8 reps, bike the rest of the minute.",{weighted:false}),body("Air squats + row","10 squats, row the rest of the minute.")],
// COBALT (stretch-focused muscle building, 2026-12-18). Every option keeps
// the deep, stretched position; bodyweight fallback last in every list.
  "co-squat":[alternative("Goblet squat","One dumbbell or kettlebell at the chest; sit all the way down.",{weighted:true,perHand:false,perSide:false}),alternative("Safety squat bar squat","Same depth and pause.",{weighted:true,perHand:false}),alternative("Barbell front squat","Lighter than your back squat; sit deep.",{weighted:true,perHand:false}),body("Bodyweight squat","Sit deep and pause at the bottom.")],
  "co-goblet":[db("Double dumbbell front squat","Two dumbbells on the shoulders; log one."),alternative("Kettlebell goblet box squat","Sit to a low box each rep.",{weighted:true,perHand:false,perSide:false,needs:"kettlebells"}),alternative("Dumbbell box squat","Sit to a low box; stand tall.",{weighted:true,perHand:false}),body("Bodyweight squat","Sit deep and pause at the bottom.")],
  "co-goblet-deep":[db("Double dumbbell front squat","Two dumbbells on the shoulders; log one."),db("Dumbbell split squat","Sink deep; log per hand and side."),alternative("Dumbbell box squat","Use a low box.",{weighted:true,perHand:false}),body("Bodyweight squat","Sit deep and pause at the bottom.")],
  "co-rdl":[db("Dumbbell Romanian deadlift","Log one dumbbell; hinge until the hamstrings stretch."),alternative("Kettlebell Romanian deadlift","One bell, both hands.",{weighted:true,perHand:false}),alternative("Good morning","Light bar; hinge until the hamstrings stretch.",{weighted:true,perHand:false}),body("Hip hinge drill","Push the hips back; pause in the stretch.")],
  "co-dbrdl":[alternative("Kettlebell Romanian deadlift","One bell, both hands.",{weighted:true,perHand:false,needs:"kettlebells"}),alternative("Kickstand dumbbell RDL","Rear foot is a kickstand; log one dumbbell.",{weighted:true,perHand:false}),alternative("Cable pull-through","Cable low between the feet; hinge back.",{weighted:true,perHand:false,needs:"cables"}),body("Hip hinge drill","Push the hips back; pause in the stretch.")],
  "co-dbbench":[db("Neutral-grip dumbbell bench press","Palms face each other; same deep lowering."),db("Incline DB bench press","Low incline; let the dumbbells sink."),alternative("Barbell bench press","Touch the chest and pause.",{weighted:true,perHand:false}),body("Push-up","Hands on two dumbbells or a bench edge to sink deeper.")],
  "co-incline-db":[db("Neutral-grip dumbbell bench press","Palms face each other."),alternative("Landmine press","Lower the bar to the shoulder.",{weighted:true,perHand:false}),alternative("Cable chest press","Let the arms reach back.",{weighted:true,perHand:false,needs:"cables"}),body("Decline push-up","Feet on a bench; chest sinks between the hands.")],
  "co-rfess":[db("Dumbbell split squat","Rear foot on the floor; sink deep."),db("Dumbbell reverse lunge","Step back long; front thigh stretches."),alternative("Goblet reverse lunge","One dumbbell at the chest.",{weighted:true,perHand:false}),body("Bodyweight split squat","Sink deep; pause at the bottom.")],
  "co-split":[db("Dumbbell reverse lunge","Step back long."),alternative("Goblet reverse lunge","One dumbbell at the chest.",{weighted:true,perHand:false}),db("Dumbbell step-up","Use a stable step."),body("Bodyweight split squat","Sink deep; pause at the bottom.")],
  "co-legcurl":[alternative("Single-leg dumbbell Romanian deadlift","Hold a support if you need it; hinge to the stretch.",{weighted:true,perHand:false}),alternative("Stability-ball hamstring curl","Hips up; let the legs straighten slowly.",{weighted:false,needs:"stabilityBall"}),body("Nordic curl negatives","Lower as slowly as you can; catch with the hands."),body("Slider hamstring curl","Hips up; slide the heels out slowly.")],
  "co-pullover":[alternative("Single-arm cable pulldown","Let the arm rise until the lat stretches.",{weighted:true,perHand:false,needs:"cables"}),db("Bent-over dumbbell row","Let the arms hang long at the bottom."),alternative("Band pulldown","Anchor a band high; arms reach up long.",{weighted:false,needs:"bands"}),body("Prone Y raise","No load; reach long.")],
  "co-pulldown":[alternative("Lat pulldown","Let the bar rise until the arms are long.",{weighted:true,perHand:false}),alternative("Single-arm cable pulldown","Let the arm rise until the lat stretches.",{weighted:true,perHand:false}),body("Band-assisted pull-up","Full hang at the bottom."),body("Prone Y raise","No load; reach long.")],
  "co-latpull":[alternative("Neutral-grip pulldown","Let the arms rise all the way.",{weighted:true,perHand:false}),alternative("Single-arm cable pulldown","Let the arm rise until the lat stretches.",{weighted:true,perHand:false}),alternative("Assisted pull-up","Full hang at the bottom.",{weighted:false,needs:"pullUp"}),body("Prone Y raise","No load; reach long.")],
  "co-chinup":[alternative("Lat pulldown","Let the bar rise until the arms are long.",{weighted:true,perHand:false,needs:"cables"}),body("Band-assisted pull-up","Full hang at the bottom."),body("Inverted row","Arms long at the bottom."),body("Prone Y raise","No load; reach long.")],
  "co-dbrow":[alternative("Bench-supported dumbbell row","One dumbbell; log each side.",{weighted:true,perHand:false}),db("Chest-supported dumbbell row","Arms hang long at the bottom."),alternative("Single-arm cable row","Let the shoulder reach forward.",{weighted:true,perHand:false,needs:"cables"}),body("Inverted row","Arms long at the bottom.")],
  "co-cablerow":[alternative("Single-arm cable row","Let the shoulder reach forward.",{weighted:true,perHand:false}),db("Chest-supported dumbbell row","Arms hang long at the bottom."),alternative("Bench-supported dumbbell row","One dumbbell; log each side.",{weighted:true,perHand:false}),body("Inverted row","Arms long at the bottom.")],
  "co-csrow":[db("Incline chest-supported dumbbell row","Arms hang long at the bottom."),db("Bent-over dumbbell row","Neutral spine; arms long at the bottom."),alternative("One-arm dumbbell row","Let the shoulder blade reach down.",{weighted:true,perHand:false}),body("Inverted row","Arms long at the bottom.")],
  "co-dips":[alternative("Close-grip bench press","Touch the chest and pause.",{weighted:true,perHand:false}),alternative("Dumbbell floor extension","Lower the dumbbell behind the head slowly.",{weighted:true,perHand:false}),body("Decline push-up","Feet on a bench; chest sinks between the hands."),body("Close-grip push-up","Elbows close; chest sinks between the hands.")],
  "co-cgpush":[alternative("Dumbbell floor extension","Lower the dumbbell behind the head slowly.",{weighted:true,perHand:false}),alternative("Band pushdown","Anchor a band high.",{weighted:false,needs:"bands"}),body("Hand-release push-up","Chest to the floor each rep."),body("Incline push-up","Hands on a bench; chest sinks between the hands.")],
  "co-cablelat":[db("Lateral raise","Lower slowly all the way down."),db("Rear-delt raise","Bend over; arms hang long."),db("Seated dumbbell overhead press","Lower the dumbbells to the shoulders."),body("Pike push-up","Hips high; lower the head between the hands.")],
  "co-latraise":[alternative("Cable lateral raise","Cable low and slightly behind you.",{weighted:true,perHand:false,needs:"cables"}),db("Rear-delt raise","Bend over; arms hang long."),db("Seated dumbbell overhead press","Lower the dumbbells to the shoulders."),body("Pike push-up","Hips high; lower the head between the hands.")],
  "co-calf":[alternative("Seated dumbbell calf raise","Dumbbell on the knees; heels sink low.",{weighted:true,perHand:false}),body("Bent-knee calf raise","Heels sink below the step; pause."),body("Supported single-leg calf raise","Heel sinks below the step; pause.")],
  "co-rollout":[body("Plank","Long body; ribs down."),body("Heel tap dead bug","Keep the low back still."),body("Dead bug","Keep the low back still.")],
  "co-deadbug":[body("Heel tap dead bug","Keep the low back steady."),body("Bird dog","Reach slowly."),body("Supine alternating march","Ribs down.")],
  "co-bwsquat":[body("Sit-to-stand","Use a chair; stand without the hands."),body("Supported squat","Hold a counter; sit deep."),body("Bodyweight box squat","Sit back to a box; stand tall.")],
  "co-bridge":[body("Staggered glute bridge","One heel closer; hips level."),body("Frog pump","Soles together; squeeze at the top."),body("Heel-dig bridge","Press the heels down.")],
  "co-incline":[body("Wall push-up","Hands high on a wall."),body("Counter push-up","Body in one line."),body("High-incline push-up","Use stable support.")],
  "co-proney":[body("Prone T raise","No load; move slowly."),body("Prone W raise","Squeeze gently."),body("Standing scapular retraction","No load; stay tall.")],
  "co-pronew":[body("Prone T raise","No load; move slowly."),body("Prone Y raise","Small range."),body("Standing scapular retraction","No load; stay tall.")],
  "co-pronet":[body("Prone W raise","Squeeze gently."),body("Prone Y raise","Small range."),body("Standing scapular retraction","No load; stay tall.")],
  "co-calf-bw":[body("Bent-knee calf raise","Hold a support; heels sink low."),body("Squat to calf raise","Rise onto the toes at the top."),body("Standing calf raise","Bodyweight on a step; hold a rail.")],
  "co-hingedrill":[body("Glute bridge","Squeeze at the top; ribs down."),body("Short-range hamstring walkout","Small steps; hips up."),body("Heel-dig bridge","Press the heels down.")],
  "co-supported":[body("Supported reverse lunge","Hold a support."),body("Supported low step-up","Stable step."),body("Shallow supported split squat","Reduce the range.")],
  "co-boxsquat":[body("Sit-to-stand","Use a chair; stand without the hands."),body("Supported squat","Hold a counter."),body("Wall sit","Hold for 20–30 seconds.")],
  "co-birddog":[body("Dead bug","Keep the low back still."),body("Heel tap dead bug","Keep the low back steady."),body("Supine alternating march","Ribs down.")],
// VISE (strength + isometric holds + balance, 2026-12-25). Holds keep a
// timed hold where they can; bodyweight fallback last in every list.
  "vi-slreach":[body("Lateral step and stick","Step sideways and hold the landing for 2 seconds."),body("Tandem stance reach","One foot in front of the other."),body("Supported single-leg balance reach","Fingertip on a wall or rail."),alternative("Supported single-leg stance","Hold a support; stand on one leg.",{weighted:false,unit:"sec/side",target:20})],
  "vi-slreach-sup":[body("Tandem stance reach","One foot in front of the other."),body("Lateral step and stick","Step sideways and hold the landing for 2 seconds."),alternative("Supported single-leg stance","Hold a support; stand on one leg.",{weighted:false,unit:"sec/side",target:20})],
  "vi-tandem":[body("Single-leg balance reach","Reach without touching down."),body("Diagonal step and stick","Step on a diagonal and hold the landing for 2 seconds."),alternative("Supported single-leg stance","Hold a support; stand on one leg.",{weighted:false,unit:"sec/side",target:20})],
  "vi-crossreach":[body("Diagonal step and stick","Step on a diagonal and hold the landing for 2 seconds."),body("Tandem stance reach","One foot in front of the other."),alternative("Supported single-leg stance","Hold a support; stand on one leg.",{weighted:false,unit:"sec/side",target:20})],
  "vi-stance":[alternative("Supported single-leg balance reach","Fingertip on a wall or rail.",{weighted:false,unit:"reps/side",target:5}),alternative("Tandem stance reach","Near a wall or counter.",{weighted:false,unit:"reps/side",target:5}),alternative("Standing controlled march","Hold a support; lift one knee slowly and pause.",{weighted:false,unit:"reps/side",target:8})],
  "vi-squat":[alternative("Goblet squat","One dumbbell or kettlebell at the chest; same 1-second pause.",{weighted:true,perHand:false,perSide:false}),alternative("Safety squat bar squat","Same pause at the bottom.",{weighted:true,perHand:false}),alternative("Barbell front squat","Lighter than your back squat; same pause.",{weighted:true,perHand:false}),body("Bodyweight box squat","Sit to a box, pause, stand tall.")],
  "vi-goblet":[db("Dumbbell front squat","Two dumbbells on the shoulders; log one."),alternative("Dumbbell box squat","One dumbbell at the chest; pause on the box.",{weighted:true,perHand:false}),alternative("Kettlebell goblet box squat","Sit to a low box each rep.",{weighted:true,perHand:false,perSide:false,needs:"kettlebells"}),body("Bodyweight box squat","Sit to a box, pause, stand tall.")],
  "vi-rdl":[db("Dumbbell Romanian deadlift","Log one dumbbell; same pause in the stretch."),alternative("Kettlebell Romanian deadlift","One bell, both hands.",{weighted:true,perHand:false,needs:"kettlebells"}),alternative("Good morning","Light bar; hinge until the hamstrings stretch.",{weighted:true,perHand:false}),body("Hip hinge drill","Push the hips back; pause in the stretch.")],
  "vi-dbrdl":[alternative("Kickstand dumbbell RDL","Rear foot is a kickstand; log one dumbbell.",{weighted:true,perHand:false}),alternative("Kettlebell Romanian deadlift","One bell, both hands.",{weighted:true,perHand:false,needs:"kettlebells"}),alternative("Cable pull-through","Cable low between the feet; hinge back.",{weighted:true,perHand:false,needs:"cables"}),body("Hip hinge drill","Push the hips back; pause in the stretch.")],
  "vi-bench":[db("Dumbbell bench press","Log one dumbbell; pause beside the chest."),db("Neutral-grip dumbbell bench press","Palms face each other."),db("Dumbbell floor press","Pause the elbows on the floor."),body("Push-up","Hands on a bench if needed; pause just above the floor.")],
  "vi-dbbench":[db("Neutral-grip dumbbell bench press","Palms face each other."),db("Dumbbell floor press","Pause the elbows on the floor."),alternative("Landmine press","Lower the bar to the shoulder and pause.",{weighted:true,perHand:false}),body("Push-up","Hands on a bench if needed; pause just above the floor.")],
  "vi-sitstand":[body("Bodyweight box squat","Sit back to a box; stand tall."),body("Supported squat","Hold a counter; small range."),alternative("Wall sit","A high seat; easy hold.",{weighted:false,unit:"sec",target:30})],
  "vi-bridge":[body("Staggered glute bridge","One heel closer; hips level."),body("Heel-dig bridge","Press the heels down."),body("Frog pump","Soles together; squeeze at the top.")],
  "vi-incline":[body("Wall push-up","Hands high on a wall."),body("Counter push-up","Body in one line."),body("High-incline push-up","Use stable support.")],
  "vi-split":[db("Dumbbell reverse lunge","Step back; pause at the bottom."),alternative("Goblet reverse lunge","One dumbbell at the chest.",{weighted:true,perHand:false}),db("Dumbbell step-up","Use a stable step."),body("Bodyweight split squat","Pause at the bottom.")],
  "vi-rfess":[db("Dumbbell split squat","Rear foot on the floor; pause at the bottom."),db("Dumbbell reverse lunge","Step back; pause at the bottom."),alternative("Goblet reverse lunge","One dumbbell at the chest.",{weighted:true,perHand:false}),body("Bodyweight split squat","Pause at the bottom.")],
  "vi-stepup":[db("Low dumbbell step-up","A lower step."),db("Dumbbell lateral step-up","Step up from the side."),db("Dumbbell reverse lunge","Step back; pause at the bottom."),body("Step-up","Bodyweight; stand tall on top.")],
  "vi-sldl":[alternative("Supported single-leg dumbbell RDL","Free hand on a support.",{weighted:true,perHand:false}),alternative("Kickstand dumbbell RDL","Rear foot is a kickstand; log one dumbbell.",{weighted:true,perHand:false}),body("Single-leg glute bridge","Hips level; pause at the top."),body("Single-leg Romanian deadlift","Bodyweight; reach the hands toward the floor.")],
  "vi-sldl-sup":[alternative("Kickstand dumbbell RDL","Rear foot is a kickstand; log one dumbbell.",{weighted:true,perHand:false}),alternative("Cable pull-through","Cable low between the feet; hinge back.",{weighted:true,perHand:false,needs:"cables"}),body("Single-leg glute bridge","Hips level; pause at the top."),body("Hip hinge drill","Push the hips back; pause in the stretch.")],
  "vi-dbrow":[alternative("Bench-supported dumbbell row","One dumbbell; log each side.",{weighted:true,perHand:false}),db("Chest-supported dumbbell row","Squeeze at the top."),alternative("Single-arm cable row","Squeeze at the ribs.",{weighted:true,perHand:false,needs:"cables"}),body("Inverted row","Pause at the top.")],
  "vi-csrow":[db("Incline chest-supported dumbbell row","Squeeze at the top."),db("Bent-over dumbbell row","Flat back; squeeze at the top."),alternative("Band row","Anchor the band at chest height.",{weighted:false,needs:"bands"}),body("Inverted row","Pause at the top.")],
  "vi-bodrow":[db("Chest-supported dumbbell row","Squeeze at the top."),db("Incline chest-supported dumbbell row","Squeeze at the top."),alternative("Band row","Anchor the band at chest height.",{weighted:false,needs:"bands"}),body("Inverted row","Pause at the top.")],
  "vi-pulldown":[alternative("Lat pulldown","Squeeze at the upper chest.",{weighted:true,perHand:false}),alternative("Single-arm cable row","Squeeze at the ribs.",{weighted:true,perHand:false}),alternative("Band pulldown","Anchor a band high.",{weighted:false,needs:"bands"}),body("Inverted row","Pause at the top.")],
  "vi-cablerow":[alternative("Single-arm cable row","Squeeze at the ribs.",{weighted:true,perHand:false}),db("Chest-supported dumbbell row","Squeeze at the top."),alternative("Bench-supported dumbbell row","One dumbbell; log each side.",{weighted:true,perHand:false}),body("Inverted row","Pause at the top.")],
  "vi-plank":[alternative("Side plank","Stack the hips; breathe.",{weighted:false,unit:"sec/side",perSide:true,target:20}),alternative("Paused dead bug","Hold each reach for 2 seconds.",{weighted:false,unit:"reps/side",perSide:true,target:6}),alternative("Bent-knee side plank","Knees bent; hips stacked.",{weighted:false,unit:"sec/side",perSide:true,target:20})],
  "vi-farmer":[alternative("Suitcase carry","One heavy dumbbell; walk tall and level.",{weighted:false,unit:"sec/side",perSide:true,target:30}),alternative("Double dumbbell front-rack carry","Dumbbells at the shoulders; walk tall.",{weighted:false}),alternative("Suitcase hold","Stand still; squeeze the handle hard.",{weighted:false,unit:"sec/side",perSide:true,target:30}),body("Plank","No dumbbells? Hold a plank instead.")],
  "vi-suitcase":[body("Suitcase carry","Walk slowly; stay level."),body("Light suitcase carry","A lighter dumbbell; stay level."),body("Side plank","Stack the hips; breathe.")],
  "vi-wallsit":[alternative("Suitcase hold","Heavy dumbbell; squeeze the handle hard the whole time — a grip hold instead of a leg hold.",{weighted:false,unit:"sec/side",perSide:true,target:45}),alternative("Side plank","Stack the hips; breathe.",{weighted:false,unit:"sec/side",perSide:true,target:30}),alternative("Plank","Forearms down; breathe.",{weighted:false,target:45})],
  "vi-supported":[body("Supported low step-up","Stable step."),body("Shallow supported split squat","Reduce the range."),body("Supported step-up","Hold a rail.")],
  "vi-wallpush":[body("Counter push-up","Body in one line."),body("High-incline push-up","Use stable support."),body("Incline push-up","Hands on a bench.")],
  "vi-birddog":[body("Dead bug","Keep the low back still."),body("Heel tap dead bug","Keep the low back steady."),body("Supine alternating march","Ribs down.")],
  "vi-lowstep":[body("Supported step-up","Hold a rail."),body("Low step-up","Stable step."),body("Supported split squat","Small range.")],
  "vi-pronew":[body("Prone T raise","No load; move slowly."),body("Prone Y raise","Small range."),body("Standing scapular retraction","No load; stay tall.")],
  "vi-proney":[body("Prone T raise","No load; move slowly."),body("Prone W raise","Squeeze gently."),body("Standing scapular retraction","No load; stay tall.")],
  "vi-deadbug":[body("Heel tap dead bug","Keep the low back steady."),body("Bird dog","Reach slowly."),body("Supine alternating march","Ribs down.")],
  "vi-stagbridge":[alternative("Glute bridge","Both feet; hold the top for 2 seconds.",{weighted:false,perSide:false,unit:"reps",target:10}),alternative("Heel-dig bridge","Press the heels down.",{weighted:false,perSide:false,unit:"reps",target:10}),body("Single-leg bridge, shorter range","Small range; hips level.")],
  "vi-sideplank-bk":[body("Side plank with staggered feet","Feet staggered; hips stacked."),body("Elevated side plank","Forearm on a bench."),alternative("Dead bug","Keep the low back still.",{weighted:false,unit:"reps/side",target:6})],
// TIME UNDER TENSION (REC-TUT-001). Substitution first, bodyweight fallback last.
  "tut-goblet":[alternative("Box squat","Sit to a box at the same tempo; log the dumbbell.",{weighted:true,perHand:false}),alternative("Dumbbell front squat","Two dumbbells on the shoulders; log one.",{weighted:true,perHand:true}),body("Bodyweight box squat","Sit back to a box; stand tall at tempo.")],
  "tut-dbbench":[db("Dumbbell floor press","Pause the elbows on the floor at tempo."),db("Neutral-grip dumbbell bench press","Palms face each other."),body("Push-up","Hands on a bench if needed; keep the tempo.")],
  "tut-revlunge":[body("Supported split squat","Use support for balance; same tempo."),db("Dumbbell split squat","Log per hand and per side."),body("Supported reverse lunge","Hold a support.")],
  "tut-kneelpress":[alternative("Seated dumbbell overhead press","Stay tall; log one dumbbell.",{weighted:true,perHand:false}),alternative("Standing one-arm dumbbell press","Brace; log one dumbbell.",{weighted:true,perHand:false}),body("Single-arm wall press","Use gentle pressure at tempo.")],
  "tut-calf":[body("Supported single-leg calf raise","Full stretch, two-second squeeze, per side."),body("Bent-knee calf raise","Bent knee; pause top and bottom."),body("Squat to calf raise","Rise onto the toes at the top; hold a rail if needed.")],
  "tut-deadbug":[body("Heel tap dead bug","Keep the low back steady."),body("Bird dog","Reach slowly at tempo."),body("Supine alternating march","Ribs down.")],
  "tut-dbrdl":[alternative("Kettlebell Romanian deadlift","One bell, both hands; same tempo.",{weighted:true,perHand:false}),db("Kickstand dumbbell RDL","Rear foot is a kickstand; log one dumbbell."),body("Glute bridge","Squeeze at the top; ribs down.")],
  "tut-csrow":[alternative("Band row","Anchor a band; pull to ribs at tempo.",{weighted:false,needs:"bands"}),db("Incline chest-supported dumbbell row","Use an incline bench."),body("Prone W raise","No load; move slowly.")],
  "tut-hipthrust":[body("Glute bridge","Two-second lockout squeeze."),body("Staggered glute bridge","One heel closer; keep hips level."),body("Single-leg glute bridge","Drive through heel, per side.")],
  "tut-pulldown":[body("Band-assisted pull-up","Use a band; control the way down."),alternative("Neutral-grip pulldown","Use a cable.",{needs:"cables",weighted:true,perHand:false}),body("Prone Y raise","No load; small range.")],
  "tut-slider":[body("Stability-ball hamstring curl","Hips high; slide out slow."),body("Hamstring walkout","Small controlled steps."),body("Glute bridge","Keep ribs down.")],
  "tut-carry":[alternative("Dumbbell suitcase carry","One hand, walk tall; log the dumbbell.",{weighted:true,perHand:false}),alternative("Suitcase march","One weight; march in place for time.",{weighted:true,perHand:false}),body("Steady brisk walk","No load; walk tall for the full time.")],
  "tut-split":[body("Bodyweight split squat","Same tempo, no load."),db("Dumbbell reverse lunge","Step back softly."),body("Supported split squat","Use support for balance.")],
  "tut-incline":[body("Counter push-up","Body in one line; keep the tempo."),body("Wall push-up","Higher hand position."),body("High-incline push-up","Use stable support.")],
  "tut-row":[alternative("Seated cable row","Use a cable; pull to ribs at tempo.",{needs:"cables",weighted:true,perHand:false}),alternative("Bench-supported dumbbell row","One dumbbell; log each side.",{weighted:true,perHand:false}),body("Prone single-arm W raise","No load; controlled reps.")],
  "tut-latraise":[alternative("Cable lateral raise","Cable across the body; slow lower.",{needs:"cables",weighted:true,perHand:false}),db("Lateral raise","Lighter dumbbells; slower lower."),body("Standing scapular retraction","No load; stay tall.")],
  "tut-pushdown":[alternative("Band pushdown","Anchor a band high; slow return.",{weighted:false,needs:"bands"}),body("Incline push-up","Elbows tucked; keep the tempo."),body("Counter push-up","Body in one line.")],
  "tut-pallof":[alternative("Band Pallof press","Anchor a band at chest height.",{weighted:false,needs:"bands"}),alternative("Half-kneeling cable Pallof press","Cable at chest height.",{needs:"cables",weighted:true,perHand:false}),body("Dead bug","Keep the low back still.")],
  "fp-split":[db("Dumbbell reverse lunge","Log per hand and per side."),db("Low dumbbell step-up","Use a stable step."),body("Supported split squat","Use support for balance.")],
  "fp-slrdl":[alternative("Supported single-leg dumbbell RDL","Use a stable support; log the single dumbbell.",{weighted:true,perHand:false}),db("Kickstand dumbbell RDL","Use the rear foot for balance."),body("Single-leg glute bridge","Drive through heel.")],
  "fp-kickstand":[db("Dumbbell kickstand RDL, shorter range","Reduce the range."),alternative("Supported single-leg dumbbell RDL","Use support.",{weighted:true,perHand:false}),body("Single-leg glute bridge","Keep hips level.")],
  "fp-dbbench":[db("Dumbbell floor press","Keep elbows controlled."),db("Neutral-grip dumbbell bench press","Keep wrists stacked."),body("Incline push-up","Elevate hands as needed.")],
  "fp-step":[db("Dumbbell reverse lunge","Log per side."),db("Dumbbell split squat","Stay balanced."),body("Supported low step-up","Use stable step and support.")],
  "fp-reverse":[db("Dumbbell split squat","Control depth."),db("Low dumbbell step-up","Use a stable step."),body("Supported reverse lunge","Use hand support.")],
  "fp-lateral":[alternative("Goblet lateral lunge","One dumbbell; log total load.",{weighted:true,perHand:false}),alternative("Dumbbell lateral step-up","One dumbbell; log total load.",{weighted:true,perHand:false}),body("Supported lateral lunge","Use stable support.")],
  "fp-prone":[body("Prone T raise","No load; move slowly."),body("Prone Y raise","Use a small range."),body("Standing scapular retraction","No load; stay tall.")],
  "fp-row":[alternative("Bench-supported dumbbell row","One dumbbell; log each side.",{weighted:true,perHand:false}),alternative("Single-arm cable row","Use a cable.",{needs:"cables",weighted:true,perHand:false}),body("Prone single-arm W raise","No load; controlled reps.")],
  "fp-csrow":[db("Incline chest-supported dumbbell row","Use an incline bench."),db("Bent-over dumbbell row","Keep spine neutral."),body("Prone W raise","No load.")],
  "fp-pulldown":[alternative("Neutral-grip pulldown","Use cable.",{needs:"cables"}),alternative("Band pulldown","Secure a band.",{needs:"bands",weighted:false}),body("Prone Y raise","No load.")],
  "fp-pullup":[body("Assisted pull-up","Use assistance."),body("Chin-up","Stop before grinding."),body("Prone Y raise","No equipment.")],
  "fp-kneelpress":[alternative("Standing one-arm dumbbell press","Brace; log one dumbbell."),alternative("Seated single-arm dumbbell press","Stay tall."),body("Single-arm wall press","Use gentle pressure.")],
  "fp-slider":[body("Hamstring walkout","Small controlled steps."),alternative("Stability-ball hamstring curl","Use ball if available.",{weighted:false,needs:"stabilityBall"}),body("Glute bridge","Keep ribs down.")],
  "fp-walkout":[body("Glute bridge","Control hips."),body("Short-range hamstring walkout","Small steps."),body("Heel-dig bridge","Press heels down.")],
  "fp-carry":[alternative("Suitcase march","One weight; count distance or use a measured short lane."),alternative("Single-arm front rack carry","Walk tall."),alternative("Light suitcase carry","Reduce load.")],
  "fp-pallof":[alternative("Half-kneeling cable Pallof press","Cable at chest height.",{needs:"cables"}),alternative("Band Pallof press","Use a securely anchored band.",{weighted:false,needs:"bands"}),body("Quadruped shoulder reach","Keep trunk steady.")],
  "fp-deadbug":[body("Heel tap dead bug","Keep low back steady."),body("Bird dog","Reach slowly."),body("Supine alternating march","Keep ribs down.")],
  "fp-side":[body("Bent-knee side plank","Hold per side."),body("Elevated side plank","Use stable bench."),body("Side plank with staggered feet","Control trunk.")],
  "fp-supported":[body("Supported reverse lunge","Use hand support."),body("Supported low step-up","Stable step."),body("Shallow supported split squat","Reduce range.")],
  "fp-bridge":[body("Staggered glute bridge","Keep pelvis level."),body("Single-leg bridge, shorter range","Control hips."),body("Supported hip extension","Use support.")],
  "fp-incline":[body("Wall push-up","Higher hand position."),body("High-incline push-up","Use stable support."),body("Counter push-up","Keep body aligned.")],
  "fp-balance":[body("Supported single-leg stance","No hopping."),body("Supported toe tap","Slow and steady."),body("Tandem stance reach","Stay grounded.")],
  "fp-march":[body("Seated fast march","Stay grounded."),body("Supported knee drive","No hopping."),body("Standing controlled march","No jumping.")],
  "fp-jump":[body("Low vertical jump and stick","Land quietly."),alternative("Squat to calf raise","No jump.",{weighted:false,plyo:false}),alternative("Snap-down to athletic stance","Feet stay grounded.",{weighted:false,plyo:false})],
  "fp-bound":[body("Short lateral bound and stick","Two per side."),alternative("Lateral step and stick","No jump.",{weighted:false,plyo:false}),alternative("Supported lateral weight shift","Stay grounded.",{weighted:false,plyo:false})],
  "fp-hop":[body("Small two-foot line hop","Quiet landing."),body("Lateral step and stick","No jump.",{plyo:false}),alternative("Diagonal step and stick","No jump.",{weighted:false,plyo:false})],
  "fp-slam":[alternative("Tall-kneeling medicine-ball slam","Light slam-rated ball.",{weighted:false,needs:"medBalls"}),body("Standing fast arm drive","No ball."),body("Fast standing march","No jump.")],
  "ham-curl":[
    alternative("Slider hamstring curl","Keep hips up and control the extension.",{weighted:false,style:"tempo"}),
    body("Hamstring walkout","Take short steps out and back. Count one out-and-back as a rep."),
    body("Prone band hamstring curl","Use a light band and move through a comfortable range.")
  ],
  "incline-db":[
    db("Flat dumbbell bench press","Use a comfortable grip and log load per hand."),
    alternative("Dumbbell floor press","Lower with control and pause gently.",{weighted:true,perHand:true,style:"tempo"}),
    alternative("Push-up","Raise your hands to scale the effort.",{weighted:false,style:"power"})
  ],
  "ring-row":[
    body("Inverted barbell row","Set the bar securely and adjust your foot position."),
    db("Chest-supported dumbbell row","Log load per hand."),
    alternative("Seated cable row","Use a comfortable grip and controlled reps.",{weighted:true})
  ],
  "db-rdl":[
    alternative("Barbell Romanian deadlift","Log total barbell weight."),
    db("Dumbbell kickstand Romanian deadlift","Log reps per side and load per hand."),
    alternative("Kettlebell Romanian deadlift","Log total kettlebell weight.")
  ],
  "rotation-reach":[
    body("Bent-knee side plank reach-through","Move slowly and log seconds per side."),
    body("Quadruped reach-through","Keep hips steady and log seconds per side."),
    body("Half-kneeling thoracic rotation","Rotate gently and log seconds per side.")
  ],
  "rotation-chop":[
    alternative("Standing medicine-ball chop","Use a light ball and log seconds per side.",{weighted:true,perHand:false,low:5,medBall:true}),
    body("Half-kneeling cable chop","Use a light load and log seconds per side."),
    body("Split-stance cross-body reach","Move with control and log seconds per side."),
    alternative("Standing medicine-ball lift","Use a light ball, low to high, with control. Log seconds per side.",{weighted:true,perHand:false,low:5,medBall:true})
  ],
  bench:[
    alternative("Flat dumbbell bench press","Use a flat bench and a comfortable grip.",{weighted:true,perHand:true,starterFactor:.23,repOffset:1}),
    alternative("Dumbbell floor press","Pause gently with the upper arms on the floor.",{weighted:true,perHand:true,starterFactor:.20,repOffset:1,style:"tempo"}),
    alternative("Push-up","Raise or lower your hands until the reps match the effort target.",{weighted:false,repOffset:2,style:"power"})
  ],
  squat:[
    alternative("Safety squat bar squat","Use the rack safeties. Log total weight including the bar.",{starterFactor:.8,style:"tempo"}),
    alternative("Barbell front squat","Use a comfortable rack position and an upright torso.",{starterFactor:.65,style:"tempo"}),
    alternative("Goblet squat","Hold one dumbbell at your chest and log its total weight.",{weighted:true,perHand:false,perSide:false,starterFactor:.2,repOffset:2,style:"power"}),
    alternative("Double dumbbell front squat","Hold one dumbbell at each shoulder.",{weighted:true,perHand:true,style:"power"})
  ],
  deadlift:[
    alternative("Hex-bar deadlift","Reset each rep on the floor. Log total weight including the bar.",{starterFactor:.85}),
    alternative("Dumbbell deadlift","Keep the dumbbells close. Reset at the bottom of each rep.",{weighted:true,perHand:true,starterFactor:.18,repOffset:2,style:"power"}),
    alternative("Barbell block pull","Use stable blocks to shorten the pull. Reset between reps.",{starterFactor:.75,style:"tempo"}),
    alternative("Barbell Romanian deadlift","Hinge under control and stop where you can keep your back steady.",{cue:"Keep the day’s effort target. Rest about 90 sec.",style:"tempo"})
  ],
  lunge:[
    db("Dumbbell split squat","Keep both feet planted and log reps per side."),
    db("Low dumbbell step-up","Use a stable step and log reps per side."),
    body("Supported reverse lunge","Use light hand support and log reps per side.")
  ],
  plank:[
    body("Bent-knee side plank","Hold each side with knees bent."),
    body("Elevated side plank","Place your forearm on a stable bench and hold each side."),
    alternative("Suitcase hold","Hold one dumbbell at your side. Log seconds per side.",{weighted:true})
  ],
  calf:[
    body("Supported single-leg calf raise","Use support for balance. Log reps per side."),
    body("Bent-knee calf raise","Keep a small knee bend throughout."),
    alternative("Seated dumbbell calf raise","Rest one dumbbell across the working thigh. Log reps per side.",{weighted:true})
  ],
  tibialis:[
    body("Seated toe raise","Keep heels down and lift your toes."),
    body("Standing toe raise with support","Hold a stable surface and keep your heels down."),
    body("Heel walk","Take one short step per prescribed rep.")
  ],
  row:[
    alternative("Seated cable row","Use a comfortable neutral grip."),
    alternative("Single-arm dumbbell row","Brace on the bench and log reps per side."),
    body("Ring row","Change your body angle to adjust the effort.")
  ],
  press:[
    alternative("Standing single-arm dumbbell press","Brace and log reps per side."),
    db("Seated dumbbell overhead press","Use a comfortable grip and controlled range."),
    alternative("Half-kneeling single-arm cable press","Choose a comfortable pressing angle and log reps per side.")
  ],
  face:[
    db("Chest-supported dumbbell reverse fly","Use light weights and keep the motion controlled."),
    alternative("Cable reverse fly","Lead with your elbows and use a light setting."),
    body("Prone W raise","Lie face down and lightly lift your arms into a W.")
  ],
  pulldown:[
    body("Pull-up","Use a manageable grip and assistance if needed."),
    body("Chin-up","Use foot assistance as needed to keep reps controlled."),
    alternative("Single-arm cable pulldown","Kneel or sit securely. Log reps per side.")
  ],
  sandbag:[
    alternative("Kettlebell goblet carry","Use one bell from your 20–70 lb set and log its full weight.",{weighted:true,perHand:false,starterFactor:.5}),
    alternative("Goblet carry","Hold one dumbbell at your chest and log its full weight.",{weighted:true,perHand:false,starterFactor:.5}),
    alternative("Double dumbbell front-rack carry","Hold a dumbbell at each shoulder.",{weighted:true,perHand:true,starterFactor:.35}),
    alternative("Sandbag front-load carry","Support the sandbag in the crooks of both arms and log bag weight.",{starterFactor:1})
  ],
  farmer:[
    alternative("Dumbbell suitcase carry","Carry one dumbbell. Log distance per side."),
    alternative("Sandbag bear-hug carry","Hug the bag close and log the bag weight."),
    db("Double dumbbell front-rack carry","Keep the dumbbells at shoulder height.")
  ],
  "step-up":[
    db("Dumbbell split squat","Use a controlled range and log reps per side."),
    body("Supported step-up","Use hand support on a stable low step. Log reps per side."),
    alternative("Goblet reverse lunge","Hold one dumbbell at your chest and log reps per side.",{weighted:true,perHand:false,perSide:true})
  ],
  "dead-bug":[
    body("Stability-ball dead bug","Press opposite hand and thigh into the ball as you extend the other arm and leg."),
    body("Heel tap","Keep your ribs down. Log reps per side."),
    body("Bird dog","Reach opposite arm and leg. Log reps per side."),
    body("Supine alternating march","Lift one foot at a time while keeping your pelvis steady. Log reps per side.")
  ],
  "broad-jump":[
    alternative("Standing vertical jump","Measure jump height in inches using the same setup for future vertical-jump tests.",{weighted:false,unit:"in"}),
    alternative("Seated medicine-ball chest pass","Use open space and measure throw distance in inches.",{weighted:false,unit:"in"}),
    alternative("Standing medicine-ball scoop toss","Use open space and measure throw distance in inches.",{weighted:false,unit:"in"})
  ],
  cmj:[
    body("Bodyweight squat jump","Pause briefly before each jump."),
    body("Low box jump","Use a stable low box and step down between reps."),
    body("Fast squat to calf raise","Accelerate up without leaving the floor.")
  ],
  "db-jump":[
    body("Bodyweight squat jump","Reset between jumps and land softly."),
    body("Medicine-ball scoop toss","Use an open area and a light ball."),
    body("Fast squat to calf raise","Drive up quickly without jumping.")
  ],
  assisted:[
    body("Low pogos","Stay tall and use short, quiet contacts.",{target:4}),
    body("Quick low line hops","Keep contacts short and the hop height low."),
    body("Quick heel raises","Lift and lower the heels quickly while staying on the floor.")
  ],
  "mb-throw":[
    alternative("Explosive cable press","Press the handle out as fast as you can and control the return.",{weighted:true}),
    alternative("Plyo push-up","Push hard enough that your hands leave the floor or the surface.",{weighted:false,style:"power"}),
    alternative("Medicine-ball overhead throw","Throw the ball up and back overhead against a sturdy wall, then retrieve and reset.",{weighted:true})
  ],
  "kb-swing":[
    alternative("Barbell speed deadlift","Use about 55–60% of that day's deadlift load and pull every rep as fast as you can.",{weighted:true}),
    alternative("Kettlebell high pull","Swing the bell up to about shoulder height, leading with the elbow. Log the bell weight.",{weighted:true}),
    alternative("Dumbbell swing","Hinge and swing one dumbbell to about chest height. Log its full weight.",{weighted:true})
  ],
  // Megan's program (v1): every alternative below is feet-planted and
  // low-impact — her catalog never offers impact work.
  "goblet-squat":[
    alternative("Double dumbbell front squat","Hold one dumbbell at each shoulder and log load per hand.",{weighted:true,perHand:true}),
    alternative("Barbell front squat","Use a comfortable rack position and an upright torso. Log total weight.",{weighted:true}),
    db("Dumbbell squat to a bench","Sit back to touch the bench lightly, then stand tall.")
  ],
  "db-bench":[
    alternative("Barbell bench press","Use the full bar and log total weight.",{weighted:true}),
    alternative("Dumbbell floor press","Pause gently with the upper arms on the floor.",{weighted:true,perHand:true}),
    alternative("Cable chest press","Press both handles evenly from the cable machine.",{weighted:true})
  ],
  "hip-thrust":[
    alternative("Barbell glute bridge","Bar across your hips, feet flat, drive up and pause at the top.",{weighted:true}),
    body("Glute bridge","Drive through your whole foot and squeeze at the top."),
    body("Frog pump","Soles together, knees out; small, controlled reps. A light dumbbell is optional.")
  ],
  "kb-deadlift":[
    alternative("Dumbbell deadlift","Keep the dumbbells close and reset at the bottom of each rep.",{weighted:true,perHand:true}),
    alternative("Barbell deadlift","Reset each rep on the floor. Log total weight including the bar.",{weighted:true}),
    alternative("Kettlebell Romanian deadlift","Hinge under control and log the bell weight.",{weighted:true}),
    alternative("Kettlebell swing","Feet stay planted; snap your hips and let the bell float to chest height. Return to deadlifts if your heel complains.",{weighted:true})
  ],
  "split-squat":[
    db("Dumbbell reverse lunge","Step back under control and log reps per side."),
    body("Supported split squat","Use light hand support and keep both feet planted."),
    db("Low dumbbell step-up","Use a stable low step and log reps per side.")
  ],
  "push-up":[
    alternative("Cable chest press","Press both handles evenly from the cable machine.",{weighted:true}),
    db("Dumbbell floor press","Pause gently with the upper arms on the floor."),
    body("Incline push-up","Hands on a bench or counter; scale the angle until the reps match the effort target.")
  ],
  "cable-row":[
    db("Chest-supported dumbbell row","Log load per hand."),
    alternative("Single-arm cable row","Brace with the free hand and log reps per side.",{weighted:true}),
    body("Ring row","Change your body angle to adjust the effort.")
  ],
  "cable-kickback":[
    alternative("Cable pull-through","Hinge and drive the handle through with your glutes.",{weighted:true}),
    body("Glute bridge","Drive through your whole foot and squeeze at the top."),
    body("Prone glute squeeze","Lie face down and lift one leg at a time through a small, controlled range.")
  ],
  "cable-chop":[
    alternative("Half-kneeling cable lift","Low-to-high across your body, trunk doing the turning.",{weighted:true}),
    alternative("Standing medicine-ball chop","Use a light ball and move with control. Log reps per side.",{weighted:true,perHand:false,low:5,medBall:true}),
    body("Half-kneeling thoracic rotation","Rotate gently without load. Log reps per side.")
  ],
  "cable-rotation":[
    alternative("Pallof press","Press straight out and resist the turn. Log reps per side.",{weighted:true}),
    alternative("Half-kneeling cable rotation","Rotate through your trunk with your hips still.",{weighted:true}),
    body("Standing trunk rotation","No load; rotate gently through a comfortable range. Log reps per side.")
  ],
  "cable-lift":[
    alternative("Half-kneeling cable chop","High-to-low across your body with control.",{weighted:true}),
    alternative("Standing medicine-ball lift","Use a light ball, low to high, with control. Log reps per side.",{weighted:true,perHand:false,low:5,medBall:true}),
    body("Split-stance cross-body reach","Move with control and log reps per side.")
  ],
  pallof:[
    alternative("Standing cable rotation","Rotate through your trunk with your feet planted. Log reps per side.",{weighted:true}),
    alternative("Half-kneeling pallof press","Half-kneeling for a steadier base. Log reps per side.",{weighted:true}),
    body("Dead bug","Press your low back into the floor and extend slowly. Log reps per side.")
  ],
  "glute-bridge":[
    alternative("Hip thrust","Upper back on the bench, load across your hips.",{weighted:true}),
    body("Single-leg glute bridge","One foot planted; keep your pelvis level. Log reps per side."),
    body("Frog pump","Soles together, knees out; small, controlled reps.")
  ],
  "walk-warmup":[
    body("Easy treadmill walk","Gradually increase pace."),
    body("Easy incline treadmill walk","Start on a gentle grade and build pace gradually."),
    body("Easy walk outdoors","Use a comfortable, flat route.")
  ],
  "ankle-rock":[
    body("Seated ankle dorsiflexion","Bring your toes toward your shins. Log reps per side."),
    body("Half-kneeling ankle rock","Gently move your knee forward with the heel down. Log reps per side."),
    body("Supported ankle circles","Keep the motion easy. Log reps per side.")
  ],
  march:[
    body("Seated march","Alternate lifting your feet at an easy rhythm."),
    body("Side steps","Step side to side at an easy pace."),
    body("Low alternating step taps","Tap a low step while staying upright.")
  ],
  run:[
    body("Easy incline treadmill walk","Hold a conversational effort at an 8–12% grade."),
    body("Brisk treadmill walk","Keep a conversational pace on a flat belt."),
    body("Easy outdoor run–walk","Alternate easy jogging and walking for the prescribed duration.")
  ],
  cooldown:[
    body("Slow treadmill walk","Gradually let your breathing settle."),
    body("Gentle treadmill walk","Slow the belt gradually and let your breathing settle."),
    body("Relaxed outdoor walk","Walk at an easy pace until your breathing settles.")
  ],
  // RPE template (v2): in-session Alternatives for every lifting exercise
  // the template can deploy. The equipment profile still sets the DEFAULT
  // exercise; this fold is the in-the-moment override. Every list carries
  // its bodyweight fallback even when the profile has the fancier gear —
  // no dumbbells at hand must never strand the trainee. Each variation
  // logs under its own key ("rpe-squat:goblet-squat") and keeps its own
  // load history and %-engine calibration, like every other program.
  // Options are untagged (style-neutral): the template's tiers, not week
  // styles, drive its ordering, so the authored order always shows.
  "rpe-squat":[
    alternative("Goblet squat","Hold one dumbbell or kettlebell at your chest and log its total weight. First time: set 1 is a feeler at about RPE 5.",{weighted:true,perHand:false,perSide:false,repOffset:3}),
    alternative("Dumbbell box squat","Sit back to touch the bench lightly, then stand tall. Log the total weight held at your chest.",{weighted:true,perSide:false,repOffset:3}),
    alternative("Bodyweight box squat","Sit back to a bench or chair and stand tall, arms reaching forward.",{weighted:false,perSide:false,repOffset:5})
  ],
  "rpe-bench":[
    alternative("Dumbbell bench press","Use a flat bench and a comfortable grip; log load per hand. First time: set 1 is a feeler at about RPE 5.",{weighted:true,perHand:true,perSide:false,repOffset:1}),
    alternative("Decline push-up","Feet on a bench or step, hands on the floor. Scale the height until the reps match the effort target.",{weighted:false,perSide:false,repOffset:3}),
    alternative("Push-up","Raise or lower your hands until the reps match the effort target.",{weighted:false,perSide:false,repOffset:5})
  ],
  "rpe-bb-press":[
    alternative("Dumbbell overhead press","Press both dumbbells together; log load per hand.",{weighted:true,perHand:true,perSide:false}),
    alternative("Pike push-up","Hips high, press the floor away until your arms straighten.",{weighted:false,perSide:false,repOffset:2})
  ],
  "rpe-deadlift":[
    alternative("Dumbbell deadlift","Keep the dumbbells close and reset at the bottom of each rep; log load per hand. A heavy kettlebell held with both hands works too.",{weighted:true,perHand:true,perSide:false,repOffset:4}),
    alternative("Cable pull-through","Hinge and drive the handle through with your glutes.",{weighted:true,perSide:false,repOffset:6}),
    alternative("Glute bridge","Drive through your whole foot and squeeze at the top.",{weighted:false,perSide:false,repOffset:6})
  ],
  "rpe-db-rdl":[
    alternative("Dumbbell deadlift","Keep the dumbbells close and reset at the bottom of each rep; log load per hand.",{weighted:true,perHand:true,perSide:false}),
    alternative("Cable pull-through","Hinge and drive the handle through with your glutes.",{weighted:true,perSide:false,repOffset:2}),
    alternative("Glute bridge","Drive through your whole foot and squeeze at the top.",{weighted:false,perSide:false,repOffset:2})
  ],
  "rpe-db-row":[
    alternative("Chest-supported dumbbell row","Lie face down on an incline bench; log load per hand.",{weighted:true,perHand:true,perSide:false}),
    alternative("Band row","Anchor the band at chest height and row to the ribs.",{weighted:true,perSide:false,repOffset:2}),
    alternative("Inverted row","Set a bar at hip height, body straight, pull your chest to the bar.",{weighted:false,perSide:false})
  ],
  "rpe-cs-row":[
    alternative("One-arm dumbbell row","Brace on the bench and log reps per side.",{weighted:true,perSide:true}),
    alternative("Band row","Anchor the band at chest height and row to the ribs.",{weighted:true,perSide:false,repOffset:2}),
    alternative("Inverted row","Set a bar at hip height, body straight, pull your chest to the bar.",{weighted:false,perSide:false})
  ],
  "rpe-farmer":[
    alternative("Suitcase carry","Carry one dumbbell at your side, tall posture, full grip; log the distance per side and switch hands each trip.",{weighted:true,perSide:true}),
    alternative("Dead bug","Low back stays glued down; exhale as the limbs extend. Log reps per side.",{weighted:false,perSide:true,target:8,unit:"reps"})
  ],
  "rpe-pulldown":[
    alternative("Pull-up","Full hang to chin over the bar. Stop 2 reps shy of failure and log the reps you did.",{weighted:false,perSide:false,repOffset:-2,needs:"pullUp"}),
    alternative("Chin-up","Palms facing you, full hang to chin over the bar. Stop 2 reps shy of failure and log the reps you did.",{weighted:false,perSide:false,repOffset:-2,needs:"pullUp"}),
    alternative("Band row","Anchor the band at chest height and row to the ribs.",{weighted:true,perSide:false}),
    alternative("Dumbbell pullover","One dumbbell, arms nearly straight, lower behind your head and pull back over your chest.",{weighted:true,perSide:false}),
    alternative("Inverted row","Set a bar at hip height, body straight, pull your chest to the bar.",{weighted:false,perSide:false,repOffset:-2})
  ],
  "rpe-db-pullover":[
    alternative("Pull-up","Full hang to chin over the bar. Stop 2 reps shy of failure and log the reps you did.",{weighted:false,perSide:false,repOffset:-2,needs:"pullUp"}),
    alternative("Chin-up","Palms facing you, full hang to chin over the bar. Stop 2 reps shy of failure and log the reps you did.",{weighted:false,perSide:false,repOffset:-2,needs:"pullUp"}),
    alternative("Cable lat pulldown","Full stretch at the top, bar to the upper chest.",{weighted:true,perSide:false}),
    alternative("Band row","Anchor the band at chest height and row to the ribs.",{weighted:true,perSide:false}),
    alternative("Inverted row","Set a bar at hip height, body straight, pull your chest to the bar.",{weighted:false,perSide:false,repOffset:-2})
  ],
  "rpe-pull-up":[
    alternative("Chin-up","Palms facing you, full hang to chin over the bar. Stop 2 reps shy of failure and log the reps you did.",{weighted:false,perSide:false}),
    alternative("Band row","Anchor the band at chest height and row to the ribs.",{weighted:true,perSide:false,repOffset:2}),
    alternative("Inverted row","Set a bar at hip height, body straight, pull your chest to the bar.",{weighted:false,perSide:false})
  ],
  "rpe-pallof":[
    alternative("Band Pallof press","Anchor the band at chest height; brace hard, ribs down, no rotation.",{weighted:true,perSide:true}),
    alternative("Dead bug","Low back stays glued down; exhale as the limbs extend.",{weighted:false,perSide:true})
  ],
  "rpe-band-pallof":[
    alternative("Pallof press","Cable at chest height; brace hard, ribs down, no rotation.",{weighted:true,perSide:true}),
    alternative("Dead bug","Low back stays glued down; exhale as the limbs extend.",{weighted:false,perSide:true})
  ],
  "rpe-band-row":[
    alternative("Pull-up","Full hang to chin over the bar. Stop 2 reps shy of failure and log the reps you did.",{weighted:false,perSide:false,repOffset:-2,needs:"pullUp"}),
    alternative("Chin-up","Palms facing you, full hang to chin over the bar. Stop 2 reps shy of failure and log the reps you did.",{weighted:false,perSide:false,repOffset:-2,needs:"pullUp"}),
    alternative("One-arm dumbbell row","Brace on the bench and log reps per side.",{weighted:true,perSide:true,repOffset:-2}),
    alternative("Chest-supported dumbbell row","Lie face down on an incline bench; log load per hand.",{weighted:true,perHand:true,perSide:false,repOffset:-2}),
    alternative("Inverted row","Set a bar at hip height, body straight, pull your chest to the bar.",{weighted:false,perSide:false,repOffset:-2})
  ],
  "rpe-split-squat":[
    alternative("Dumbbell box squat","Sit back to touch the bench lightly, then stand tall. Hold a dumbbell in each hand; log load per hand.",{weighted:true,perHand:true,perSide:false}),
    alternative("Bodyweight split squat","Both feet planted, hands free for balance. Log reps per side.",{weighted:false,perSide:true})
  ],
  "rpe-goblet-squat":[
    alternative("Back squat","The barbell version — straight sets, full rest. Log total weight including the bar.",{weighted:true,perSide:false,repOffset:-3}),
    alternative("Dumbbell box squat","Sit back to touch the bench lightly, then stand tall. Log the total weight held at your chest.",{weighted:true,perSide:false}),
    alternative("Bodyweight box squat","Sit back to a bench or chair and stand tall, arms reaching forward.",{weighted:false,perSide:false,repOffset:2})
  ],
  "rpe-db-bench":[
    alternative("Barbell bench press","The barbell version — log total weight including the bar.",{weighted:true,perSide:false,repOffset:-3}),
    alternative("Decline push-up","Feet on a bench or step, hands on the floor.",{weighted:false,perSide:false,repOffset:2}),
    alternative("Push-up","Raise or lower your hands until the reps match the effort target.",{weighted:false,perSide:false,repOffset:4})
  ],
  "rpe-cable-row":[
    alternative("One-arm dumbbell row","Brace on the bench and log reps per side.",{weighted:true,perSide:true,repOffset:-2}),
    alternative("Band row","Anchor the band at chest height and row to the ribs.",{weighted:true,perSide:false}),
    alternative("Inverted row","Set a bar at hip height, body straight, pull your chest to the bar.",{weighted:false,perSide:false,repOffset:-2})
  ],
  "rpe-db-press":[
    alternative("Barbell overhead press","The barbell version — log total weight including the bar.",{weighted:true,perSide:false,repOffset:-2}),
    alternative("Pike push-up","Hips high, press the floor away until your arms straighten.",{weighted:false,perSide:false})
  ],
  "rpe-db-deadlift":[
    alternative("Barbell deadlift","The barbell version — reset each rep on the floor. Log total weight including the bar.",{weighted:true,perSide:false,repOffset:-4}),
    alternative("Cable pull-through","Hinge and drive the handle through with your glutes.",{weighted:true,perSide:false,repOffset:2}),
    alternative("Glute bridge","Drive through your whole foot and squeeze at the top.",{weighted:false,perSide:false,repOffset:2})
  ],
  "rpe-glute-bridge":[
    alternative("Dumbbell deadlift","Keep the dumbbells close and reset at the bottom of each rep; log load per hand.",{weighted:true,perHand:true,perSide:false,target:8}),
    alternative("Cable pull-through","Hinge and drive the handle through with your glutes.",{weighted:true,perSide:false,target:10}),
    alternative("Single-leg glute bridge","One foot planted; keep your pelvis level. Log reps per side.",{weighted:false,perSide:true})
  ],
  "rpe-dead-bug":[
    alternative("Pallof press","Cable at chest height; brace hard, ribs down, no rotation.",{weighted:true,perSide:true,target:10}),
    alternative("Band Pallof press","Anchor the band at chest height; brace hard, ribs down, no rotation.",{weighted:true,perSide:true,target:10}),
    alternative("Bird dog","On all fours, reach one arm and the opposite leg long; keep the pelvis still. Log reps per side.",{weighted:false,perSide:true})
  ],
  "rpe-inverted-row":[
    alternative("Pull-up","Full hang to chin over the bar. Stop 2 reps shy of failure and log the reps you did.",{weighted:false,perSide:false,needs:"pullUp"}),
    alternative("Chin-up","Palms facing you, full hang to chin over the bar. Stop 2 reps shy of failure and log the reps you did.",{weighted:false,perSide:false,needs:"pullUp"}),
    alternative("One-arm dumbbell row","Brace on the bench and log reps per side.",{weighted:true,perSide:true,target:8}),
    alternative("Band row","Anchor the band at chest height and row to the ribs.",{weighted:true,perSide:false,target:10}),
    alternative("Prone Y raise","Face down on the floor or a bench, thumbs up, lift the arms into a Y and squeeze the shoulder blades.",{weighted:false,perSide:false,target:10})
  ],
  "rpe-db-box-squat":[
    alternative("Goblet squat","Hold one dumbbell or kettlebell at your chest and log its total weight.",{weighted:true,perHand:false,perSide:false}),
    alternative("Bodyweight box squat","Sit back to a bench or chair and stand tall, arms reaching forward.",{weighted:false,perSide:false,repOffset:2})
  ],
  "rpe-push-up":[
    alternative("Dumbbell bench press","Use a flat bench and a comfortable grip; log load per hand.",{weighted:true,perHand:true,perSide:false,target:8,cap:6}),
    alternative("Decline push-up","Feet on a bench or step, hands on the floor.",{weighted:false,perSide:false,target:10})
  ],
  "rpe-bw-box-squat":[
    alternative("Goblet squat","Hold one dumbbell or kettlebell at your chest and log its total weight.",{weighted:true,perHand:false,perSide:false,target:8,cap:6}),
    alternative("Dumbbell box squat","Sit back to touch the bench lightly, then stand tall. Log the total weight held at your chest.",{weighted:true,perSide:false,target:8,cap:6}),
    alternative("Bodyweight squat","No box — sit between your heels as deep as your ankles allow, chest tall.",{weighted:false,perSide:false,target:10})
  ],
  "rpe-incline-push-up":[
    alternative("Dumbbell bench press","Use a flat bench and a comfortable grip; log load per hand.",{weighted:true,perHand:true,perSide:false,target:8,cap:6}),
    alternative("Push-up","On the floor; raise your hands on a step to scale the effort back up.",{weighted:false,perSide:false})
  ],
  "rpe-pull-through":[
    alternative("Band pull-through","Anchor the band low behind you and hinge against it.",{weighted:true,perSide:false}),
    alternative("Dumbbell deadlift","Keep the dumbbells close and reset at the bottom of each rep; log load per hand.",{weighted:true,perHand:true,perSide:false,repOffset:-2}),
    alternative("Glute bridge","Drive through your whole foot and squeeze at the top.",{weighted:false,perSide:false})
  ],
  "rpe-band-pull-through":[
    alternative("Cable pull-through","Hinge and drive the handle through with your glutes.",{weighted:true,perSide:false}),
    alternative("Dumbbell deadlift","Keep the dumbbells close and reset at the bottom of each rep; log load per hand.",{weighted:true,perHand:true,perSide:false,repOffset:-2}),
    alternative("Glute bridge","Drive through your whole foot and squeeze at the top.",{weighted:false,perSide:false})
  ],
  "rpe-band-push-up":[
    alternative("Dumbbell bench press","Use a flat bench and a comfortable grip; log load per hand.",{weighted:true,perHand:true,perSide:false,target:8,cap:6}),
    alternative("Push-up","No band — raise or lower your hands until the reps match the effort target.",{weighted:false,perSide:false,target:12})
  ],
  "rpe-band-pull-apart":[
    alternative("Cable face pull","Rope to the forehead, elbows high, knuckles back.",{weighted:true,perSide:false}),
    alternative("Inverted row","Set a bar at hip height, body straight, pull your chest to the bar.",{weighted:false,perSide:false,target:8})
  ],
  // Athlete template (program-athlete.js): every deployable lifting
  // exercise carries 2–3 alternatives with a bodyweight fallback always
  // present, and each variation keeps its own load history under the
  // slot's key. The Olympic rows follow the design: a dumbbell
  // derivative, a bodyweight power option, and a med-ball throw gated
  // on the medBalls tick. The barbell Olympic versions also sit in the
  // dumbbell derivatives' folds — that is where they wait for Novice
  // and Intermediate profiles, whose deployed opener is the derivative.
  "ath-hang-clean":[
    db("Dumbbell hang clean","Dumbbell derivative — same hang positions, one bell per hand."),
    body("Broad jump","Bodyweight power — the jump replaces the pull when no bar work is on."),
    alternative("Med-ball chest throw","Medicine balls — throw hard; power without the bar.",{weighted:false,needs:"medBalls"})
  ],
  "ath-bk-clean":[
    db("Dumbbell hang clean","Dumbbell derivative — same below-knee positions, one bell per hand."),
    body("Broad jump","Bodyweight power — the jump replaces the pull when no bar work is on."),
    alternative("Med-ball chest throw","Medicine balls — throw hard; power without the bar.",{weighted:false,needs:"medBalls"})
  ],
  "ath-power-clean":[
    db("Dumbbell hang clean","Dumbbell derivative — back to the hang when the floor pull is off today."),
    body("Broad jump","Bodyweight power — the jump replaces the pull when no bar work is on."),
    alternative("Med-ball chest throw","Medicine balls — throw hard; power without the bar.",{weighted:false,needs:"medBalls"})
  ],
  "ath-db-hang-clean":[
    alternative("Hang power clean","The barbell version — it waits here until the positions are grooved.",{weighted:true,perSide:false}),
    body("Broad jump","Bodyweight power — the jump replaces the pull when no bar work is on."),
    alternative("Med-ball chest throw","Medicine balls — throw hard; power without the bar.",{weighted:false,needs:"medBalls"})
  ],
  "ath-tall-clean":[
    db("Dumbbell hang clean","Dumbbell derivative — drill the same tall positions with bells."),
    alternative("Med-ball chest throw","Medicine balls — throw hard; power without the bar.",{weighted:false,needs:"medBalls"}),
    body("Bodyweight box squat","Bodyweight — no equipment at all.")
  ],
  "ath-hang-snatch":[
    alternative("Dumbbell snatch","Dumbbell derivative — one bell, punched overhead.",{weighted:true,perSide:false}),
    body("Broad jump","Bodyweight power — the jump replaces the pull when no bar work is on."),
    alternative("Med-ball chest throw","Medicine balls — throw hard; power without the bar.",{weighted:false,needs:"medBalls"})
  ],
  "ath-db-snatch":[
    alternative("Hang power snatch","The barbell version — it waits here until the positions are grooved.",{weighted:true,perSide:false}),
    body("Broad jump","Bodyweight power — the jump replaces the pull when no bar work is on."),
    alternative("Med-ball chest throw","Medicine balls — throw hard; power without the bar.",{weighted:false,needs:"medBalls"})
  ],
  "ath-snatch-drill":[
    alternative("Tall clean drill","Same drill family — tall position, shrug, pull under.",{weighted:true,perSide:false}),
    alternative("Med-ball chest throw","Medicine balls — throw hard; power without the bar.",{weighted:false,needs:"medBalls"}),
    body("Bodyweight box squat","Bodyweight — no equipment at all.")
  ],
  "ath-push-press":[
    db("Dumbbell push press","Dumbbell derivative — dip, drive, press out."),
    alternative("Barbell overhead press","Strict barbell press — no leg drive.",{weighted:true,perSide:false}),
    body("Push-up","Bodyweight — no equipment at all.")
  ],
  "ath-push-jerk":[
    db("Dumbbell push press","Dumbbell derivative — dip, drive, press out."),
    alternative("Push press","Back a step — the Block 1 version, no re-bend catch.",{weighted:true,perSide:false}),
    body("Push-up","Bodyweight — no equipment at all.")
  ],
  "ath-db-push-press":[
    alternative("Push press","The barbell version — it waits here until the positions are grooved.",{weighted:true,perSide:false}),
    db("Dumbbell overhead press","Strict dumbbell press — no leg drive."),
    body("Push-up","Bodyweight — no equipment at all.")
  ],
  "ath-broad-jump":[
    alternative("Med-ball chest throw","Medicine balls — throw hard; power without the jump.",{weighted:false,needs:"medBalls"}),
    alternative("Goblet squat","One dumbbell or kettlebell at the chest — strength instead of jumps today.",{weighted:true,perHand:false,perSide:false}),
    body("Bodyweight box squat","Bodyweight — no equipment at all.")
  ],
  "ath-box-jump":[
    alternative("Med-ball chest throw","Medicine balls — throw hard; power without the jump.",{weighted:false,needs:"medBalls"}),
    alternative("Goblet squat","One dumbbell or kettlebell at the chest — strength instead of jumps today.",{weighted:true,perHand:false,perSide:false}),
    body("Bodyweight box squat","Bodyweight — no equipment at all.")
  ],
  // The v9 power block: throws, primers and the LOW balance primer.
  // The primer and balance lists keep the house shape — gated/loaded
  // options first, the bodyweight fallback last (the fatigue
  // hierarchy's gentlest substitute). The THROW lists break it on
  // purpose (v11, Jason Dec 6): the throw is the block's main
  // exercise, and its Alternatives are plyometric or med-ball work
  // only — no strength or core substitutes. The rotational throw is
  // the one throw that deploys on LOW, so its list is throws only:
  // a LOW day can never swap its way into a jump. Jump options carry
  // the primer's rep dose (3) instead of inheriting the throw's
  // target, and every throw list ends with a throw, so the fatigue
  // hierarchy's gentlest substitute is always a throw, never a jump.
  "ath-mb-rotational":[
    alternative("Medicine-ball scoop toss","Medicine balls — the sagittal scoop instead of the rotation.",{weighted:false,needs:"medBalls"}),
    alternative("Medicine-ball overhead throw","Medicine balls — overhead for distance instead of into the wall.",{weighted:false,needs:"medBalls"}),
    alternative("Med-ball chest throw","Medicine balls — the chest pass; the gentlest throw of the family.",{weighted:false,needs:"medBalls"})
  ],
  "ath-mb-scoop":[
    alternative("Rotational med-ball throw","Medicine balls — transverse plane instead of sagittal.",{weighted:false,needs:"medBalls"}),
    alternative("Broad jump","Plyometric — two-foot jump for distance, stick the landing.",{weighted:false,plyo:true,target:3}),
    alternative("Med-ball chest throw","Medicine balls — the chest pass; power without leaving the ground.",{weighted:false,needs:"medBalls"})
  ],
  "ath-mb-overhead":[
    alternative("Medicine-ball scoop toss","Medicine balls — the low scoop instead of the overhead throw.",{weighted:false,needs:"medBalls"}),
    alternative("Countermovement jump","Plyometric — dip and jump as high as you can, land soft and reset fully.",{weighted:false,plyo:true,target:3}),
    alternative("Med-ball chest throw","Medicine balls — the chest pass; power without leaving the ground.",{weighted:false,needs:"medBalls"})
  ],
  "ath-skater":[
    alternative("Med-ball chest throw","Medicine balls — throw hard; power without the jump.",{weighted:false,needs:"medBalls"}),
    alternative("Goblet squat","One dumbbell or kettlebell at the chest — strength instead of jumps today.",{weighted:true,perHand:false,perSide:false}),
    body("Bodyweight box squat","Bodyweight — no equipment at all.")
  ],
  "ath-cmj":[
    alternative("Med-ball chest throw","Medicine balls — throw hard; power without the jump.",{weighted:false,needs:"medBalls"}),
    alternative("Goblet squat","One dumbbell or kettlebell at the chest — strength instead of jumps today.",{weighted:true,perHand:false,perSide:false}),
    body("Bodyweight box squat","Bodyweight — no equipment at all.")
  ],
  "ath-wall-drive":[
    alternative("Skater hops","Leap side to side, landing on one foot.",{weighted:false}),
    body("Bodyweight box squat","Bodyweight — no equipment at all.")
  ],
  "ath-balance-reach":[
    alternative("Single-leg glute bridge","One foot down, hips through, squeeze at the top.",{weighted:false}),
    body("Glute bridge","Drive through your whole foot and squeeze at the top.")
  ],
  "ath-squat":[
    alternative("Goblet squat","Hold one dumbbell at your chest and log its total weight.",{weighted:true,perHand:false,perSide:false}),
    alternative("Dumbbell box squat","Sit back to touch the bench lightly, then stand tall. Log the total weight held at your chest.",{weighted:true,perSide:false}),
    body("Bodyweight box squat","Sit back to a bench or chair and stand tall, arms reaching forward.")
  ],
  "ath-goblet-squat":[
    alternative("Dumbbell box squat","Sit back to touch the bench lightly, then stand tall. Log the total weight held at your chest.",{weighted:true,perSide:false}),
    body("Bodyweight box squat","Sit back to a bench or chair and stand tall, arms reaching forward.")
  ],
  "ath-db-box-squat":[
    alternative("Goblet squat","Hold one dumbbell at your chest and log its total weight.",{weighted:true,perHand:false,perSide:false}),
    body("Bodyweight box squat","Sit back to a bench or chair and stand tall, arms reaching forward.")
  ],
  "ath-bw-box-squat":[
    alternative("Goblet squat","Hold one dumbbell at your chest and log its total weight.",{weighted:true,perHand:false,perSide:false}),
    body("Glute bridge","Drive through your whole foot and squeeze at the top.")
  ],
  "ath-split-squat":[
    alternative("Goblet squat","Hold one dumbbell at your chest and log its total weight.",{weighted:true,perHand:false,perSide:false}),
    alternative("Dumbbell box squat","Sit back to touch the bench lightly, then stand tall. Log the total weight held at your chest.",{weighted:true,perSide:false}),
    body("Bodyweight box squat","Sit back to a bench or chair and stand tall, arms reaching forward.")
  ],
  "ath-bench":[
    db("Dumbbell bench press","Dumbbells — full stretch, press to lockout."),
    alternative("Stability-ball dumbbell bench press","Stability ball — hips up, slow and controlled.",{weighted:true,perHand:true,needs:"stabilityBall"}),
    body("Push-up","Bodyweight — no equipment at all.")
  ],
  "ath-db-bench":[
    alternative("Barbell bench press","The barbell version of the same press.",{weighted:true,perSide:false}),
    alternative("Band push-up","Band across the back for extra load.",{weighted:false,needs:"bands"}),
    body("Push-up","Bodyweight — no equipment at all.")
  ],
  "ath-stability-bench":[
    db("Dumbbell bench press","Dumbbells on the bench — full stretch, press to lockout."),
    body("Push-up","Bodyweight — no equipment at all.")
  ],
  "ath-deadlift":[
    db("Dumbbell deadlift","Dumbbells — same hinge, lighter ceiling."),
    alternative("Cable pull-through","Cable machine — hinge back, snap through.",{weighted:true,perSide:false,needs:"cables"}),
    body("Glute bridge","Drive through your whole foot and squeeze at the top.")
  ],
  "ath-db-deadlift":[
    alternative("Deadlift","The barbell version of the same hinge.",{weighted:true,perSide:false}),
    alternative("Band pull-through","Resistance bands — hinge back, snap through.",{weighted:true,perSide:false,needs:"bands"}),
    body("Glute bridge","Drive through your whole foot and squeeze at the top.")
  ],
  "ath-db-rdl":[
    db("Dumbbell deadlift","Dumbbells — same hinge from the hang instead of the floor."),
    alternative("Cable pull-through","Cable machine — hinge back, snap through.",{weighted:true,perSide:false,needs:"cables"}),
    body("Glute bridge","Drive through your whole foot and squeeze at the top.")
  ],
  "ath-pull-through":[
    alternative("Band pull-through","Resistance bands — hinge back, snap through.",{weighted:true,perSide:false,needs:"bands"}),
    db("Dumbbell deadlift","Dumbbells — same hinge from the floor."),
    body("Glute bridge","Drive through your whole foot and squeeze at the top.")
  ],
  "ath-band-pull-through":[
    alternative("Cable pull-through","Cable machine — hinge back, snap through.",{weighted:true,perSide:false,needs:"cables"}),
    body("Glute bridge","Drive through your whole foot and squeeze at the top.")
  ],
  "ath-glute-bridge":[
    db("Dumbbell deadlift","Dumbbells — same hinge, loaded."),
    body("Bodyweight box squat","Sit back to a bench or chair and stand tall, arms reaching forward.")
  ],
  "ath-bb-press":[
    db("Dumbbell overhead press","Dumbbells — press tall, ribs down."),
    alternative("Push press","Barbell with leg drive — heavier, faster.",{weighted:true,perSide:false}),
    body("Push-up","Bodyweight — no equipment at all.")
  ],
  "ath-db-press":[
    alternative("Barbell overhead press","The barbell version of the same press.",{weighted:true,perSide:false}),
    alternative("Band push-up","Band across the back for extra load.",{weighted:false,needs:"bands"}),
    body("Push-up","Bodyweight — no equipment at all.")
  ],
  "ath-push-up":[
    body("Incline push-up","Hands on a bench or box — the gentler angle."),
    db("Dumbbell bench press","Dumbbells — the loaded version of the same press.")
  ],
  "ath-incline-push-up":[
    body("Push-up","On the floor — the full version."),
    db("Dumbbell bench press","Dumbbells — the loaded version of the same press.")
  ],
  "ath-band-push-up":[
    body("Push-up","No band — the plain version."),
    db("Dumbbell bench press","Dumbbells — the loaded version of the same press.")
  ],
  "ath-db-row":[
    alternative("Seated cable row","Cable machine — tall torso, squeeze the shoulder blades.",{weighted:true,perSide:false,needs:"cables"}),
    alternative("Band row","Resistance bands anchored ahead — squeeze the shoulder blades.",{weighted:true,perSide:false,needs:"bands"}),
    body("Inverted row","Under a bar or table — straight body, chest to the bar.")
  ],
  "ath-cs-row":[
    alternative("One-arm dumbbell row","Brace on the bench and log reps per side.",{weighted:true,perSide:true}),
    alternative("Band row","Resistance bands anchored ahead — squeeze the shoulder blades.",{weighted:true,perSide:false,needs:"bands"}),
    body("Inverted row","Under a bar or table — straight body, chest to the bar.")
  ],
  "ath-cable-row":[
    alternative("One-arm dumbbell row","Brace on the bench and log reps per side.",{weighted:true,perSide:true}),
    body("Inverted row","Under a bar or table — straight body, chest to the bar.")
  ],
  "ath-band-row":[
    alternative("One-arm dumbbell row","Brace on the bench and log reps per side.",{weighted:true,perSide:true}),
    body("Inverted row","Under a bar or table — straight body, chest to the bar.")
  ],
  "ath-inverted-row":[
    alternative("One-arm dumbbell row","Brace on the bench and log reps per side.",{weighted:true,perSide:true}),
    alternative("Band row","Resistance bands anchored ahead — squeeze the shoulder blades.",{weighted:true,perSide:false,needs:"bands"}),
    body("Prone Y raise","Face down on the floor or a bench, thumbs up, lift the arms into a Y and squeeze the shoulder blades.")
  ],
  "ath-pulldown":[
    alternative("Pull-up","Full hang to chin over the bar.",{weighted:false,needs:"pullUp"}),
    alternative("Band row","Resistance bands anchored ahead — squeeze the shoulder blades.",{weighted:true,perSide:false,needs:"bands"}),
    body("Inverted row","Under a bar or table — straight body, chest to the bar.")
  ],
  "ath-pull-up":[
    alternative("Cable lat pulldown","Cable machine — chest tall, pull to the upper chest.",{weighted:true,perSide:false,needs:"cables"}),
    alternative("Band row","Resistance bands anchored ahead — squeeze the shoulder blades.",{weighted:true,perSide:false,needs:"bands"}),
    body("Inverted row","Under a bar or table — straight body, chest to the bar.")
  ],
  "ath-db-pullover":[
    db("Dumbbell bench press","Dumbbells — press instead of pull over."),
    body("Push-up","Bodyweight — no equipment at all.")
  ],
  "ath-band-pull-apart":[
    alternative("One-arm dumbbell row","Brace on the bench and log reps per side.",{weighted:true,perSide:true}),
    body("Inverted row","Under a bar or table — straight body, chest to the bar.")
  ],
  "ath-farmer":[
    db("Dumbbell Romanian deadlift","Hinge instead of carry — same grip and posture."),
    body("Glute bridge","Drive through your whole foot and squeeze at the top.")
  ],
  "ath-pallof":[
    alternative("Cable wood chop","Cable machine — rotate through the trunk instead of resisting it.",{weighted:true,perSide:false}),
    alternative("Band Pallof press","Resistance bands — same press-out, resist the rotation.",{weighted:true,perSide:false,needs:"bands"}),
    body("Dead bug","Bodyweight core — slow, ribs down, no arch.")
  ],
  "ath-band-pallof":[
    alternative("Pallof press","Cable machine — press straight out and resist the rotation.",{weighted:true,perSide:false,needs:"cables"}),
    body("Dead bug","Bodyweight core — slow, ribs down, no arch.")
  ],
  "ath-dead-bug":[
    alternative("Pallof press","Cable machine — press straight out and resist the rotation.",{weighted:true,perSide:true,needs:"cables"}),
    body("Glute bridge","Drive through your whole foot and squeeze at the top.")
  ],
  "ath-cable-chop":[
    alternative("Med-ball chest throw","Medicine balls — throw hard; rotational power without the cable.",{weighted:false,needs:"medBalls"}),
    alternative("Band Pallof press","Resistance bands — press out and resist the rotation.",{weighted:true,perSide:false,needs:"bands"}),
    body("Dead bug","Bodyweight core — slow, ribs down, no arch.")
  ],
  // The chest throw deploys as the HIGH finisher and a LOW circuit
  // station; under the v11 throw rule its Alternatives are throws
  // only (it deploys on LOW, so no jump may appear here either).
  "ath-mb-throw":[
    alternative("Rotational med-ball throw","Medicine balls — transverse plane instead of the chest pass.",{weighted:false,needs:"medBalls"}),
    alternative("Medicine-ball overhead throw","Medicine balls — overhead for distance instead of the chest pass.",{weighted:false,needs:"medBalls"}),
    alternative("Medicine-ball scoop toss","Medicine balls — the low scoop; the gentlest throw of the family.",{weighted:false,needs:"medBalls"})
  ],
  // Furnace template (v1): circuit movements. The same house shape —
  // loaded options first, a bodyweight fallback last (the fatigue
  // hierarchy's gentlest substitute) — with jumping options carrying
  // an explicit jump flag so the circuit adaptation steps can take
  // the jumping out of a slot without guessing from names.
  "fur-thruster":[
    alternative("Kettlebell thruster","One bell at the chest — squat, stand and press in one motion.",{weighted:true}),
    db("Dumbbell push press","Dip, drive, press — the legs start it, the arms finish it."),
    body("Bodyweight squat","Full depth, fast and crisp — the thruster without the load.")
  ],
  "fur-goblet-squat":[
    db("Double dumbbell front squat","One dumbbell on each shoulder, full depth."),
    body("Bodyweight squat","Full depth, fast and crisp.")
  ],
  "fur-squat":[
    alternative("Goblet squat","One dumbbell or kettlebell at the chest.",{weighted:true,perHand:false,perSide:false}),
    body("Sit-to-stand","From a chair or box — stand up fully each rep, sit back with control.")
  ],
  "fur-box-jump":[
    alternative("Broad jump","Two-foot jump for distance, stick the landing.",{weighted:false,jump:1}),
    alternative("Bodyweight squat jump","Squat to parallel and jump, land soft.",{weighted:false,jump:1}),
    body("Step-up","Onto a box or sturdy step — drive through the whole foot, no jumping.")
  ],
  "fur-broad-jump":[
    alternative("Box jump","Two-foot jump onto the box, stand tall, step down.",{weighted:false,jump:1,needs:"plyoBox"}),
    alternative("Bodyweight squat jump","Squat to parallel and jump, land soft.",{weighted:false,jump:1}),
    body("Bodyweight squat","The grounded version — full depth, no air time.")
  ],
  "fur-squat-jump":[
    alternative("Tuck jump","Jump and pull the knees up, land soft on the same spot.",{weighted:false,jump:1}),
    body("Bodyweight squat","The grounded version — full depth, no air time.")
  ],
  "fur-tuck-jump":[
    alternative("Bodyweight squat jump","Squat to parallel and jump, land soft.",{weighted:false,jump:1}),
    body("Bodyweight squat","The grounded version — full depth, no air time.")
  ],
  "fur-skaters":[
    alternative("Jumping lunges","Split jump, switch legs in the air, land soft.",{weighted:false,jump:1}),
    body("Lateral step-overs","Step side to side over a line, staying low — no air time.")
  ],
  "fur-step-overs":[
    alternative("Skater hops","Leap side to side, landing on one foot.",{weighted:false,jump:1}),
    body("Bodyweight reverse lunge","Step back, drive up through the front foot, alternate legs.")
  ],
  "fur-step-up":[
    db("Dumbbell reverse lunge","Light dumbbells at your sides, step back and drive up."),
    body("Bodyweight reverse lunge","Step back, drive up through the front foot, alternate legs.")
  ],
  "fur-jump-lunge":[
    db("Dumbbell reverse lunge","Light dumbbells at your sides — the lunge without the jump."),
    body("Bodyweight reverse lunge","Step back, drive up through the front foot, alternate legs.")
  ],
  "fur-reverse-lunge":[
    db("Dumbbell reverse lunge","Light dumbbells at your sides."),
    body("Bodyweight squat","Full depth, fast and crisp.")
  ],
  "fur-kb-swing":[
    alternative("Dumbbell swing","One dumbbell held by one head, hinge and snap like the bell.",{weighted:true}),
    body("Glute bridge","Feet flat, hips through, squeeze at the top — the hinge with no load and no swing.")
  ],
  "fur-db-snatch":[
    db("Dumbbell hang clean","From the hang to the shoulders, fast elbows."),
    alternative("Kettlebell swing","Hinge and snap — the bell floats from hip power.",{weighted:true}),
    body("Glute bridge","Feet flat, hips through, squeeze at the top — the hinge with no load.")
  ],
  "fur-db-deadlift":[
    alternative("Kettlebell swing","Hinge and snap — the bell floats from hip power.",{weighted:true}),
    body("Glute bridge","Feet flat, hips through, squeeze at the top — the hinge with no load.")
  ],
  "fur-push-press":[
    db("Dumbbell overhead press","Strict press, no leg drive — lighter than the push press."),
    body("Incline push-up","Hands on a bench, box or wall — the press with no load.")
  ],
  "fur-push-up":[
    body("Plyo push-up","Press up hard enough that the hands leave the floor."),
    body("Incline push-up","Hands on a bench, box or wall — straight line, full range.")
  ],
  "fur-plyo-push-up":[
    body("Push-up","Straight line from head to heels, chest to an inch off the floor."),
    body("Incline push-up","Hands on a bench, box or wall — the gentlest press.")
  ],
  "fur-db-row":[
    db("Chest-supported dumbbell row","Face down on an incline bench if you have one, row to the hips."),
    body("Inverted row","Under a bar or sturdy table — adjust your foot position to scale it.")
  ],
  "fur-farmer":[
    alternative("Suitcase carry","One side at a time — stay tall, don't lean away from the load.",{weighted:true,perHand:true}),
    body("Bear crawl","Hands and feet, knees hovering — the carry pattern on the floor.")
  ],
  "fur-burpee":[
    body("Walk-out burpee","Walk the feet back to a plank and stand tall — no jump."),
    body("Mountain climbers","Plank position, fast feet, quiet hips.")
  ],
  "fur-walkout-burpee":[
    alternative("Burpee","Chest to floor, jump and clap overhead.",{weighted:false,jump:1}),
    body("Mountain climbers","Plank position, fast feet, quiet hips.")
  ],
  "fur-mountain-climbers":[
    body("Bear crawl","Hands and feet, knees hovering, back flat."),
    body("Dead bug","Slow, ribs down, no arch — the finisher at its gentlest.")
  ],
  "fur-bear-crawl":[
    body("Mountain climbers","Plank position, fast feet, quiet hips."),
    body("Dead bug","Slow, ribs down, no arch — the finisher at its gentlest.")
  ],
  "fur-russian-twist":[
    alternative("Standing medicine-ball chop","Light ball, rotate the whole trunk and log total reps.",{weighted:true,perHand:false,low:5,medBall:true}),
    body("Standing trunk rotation","No ball — hands clasped, rotate the whole trunk with control."),
    body("Dead bug","Slow, ribs down, no arch — rotation traded for control.")
  ],
  "fur-dead-bug":[
    body("Plank","Forearms down, straight line, breathe behind the brace."),
    body("Bird dog","Hands and knees, reach opposite arm and leg long without shifting the hips.")
  ],
  "fur-plank":[
    body("Dead bug","Slow, ribs down, no arch."),
    body("Side plank","On one forearm, stacked and tall — half the time each side.")
  ],
  "fur-mb-throw":[
    alternative("Medicine-ball overhead throw","Slam the ball down from overhead at full intent.",{weighted:false,needs:"medBalls"}),
    body("Plyo push-up","Press up hard enough that the hands leave the floor."),
    body("Incline push-up","Hands on a bench, box or wall — the gentlest press.")
  ],
  // Conjugate template (v1): the ME variations carry at least one
  // same-pattern alternative each — the FIRST option is the pain swap
  // the check-in reaches for — and every accessory list ends with a
  // bodyweight fallback, always present. DE alternatives carry the
  // wave load through starterFactor 1 (the same percentage, a
  // different bar path).
  "conj-box-squat":[
    alternative("High-bar back squat","The safety-bar stand-in in this gym: high-bar position, same box if you like. Work up the same way."),
    alternative("Barbell front squat","Upright torso, honest depth. Work up the same way."),
    alternative("Goblet squat","Unload-week easier version: one dumbbell or kettlebell at the chest; log the total load.",{weighted:true,perHand:false,perSide:false})
  ],
  "conj-deficit-deadlift":[
    alternative("Deadlift","Off the floor — drop the deficit if the position hurts. Work up the same way."),
    alternative("Barbell block pull","A shorter pull off blocks. Work up the same way."),
    db("Dumbbell Romanian deadlift","Unload-week easier version: hinge with a dumbbell in each hand; log load per hand.")
  ],
  "conj-good-morning":[
    alternative("Barbell Romanian deadlift","A hinge for reps — the gentler posterior-chain swap. Still never a single."),
    body("Glute bridge","Bodyweight hinge — slow reps, hard squeeze at the top."),
    db("Dumbbell Romanian deadlift","Unload-week easier version: hinge with a dumbbell in each hand; log load per hand.")
  ],
  "conj-front-squat":[
    alternative("High-bar back squat","Same squat pattern, bar on the back. Work up the same way."),
    alternative("Goblet squat","Hold one dumbbell at your chest and log its total weight.",{weighted:true,perHand:false,perSide:false})
  ],
  "conj-pin-squat":[
    alternative("Box squat","The same sit-back pattern, off a box instead of pins."),
    alternative("High-bar back squat","Full squats, worked up the same way."),
    alternative("Goblet squat","Unload-week easier version: one dumbbell or kettlebell at the chest; log the total load.",{weighted:true,perHand:false,perSide:false})
  ],
  "conj-rack-pull":[
    alternative("Sumo deadlift","Your stance — the week's other lockout pull. Work up the same way."),
    alternative("Barbell block pull","Blocks instead of pins, same short pull."),
    db("Dumbbell Romanian deadlift","Unload-week easier version: hinge with a dumbbell in each hand; log load per hand.")
  ],
  "conj-good-morning-wide":[
    alternative("Good morning","The standard-stance version. Still never a single."),
    alternative("Barbell Romanian deadlift","A hinge for reps — the gentler posterior-chain swap."),
    db("Dumbbell Romanian deadlift","Unload-week easier version: hinge with a dumbbell in each hand; log load per hand.")
  ],
  "conj-test-squat":[
    alternative("Box squat","If the test isn't there today, a box-squat top set is the honest stand-in.")
  ],
  "conj-floor-press":[
    alternative("Pin press","The other alone-safe press — pins at chest level, every rep from a dead stop."),
    db("Dumbbell floor press","Per hand, pause with the upper arms on the floor.")
  ],
  "conj-close-grip-bench":[
    alternative("Barbell floor press","Alone-safe — the floor is the safety."),
    db("Dumbbell bench press","Per hand, full range.")
  ],
  "conj-pin-press":[
    alternative("Barbell floor press","Alone-safe — the floor is the safety."),
    alternative("Paused bench press","A full 3-second pause on the chest instead of the pins."),
    db("Dumbbell bench press","Unload-week easier version: log load per hand.")
  ],
  "conj-incline-press":[
    alternative("Close-grip bench press","Flat, closer grip — triceps carry more of it."),
    db("Dumbbell bench press","Per hand, on the incline if you have it, flat if you don't.")
  ],
  "conj-board-press":[
    alternative("Pin press","The second pin height — the rack version of the same lockout work."),
    alternative("Close-grip bench press","Flat, closer grip — triceps carry more of it."),
    db("Dumbbell bench press","Unload-week easier version: log load per hand.")
  ],
  "conj-paused-bench":[
    alternative("Close-grip bench press","Flat, closer grip — triceps carry more of it."),
    db("Dumbbell bench press","Per hand, with the same honest pause at the bottom.")
  ],
  "conj-close-grip-incline":[
    db("Dumbbell bench press","The week's heavy dumbbell option — per hand."),
    alternative("Barbell incline press","The standard incline angle, wider grip.")
  ],
  "conj-test-bench":[
    alternative("Paused bench press","If the test isn't there today, a paused top single is the honest stand-in.")
  ],
  "conj-test-deadlift":[
    alternative("Rack pull","Pins just below the knee, if pulling from the floor isn't there today.")
  ],
  "conj-speed-box-squat":[
    alternative("Back squat","Same wave load, no box — sit to depth and drive up fast.",{starterFactor:1}),
    alternative("Goblet squat","Hold one dumbbell at your chest and move fast.",{weighted:true,perHand:false,perSide:false,starterFactor:0.35})
  ],
  "conj-speed-deadlift":[
    alternative("Barbell block pull","Same wave load from blocks — a shorter, faster pull.",{starterFactor:1}),
    alternative("Kettlebell deadlift","One kettlebell, both hands — fast hips.",{weighted:true,starterFactor:0.4})
  ],
  "conj-speed-bench":[
    alternative("Barbell bench press","Same wave load, full range — pressed fast.",{starterFactor:1}),
    alternative("Dumbbell bench press","Per hand, pressed fast.",{weighted:true,perHand:true,starterFactor:0.4})
  ],
  "conj-rdl":[
    alternative("Barbell block pull","Blocks under the bar — a shorter, heavier hinge."),
    db("Dumbbell Romanian deadlift","Per hand, same hinge."),
    body("Glute bridge","Bodyweight hinge — slow reps, hard squeeze at the top.")
  ],
  "conj-gm-reps":[
    alternative("Barbell Romanian deadlift","The same hinge with the bar in front."),
    alternative("Stability-ball back extension","Over the ball, hinge at the hips.",{weighted:false,needs:"stabilityBall"}),
    body("Glute bridge","Bodyweight hinge — slow reps, hard squeeze at the top."),
    db("Dumbbell Romanian deadlift","Unload-week easier version: hinge with a dumbbell in each hand; log load per hand.")
  ],
  "conj-block-pull":[
    alternative("Rack pull","Pins just below the knee instead of blocks."),
    alternative("Barbell Romanian deadlift","The full-range hinge."),
    body("Glute bridge","Bodyweight hinge — slow reps, hard squeeze at the top.")
  ],
  "conj-pull-through":[
    alternative("Band pull-through","Anchor the band low behind you and hinge against it.",{weighted:true,needs:"bands"}),
    db("Dumbbell Romanian deadlift","Per hand, same hinge."),
    body("Glute bridge","Bodyweight hinge — slow reps, hard squeeze at the top.")
  ],
  "conj-db-rdl":[
    alternative("Barbell Romanian deadlift","The barbell version of the same hinge."),
    alternative("Kettlebell Romanian deadlift","One kettlebell held with both hands.",{weighted:true}),
    body("Single-leg glute bridge","One foot down, hips level — slow reps per side.")
  ],
  "conj-nordic":[
    body("Slider hamstring curl","Heels on sliders or towels, hips up, control the way out."),
    body("Glute bridge","Bodyweight hinge — slow reps, hard squeeze at the top.")
  ],
  "conj-sb-curl":[
    body("Slider hamstring curl","Heels on sliders or towels, hips up, control the way out."),
    body("Nordic curl negatives","Heels anchored — lower as slowly as you can, hands catch the floor."),
    body("Glute bridge","Bodyweight hinge — slow reps, hard squeeze at the top.")
  ],
  "conj-sb-extension":[
    alternative("Barbell Romanian deadlift","The standing hinge version."),
    body("Glute bridge","Bodyweight hinge — slow reps, hard squeeze at the top.")
  ],
  "conj-rev-lunge":[
    db("Dumbbell split squat","Both feet planted, per side."),
    db("Low dumbbell step-up","A stable low step, per side."),
    body("Supported reverse lunge","Light hand support, bodyweight.")
  ],
  "conj-split-squat":[
    db("Dumbbell reverse lunge","Step back each rep, per side."),
    db("Low dumbbell step-up","A stable low step, per side."),
    body("Supported reverse lunge","Light hand support, bodyweight.")
  ],
  "conj-step-up":[
    db("Dumbbell split squat","Both feet planted, per side."),
    db("Dumbbell reverse lunge","Step back each rep, per side."),
    body("Step-up","Bodyweight — a low step, full control, per side.")
  ],
  "conj-sl-rdl":[
    db("Dumbbell Romanian deadlift","Two dumbbells, both feet down — the stable version."),
    body("Single-leg glute bridge","One foot down, hips level — slow reps per side.")
  ],
  "conj-cg-bench-acc":[
    db("Dumbbell bench press","Per hand, full range."),
    alternative("Cable pushdown","Straight down, elbows pinned.",{weighted:true,needs:"cables"}),
    body("Close-grip push-up","Hands under the chest — the triceps bodyweight press.")
  ],
  "conj-pushdown":[
    alternative("Band pushdown","Band anchored high — same straight-down press.",{weighted:false,needs:"bands"}),
    db("Dumbbell floor extension","Per hand, upper arms still."),
    body("Close-grip push-up","Hands under the chest — the triceps bodyweight press.")
  ],
  "conj-band-pushdown":[
    alternative("Cable pushdown","Straight down, elbows pinned.",{weighted:true,needs:"cables"}),
    db("Dumbbell floor extension","Per hand, upper arms still."),
    body("Close-grip push-up","Hands under the chest — the triceps bodyweight press.")
  ],
  "conj-db-extension":[
    alternative("Cable pushdown","Straight down, elbows pinned.",{weighted:true,needs:"cables"}),
    body("Close-grip push-up","Hands under the chest — the triceps bodyweight press.")
  ],
  "conj-dips":[
    alternative("Cable pushdown","Straight down, elbows pinned.",{weighted:true,needs:"cables"}),
    db("Dumbbell floor extension","Per hand, upper arms still."),
    body("Close-grip push-up","Hands under the chest — the triceps bodyweight press.")
  ],
  "conj-db-bench":[
    alternative("Barbell bench press","The barbell version, straight sets."),
    alternative("Dumbbell floor press","Per hand, pause with the upper arms on the floor.",{weighted:true,perHand:true}),
    body("Push-up","Raise or lower your hands until the reps match the effort target.")
  ],
  "conj-bb-row":[
    db("One-arm dumbbell row","One knee up or standing hinged, per side."),
    alternative("Seated cable row","A comfortable grip, controlled reps.",{weighted:true,needs:"cables"}),
    body("Inverted row","Bar in the rack at hip height — adjust your feet to scale it.")
  ],
  "conj-db-row":[
    alternative("Chest-supported dumbbell row","Face down on an incline bench, per hand.",{weighted:true,perHand:true}),
    alternative("Seated cable row","A comfortable grip, controlled reps.",{weighted:true,needs:"cables"}),
    body("Inverted row","Bar in the rack at hip height — adjust your feet to scale it.")
  ],
  "conj-cable-row":[
    db("One-arm dumbbell row","One knee up or standing hinged, per side."),
    alternative("Barbell row","Hinged, flat back, bar to the ribs."),
    body("Inverted row","Bar in the rack at hip height — adjust your feet to scale it.")
  ],
  "conj-pulldown":[
    alternative("Seated cable row","A comfortable grip, controlled reps.",{weighted:true,needs:"cables"}),
    db("One-arm dumbbell row","One knee up or standing hinged, per side."),
    body("Inverted row","Bar in the rack at hip height — adjust your feet to scale it.")
  ],
  "conj-pull-up":[
    alternative("Chin-up","Palms toward you — the biceps help more.",{weighted:false}),
    alternative("Cable lat pulldown","The stack version of the same pull.",{weighted:true,needs:"cables"}),
    body("Inverted row","Bar in the rack at hip height — adjust your feet to scale it.")
  ],
  "conj-chin-up":[
    alternative("Pull-up","Palms away — the stricter pull.",{weighted:false}),
    alternative("Cable lat pulldown","The stack version of the same pull.",{weighted:true,needs:"cables"}),
    body("Inverted row","Bar in the rack at hip height — adjust your feet to scale it.")
  ],
  "conj-face-pull":[
    alternative("Band face pull","Band at face height, pull to the forehead.",{weighted:false,needs:"bands"}),
    alternative("Rear-delt raise","Per hand, hinged and light.",{weighted:true,perHand:true}),
    body("Prone snow angel","Face down, arms sweep from hips to overhead — upper-back endurance.")
  ],
  "conj-cs-row":[
    db("One-arm dumbbell row","One knee up or standing hinged, per side."),
    alternative("Seated cable row","A comfortable grip, controlled reps.",{weighted:true,needs:"cables"}),
    body("Inverted row","Bar in the rack at hip height — adjust your feet to scale it.")
  ],
  "conj-pull-apart":[
    alternative("Cable face pull","Cable at face height, pull to the forehead.",{weighted:true,needs:"cables"}),
    alternative("Rear-delt raise","Per hand, hinged and light.",{weighted:true,perHand:true}),
    body("Prone snow angel","Face down, arms sweep from hips to overhead — upper-back endurance.")
  ],
  "conj-rear-delt":[
    alternative("Band pull-apart","Band at chest height, straight arms, squeeze the shoulder blades.",{weighted:false,needs:"bands"}),
    alternative("Cable face pull","Cable at face height, pull to the forehead.",{weighted:true,needs:"cables"}),
    body("Prone snow angel","Face down, arms sweep from hips to overhead — upper-back endurance.")
  ],
  "conj-db-press":[
    alternative("Barbell overhead press","Strict press, straight sets."),
    alternative("Landmine press","Barbell in a corner, pressed from the shoulder, per side.",{weighted:true}),
    body("Pike push-up","Hips high — the bodyweight overhead press.")
  ],
  "conj-landmine":[
    alternative("Dumbbell overhead press","Per hand, strict.",{weighted:true,perHand:true}),
    body("Pike push-up","Hips high — the bodyweight overhead press.")
  ],
  "conj-lat-raise":[
    alternative("Cable lateral raise","Cable low, raise to shoulder height.",{weighted:true,needs:"cables"}),
    body("Pike push-up","Hips high — the bodyweight overhead press.")
  ],
  "conj-hip-thrust":[
    alternative("Barbell glute bridge","Shoulders down, bar across the hips — the floor version."),
    alternative("Cable pull-through","Hinge against the cable, hard squeeze at the top.",{weighted:true,needs:"cables"}),
    body("Single-leg glute bridge","One foot down, hips level — slow reps per side.")
  ],
  "conj-glute-bridge":[
    alternative("Hip thrust","Shoulders on the bench, bar across the hips."),
    body("Single-leg glute bridge","One foot down, hips level — slow reps per side.")
  ],
  "conj-band-abduction":[
    alternative("Cable hip abduction","Cable low, leg sweeps out against it.",{weighted:true,needs:"cables"}),
    body("Side-lying abduction","Top leg lifts against gravity — slow, no rolling back.")
  ],
  "conj-cable-crunch":[
    alternative("Band crunch","Band anchored high — crunch down against it.",{weighted:false,needs:"bands"}),
    body("Dead bug","Slow, ribs down, no arch.")
  ],
  "conj-pallof":[
    alternative("Band Pallof press","Band at chest height — same press-out, resist the rotation.",{weighted:true,needs:"bands"}),
    body("Dead bug","Slow, ribs down, no arch.")
  ],
  "conj-dead-bug":[
    body("Plank","Forearms down, tall and tight."),
    body("Side plank","On one forearm, stacked and tall — half the time each side.")
  ],
  "conj-sb-rollout":[
    body("Dead bug","Slow, ribs down, no arch."),
    body("Plank","Forearms down, tall and tight.")
  ],
  "conj-knee-raise":[
    body("Lying knee tuck","On your back, knees to chest under control."),
    body("Dead bug","Slow, ribs down, no arch.")
  ],
  "conj-plank":[
    body("Dead bug","Slow, ribs down, no arch."),
    body("Side plank","On one forearm, stacked and tall — half the time each side.")
  ]
};
swaps["squat-primer"] = swaps.squat;
swaps["p-cmj"] = swaps.cmj;
swaps["p-db"] = swaps["db-jump"];
swaps["p-pogos"] = swaps.assisted;
// COBALT week-8 retests keep their main lift's alternatives.
for (const id of ["co-squat", "co-goblet", "co-rdl", "co-dbrdl", "co-dbbench"]) swaps[`${id}-benchmark`] = swaps[id];
// VISE week-8 retests keep their main lift's alternatives.
for (const id of ["vi-squat", "vi-goblet", "vi-rdl", "vi-dbrdl", "vi-bench", "vi-dbbench"]) swaps[`${id}-benchmark`] = swaps[id];

// Some alternatives carry a `style` tag naming the training style they suit
// best: heavy, controllable barbell variations are tagged "tempo" (they hold
// a slow eccentric) and light variations that can be moved fast are tagged
// "power". Untagged alternatives are neutral and fit any style. Tags exist
// only where the distinction is genuine — chiefly the main lifts, whose
// prescription flips between tempo guidance and fast work across the
// phases, plus two accessory lists with the same real mix (the paused
// floor press and the push-up beside the incline press, mirroring the bench
// list, and the eccentric slider curl beside the hamstring curl). The
// drill lists stay untagged: every drill option is explosive by design, so
// a tag would carry no ranking signal. The medicine-ball throw list is the
// one drill-adjacent exception, mirroring the press lists: the plyo push-up
// is tagged "power" beside the weighted throws.

// The training style of the week being viewed, resolved from the phase
// table the same way the week-plan header resolves its phase.
function sessionStyle() {
  const phase = typeof cgaPhaseFor === "function" ? cgaPhaseFor(state.week) : phases.find(p => state.week >= p.start && state.week < p.end);
  return phase?.style ?? "strength";
}


 // RPE adaptive challenges are resolvable for history, but never offered by the
 // ordinary swap picker or fatigue substitutions. They are one-set choices.
const rpeChallengeSwaps = {
  "rpe-push-up":[
    alternative("Tempo push-up","Lower for three seconds; stop before form or effort exceeds the day's cap.",{weighted:false,target:8,challengeOnly:true}),
    alternative("Step-back push-up burpee","Step back to plank, perform a controlled push-up, step forward and stand. No jump; stop at the day's effort cap.",{weighted:false,target:6,challengeOnly:true,experiencedOnly:true})],
  "rpe-incline-push-up":[alternative("Tempo incline push-up","Use a stable surface; lower for three seconds and keep two or more reps in reserve.",{weighted:false,target:8,challengeOnly:true})],
  "rpe-band-push-up":[alternative("Tempo band-resisted push-up","Use the same light band; lower for three seconds.",{weighted:false,target:6,challengeOnly:true,needs:"bands"})],
  "rpe-bw-box-squat":[alternative("Paused bodyweight squat","Pause for two seconds at a comfortable depth; stand smoothly.",{weighted:false,target:8,challengeOnly:true})],
  "rpe-db-box-squat":[alternative("Paused dumbbell box squat","Use a lighter load if needed; pause briefly above the box without rocking.",{weighted:true,target:6,challengeOnly:true})],
  "rpe-glute-bridge":[alternative("Paused glute bridge","Hold the top position for three seconds, pelvis level.",{weighted:false,target:8,challengeOnly:true})],
  "rpe-inverted-row":[alternative("Tempo inverted row","Keep your body straight and lower for three seconds.",{weighted:false,target:6,challengeOnly:true})],
  "rpe-dead-bug":[alternative("Paused dead bug","Hold each extension for two seconds; keep the low back still.",{weighted:false,perSide:true,target:6,challengeOnly:true})],
  "rpe-db-row":[alternative("Tempo dumbbell row","Use a manageable weight and lower for three seconds.",{weighted:true,target:6,challengeOnly:true})],
  "rpe-cs-row":[alternative("Paused chest-supported row","Pause at the top for two seconds; keep the chest supported.",{weighted:true,perHand:true,target:6,challengeOnly:true})],
  "rpe-db-rdl":[alternative("Tempo dumbbell RDL","Lower for three seconds with a light load and neutral spine.",{weighted:true,perHand:true,target:6,challengeOnly:true})],
  "rpe-split-squat":[alternative("Paused split squat","Use a lighter load if needed; pause for two seconds at comfortable depth.",{weighted:true,perHand:true,perSide:true,target:6,challengeOnly:true})],
  "rpe-goblet-squat":[alternative("Paused goblet squat","Use a light load and pause for two seconds at comfortable depth.",{weighted:true,perHand:false,perSide:false,target:6,challengeOnly:true})],
  "rpe-db-press":[alternative("Paused dumbbell overhead press","Pause briefly at shoulder height without arching; use a lighter load.",{weighted:true,perHand:true,target:6,challengeOnly:true})]
};

// Shared, curated same-pattern challenges for the set-logging programs.
// Keep the ordinary swap catalog stable; use the original equipment and
// preserve side/hand semantics. Only the named slots are eligible.
const sharedChallengeSources = {
  "triphasic":{"row":"rpe-cs-row","db-rdl":"rpe-db-rdl"},
  "megan":{"push-up":"rpe-push-up","glute-bridge":"rpe-glute-bridge","db-rdl":"rpe-db-rdl","press":"rpe-db-press"},
  "functional":{"fp-incline":"rpe-incline-push-up","fp-push":"rpe-push-up","fp-deadbug":"rpe-dead-bug","fp-row":"rpe-db-row","fp-csrow":"rpe-cs-row"},
  "athlete":{"ath-db-rdl":"rpe-db-rdl","ath-db-row":"rpe-db-row","ath-cs-row":"rpe-cs-row","ath-inverted-row":"rpe-inverted-row","ath-dead-bug":"rpe-dead-bug","ath-glute-bridge":"rpe-glute-bridge","ath-db-press":"rpe-db-press","ath-incline-push-up":"rpe-incline-push-up","ath-push-up":"rpe-push-up"},
  "conjugate":{"conj-db-rdl":"rpe-db-rdl","conj-split-squat":"rpe-split-squat","conj-db-row":"rpe-db-row","conj-cs-row":"rpe-cs-row","conj-db-press":"rpe-db-press","conj-dead-bug":"rpe-dead-bug"}
};
function challengeVariantsFor(exercise) {
  if (!exercise) return [];
  const program = typeof programMeta === "undefined" ? "rpe" : programMeta.program;
  if (program === "rpe") return rpeChallengeSwaps[exercise.id] ?? [];
  const source = sharedChallengeSources[program]?.[exercise.id];
  if (!source) return [];
  return (rpeChallengeSwaps[source] ?? []).filter(option =>
    option.weighted === exercise.weighted && !option.experiencedOnly &&
    !swapChoices(exercise).some(existing=>existing.name===option.name)).map(option => ({
      ...option, perHand: !!exercise.perHand, perSide: !!exercise.perSide,
      target: Math.min(option.target, exercise.target),
      cap: Math.min(6, Number.isFinite(exercise.cap) ? exercise.cap : 6),
      note: option.note + (exercise.weighted ? " Use no more than the previous set's load." : "")
    }));
}
function sharedChallengeAllowed(record, session, original, index, week = 0) {
  if (!original || !record || record.finished || record.downgrade ||
      session?.rpePicker || session?.rpeDeload || session?.screeningCaps ||
      session?.rpeAnchor === "conditioning" || session?.furnaceCircuit ||
      session?.optional || original.unit?.startsWith("reps") !== true ||
      original.conjMain || original.conjMe || original.fastWork || original.tempoGuidance ||
      /Calibration set:|benchmark|retest|speed work|explosive|ballistic|max intent/i.test(original.detail??"") ||
      original.logKey || original.plannedSwap || record.swaps?.[original.id] ||
      record.adaptations?.length || record.checkin?.fatigue?.length ||
      index < 1 || index >= original.sets ||
      (typeof cgaIsUnloadWeek === "function" && cgaIsUnloadWeek(week)) ||
      (typeof cgaTemplateUnload === "function" ? cgaTemplateUnload(week,record) : typeof unloadWeek !== "undefined" && week === unloadWeek) ||
      (typeof legacyUnload === "function" && legacyUnload(week,record)) ||
      (typeof cgaPhaseFor === "function" ? cgaPhaseFor(week)?.style==="unloading" : typeof phases !== "undefined" && phases.some(p=>p.style==="unloading" && week>=p.start && week<p.end))) return false;
  const checkin=record.checkin;
  if (checkin && (Number(checkin.energy)<=2 || Number(checkin.soreness)>=9 ||
      Number(checkin.workdayRpe)===10 || (checkin.sleepHours!=null && Number(checkin.sleepHours)<5))) return false;
  if (session?.rpeBand && !["low","mid","high"].includes(record.band)) return false;
  return challengeVariantsFor(original).length > 0;
}
function sharedChallengeOptions(record, session, original, index, settings = {}, week = 0) {
  if (!sharedChallengeAllowed(record,session,original,index,week)) return [];
  const bandCap = {low:6,mid:7,high:8}[record.band] ?? 6;
  const cap=Math.min(6,bandCap,Number.isFinite(original.cap)?original.cap:6);
  const prior=record.sets?.[original.id]?.[index-1];
  if (!prior?.done || !Number.isFinite(original.target) || Number(prior.value ?? prior.reps)<original.target ||
      !Number.isFinite(Number(prior.value ?? prior.reps)) ||
      prior.rpe==null || prior.rpe==="" || !Number.isFinite(Number(prior.rpe)) ||
      Number(prior.rpe)<1 || Number(prior.rpe)>cap-1 ||
      (original.weighted && (prior.load==null || prior.load==="" || !Number.isFinite(Number(prior.load)) || Number(prior.load)<0))) return [];
  const used=Object.entries(record.sets??{}).some(([key,rows])=>
    (key===original.id || key.startsWith(original.id+":")) &&
    Object.values(rows?.[index]??{}).some(value=>value!=="" && value!=null && value!==false));
  if(used)return [];
  return performedSwapChoices(original).filter(option=>option.challengeOnly &&
    (!option.needs || settings.gear?.[option.needs]) &&
    (!option.experiencedOnly || settings.experience==="experienced"))
    .map(option=>({...option,cap:Math.min(option.cap??cap,cap)}));
}

function swapChoices(exercise, style, includeChallenges = false) {
  const choices = [...(swaps[exercise.id] ?? []), ...(includeChallenges ? challengeVariantsFor(exercise) : [])].map(option => {
    const logKey = exercise.id + ":" + option.name.toLowerCase().replace(/[^a-z0-9]+/g,"-");
    const rest = exercise.detail.match(/Rest [^.]+\./)?.[0];
    const keepDetails = ["squat","squat-primer","bench","deadlift"].includes(exercise.id);
    // Accessory slots state their tempo/effort instruction in the program's
    // own tempo vocabulary — a controlled lowering, reps held in reserve, a
    // pause at the top. That sentence is a property of the week's
    // prescription, not of the original exercise, so it carries to the
    // substitute alongside the rest; the slot's form and logging lines stay
    // with the original. (Before v20, accessories inherited the rest only
    // and silently dropped the tempo instruction.)
    const tempoCue = exercise.detail.match(
      /Control the lowering phase\.|Keep each rep smooth and leave at least \d+ reps in reserve\.|Pause briefly at the top\./)?.[0];
    const foundry = typeof foundryExerciseCues !== "undefined" && foundryExerciseCues[option.name];
    const rule = performedMovementRules[option.name];
    const cue = foundry ? foundryLiftingDetail(option.name) : option.cue ?? (keepDetails ? exercise.detail :
      [tempoCue,rest].filter(Boolean).join(" ") || undefined);
    const low = rule && rule.low != null ? rule.low :
      (option.starterFactor && exercise.low ? Math.max(5,Math.floor(exercise.low*option.starterFactor/5)*5) : undefined);
    const target = option.target ?? (option.repOffset && !exercise.fastWork && exercise.cap ?
      exercise.target+option.repOffset : exercise.target);
    // An alternative may tighten the resolved slot's effort ceiling, never
    // relax it (including readiness and screening clamps from getSession).
    const caps = [exercise.cap, option.cap, rule?.cap, exercise.readinessAlternativeCap].filter(Number.isFinite);
    const cap = caps.length ? Math.min(...caps) : (rule?.cap ?? option.cap ?? exercise.cap);
    return {...exercise, ...option, ...(rule ?? {}), logKey, low, high:undefined, target, cap,
      weighted:rule?.weighted ?? option.weighted ?? exercise.weighted,
      medBall:rule?.medBall === true,
      ...(foundry && option.weighted === false ? {perHand:false} : {}),
      detail:foundry ? cue : [option.note,cue].filter(Boolean).join(" ")};
  });
  // When a style is given, rank the choices to fit the day: alternatives
  // tagged for the day's style first, neutral ones next, and alternatives
  // tagged for the other style last. The sort is stable, so choices in the
  // same group keep their authored order, and only the order changes —
  // every log key, load and target is untouched. Callers that pass no
  // style (history, progression and CSV lookups) get the authored order,
  // exactly as before.
  if (style) {
    const rank = option => option.style===style ? 0 : option.style ? 2 : 1;
    choices.sort((a,b) => rank(a)-rank(b));
  }
  return choices;
}
// Historical lookup includes one-set challenges; ordinary swap catalogs remain unchanged.
const performedSwapChoices = exercise => swapChoices(exercise, undefined, true);
const exerciseLogKey = exercise => exercise.logKey ?? exercise.id;
// Gear-gated alternatives (RPE template v3): an option may name the
// equipment tick it needs ("needs" — today only the pull-up bar). Such an
// option is OFFERED only while that tick is on in the template settings.
// This filter is display-only — the fold and the Exercise Swaps page
// apply it before their first-three window — while resolution
// (swapChoices itself: history, progression, performed-set lookup)
// always sees the full list, so a variation logged while the tick was on
// still resolves after it is unticked. The active swap is never hidden.
// No Jason/Megan option carries a need, so their lists are untouched.
function swapOptionVisible(option, activeKey) {
  if (option.challengeOnly) return false;
  if (!option.needs || option.logKey === activeKey) return true;
  try {
    return typeof rpeSettings === "function" && !!rpeSettings()?.gear?.[option.needs];
  } catch { return false; }
}
// A rotated slot has four legitimate movements. Show the other three,
// including the original when it is not active. This is display-only:
// the catalog, log keys, and manual swap resolution remain unchanged.
function displayedSwapChoices(original,active,style) {
  const activeKey = exerciseLogKey(active);
  const choices = swapChoices(original,style).filter(option=>swapOptionVisible(option,activeKey));
  if (original.plannedSwap) return [original,...choices]
    .filter(option=>exerciseLogKey(option)!==activeKey).slice(0,3);
  return choices.filter((option,index)=>index<3 || option.logKey===active.logKey);
}
const substitutedExercise = (exercise,key) => swapChoices(exercise).find(option => option.logKey===key) ?? exercise;
// Preserve the exact prescription of any workout already underway at
// release. New sessions stamp their planned defaults before the first
// journal mutation; an explicit manual selection (including the base id)
// always wins. No historic rows are renamed or migrated.
function plannedExerciseKey(exercise,record) {
  if (Object.hasOwn(record?.swaps ?? {},exercise.id)) return record.swaps[exercise.id];
  if (record?.finished || record?.workoutStartedAt || Object.keys(record?.sets ?? {}).length) return undefined;
  return exercise.plannedSwap;
}
function stampPlannedExerciseDefaults(session,record) {
  if (record.finished || record.workoutStartedAt || Object.keys(record.sets ?? {}).length) return;
  for (const exercise of session.exercises) {
    if (!exercise.plannedSwap || Object.hasOwn(record.swaps ?? {},exercise.id)) continue;
    if (!swapChoices(exercise).some(option=>option.logKey===exercise.plannedSwap)) continue;
    (record.swaps ??= {})[exercise.id] = exercise.plannedSwap;
  }
}
function activeExercises(session,record) {
  return session.exercises.map(exercise => substitutedExercise(exercise,plannedExerciseKey(exercise,record)));
}

let selectedSwapExercise = "";
let returnToSwappedExercise = "";

// The exercise name. Jason's standing rule (2026-12-14): tapping any
// exercise opens its demonstration video (exercise-videos.js). Swaps stay
// in each exercise's "Swap exercise" fold.
function swapLink(exercise) {
  if (typeof exerciseVideoLink === "function") return exerciseVideoLink(exercise.name);
  return String(exercise.name);
}

function renderSwaps() {
  const session = getSession(state.week,state.day,currentRecord());
  const original = session.exercises.find(exercise => exercise.id===selectedSwapExercise) ?? session.exercises[0];
  selectedSwapExercise = original.id;
  const record = currentRecord();
  const active = substitutedExercise(original,plannedExerciseKey(original,record));
  const activeKey = active.logKey;
  const howFor = exercise => typeof howToHTML === "function" ? howToHTML(exercise) : "";
  const activeHow = howFor(active);
  return `<div class="workout-layout"><section class="panel swap-panel">
    <div class="session-head"><div><p class="eyebrow">${(typeof cgaWeekLabel === "function" ? cgaWeekLabel(state.week) : "Week "+(state.week+1)).toUpperCase()} · ${session.name.toUpperCase()}</p><h2>Exercise swaps</h2></div>
    <a class="button" href="#workouts">Back to workout</a></div>
    <div class="swap-selectors">
      <label class="field">Training week<select id="training-week">${typeof cgaCycleWeekOptions === "function" ? cgaCycleWeekOptions(state.week) : weeks.map((week,index) => `<option value="${index}" ${index===state.week ? "selected" : ""}>Week ${index+1} · ${week.phase}</option>`).join("")}</select></label>
      <label class="field">Workout day<select id="swap-day">${days.map((day,index) =>
        `<option value="${index}" ${index===state.day ? "selected" : ""}>${"Day "+(index+1)} · ${day.name}</option>`).join("")}</select></label>
      <label class="field">Exercise<select id="swap-exercise">${session.exercises.map(exercise =>
        `<option value="${exercise.id}" ${exercise.id===original.id ? "selected" : ""}>${(exercise.plannedSwap ? substitutedExercise(exercise,plannedExerciseKey(exercise,record)) : exercise).name}</option>`).join("")}</select></label>
    </div>
    <div class="notice"><strong>In this workout · ${active.name}</strong>
    <div>${targetText(active)} · ${active.detail}${active.cap ? ` Effort cap RPE ${active.cap}.` : ""}</div>
    <div>${typeof furnaceProgram !== "undefined" && furnaceProgram ?
      "A swap changes the movement for the rest of this circuit. The circuit's dose — reps, metres or seconds — carries to the substitute." :
      "A swap fills the remaining sets for this exercise. Each variation keeps its own load history."}</div>${activeHow ? `
    ${activeHow}` : ""}</div>
    <div class="swap-options">${displayedSwapChoices(original,active,sessionStyle()).map(option => { const how = howFor(option); return `<article class="set-card swap-option">
      <div><h3>${option.name}</h3><p>${targetText(option)} · ${option.detail}${option.cap ? ` Effort cap RPE ${option.cap}.` : ""}</p>${how ? `
      ${how}` : ""}</div>
      <button class="button ${activeKey===option.logKey ? "" : "primary"}" type="button" data-use-swap="${exerciseLogKey(option)}"
        aria-label="${activeKey===option.logKey ? "Selected" : "Swap to"} ${option.name}" ${activeKey===option.logKey ? "disabled" : ""}>${activeKey===option.logKey ? "Selected" : "Swap in"}</button>
    </article>`; }).join("")}</div>
    ${activeKey && !original.plannedSwap ? `<div class="actions"><button class="button" type="button" data-use-swap="">Restore ${original.name}</button></div>` : ""}
    </section></div>`;
}

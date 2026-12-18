// All demonstration assets are original CGA media. Generated animated illustrations
// are built from demo-source/catalog.py and render.py; older original MP4s remain.
// No redirects, third-party embeds, or remotely licensed footage.
const pinnedExerciseVideos = Object.freeze({});
// Timing-only variants may use their exact base movement video, but the
// CGA prescription must be visible alongside it.
const exerciseVideoVariantCues = {
  "Benchmark — broad jump": "From a stationary two-foot stance, swing the arms and jump forward; land on both feet and hold the landing. Reset before measuring the next attempt.",
  "Broad jump": "Load the hips, swing the arms, jump forward and land softly on both feet. Reset before your next rep.",
  "Standing broad jump": "Start stationary, swing the arms and jump forward from both feet; land softly with knees tracking the toes.",
  "Russian twist": "Sit with knees bent and feet supported. Rotate the rib cage and hands together slowly, keeping the pelvis still.",
  "Tuck jump": "Jump straight up, bring both knees toward the chest, then extend the legs and absorb a soft two-foot landing.",
  "Wall sit": "Keep your back against the wall, feet flat and shins near vertical. Hold your prescribed time at a comfortable depth.",
  "Lateral two-foot hop and stick": "Use a short side-to-side hop with both feet; land softly and stabilize before resetting.",
  "Small diagonal hop and stick": "Use a small diagonal jump; land on both feet, stabilize, and reset.",
  "Easy walk": "Walk at a comfortable easy pace.",
  "Zone 2 · steady bike": "Pedal steadily at your prescribed easy aerobic effort.",
  "Zone 2 · steady row": "Row steadily at your prescribed easy aerobic effort.",
  "Tempo push-up": "Lower for three controlled seconds; maintain a straight body.",
  "Step-back push-up burpee": "Use the step-back variation with a controlled push-up. Step forward and stand; no jump. ",
  "Tempo incline push-up": "Same incline push-up setup; lower for three seconds.",
  "Tempo band-resisted push-up": "Keep the same band across the upper back; lower for three seconds.",
  "Paused bodyweight squat": "Pause two seconds at comfortable depth before standing.",
  "Paused dumbbell box squat": "Pause briefly just above the box without rocking.",
  "Paused glute bridge": "Hold the top position for three seconds with pelvis level.",
  "Tempo inverted row": "Lower for three seconds, keeping the body straight.",
  "Paused dead bug": "Hold each extension for two seconds; keep the lower back still.",
  "Tempo dumbbell row": "Lower the dumbbell for three seconds.",
  "Paused chest-supported row": "Pause at the top for two seconds with chest supported.",
  "Tempo dumbbell RDL": "Lower for three seconds with soft knees and a neutral spine.",
  "Paused split squat": "Pause for two seconds at comfortable depth.",
  "Paused goblet squat": "Pause for two seconds at comfortable depth.",
  "Paused dumbbell overhead press": "Pause briefly at shoulder height; avoid arching."
};

// The pop-up is for single exercises. These Conditioning-tab plans are
// whole circuits (FURNACE's tier clocks), not a movement anyone can
// demonstrate, so they carry no demo button.
const exerciseVideoNotAnExercise = new Set([
  "HIGH tier — 20-minute circuit",
  "MID tier — 15-minute circuit",
  "LOW tier — 10-minute circuit"
]);

const cgaOriginalDemos = Object.freeze({
  "Benchmark — broad jump": "broad-jump",
  "Broad jump": "broad-jump",
  "Standing broad jump": "broad-jump",
  "Russian twist": "russian-twist",
  "Tuck jump": "tuck-jump",
  "Wall sit": "wall-sit",
  "Push jerk": "g001",
  "Lateral two-foot hop and stick": "g002",
  "Small diagonal hop and stick": "g003",
  "Easy walk": "g004",
  "Zone 2 · steady bike": "g005",
  "Zone 2 · steady row": "g006",
  "Tempo push-up": "g007",
  "Step-back push-up burpee": "g008",
  "Tempo incline push-up": "g009",
  "Tempo band-resisted push-up": "g010",
  "Paused bodyweight squat": "g011",
  "Paused dumbbell box squat": "g012",
  "Paused glute bridge": "g013",
  "Tempo inverted row": "g014",
  "Paused dead bug": "g015",
  "Tempo dumbbell row": "g016",
  "Paused chest-supported row": "g017",
  "Tempo dumbbell RDL": "g018",
  "Paused split squat": "g019",
  "Paused goblet squat": "g020",
  "Paused dumbbell overhead press": "g021",
  "Acceleration wall drive": "g022",
  "Aerobic run–walk": "g023",
  "Air squats + row": "g024",
  "Alactic bike sprints": "g025",
  "Alactic bike sprints + steady ride": "g026",
  "Alactic rowing sprints": "g027",
  "Alactic rowing sprints + steady row": "g028",
  "Alactic treadmill sprints": "g029",
  "Alactic treadmill sprints + steady walk": "g030",
  "Assisted pull-up": "g031",
  "Back squat": "g032",
  "Back squat primer": "g033",
  "Band crunch": "g034",
  "Band face pull": "g035",
  "Band Pallof press": "g036",
  "Band pull-apart": "g037",
  "Band pull-through": "g038",
  "Band pulldown": "g039",
  "Band push-up": "g040",
  "Band pushdown": "g041",
  "Band row": "g042",
  "Band-assisted pull-up": "g043",
  "Band-assisted vertical jump or pogos": "g044",
  "Band-resisted push-up": "g045",
  "Banded abduction": "g046",
  "Barbell bench press": "g047",
  "Barbell block pull": "g048",
  "Barbell deadlift": "g049",
  "Barbell floor press": "g050",
  "Barbell front squat": "g051",
  "Barbell glute bridge": "g052",
  "Barbell incline press": "g053",
  "Barbell overhead press": "g054",
  "Barbell Romanian deadlift": "g055",
  "Barbell row": "g056",
  "Barbell speed deadlift": "g057",
  "Bear crawl": "g058",
  "Below-knee hang power clean": "g059",
  "Bench-supported dumbbell row": "g060",
  "Benchmark · Goblet squat reps": "g061",
  "Benchmark · Hip thrust top set": "g062",
  "Benchmark · Side plank hold": "g063",
  "Benchmark — power clean heavy single": "g064",
  "Benchmark — squat top set": "g065",
  "Benchmark — vertical jump": "g066",
  "Bent-knee calf raise": "g067",
  "Bent-knee side plank": "g068",
  "Bent-knee side plank reach-through": "g069",
  "Bent-over dumbbell row": "g070",
  "Bike + farmer carry": "g071",
  "Bird dog": "g072",
  "Board press": "g073",
  "Bodyweight box squat": "g074",
  "Bodyweight reverse lunge": "g075",
  "Bodyweight split squat": "g076",
  "Bodyweight squat": "g077",
  "Bodyweight squat jump": "g078",
  "Bodyweight squats + brisk walk": "g079",
  "Box jump": "g080",
  "Box squat": "g081",
  "Brisk intervals + recovery": "g082",
  "Brisk treadmill walk": "g083",
  "Brisk walk + bodyweight squats": "g084",
  "Brisk walking intervals": "g085",
  "Broad hip snap": "g086",
  "Burpee": "g087",
  "Cable chest press": "g088",
  "Cable face pull": "g089",
  "Cable glute kickback": "g090",
  "Cable hip abduction": "g091",
  "Cable lat pulldown": "g092",
  "Cable lateral raise": "g093",
  "Cable lift": "g094",
  "Cable Pallof press": "g095",
  "Cable pull-through": "g096",
  "Cable pushdown": "g097",
  "Cable reverse fly": "g098",
  "Cable wood chop": "g099",
  "Chest-supported DB row": "g100",
  "Chest-supported dumbbell reverse fly": "g101",
  "Chest-supported dumbbell row": "g102",
  "Chin-up": "g103",
  "Close-grip bench press": "g104",
  "Close-grip incline press": "g105",
  "Close-grip push-up": "g106",
  "Conversational run": "g107",
  "Counter push-up": "g108",
  "Countermovement jump": "g109",
  "DB bench press": "g110",
  "DB farmer carry": "g111",
  "DB overhead press": "g112",
  "DB reverse lunge": "g113",
  "DB Romanian deadlift": "g114",
  "Dead bug": "g115",
  "Deadlift": "g116",
  "Decline push-up": "g117",
  "Deficit deadlift": "g118",
  "Diagonal step and stick": "g119",
  "Dips": "g120",
  "Double dumbbell front squat": "g121",
  "Double dumbbell front-rack carry": "g122",
  "Dumbbell bench press": "g123",
  "Dumbbell box squat": "g124",
  "Dumbbell deadlift": "g125",
  "Dumbbell floor extension": "g126",
  "Dumbbell floor press": "g127",
  "Dumbbell front squat": "g128",
  "Dumbbell hang clean": "g129",
  "Dumbbell hang high pull": "g130",
  "Dumbbell kickstand RDL, shorter range": "g131",
  "Dumbbell kickstand Romanian deadlift": "g132",
  "Dumbbell lateral lunge": "g133",
  "Dumbbell lateral step-up": "g134",
  "Dumbbell overhead press": "g135",
  "Dumbbell pullover": "g136",
  "Dumbbell push press": "g137",
  "Dumbbell reverse lunge": "g138",
  "Dumbbell Romanian deadlift": "g139",
  "Dumbbell row": "g140",
  "Dumbbell snatch": "g141",
  "Dumbbell split squat": "g142",
  "Dumbbell squat to a bench": "g143",
  "Dumbbell step-up": "g144",
  "Dumbbell suitcase carry": "g145",
  "Dumbbell swing": "g146",
  "Dumbbell thruster": "g147",
  "Dumbbell thrusters + row": "g148",
  "Easy incline treadmill walk": "g149",
  "Easy mobility walk": "g150",
  "Easy outdoor run–walk": "g151",
  "Easy recovery": "g152",
  "Easy row": "g153",
  "Easy spin": "g154",
  "Easy treadmill walk": "g155",
  "Easy walk outdoors": "g156",
  "Elevated side plank": "g157",
  "Engine finisher · dumbbell thrusters + row": "g158",
  "Engine finisher · lunges + engine": "g159",
  "Engine finisher · row + farmer carry": "g160",
  "Engine finisher · wall balls + row": "g161",
  "Explosive cable press": "g162",
  "Extra Work Day — carries + incline walk": "g163",
  "Extra Work Day — easy walk + mobility": "g164",
  "Extra Work Day — incline walk + band work": "g165",
  "Farmer carry": "g166",
  "Farmer's carry": "g167",
  "Fast incline push-up": "g168",
  "Fast knee push-up": "g169",
  "Fast squat to calf raise": "g170",
  "Fast standing march": "g171",
  "Fast wall push-up": "g172",
  "Flat dumbbell bench press": "g173",
  "Flat walk": "g174",
  "Frog pump": "g175",
  "Gentle mobility": "g176",
  "Gentle treadmill walk": "g177",
  "Glute bridge": "g178",
  "Goblet carry": "g179",
  "Goblet lateral lunge": "g180",
  "Goblet reverse lunge": "g181",
  "Goblet squat": "g182",
  "Goblet squat + push press + bike": "g183",
  "Good morning": "g184",
  "Half-kneeling ankle rock": "g185",
  "Half-kneeling cable chop": "g186",
  "Half-kneeling cable lift": "g187",
  "Half-kneeling cable Pallof press": "g188",
  "Half-kneeling cable rotation": "g189",
  "Half-kneeling medicine-ball chop": "g190",
  "Half-kneeling pallof press": "g191",
  "Half-kneeling single-arm cable press": "g192",
  "Half-kneeling single-arm DB press": "g193",
  "Half-kneeling single-arm dumbbell press": "g194",
  "Half-kneeling thoracic rotation": "g195",
  "Hamstring walkout": "g196",
  "Hand-release push-up": "g197",
  "Hang power clean": "g198",
  "Hang power snatch": "g199",
  "Hanging knee raise": "g200",
  "Heel tap": "g201",
  "Heel tap dead bug": "g202",
  "Heel walk": "g203",
  "Heel-dig bridge": "g204",
  "Hex-bar deadlift": "g205",
  "High-bar back squat": "g206",
  "High-incline push-up": "g207",
  "Hip hinge drill": "g208",
  "Hip thrust": "g209",
  "Incline chest-supported dumbbell row": "g210",
  "Incline DB bench press": "g211",
  "Incline push-up": "g212",
  "Inverted barbell row": "g213",
  "Inverted row": "g214",
  "Jumping lunges": "g215",
  "Kettlebell deadlift": "g216",
  "Kettlebell goblet box squat": "g217",
  "Kettlebell goblet carry": "g218",
  "Kettlebell high pull": "g219",
  "Kettlebell Romanian deadlift": "g220",
  "Kettlebell swing": "g221",
  "Kettlebell thruster": "g222",
  "Kickstand dumbbell RDL": "g223",
  "Landmine press": "g224",
  "Lat pulldown": "g225",
  "Lateral bound and stick": "g226",
  "Lateral raise": "g227",
  "Lateral step and stick": "g228",
  "Lateral step-overs": "g229",
  "Light DB squat jump": "g230",
  "Light suitcase carry": "g231",
  "Light treadmill walk": "g232",
  "Low alternating step taps": "g233",
  "Low box jump": "g234",
  "Low dumbbell step-up": "g235",
  "Low pogos": "g236",
  "Low step-up": "g237",
  "Low vertical jump and stick": "g238",
  "Lying knee tuck": "g239",
  "March in place": "g240",
  "Med-ball chest throw": "g241",
  "Medicine-ball chest pass": "g242",
  "Medicine-ball overhead throw": "g243",
  "Medicine-ball scoop toss": "g244",
  "Medicine-ball slam": "g245",
  "Medicine-ball wall throw": "g246",
  "Mobility flow": "g247",
  "Mountain climbers": "g248",
  "Neutral-grip dumbbell bench press": "g249",
  "Neutral-grip pulldown": "g250",
  "Nordic curl negatives": "g251",
  "Norwegian 4×4 · bike": "g252",
  "Norwegian 4×4 · rower": "g253",
  "Norwegian 4×4 · treadmill": "g254",
  "One-arm dumbbell row": "g255",
  "Pallof press": "g256",
  "Paused bench press": "g257",
  "Pike push-up": "g258",
  "Pin press": "g259",
  "Plank": "g260",
  "Plyo push-up": "g261",
  "Power clean": "g262",
  "Practice countermovement jump": "g263",
  "Practice DB squat jump": "g264",
  "Practice low pogos": "g265",
  "Prone band hamstring curl": "g266",
  "Prone glute squeeze": "g267",
  "Prone single-arm W raise": "g268",
  "Prone snow angel": "g269",
  "Prone T raise": "g270",
  "Prone W raise": "g271",
  "Prone Y raise": "g272",
  "Pull-up": "g273",
  "Push press": "g274",
  "Push-up": "g275",
  "Quadruped reach-through": "g276",
  "Quadruped shoulder reach": "g277",
  "Quick heel raises": "g278",
  "Quick low line hops": "g279",
  "Rack pull": "g280",
  "Rear-delt raise": "g281",
  "Rear-foot-elevated split squat": "g282",
  "Recovery walk": "g283",
  "Relaxed outdoor walk": "g284",
  "Reverse lunges + engine": "g285",
  "Ring row": "g286",
  "Rotational med-ball throw": "g287",
  "Run + suitcase carry": "g288",
  "Safety squat bar squat": "g289",
  "Sandbag bear-hug carry": "g290",
  "Sandbag front-load carry": "g291",
  "Seated ankle dorsiflexion": "g292",
  "Seated cable row": "g293",
  "Seated dumbbell calf raise": "g294",
  "Seated dumbbell overhead press": "g295",
  "Seated fast march": "g296",
  "Seated march": "g297",
  "Seated medicine-ball chest pass": "g298",
  "Seated single-arm dumbbell press": "g299",
  "Seated toe raise": "g300",
  "Shallow supported split squat": "g301",
  "Short lateral bound and stick": "g302",
  "Short run–walk": "g303",
  "Short-range hamstring walkout": "g304",
  "Side plank": "g305",
  "Side plank with rotation": "g306",
  "Side plank with staggered feet": "g307",
  "Side steps": "g308",
  "Side-lying abduction": "g309",
  "Single-arm cable pulldown": "g310",
  "Single-arm cable row": "g311",
  "Single-arm dumbbell row": "g312",
  "Single-arm front rack carry": "g313",
  "Single-arm wall press": "g314",
  "Single-leg balance reach": "g315",
  "Single-leg bridge, shorter range": "g316",
  "Single-leg dumbbell Romanian deadlift": "g317",
  "Single-leg glute bridge": "g318",
  "Single-leg Romanian deadlift": "g319",
  "Sit-to-stand": "g320",
  "Skater hops": "g321",
  "Slider hamstring curl": "g322",
  "Slow treadmill walk": "g323",
  "Small two-foot line hop": "g324",
  "Snap-down to athletic stance": "g325",
  "Snatch balance drill": "g326",
  "Speed bench press": "g327",
  "Speed box squat": "g328",
  "Split squat": "g329",
  "Split-stance cross-body reach": "g330",
  "Squat to calf raise": "g331",
  "Squat to pins": "g332",
  "Stability-ball back extension": "g333",
  "Stability-ball dead bug": "g334",
  "Stability-ball dumbbell bench press": "g335",
  "Stability-ball hamstring curl": "g336",
  "Stability-ball rollout": "g337",
  "Staggered glute bridge": "g338",
  "Standing ankle rock": "g339",
  "Standing cable crunch": "g340",
  "Standing cable rotation": "g341",
  "Standing calf raise": "g342",
  "Standing controlled march": "g343",
  "Standing fast arm drive": "g344",
  "Standing medicine-ball chop": "g345",
  "Standing medicine-ball lift": "g346",
  "Standing medicine-ball scoop toss": "g347",
  "Standing one-arm dumbbell press": "g348",
  "Standing scapular retraction": "g349",
  "Standing single-arm dumbbell press": "g350",
  "Standing toe raise with support": "g351",
  "Standing trunk rotation": "g352",
  "Standing vertical jump": "g353",
  "Steady aerobic work": "g354",
  "Steady bike": "g355",
  "Steady brisk walk": "g356",
  "Steady incline walk": "g357",
  "Steady row": "g358",
  "Step-up": "g359",
  "Step-ups + engine": "g360",
  "Suitcase carry": "g361",
  "Suitcase hold": "g362",
  "Suitcase march": "g363",
  "Sumo deadlift": "g364",
  "Supine alternating march": "g365",
  "Supported ankle circles": "g366",
  "Supported hip extension": "g367",
  "Supported knee drive": "g368",
  "Supported lateral lunge": "g369",
  "Supported lateral weight shift": "g370",
  "Supported low step-up": "g371",
  "Supported reverse lunge": "g372",
  "Supported single-leg balance reach": "g373",
  "Supported single-leg calf raise": "g374",
  "Supported single-leg dumbbell RDL": "g375",
  "Supported single-leg stance": "g376",
  "Supported split squat": "g377",
  "Supported squat": "g378",
  "Supported step-up": "g379",
  "Supported toe tap": "g380",
  "Tall clean drill": "g381",
  "Tall-kneeling medicine-ball slam": "g382",
  "Tandem stance reach": "g383",
  "Trap-bar deadlift": "g384",
  "Treadmill test · 15 min at 4% incline": "g385",
  "Treadmill walk": "g386",
  "Treadmill walk · intervals": "g387",
  "Treadmill walk · steady": "g388",
  "Vertical jump and stick": "g389",
  "Walk-out burpee": "g390",
  "Wall balls + row": "g391",
  "Wall push-up": "g392",
  "Wall-supported shin raise": "g393",
  "Wide-stance good morning": "g394",
  "Zone 2 · steady incline walk or jog": "g395",
});
const cgaDemoPlaceholders = new Set();
const brandedDemoBlocklist = ["96zJo3nlmHI","4wNNCQj2mV4","BDA3DERQKFk","-cdph8hv0O0"];
function exerciseVideoPin(name) {
  if (!Object.hasOwn(cgaOriginalDemos, name)) return null;
  const id = cgaOriginalDemos[name];
  return {id,start:0,kind:/^g\d{3}$/.test(id) ? "gif" : "local"};
}
function exerciseVideoURL(name) {
  const pin = exerciseVideoPin(name);
  return !pin ? null : pin.kind === "gif" ? "/demos/" + pin.id + ".gif" : "/cga-demo-" + pin.id + ".mp4";
}
function exerciseVideoEmbedURL() { return null; }

function exerciseVideoEscape(value) {
  return String(value).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// Attributes shared by both link styles. A pinned demo opens in the
// in-app pop-up (data-video-id); the href is the same specific video, for
// a long-press or if scripts fail.
function exerciseVideoAttrs(name) {
  const pin = exerciseVideoPin(name);
  const safe = exerciseVideoEscape(name);
  if (pin) return `href="${exerciseVideoEscape(exerciseVideoURL(name))}" data-exercise-video="${safe}" data-video-local="${exerciseVideoEscape(pin.id)}"`;
  if (!pin) return `href="#demo-unavailable" data-exercise-video="${safe}" data-demo-unavailable="true"`;
}

// The exercise name itself, as a link to its demo. The ▶ marker is drawn
// by CSS so the link's text stays exactly the exercise name.
function exerciseVideoLink(name) {
  const safe = exerciseVideoEscape(name);
  return `<a class="exercise-video-link" ${exerciseVideoAttrs(name)} aria-label="${safe} — watch the demo">${safe}</a>`;
}

// A small "Watch how" link, for places where the exercise name sits
// inside a button (an Alternatives option, a conditioning plan, a logged
// set) and so cannot be the link itself.
function exerciseVideoButtonHTML(name, compact = false) {
  if (exerciseVideoNotAnExercise.has(name)) return "";
  const safe = exerciseVideoEscape(name);
  return `<div class="howto${compact ? " compact" : ""}"><a class="howto-video" ${exerciseVideoAttrs(name)} aria-label="Watch how to do ${safe}"><span aria-hidden="true">▶</span> Watch how</a></div>`;
}

// Inline demo for the active exercise card: an expandable 16:9 player
// that mounts the pinned exercise-specific video in place (no modal,
// no new tab). The media is created only when opened, so a workout
// page never loads dozens of players at once.
function exerciseInlineDemoHTML(name) {
  if (exerciseVideoNotAnExercise.has(name)) return "";
  const pin = exerciseVideoPin(name);
  const safe = exerciseVideoEscape(name);
  if (!pin) return `<div class="inline-demo cga-demo-placeholder" data-demo-placeholder="${safe}"><span class="cga-demo-brand">CGA ATHLETICS</span><span class="cga-demo-name">${safe}</span><span class="cga-demo-note">Demonstration coming soon — follow the technique below.</span></div>`;
  // CGA-branded demo area: no third-party thumbnail, logo or watermark is
  // shown on the CGA surface; the pinned video plays inline on tap.
  return `<details class="inline-demo" data-inline-demo="${safe}"><summary aria-label="Watch the ${safe} demo inline"><span class="inline-demo-poster cga-demo-art" aria-hidden="true"><span class="cga-demo-brand">CGA ATHLETICS</span><span class="cga-demo-name">${safe}</span></span><span class="inline-demo-play" aria-hidden="true">▶</span><span class="inline-demo-label">Watch demonstration</span></summary><div class="inline-demo-frame"></div></details>`;
}
function exerciseTechniqueCue(name) {
  return exerciseVideoVariantCues[name] || "";
}
// One player factory is used by both inline cards and the exercise-name modal.
function exerciseMountDemo(frame, name) {
  const pin = exerciseVideoPin(name);
  if (!pin || frame.querySelector("img,video,iframe")) return false;
  if (pin.kind === "gif") {
    const img = document.createElement("img");
    img.src = exerciseVideoURL(name);
    img.alt = name + " — original animated CGA exercise demonstration";
    img.style.cssText = "display:block;width:100%;height:100%;object-fit:contain";
    img.decoding = "async";
    img.onerror = () => {
      if (img.parentNode !== frame) return;
      frame.textContent = "Demonstration temporarily unavailable. Follow the exercise technique.";
    };
    frame.appendChild(img);
    return true;
  }
  if (pin.kind === "local") {
    const video = document.createElement("video");
    video.src = exerciseVideoURL(name);
    video.title = name + " — original CGA demonstration";
    video.setAttribute("aria-label", video.title);
    video.muted = true;
    video.defaultMuted = true;
    video.autoplay = true;
    video.loop = true;
    video.controls = true;
    video.playsInline = true;
    video.setAttribute("playsinline", "");
    video.preload = "metadata";
    video.style.cssText = "display:block;width:100%;height:100%;object-fit:contain";
    frame.appendChild(video);
    return true;
  }
  return false;
}
function exerciseStopDemo(frame) {
  if (!frame) return;
  // Removing source and element stops local playback and network activity.
  for (const video of frame.querySelectorAll("video")) {
    video.removeAttribute("autoplay");
    video.removeAttribute("src");
  }
  frame.innerHTML = "";
}
if (typeof document !== "undefined") {
  document.addEventListener("toggle", event => {
    const box = event.target;
    if (!box?.matches?.("details.inline-demo")) return;
    const frame = box.querySelector(".inline-demo-frame");
    if (!frame) return;
    if (!box.open) { exerciseStopDemo(frame); return; }
    exerciseMountDemo(frame, box.dataset.inlineDemo);
  }, true);
}

// ---- The in-app pop-up player ---------------------------------------------
function exerciseVideoClose() {
  const dialog = document.getElementById("demo-player");
  if (!dialog) return;
  const frame = dialog.querySelector(".demo-player-frame");
  exerciseStopDemo(frame);
  if (typeof dialog.close === "function" && dialog.open) dialog.close();
  dialog.removeAttribute("open");
  dialog.hidden = true;
  const back = exerciseVideoClose.returnFocus;
  exerciseVideoClose.returnFocus = null;
  if (back && document.contains(back)) back.focus();
}

function exerciseVideoOpen(name, trigger) {
  // An unknown name opens a local error, never a search results page.
  let dialog = document.getElementById("demo-player");
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.id = "demo-player";
    dialog.className = "demo-player";
    dialog.setAttribute("aria-labelledby", "demo-player-title");
    dialog.innerHTML = `<div class="demo-player-head"><h2 id="demo-player-title"></h2>` +
      `<button type="button" class="button demo-player-close" data-demo-close aria-label="Close the demo">Close</button></div>` +
      `<p class="demo-player-cue" hidden></p><div class="demo-player-frame"></div>`;
    dialog.addEventListener("click", event => {
      if (event.target === dialog || event.target.closest("[data-demo-close]")) exerciseVideoClose();
    });
    dialog.addEventListener("cancel", event => { event.preventDefault(); exerciseVideoClose(); });
    document.body.appendChild(dialog);
  }
  dialog.querySelector("#demo-player-title").textContent = name;
  const cue = dialog.querySelector(".demo-player-cue");
  cue.textContent = exerciseVideoVariantCues[name] || "";
  cue.hidden = !cue.textContent;
  const frame = dialog.querySelector(".demo-player-frame");
  exerciseStopDemo(frame);
  if (!exerciseMountDemo(frame, name)) {
    frame.textContent = "A verified demonstration is not available for this exercise yet.";
  }
  exerciseVideoClose.returnFocus = trigger || null;
  dialog.hidden = false;
  if (typeof dialog.showModal === "function") { if (!dialog.open) dialog.showModal(); }
  else dialog.setAttribute("open", "");
  dialog.querySelector("[data-demo-close]").focus();
  return true;
}

// One delegated listener covers every demo link the app ever renders.
if (typeof document !== "undefined") {
  document.addEventListener("click", event => {
    const link = event.target.closest?.("a[data-exercise-video]");
    if (!link || event.defaultPrevented) return;
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (exerciseVideoOpen(link.dataset.exerciseVideo, link)) event.preventDefault();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && document.getElementById("demo-player")?.hasAttribute("open")) exerciseVideoClose();
  });
}

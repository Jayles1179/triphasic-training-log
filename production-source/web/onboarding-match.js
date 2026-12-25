// CGA Athletics onboarding assessment → program recommendation.
// One shared engine: the Worker bundles this file (scripts/build.mjs) and
// is the authority that assigns the program; the iOS app's onboarding
// screens load the same file to explain the answer. It recommends ONE
// existing CGA template and says why, instead of listing every template.
// It never overrides the existing safety rules: the PAR-Q+ screening,
// the adults-only age gate and the RPE caps in screening.js still apply
// inside the program exactly as for every other member.
const cgaProgramMatch = (() => {
  const PROGRAMS = {
    essentials:{name:"Foundry Strength", summary:"Full-body strength in two or three 15–30 minute sessions a week."},
    functional:{name:"Functional Performance", summary:"Single-leg strength, better movement, power and a strong core for everyday life and sport."},
    rpe:{name:"RPE Training", summary:"Full-body sessions around one main lift a day, adjusted every day to how you feel."},
    tut:{name:"PULSE", summary:"Controlled tempo training — every lowering, pause and lift is timed for you."},
    furnace:{name:"FURNACE", summary:"Timed total-body circuits; your readiness check-in sets the clock."},
    alloy:{name:"ALLOY", summary:"Strength and fitness together: a heavy lift, power work and a short cardio finisher each session."},
    athlete:{name:"Athlete", summary:"Power and strength for sport: fast lifts like cleans, jumps and a main lift that changes each day."},
    conjugate:{name:"Tempered", summary:"Heavy days and speed days each week for experienced barbell lifters."},
    ignition:{name:"IGNITION", summary:"Speed and explosiveness: each heavy strength set is paired with a fast jump, throw or sprint drill."},
    cobalt:{name:"COBALT", summary:"Build muscle: three full-body sessions where every exercise works the muscle in its stretched position."},
    vise:{name:"VISE", summary:"Strength, static holds and balance: each session ends with four 2-minute wall sits, plus an optional walk."}
  };
  // The program library's organization (Jason, 2026-12-18): every member
  // template sits in exactly ONE goal-based category, with its level,
  // weekly shape, session length and equipment stated plainly, so a
  // member can see the whole library at a glance and choose with
  // confidence. The picker page and the program finder both read this.
  const CATEGORIES = [
    {id:"start", name:"Start Here", blurb:"New to lifting, coming back, or short on time.", programs:["essentials"]},
    {id:"strength", name:"Strength & Muscle", blurb:"Get stronger and build muscle on the big lifts.", programs:["rpe", "cobalt", "tut", "conjugate"]},
    {id:"speed", name:"Speed, Power & Sport", blurb:"Run faster, jump higher, move quicker for your sport.", programs:["ignition", "athlete"]},
    {id:"conditioning", name:"Conditioning & Fat Loss", blurb:"Build your engine and burn more in less time.", programs:["furnace", "alloy"]},
    {id:"move", name:"Move Better", blurb:"Balance, single-leg strength and a strong trunk for life and sport.", programs:["functional", "vise"]}
  ];
  const DETAILS = {
    essentials:{level:"Beginner", week:"2 days + 1 optional", minutes:"15–30 min", equipment:"Dumbbells or a full gym"},
    rpe:{level:"All levels", week:"3 days + optional", minutes:"45–60 min", equipment:"Full gym"},
    tut:{level:"All levels · joint-friendly", week:"2 days + optional", minutes:"30–45 min", equipment:"Dumbbells or a full gym"},
    conjugate:{level:"Advanced", week:"4 days + 1 optional", minutes:"60+ min", equipment:"Barbell & rack"},
    ignition:{level:"Intermediate+", week:"3 days + optional recovery", minutes:"45–60 min", equipment:"Full gym"},
    athlete:{level:"Intermediate+", week:"3 days + 1 optional", minutes:"60 min", equipment:"Barbell & rack"},
    furnace:{level:"All levels", week:"Up to 4 circuit days", minutes:"10–20 min circuits", equipment:"Dumbbells & kettlebells"},
    alloy:{level:"Intermediate+", week:"3 days + 1 optional", minutes:"45–60 min", equipment:"Full gym"},
    cobalt:{level:"Intermediate+", week:"3 days + 1 optional", minutes:"40–55 min", equipment:"Full gym"},
    vise:{level:"All levels", week:"3 days + 1 optional", minutes:"45–60 min", equipment:"Dumbbells or a full gym"},
    functional:{level:"All levels", week:"3 days + optional", minutes:"45 min", equipment:"Dumbbells or a full gym"}
  };
  // Plain-English guide to the words members see in the app (Jason,
  // 2026-12-18: clean up jargon for novices and experienced lifters).
  const GLOSSARY = [
    ["CGA Coach", "Your in-app training guide. Share how training is going, review adjustments and find a different program when your goals change."],
    ["PULSE", "An eight-week strength program built around controlled, timed repetitions. It is separate from CGA Coach."],
    ["RPE (effort score)", "How hard a set felt, from 1 to 10. 10 means you couldn’t do one more rep; 7 means about three reps left in the tank. Your RPE sets your next weights."],
    ["Readiness check-in", "A 20-second question set before each workout — sleep, soreness, energy. It picks today’s level so hard days stay safe and good days push."],
    ["HIGH / MID / LOW day", "Today’s level from your check-in: HIGH is the full workout, MID is a lighter version, LOW is an easy day that still counts."],
    ["Main lift", "The day’s most important exercise (like a squat or bench press). It comes first, when you’re fresh."],
    ["Unload week", "A planned lighter week (usually weeks 4 and 8) so your body can recover and come back stronger."],
    ["Tempo", "How many seconds to lower, pause and lift on each rep — for example 3-1-1 means 3 down, 1 pause, 1 up."],
    ["Superset / pair", "Two exercises done back-to-back, then rest. It saves time without cutting work."],
    ["Swap / alternative", "A listed substitute for an exercise when you lack the equipment or something hurts."],
    ["Personal record (PR)", "Your best estimated performance on an exercise so far. The app spots them for you."],
    ["Volume", "Total weight moved: weight × reps, added up across your sets."]
  ];
  const categoryOf = id => CATEGORIES.find(category => category.programs.includes(id)) ?? null;
  const EXPERIENCE = ["new", "returning", "intermediate", "advanced"];
  const GOALS = ["strength", "health", "everyday", "fat_loss", "muscle", "conditioning", "sport", "speed"];
  const EQUIPMENT = ["full_gym", "home_gym", "dumbbells", "minimal"];
  const LIMITS = ["none", "lower_back", "knee", "shoulder", "hip", "other", "unknown"];
  // One eligibility table drives every path that can name a program
  // (the coach switcher, Find My Program, onboarding, profile match and
  // coach alternatives). Missing data lowers the choice, never raises it.
  const PROGRAM_RULES = {
    essentials: { rank: 0, equip: 0, days: 2, minutes: 15, foundational: true },
    functional: { rank: 0, equip: 1, days: 2, minutes: 30, foundational: true },
    tut: { rank: 0, equip: 1, days: 2, minutes: 30, foundational: true },
    furnace: { rank: 0, equip: 1, days: 2, minutes: 10, foundational: true },
    rpe: { rank: 0, equip: 3, days: 3, minutes: 45, foundational: false },
    alloy: { rank: 2, equip: 3, days: 3, minutes: 45, foundational: false },
    athlete: { rank: 2, equip: 2, days: 3, minutes: 45, foundational: false },
    conjugate: { rank: 3, equip: 3, days: 4, minutes: 60, foundational: false },
    ignition: { rank: 2, equip: 3, days: 3, minutes: 45, foundational: false },
    cobalt: { rank: 2, equip: 3, days: 3, minutes: 40, foundational: false },
    vise: { rank: 0, equip: 1, days: 3, minutes: 45, foundational: false },
    triphasic: { rank: 2, equip: 3, days: 3, minutes: 45, foundational: false },
    megan: { rank: 0, equip: 1, days: 2, minutes: 20, foundational: true }
  };
  const EXPERIENCE_RANK = { new: 0, returning: 1, intermediate: 2, advanced: 3 };
  const EQUIPMENT_RANK = { minimal: 0, dumbbells: 1, home_gym: 2, full_gym: 3, gym: 3 };
  const TIME_CONTEXT = { short: { daysPerWeek: 2, minutes: 30 }, standard: { daysPerWeek: 3, minutes: 45 }, more: { daysPerWeek: 4, minutes: 60 } };
  const GOAL_TO_FINDER = { strength: "strength", muscle: "muscle", speed: "speed", sport: "sport", conditioning: "conditioning", fat_loss: "conditioning", everyday: "everyday", health: "everyday", joints: "joints" };
  const FOUNDATIONAL = Object.keys(PROGRAM_RULES).filter(id => PROGRAM_RULES[id].foundational);
  function eligibilityContext(source = {}, extra = {}) {
    const year = extra.currentYear ?? new Date().getFullYear();
    const rawScreening = extra.screening !== undefined ? extra.screening : source.screening;
    const screening = rawScreening && typeof rawScreening === "object" ? {
      status: rawScreening.status ?? "unscreened", coachCleared: !!rawScreening.coachCleared,
      birthYear: rawScreening.birthYear ?? null, over45: rawScreening.over45 ?? null,
      underage: !!rawScreening.underage, notApplicable: !!rawScreening.notApplicable
    } : null;
    const birthYear = source.birthYear ?? extra.birthYear ?? screening?.birthYear ?? null;
    const age = extra.age ?? source.age ?? (Number.isInteger(birthYear) ? year - birthYear : null);
    const time = source.time && TIME_CONTEXT[source.time] ? TIME_CONTEXT[source.time] : null;
    const singleGoal = source.goal ?? extra.goal;
    const goals = Array.isArray(source.goals) ? source.goals :
      (Array.isArray(extra.goals) ? extra.goals : (singleGoal ? [singleGoal] : null));
    const limitations = Array.isArray(source.limitations) ? source.limitations :
      (Array.isArray(extra.limitations) ? extra.limitations : null);
    const minutesAnswer = value => {
      if (value === "" || value == null) return null;
      const n = Number(value);
      return Number.isFinite(n) && n >= 0 ? n : null;
    };
    const sourceMinutes = minutesAnswer(source.minutes), extraMinutes = minutesAnswer(extra.minutes);
    const minutes = sourceMinutes != null ? sourceMinutes :
      (extraMinutes != null ? extraMinutes : (time ? time.minutes : null));
    return {
      age,
      over45: extra.over45 ?? source.over45 ?? screening?.over45 ?? (age != null ? age >= 45 : null),
      screening, underage: !!(extra.underage ?? source.underage ?? screening?.underage),
      experience: source.experience ?? extra.experience ?? null,
      equipment: source.equipment ?? extra.equipment ?? null,
      goals,
      daysPerWeek: Number.isInteger(source.daysPerWeek) ? source.daysPerWeek :
        (Number.isInteger(extra.daysPerWeek) ? extra.daysPerWeek : (time ? time.daysPerWeek : null)),
      minutes,
      minutesNoLimit: minutes === 0,
      limitations
    };
  }
  function eligibility(program, raw = {}) {
    const rule = PROGRAM_RULES[program];
    if (!rule) return {ok:false, reasons:["Unknown program."]};
    const ctx = eligibilityContext(raw, raw);
    const reasons = [];
    if (ctx.underage || (ctx.age != null && ctx.age < 18)) reasons.push("CGA Athletics programs are for adults 18 and over.");
    const rank = EXPERIENCE_RANK[ctx.experience] ?? 0;
    if (rank < rule.rank) reasons.push(rule.rank >= 3 ? "Built for experienced barbell lifters." : "Built for people training consistently for a year or more.");
    const equip = EQUIPMENT_RANK[ctx.equipment] ?? 0;
    if (equip < rule.equip) reasons.push(rule.equip >= 3 ? "Needs a full gym." : rule.equip >= 2 ? "Needs a barbell and rack or a full gym." : "Needs dumbbells or kettlebells.");
    const days = ctx.daysPerWeek ?? 2;
    if (days < rule.days) reasons.push(`Needs ${rule.days} training days a week.`);
    if (ctx.minutes == null) {
      if (!rule.foundational) reasons.push("Tell us how much time you have for a session.");
    } else if (!ctx.minutesNoLimit && ctx.minutes < rule.minutes) reasons.push(`Needs about ${rule.minutes} minutes a session.`);
    const limitationsKnown = Array.isArray(ctx.limitations) && ctx.limitations.length > 0 && !ctx.limitations.includes("unknown");
    const limited = limitationsKnown ? ctx.limitations.some(limit => limit !== "none") : true;
    if (limited && !rule.foundational) reasons.push(limitationsKnown
      ? "Higher-demand movements need an all-level program with listed alternatives when you have a limitation."
      : "Limitations are not answered yet. Choose None or any areas to work around so CGA Coach can check this program.");
    const screening = ctx.screening;
    const screeningRestricted = !screening ? true : screening.notApplicable ? false :
      ((!screening.coachCleared && screening.status !== "cleared") || !!screening.underage);
    if (screeningRestricted && !rule.foundational) reasons.push(screening?.status === "pending_clearance"
      ? "Screening clearance is pending before this program."
      : "Complete your safety screening before this program.");
    if (ctx.age != null && ctx.age >= 65 && !rule.foundational) reasons.push("For ages 65 and over, start with an all-level program.");
    const over45Restricted = screening?.notApplicable && ctx.over45 == null && ctx.age == null
      ? false : (ctx.over45 !== false && !screening?.coachCleared);
    if (over45Restricted && rule.rank >= 2) reasons.push("Over 45 without coach clearance, stay with an all-level program.");
    return {ok: reasons.length === 0, reasons};
  }
  function firstEligible(list, ctx, exclude = "") {
    return [...new Set(list)].find(id => id && id !== exclude && Object.hasOwn(PROGRAM_RULES, id) && PROGRAMS[id] && eligibility(id, ctx).ok) ?? null;
  }
  // Lifestyle and sport are routes into existing templates, not new programs.
  const PATHWAYS = [["sport","Athletic performance"],["work","Strength for work"],["busy","Fitness for a busy life"],["strength","Build strength and confidence"],["active","Active for life"],["adaptive","Adaptive fitness"]];
  const SPORTS = [["none","No specific sport"],["football","Football"],["basketball","Basketball"],["baseball","Baseball / softball"],["volleyball","Volleyball"],["soccer","Soccer"],["hockey","Hockey / field hockey"],["lacrosse","Lacrosse"],["track","Track & field"],["endurance","Cross country / distance running / cycling"],["swimming","Swimming"],["tennis","Tennis / racket sports"],["wrestling","Wrestling / combat sports"],["other","Other / all-around athlete"]];
  const option = (list, value) => list.some(([id]) => id === value);
  function validContext(a) {
    if (a.pathway != null && !option(PATHWAYS,a.pathway)) return {ok:false,error:"Choose a training pathway."};
    if (a.sport != null && !option(SPORTS,a.sport)) return {ok:false,error:"Choose a sport."};
    if (a.pathway === "sport" && (!a.sport || a.sport === "none")) return {ok:false,error:"Choose your sport or all-around athlete."};
    if (a.heightCm != null && !(Number.isFinite(a.heightCm) && a.heightCm >= 120 && a.heightCm <= 230)) return {ok:false,error:"Check your height."};
    if (a.weightKg != null && !(Number.isFinite(a.weightKg) && a.weightKg >= 30 && a.weightKg <= 300)) return {ok:false,error:"Check your bodyweight."};
    if (a.units != null && !["imperial","metric"].includes(a.units)) return {ok:false,error:"Choose units."};
    return {ok:true};
  }
  const STRESS = ["low", "moderate", "high"];
  const oneOf = (value, list) => list.includes(value);
  function validate(a) {
    const year = new Date().getFullYear();
    if (!a || typeof a !== "object") return {ok:false, error:"Missing answers"};
    if (!Number.isInteger(a.birthYear) || a.birthYear < 1900 || a.birthYear > year) return {ok:false, error:"Enter your birth year."};
    if (!oneOf(a.experience, EXPERIENCE)) return {ok:false, error:"Choose your training experience."};
    if (!Array.isArray(a.goals) || !a.goals.length || a.goals.length > 3 || !a.goals.every(g => oneOf(g, GOALS))) return {ok:false, error:"Choose one to three goals."};
    if (!oneOf(a.equipment, EQUIPMENT)) return {ok:false, error:"Choose your equipment."};
    if (!Number.isInteger(a.daysPerWeek) || a.daysPerWeek < 2 || a.daysPerWeek > 6) return {ok:false, error:"Choose 2–6 days a week."};
    if (![20, 30, 45, 60].includes(a.minutes)) return {ok:false, error:"Choose a workout length."};
    if (!Array.isArray(a.limitations) || !a.limitations.length || !a.limitations.every(l => oneOf(l, LIMITS))) return {ok:false, error:"Choose any limitations, or none."};
    if (![1, 2, 3].includes(a.jobTier)) return {ok:false, error:"Choose how physical your work is."};
    if (typeof a.sleepHours !== "number" || a.sleepHours < 3 || a.sleepHours > 12) return {ok:false, error:"Enter your usual sleep."};
    if (!oneOf(a.stress, STRESS)) return {ok:false, error:"Choose your stress level."};
    if (!Number.isInteger(a.readiness) || a.readiness < 1 || a.readiness > 10) return {ok:false, error:"Rate how you feel today."};
    return validContext(a);
  }
  function recommend(a, currentYear, extra = {}) {
    const age = currentYear - a.birthYear;
    if (age < 18) {
      return {underage:true, program:null, alternatives:[], reasons:["CGA Athletics programs are for adults 18 and over. Your account is on hold — no charge applies to a program you can’t use, and you can delete the account in Profile."]};
    }
    const eligibleCtx = eligibilityContext({...a, birthYear:a.birthYear}, {...extra, currentYear});
    const goals = new Set(a.goals);
    const limitationsMissing = !Array.isArray(a.limitations) || !a.limitations.length || a.limitations.includes("unknown");
    const limited = limitationsMissing ? true : a.limitations.some(limit => limit !== "none");
    const beginner = a.experience === "new" || a.experience === "returning";
    const advanced = a.experience === "advanced";
    const barbellAccess = a.equipment === "full_gym" || a.equipment === "home_gym";
    const lowRecovery = (Number.isFinite(a.sleepHours) && a.sleepHours < 6) || a.stress === "high" || a.jobTier === 3;
    const branch = [];
    let program;
    const context = a.pathway != null;
    const tight = context && a.minutes <= 30;
    const circuitFit = context && !beginner && !limited && age < 65 &&
      a.equipment !== "minimal" && tight &&
      (a.pathway === "work" || a.pathway === "busy" || a.jobTier === 3 || goals.has("conditioning"));
    if (circuitFit) {
      program = "furnace";
      branch.push("You have limited time, so FURNACE uses short total-body circuits and adjusts the day's effort to your readiness.");
    } else if (beginner || a.daysPerWeek <= 2 || a.minutes <= 20 || age >= 65 || tight) {
      program = "essentials";
      if (beginner) branch.push(a.experience === "new" ? "You’re new to lifting, so you start with four basic movements — squat, hinge, push and pull — and build from there." : "You’re returning to training, so the plan rebuilds your base before adding load.");
      else if (age >= 65) branch.push("It keeps strength work simple, joint-friendly and consistent — the training that matters most for staying strong and independent.");
      else branch.push(`It fits ${a.daysPerWeek <= 2 ? "two training days" : "short sessions"} without cutting corners.`);
    } else if (limited) {
      program = goals.has("muscle") || goals.has("strength") ? "tut" : "functional";
      if (limitationsMissing) branch.push("Limitations are not answered yet, so CGA Coach starts you on an all-level program with listed alternatives. Choose None or any areas to work around in About you to check higher-demand programs.");
      else branch.push(program === "tut"
        ? "Controlled tempo builds strength and muscle with lighter loads — easier on a sensitive joint."
        : "It builds single-leg strength, stability and movement quality, with alternatives for exercises that bother you.");
    } else if (context && a.pathway === "sport" && a.sport && a.sport !== "none") {
      const powerSports = ["basketball","volleyball","track","tennis"];
      const enduranceSports = ["endurance","swimming"];
      program = !barbellAccess || enduranceSports.includes(a.sport) ? "functional" :
        powerSports.includes(a.sport) || goals.has("speed") ? "ignition" : "athlete";
      const sportName = SPORTS.find(([id]) => id === a.sport)?.[1] ?? "your sport";
      branch.push(`Your sport is ${sportName}. Start with ${PROGRAMS[program].name}: ${PROGRAMS[program].summary} Training experience, equipment and available time determine the fit.`);
    } else if (context && (a.pathway === "work" || a.jobTier === 3) && barbellAccess && goals.has("strength")) {
      program = "rpe";
      branch.push("Your work takes energy, so the RPE program adjusts main-lift loading and volume to your readiness rather than forcing the same workout every day.");
    } else if (goals.has("speed")) {
      // Speed and agility: IGNITION pairs each strength set with a fast
      // movement (contrast training) and needs a gym and some lifting
      // background; without them, Functional Performance builds the
      // single-leg strength, landing and trunk control speed rests on.
      program = barbellAccess ? "ignition" : "functional";
      branch.push(program === "ignition"
        ? "You want to be faster and more explosive: every heavy set is paired with a jump, throw or sprint drill."
        : "You want to be quicker and more agile: single-leg strength, landing control and power come first.");
    } else if (goals.has("sport") && barbellAccess && !beginner) {
      program = "athlete";
      branch.push("You train for sport: power, jumps and Olympic lift variations come first in every session.");
    } else if (advanced && barbellAccess && a.daysPerWeek >= 4 && a.minutes >= 45 && (goals.has("strength") || goals.has("muscle"))) {
      program = "conjugate";
      branch.push("You’re an experienced lifter with four or more days: heavy and speed days drive the main lifts.");
    } else if (goals.has("conditioning") || goals.has("fat_loss")) {
      program = a.daysPerWeek >= 3 && a.minutes >= 45 && barbellAccess ? "alloy" : "furnace";
      branch.push(program === "alloy"
        ? "You want strength and fitness together: each session pairs a heavy lift with a short engine finisher."
        : "You want conditioning in limited time: timed circuits that your readiness check-in scales each day.");
    } else if (goals.has("everyday") || goals.has("health")) {
      program = "functional";
      branch.push("It trains the way daily life and work load you: carrying, single-leg strength, rotation and stability.");
    } else if (goals.has("muscle")) {
      program = barbellAccess && a.daysPerWeek >= 3 && a.minutes >= 45 ? "cobalt" : "tut";
      branch.push(program === "cobalt"
        ? "Every exercise works the muscle in its stretched position, with three sets at most — a time-efficient way to build muscle."
        : "Tempo-controlled sets keep every rep under tension — a reliable driver of muscle growth.");
    } else {
      program = "rpe";
      branch.push("Full-body strength around one main lift a day, scaled to how you feel.");
    }
    const reasons = [];
    const check = eligibility(program, eligibleCtx);
    if (!check.ok) {
      const fallback = firstEligible([...(ALTERNATES[program] ?? []), ...FOUNDATIONAL, ...Object.keys(PROGRAM_RULES)], eligibleCtx, program);
      if (fallback) {
        for (const reason of check.reasons) if (!reasons.includes(reason)) reasons.push(reason);
        program = fallback;
        reasons.push(`CGA Coach suggests ${PROGRAMS[program].name} first: ${PROGRAMS[program].summary}`);
      } else reasons.push(...branch);
    } else reasons.push(...branch);
    if (context) {
      reasons.push(`Your availability: ${a.daysPerWeek} days a week, up to ${a.minutes} minutes. Template: ${DETAILS[program].week} · ${DETAILS[program].minutes}.`);
      if (a.pathway === "adaptive") reasons.push("Review the recommendation and any movement modifications with CGA Coach; this profile is not medical clearance.");
      reasons.push("Height and bodyweight give coaching context only. Effort is governed by screening, readiness and logged RPE, not body size.");
    } else reasons.push(`It fits ${a.daysPerWeek} day${a.daysPerWeek === 1 ? "" : "s"} a week and about ${a.minutes} minutes a session.`);
    if (!barbellAccess) reasons.push("Exercises that need equipment you don’t have use their listed alternatives.");
    const alternatives = [...new Set(ALTERNATES[program] ?? [])]
      .filter(id => id !== program && PROGRAMS[id] && eligibility(id, eligibleCtx).ok).slice(0, 2);
    if (lowRecovery) reasons.push("Your sleep, stress or work load is high, so the daily readiness check-in will scale sessions down on harder days.");
    if (Number.isFinite(a.readiness) && a.readiness <= 4) reasons.push("You’re feeling run down today — your first session starts at the lighter readiness tier.");
    if (age >= 45) reasons.push("Over 45, the safety screening keeps effort capped until you’re cleared.");
    if (limited && !limitationsMissing) reasons.push("You noted a limitation: swap any exercise that hurts for its listed alternative, and talk to a medical professional about pain.");
    return {underage:false, program, name:PROGRAMS[program].name, summary:PROGRAMS[program].summary, reasons,
      alternatives, limitationsKnown:!limitationsMissing};
  }
  // Read-only match from the web member profile: no invented medical answers,
  // no load prescription, and no entitlement or screening changes.
  function profileMatch(p, currentYear = new Date().getFullYear(), extra = {}) {
    if (!p || typeof p !== "object") return {ok:false,error:"Complete your profile."};
    const ctx = validContext(p);
    if (!ctx.ok) return ctx;
    const limitations = Array.isArray(p.limitations) && p.limitations.length ? p.limitations : ["unknown"];
    const a = {...p, minutes:p.minutes ?? (p.daysPerWeek <= 2 ? 30 : 45),
      daysPerWeek:Math.max(2,Math.min(6,p.daysPerWeek)), limitations};
    // Validate the profile shape with placeholders, but never feed invented
    // sleep, stress or readiness answers into the recommendation.
    const checked = validate({...a, sleepHours:7, stress:"moderate", readiness:7});
    if (!checked.ok) return checked;
    const result = recommend({...a, sleepHours:p.sleepHours, stress:p.stress, readiness:p.readiness,
      daysPerWeek:p.daysPerWeek}, currentYear, extra);
    const limitationsKnown = Array.isArray(p.limitations) && p.limitations.length > 0 && !p.limitations.includes("unknown");
    return {...result, ok:!result.underage, error:result.underage ? "CGA Athletics programs are for adults 18 and over." : undefined,
      limitationsKnown, missingLimitations:!limitationsKnown};
  }
  function recommendFromContext(raw = {}, extra = {}) {
    const ctx = eligibilityContext(raw, extra);
    const goal = (Array.isArray(ctx.goals) ? ctx.goals.map(value => GOAL_TO_FINDER[value]).find(Boolean) : null) ?? "everyday";
    const experience = ctx.experience ?? "new";
    const equipment = {full_gym:"gym", home_gym:"home_gym", dumbbells:"dumbbells", minimal:"minimal", gym:"gym"}[ctx.equipment] ?? "minimal";
    const time = ctx.minutesNoLimit ? ((ctx.daysPerWeek ?? 3) >= 4 ? "more" : "standard") :
      ((ctx.daysPerWeek ?? 2) <= 2 || (ctx.minutes ?? 20) <= 30 ? "short" : (ctx.daysPerWeek ?? 3) >= 4 ? "more" : "standard");
    const memberContext = {...raw, age:ctx.age, birthYear:raw.birthYear ?? extra.birthYear ?? ctx.screening?.birthYear ?? null,
      screening:ctx.screening, limitations:ctx.limitations, experience:ctx.experience, equipment:ctx.equipment, goals:ctx.goals, underage:ctx.underage};
    return quickMatch({goal, experience, equipment, time}, memberContext);
  }
  // Two "also a good fit" programs for each recommendation: the next
  // closest goals, so a member who has every program can see where to
  // go next.
  const ALTERNATES = {
    essentials:["functional", "tut"], functional:["ignition", "essentials"], rpe:["tut", "alloy"],
    tut:["rpe", "functional"], furnace:["alloy", "functional"], alloy:["furnace", "rpe"],
    athlete:["ignition", "functional"], conjugate:["rpe", "athlete"], ignition:["athlete", "functional"],
    cobalt:["tut", "rpe"], vise:["functional", "essentials"]
  };
  // The program finder (Jason, 2026-12-18): four quick questions inside
  // the member area, pointing to ONE best fit plus two alternatives. It
  // only navigates — it never grants, assigns or changes anything — and
  // the safety rules inside every program (screening, readiness, RPE
  // caps) apply exactly as they always do.
  const FINDER = {
    goal:[["strength", "Get stronger"], ["muscle", "Build muscle"], ["speed", "Speed, agility & explosiveness"],
      ["sport", "Strength & power for my sport"], ["conditioning", "Lose fat & get fitter"],
      ["everyday", "Move better & feel better"], ["joints", "Train around achy joints"]],
    experience:[["new", "New to lifting"], ["returning", "Getting back into it"], ["intermediate", "Training consistently 1+ year"], ["advanced", "Several years of barbell training"]],
    equipment:[["gym", "A gym with barbells"], ["dumbbells", "Dumbbells or kettlebells"], ["minimal", "Bands & bodyweight"]],
    time:[["short", "2 days, or 30 minutes or less"], ["standard", "3 days, 45–60 minutes"], ["more", "4+ days, an hour"]]
  };
  function quickMatch(answers, memberContext = {}) {
    const pick = (key, value) => FINDER[key].some(([id]) => id === value) ? value : null;
    const equipmentPick = value => FINDER.equipment.some(([id]) => id === value) || value === "home_gym" ? value : null;
    const goal = pick("goal", answers?.goal), experience = pick("experience", answers?.experience);
    const equipment = equipmentPick(answers?.equipment), time = pick("time", answers?.time);
    if (!goal || !experience || !equipment || !time) return {ok:false, error:"Answer all four questions."};
    const mc = memberContext?.profile ? {...memberContext.profile, ...memberContext} : (memberContext ?? {});
    const timeCtx = TIME_CONTEXT[time];
    const answerLimits = Array.isArray(answers?.limitations) ? answers.limitations :
      (typeof answers?.limitations === "string" ? answers.limitations.split(",").map(value => value.trim()).filter(Boolean) : null);
    const limitations = answerLimits && answerLimits.length && answerLimits.every(value => LIMITS.includes(value))
      ? answerLimits : (mc.limitations ?? null);
    // "No limit" (minutes 0) is a real answer and must not be replaced by
    // the finder's time bucket. An unanswered value stays unanswered.
    const memberMinutes = eligibilityContext(mc, mc).minutes;
    const rawCtx = {...mc, goal, experience, equipment, time,
      daysPerWeek:timeCtx.daysPerWeek, minutes:memberMinutes === 0 ? 0 : timeCtx.minutes,
      limitations, birthYear:mc.birthYear ?? null};
    const ctx = eligibilityContext(rawCtx, rawCtx);
    if (ctx.underage || (ctx.age != null && ctx.age < 18)) {
      return {ok:false, underage:true, program:null, alternatives:[], error:"CGA Athletics programs are for adults 18 and over."};
    }
    const limitationsMissing = !Array.isArray(ctx.limitations) || !ctx.limitations.length || ctx.limitations.includes("unknown");
    const beginner = experience === "new" || experience === "returning";
    const gym = equipment === "gym" || equipment === "home_gym";
    const branch = [];
    let program;
    if (beginner) {
      program = "essentials";
      branch.push(experience === "new" ? "You’re new to lifting: four basic movements — squat, hinge, push and pull — build your base safely." : "You’re getting back into it: rebuild your base first, then move up.");
      if (goal !== "everyday") branch.push("Once your base is solid (usually after the first 8 weeks), move up to the programs below for your goal.");
    } else if (time === "short" && goal !== "conditioning") {
      program = "essentials";
      branch.push("Your time is tight: two short full-body sessions a week still build real strength.");
    } else if (goal === "speed") {
      program = gym ? "ignition" : "functional";
      branch.push(gym ? "Every heavy set is paired with a fast jump, throw or sprint drill — strength that turns into speed."
        : "Single-leg strength, landing control and power are the base of speed and agility.");
    } else if (goal === "sport") {
      program = gym ? "athlete" : "functional";
      branch.push(gym ? "Olympic lift variations, jumps and a rotating main lift — power for your sport." : "Single-leg strength, power and trunk stability carry over to every sport.");
    } else if (goal === "strength") {
      program = experience === "advanced" && gym && time === "more" ? "conjugate" : "rpe";
      branch.push(program === "conjugate" ? "You’re experienced with four or more days: heavy days and speed days drive your main lifts."
        : "One main lift a day, with every set guided by how hard it feels (RPE).");
    } else if (goal === "muscle") {
      program = gym ? "cobalt" : "tut";
      branch.push(program === "cobalt" ? "Every exercise works the muscle in its stretched position, three sets at most — more legs and back than mirror muscles."
        : "Timed lowering, pauses and lifts keep every rep under tension — a reliable way to build muscle.");
    } else if (goal === "conditioning") {
      program = gym && time !== "short" ? "alloy" : "furnace";
      branch.push(program === "alloy" ? "Each session pairs a heavy lift with a short engine finisher: strong and fit together."
        : "Timed total-body circuits: big conditioning in 10–20 minutes.");
    } else if (goal === "joints") {
      program = "tut";
      branch.push("Slow, controlled tempo builds strength with lighter weights — easier on sensitive joints.");
    } else {
      program = "functional";
      branch.push("Carrying, single-leg strength, rotation and balance — the way daily life loads you.");
    }
    // The alternates follow the goal, not just the pick: a beginner who
    // wants speed still sees the speed programs as where to go next.
    const goalPrograms = {strength:["rpe", "tut"], muscle:["cobalt", "tut"], speed:["functional", "ignition"], sport:["functional", "athlete"],
      conditioning:["furnace", "alloy"], everyday:["functional", "essentials"], joints:["tut", "functional"]}[goal];
    const originalProgram = program;
    const reasons = [];
    const check = eligibility(program, ctx);
    if (!check.ok) {
      const fallback = firstEligible([...goalPrograms, ...(ALTERNATES[program] ?? []), ...FOUNDATIONAL, ...Object.keys(PROGRAM_RULES)], ctx, program);
      if (fallback) {
        for (const reason of check.reasons) if (!reasons.includes(reason)) reasons.push(reason);
        program = fallback;
        reasons.push(`CGA Coach suggests ${PROGRAMS[program].name} first: ${PROGRAMS[program].summary}`);
      } else {
        return {ok:false, program:null, alternatives:[], limitationsKnown:!limitationsMissing,
          error:"No program fits your current answers yet. " + check.reasons.join(" ")};
      }
    } else reasons.push(...branch);
    if (!gym && ["rpe", "conjugate", "athlete", "alloy", "ignition", "cobalt"].includes(program)) {
      reasons.push("Exercises that need equipment you don’t have use their listed alternatives.");
    } else if (!gym) {
      reasons.push("Every exercise has a listed alternative for the equipment you have.");
    }
    reasons.push("Your daily readiness check-in scales each session up or down, and your logged effort (RPE) sets your next weights.");
    const alternatives = [...new Set([...goalPrograms, ...(ALTERNATES[originalProgram] ?? []), ...(ALTERNATES[program] ?? [])])]
      .filter(id => id !== program && PROGRAMS[id] && eligibility(id, ctx).ok).slice(0, 2);
    return {ok:true, program, name:PROGRAMS[program].name, summary:PROGRAMS[program].summary, reasons, alternatives,
      limitationsKnown:!limitationsMissing, missingLimitations:limitationsMissing};
  }
  return {PROGRAMS, CATEGORIES, DETAILS, FINDER, GLOSSARY, PATHWAYS, SPORTS, LIMITS, categoryOf, validate, recommend,
    quickMatch, profileMatch, eligibility, eligibilityContext, recommendFromContext, PROGRAM_RULES, FOUNDATIONAL};
})();
if (typeof module !== "undefined") module.exports = cgaProgramMatch;

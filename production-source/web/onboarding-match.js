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
    functional:{name:"Functional Performance", summary:"Single-leg strength, movement quality, power and trunk stability for everyday life and sport."},
    rpe:{name:"RPE Training", summary:"Full-body sessions around one rotating main lift, scaled every day by your readiness score."},
    tut:{name:"CGA Pulse", summary:"Controlled tempo training — every lowering, pause and lift is timed for you."},
    furnace:{name:"FURNACE", summary:"Timed total-body circuits; your readiness check-in sets the clock."},
    alloy:{name:"ALLOY", summary:"Hybrid training: heavy strength, power and a short engine finisher each session."},
    athlete:{name:"Athlete", summary:"Power and strength for sport: Olympic lift variations, jumps and a rotating main lift."},
    conjugate:{name:"Tempered", summary:"Heavy days and speed days each week for experienced barbell lifters."}
  };
  const EXPERIENCE = ["new", "returning", "intermediate", "advanced"];
  const GOALS = ["strength", "health", "everyday", "fat_loss", "muscle", "conditioning", "sport"];
  const EQUIPMENT = ["full_gym", "home_gym", "dumbbells", "minimal"];
  const LIMITS = ["none", "lower_back", "knee", "shoulder", "hip", "other"];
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
    return {ok:true};
  }
  function recommend(a, currentYear) {
    const age = currentYear - a.birthYear;
    if (age < 18) {
      return {underage:true, program:null, reasons:["CGA Athletics programs are for adults 18 and over. Your account is on hold — no charge applies to a program you can’t use, and you can delete the account in Profile."]};
    }
    const goals = new Set(a.goals);
    const limited = !a.limitations.includes("none");
    const beginner = a.experience === "new" || a.experience === "returning";
    const advanced = a.experience === "advanced";
    const barbellAccess = a.equipment === "full_gym" || a.equipment === "home_gym";
    const lowRecovery = a.sleepHours < 6 || a.stress === "high" || a.jobTier === 3;
    const reasons = [];
    let program;
    if (beginner || a.daysPerWeek <= 2 || a.minutes <= 20 || age >= 65) {
      program = "essentials";
      if (beginner) reasons.push(a.experience === "new" ? "You’re new to lifting, so you start with four stable movement patterns and build from there." : "You’re returning to training, so the plan rebuilds your base before adding load.");
      else if (age >= 65) reasons.push("It keeps strength work simple, joint-friendly and consistent — the training that matters most for staying strong and independent.");
      else reasons.push(`It fits ${a.daysPerWeek <= 2 ? "two training days" : "short sessions"} without cutting corners.`);
    } else if (limited) {
      program = goals.has("muscle") || goals.has("strength") ? "tut" : "functional";
      reasons.push(program === "tut"
        ? "Controlled tempo builds strength and muscle with lighter loads — easier on a sensitive joint."
        : "It builds single-leg strength, stability and movement quality, with alternatives for exercises that bother you.");
    } else if (goals.has("sport") && barbellAccess && !beginner) {
      program = "athlete";
      reasons.push("You train for sport: power, jumps and Olympic lift variations come first in every session.");
    } else if (advanced && barbellAccess && a.daysPerWeek >= 4 && a.minutes >= 45 && (goals.has("strength") || goals.has("muscle"))) {
      program = "conjugate";
      reasons.push("You’re an experienced lifter with four or more days: heavy and speed days drive the main lifts.");
    } else if (goals.has("conditioning") || goals.has("fat_loss")) {
      program = a.daysPerWeek >= 3 && a.minutes >= 45 && barbellAccess ? "alloy" : "furnace";
      reasons.push(program === "alloy"
        ? "You want strength and fitness together: each session pairs a heavy lift with a short engine finisher."
        : "You want conditioning in limited time: timed circuits that your readiness check-in scales each day.");
    } else if (goals.has("everyday") || goals.has("health")) {
      program = "functional";
      reasons.push("It trains the way daily life and work load you: carrying, single-leg strength, rotation and stability.");
    } else if (goals.has("muscle")) {
      program = "tut";
      reasons.push("Tempo-controlled sets keep every rep under tension — a reliable driver of muscle growth.");
    } else {
      program = "rpe";
      reasons.push("Full-body strength around one main lift a day, scaled to how you feel.");
    }
    reasons.push(`It fits ${a.daysPerWeek} day${a.daysPerWeek === 1 ? "" : "s"} a week and about ${a.minutes} minutes a session.`);
    if (!barbellAccess) reasons.push("Exercises that need equipment you don’t have use their listed alternatives.");
    if (lowRecovery) reasons.push("Your sleep, stress or work load is high, so the daily readiness check-in will scale sessions down on harder days.");
    if (a.readiness <= 4) reasons.push("You’re feeling run down today — your first session starts at the lighter readiness tier.");
    if (age >= 45) reasons.push("Over 45, the safety screening keeps effort capped until you’re cleared.");
    if (limited) reasons.push("You noted a limitation: swap any exercise that hurts for its listed alternative, and talk to a medical professional about pain.");
    return {underage:false, program, name:PROGRAMS[program].name, summary:PROGRAMS[program].summary, reasons};
  }
  return {PROGRAMS, validate, recommend};
})();
if (typeof module !== "undefined") module.exports = cgaProgramMatch;

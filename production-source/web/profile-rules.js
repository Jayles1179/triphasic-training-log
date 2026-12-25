// CGA Athletics — "About you" profile rules (master mandate §1).
// One classic script shared by the browser and the Worker (scripts/build.mjs
// bundles it ahead of the worker), so the form and the server validate the
// same way. Pure functions: no storage, no network.
//
// Stored values are always metric (cm, kg) and whole numbers or one decimal;
// the member chooses how they are shown (imperial or metric). Height, age and
// bodyweight never set lifting intensity on their own and are never used to
// diagnose anything: they give CGA Coach context, and experience, goals, work
// demands, training days and equipment feed the existing plan setup and
// readiness systems (see profileUses).
const cgaProfileRules = (() => {
  const EXPERIENCE = ["new", "returning", "intermediate", "advanced"];
  const GOALS = ["strength", "health", "everyday", "fat_loss", "muscle", "conditioning", "sport", "speed"];
  const EQUIPMENT = ["full_gym", "home_gym", "dumbbells", "minimal"];
  const LIMITS = ["none", "lower_back", "knee", "shoulder", "hip", "other", "unknown"];
  const PATHWAYS = ["sport","work","busy","strength","active","adaptive"];
  const SPORTS = ["none","football","basketball","baseball","volleyball","soccer","hockey","lacrosse","track","endurance","swimming","tennis","wrestling","other"];
  const LABELS = {
    experience: { new: "New to training", returning: "Returning after a break", intermediate: "Training consistently (1–3 years)", advanced: "Experienced (3+ years)" },
    goals: { strength: "Get stronger", health: "Health and longevity", everyday: "Move better day to day", fat_loss: "Lose fat", muscle: "Build muscle", conditioning: "Improve fitness and stamina", sport: "Perform in a sport", speed: "Speed and power" },
    equipment: { full_gym: "Full gym", home_gym: "Home gym with barbell and rack", dumbbells: "Dumbbells or kettlebells", minimal: "Little or no equipment" },
    limitations: { none: "None", lower_back: "Lower back", knee: "Knee", shoulder: "Shoulder", hip: "Hip", other: "Other", unknown: "Not answered yet" },
    jobTier: { 1: "Mostly seated", 2: "On my feet / mixed physical", 3: "Heavy physical work" }
  };
  const round1 = n => Math.round(Number(n) * 10) / 10;
  function validate(p, year = new Date().getFullYear()) {
    if (!p || typeof p !== "object" || Array.isArray(p)) return { ok: false, error: "Profile missing." };
    if (!["imperial", "metric"].includes(p.units)) return { ok: false, error: "Choose imperial or metric." };
    if (!Number.isInteger(p.birthYear) || p.birthYear < year - 100 || p.birthYear > year - 13) return { ok: false, error: "Enter your birth year." };
    if (p.heightCm != null && !(Number.isFinite(p.heightCm) && p.heightCm >= 120 && p.heightCm <= 230)) return { ok: false, error: "Check your height." };
    if (p.weightKg != null && !(Number.isFinite(p.weightKg) && p.weightKg >= 30 && p.weightKg <= 300)) return { ok: false, error: "Check your bodyweight." };
    if (!EXPERIENCE.includes(p.experience)) return { ok: false, error: "Choose your training experience." };
    if (!Array.isArray(p.goals) || !p.goals.length || p.goals.length > 3 || new Set(p.goals).size !== p.goals.length || !p.goals.every(g => GOALS.includes(g))) return { ok: false, error: "Choose one to three goals." };
    if (![1, 2, 3].includes(p.jobTier)) return { ok: false, error: "Choose how physical your work is." };
    if (!Number.isInteger(p.daysPerWeek) || p.daysPerWeek < 1 || p.daysPerWeek > 7) return { ok: false, error: "Choose how many days a week you train." };
    if (!EQUIPMENT.includes(p.equipment)) return { ok: false, error: "Choose your equipment." };
    if (p.pathway != null && !PATHWAYS.includes(p.pathway)) return {ok:false,error:"Choose a training pathway."};
    if (p.sport != null && !SPORTS.includes(p.sport)) return {ok:false,error:"Choose a sport."};
    if (p.pathway === "sport" && (!p.sport || p.sport === "none")) return {ok:false,error:"Choose your sport or all-around athlete."};
    if (p.minutes != null && ![20,30,45,60].includes(p.minutes)) return {ok:false,error:"Choose a workout length."};
    if (p.limitations != null && (!Array.isArray(p.limitations) || !p.limitations.length || !p.limitations.every(l => LIMITS.includes(l)))) return {ok:false,error:"Choose any limitations, or none."};
    const extra = Object.keys(p).filter(k => !["units", "birthYear", "heightCm", "weightKg", "experience", "goals", "jobTier", "daysPerWeek", "equipment", "pathway","sport","minutes","limitations"].includes(k));
    if (extra.length) return { ok: false, error: "Unknown profile field." };
    return { ok: true };
  }
  // The stored form: only known fields, metric, rounded.
  function normalize(p) {
    return {
      units: p.units, birthYear: p.birthYear,
      heightCm: p.heightCm == null ? null : round1(p.heightCm),
      weightKg: p.weightKg == null ? null : round1(p.weightKg),
      experience: p.experience, goals: [...p.goals], jobTier: p.jobTier, daysPerWeek: p.daysPerWeek, equipment: p.equipment,
      ...(p.pathway != null ? {pathway:p.pathway} : {}), ...(p.sport != null ? {sport:p.sport} : {}), ...(p.minutes != null ? {minutes:p.minutes} : {}),
      ...(Array.isArray(p.limitations) && p.limitations.length ? {limitations:[...p.limitations]} : {})
    };
  }
  // Answers already given in the iPhone app's assessment prefill the form,
  // so a member is never asked the same question twice.
  function fromAssessment(a) {
    if (!a || typeof a !== "object") return null;
    const out = {};
    if (Number.isInteger(a.birthYear)) out.birthYear = a.birthYear;
    if (EXPERIENCE.includes(a.experience)) out.experience = a.experience;
    if (Array.isArray(a.goals)) out.goals = a.goals.filter(g => GOALS.includes(g)).slice(0, 3);
    if ([1, 2, 3].includes(a.jobTier)) out.jobTier = a.jobTier;
    if (Number.isInteger(a.daysPerWeek)) out.daysPerWeek = Math.min(7, Math.max(1, a.daysPerWeek));
    if (EQUIPMENT.includes(a.equipment)) out.equipment = a.equipment;
    if (PATHWAYS.includes(a.pathway)) out.pathway = a.pathway;
    if (SPORTS.includes(a.sport)) out.sport = a.sport;
    if ([20,30,45,60].includes(a.minutes)) out.minutes = a.minutes;
    if (Number.isFinite(a.heightCm) && a.heightCm >= 120 && a.heightCm <= 230) out.heightCm = a.heightCm;
    if (Number.isFinite(a.weightKg) && a.weightKg >= 30 && a.weightKg <= 300) out.weightKg = a.weightKg;
    if (["imperial","metric"].includes(a.units)) out.units = a.units;
    if (Array.isArray(a.limitations) && a.limitations.length && a.limitations.every(l => LIMITS.includes(l))) out.limitations = [...a.limitations];
    return Object.keys(out).length ? out : null;
  }
  const cmToFtIn = cm => { const inches = Math.round(cm / 2.54); return { ft: Math.floor(inches / 12), in: inches % 12 }; };
  const ftInToCm = (ft, inch) => round1((Number(ft) * 12 + Number(inch || 0)) * 2.54);
  const kgToLb = kg => Math.round(kg / 0.45359237);
  const lbToKg = lb => round1(Number(lb) * 0.45359237);
  // Plan-setup experience for the program templates (novice / intermediate / experienced).
  const planExperience = experience => ({ new: "novice", returning: "novice", intermediate: "intermediate", advanced: "experienced" })[experience] ?? null;
  // Plain-language explanation of what each answer changes (shown on the form).
  const profileUses = [
    ["Experience", "Sets your plan setup level when you save: it picks the exercise variations, the accessory volume and how cautiously the daily readiness check scores a newer lifter. You can still change it in Your plan setup."],
    ["Work demands", "Feeds your daily readiness check, so a heavy workday is counted before the day's training level is set."],
    ["Training days", "Sets the weekly target in your progress report."],
    ["Goals and equipment", "CGA Coach's program finder starts from these answers instead of asking you again."],
    ["Age, height and bodyweight", "Context for your coach only. They never set your weights or level by themselves and are never used to diagnose anything."]
  ];
  return { EXPERIENCE, GOALS, EQUIPMENT, LIMITS, LABELS, validate, normalize, fromAssessment, cmToFtIn, ftInToCm, kgToLb, lbToKg, planExperience, profileUses };
})();

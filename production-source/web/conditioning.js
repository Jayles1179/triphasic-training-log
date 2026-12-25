// The Conditioning tab's plan content comes from the shared conditioning
// engine (engine.js): the plans and the reason are the viewed week's, the
// same ones the Saturday workout session shows. What stays local to this
// tab is context the engine cannot see — what day it is and what was
// logged recently — applied as overrides below in choicesFor.
function localDateKey(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-");
}
function choicesFor(dateKey,week,entries) {
  const weekday = new Date(dateKey+"T12:00:00").getDay();
  // Megan's program: her Conditioning tab reads her own treadmill table
  // (program-megan.js) instead of the shared engine's plans.
  // The tab's context rules still apply — a harder logged effort in the
  // previous two days forces her recovery set, and lifting days gain the
  // caution — with her recovery plans in place of the engine's.
  if (typeof programMeta !== "undefined" && programMeta.program === "megan") {
    const {plans,reason} = meganConditioningPlans(week);
    if (typeof cgaTemplateUnload === "function" ? cgaTemplateUnload(week) : week===unloadWeek) return {plans,reason};
    const previous = new Date(dateKey+"T12:00:00");
    let recentHard = false;
    for (let day=0;day<2;day++) {
      previous.setDate(previous.getDate()-1);
      const prior = entries[localDateKey(previous)];
      if (prior?.finished && Number(prior.rpe)>=6) recentHard = true;
    }
    if (recentHard) {
      const swap = weekday%2===0;
      return {plans:[meganRecoveryPlans[0],meganRecoveryPlans[swap ? 1 : 2],meganRecoveryPlans[swap ? 2 : 1]],
        reason:"You logged a harder effort in the previous two days. Today’s choices are easier."};
    }
    return {plans,reason:[1,3,5].includes(weekday) ?
      reason+" Lifting day — keep it easy and short if you also lift today." : reason};
  }
  // Furnace template: conditioning IS the program — the circuits on
  // the workout days are the conditioning. The tab explains the three
  // tier clocks and keeps its log for any extra conditioning on top.
  if (typeof programMeta !== "undefined" && programMeta.program === "furnace") {
    return {plans:[
      ["HIGH tier — 20-minute circuit",20,8,"The fullest circuit: hardest variants, highest reps, jump work at full dose. Deployed when the check-in scores 21 or more."],
      ["MID tier — 15-minute circuit",15,6,"Eased variants and fewer reps, jump dose roughly halved. Deployed on a 13–20 check-in — the middling-day default."],
      ["LOW tier — 10-minute circuit",10,4,"Grounded variants only — no jumping — and the fewest reps. Deployed on a 12-or-under check-in; a LOW day still advances the rotation."]
    ],reason:"Furnace template — the check-in on each workout day sets the tier, and the tier sets the circuit's clock. Train the circuits from the Workouts tab; use this log for any extra conditioning on top."};
  }
  // Conjugate template: the Conditioning tab is where the optional
  // Extra Work Day lives (design §8) — GPP work, written as recovery:
  // carries, an incline walk, light band and med-ball work, mobility.
  // It is not a fifth lifting day, nothing on it is progression
  // evidence, and skipping it costs nothing, forever.
  if (typeof programMeta !== "undefined" && programMeta.program === "conjugate") {
    return {plans:[
      ["Extra Work Day — carries + incline walk",25,3,"Farmer's and suitcase carry intervals — 60–90 sec between rounds — then an easy treadmill incline walk. Light med-ball work and band pushdowns / pull-aparts for blood flow, easy mobility to finish. Nothing here is heavy."],
      ["Extra Work Day — incline walk + band work",25,2,"A steady treadmill incline walk, then band pushdowns and pull-aparts for blood flow and light med-ball work. Easy mobility to finish. Nothing here is heavy."],
      ["Extra Work Day — easy walk + mobility",20,1,"An easy walk and a gentle mobility pass — pure blood flow on the roughest weeks. Nothing here is heavy."]
    ],reason:"Conjugate template — the optional Extra Work Day (GPP / Conditioning): easy carries and light work that build fitness and help you recover between the heavy days. Nothing here is heavy, skipping it costs nothing, and it never touches the four-day rotation."};
  }
  // Readiness templates (RPE and Athlete): the Conditioning tab serves the tiered mini-day plans —
  // the same readiness tiers as the lifting days (Template D) — instead of
  // the triphasic engine's plans. The plans follow the modality toggle on
  // the Day 4 workout (treadmill / bike / rower — correlated versions of
  // the same three tiers).
  if (typeof programMeta !== "undefined" && ["rpe", "athlete"].includes(programMeta.program)) {
    const templateName = programMeta.program === "athlete" ? "Athlete template" : "RPE template";
    const modality = typeof rpeSettings === "function" ? rpeSettings().conditioningModality : "treadmill";
    if (modality === "bike") return {plans:[
      ["Alactic bike sprints + steady ride",30,8,"Warm up 5 easy minutes, sprint 6 × 15 seconds in a hard gear with 85 seconds easy spinning between, then ride it out. High-readiness days only."],
      ["Steady bike",28,4,"A steady gear at a conversational pace throughout — the mid-readiness default."],
      ["Easy spin",20,2,"The lightest gear, no pressure. Low-readiness days still move."]
    ],reason:templateName + " — conditioning tiers by the same readiness score as the lifting days: sprints when fresh, a steady ride when middling, an easy spin when running low. Showing the bike versions — switch modality on the Day 4 workout."};
    if (modality === "rower") return {plans:[
      ["Alactic rowing sprints + steady row",30,8,"Warm up 5 easy minutes, row 6 × 15 seconds of hard strokes with 85 seconds easy between, then row it out. High-readiness days only."],
      ["Steady row",28,4,"Smooth strokes at a conversational pace throughout — the mid-readiness default."],
      ["Easy row",20,2,"Gentle strokes, fully conversational. Low-readiness days still move."]
    ],reason:templateName + " — conditioning tiers by the same readiness score as the lifting days: sprints when fresh, a steady row when middling, an easy row when running low. Showing the rower versions — switch modality on the Day 4 workout."};
    return {plans:[
      ["Alactic treadmill sprints + steady walk",30,8,"Warm up 5 easy minutes, sprint 6 × 15 seconds at 12–15% grade with 85 seconds easy between, then walk it out. High-readiness days only."],
      ["Steady incline walk",28,4,"3–4 mph at 6–10% grade, conversational throughout — the mid-readiness default."],
      ["Light treadmill walk",20,2,"Flat to 3% grade, fully conversational. Low-readiness days still move."]
    ],reason:templateName + " — conditioning tiers by the same readiness score as the lifting days: sprints when fresh, a steady incline walk when middling, an easy walk when running low. No treadmill? Take the same tiers outdoors."};
  }
  if (typeof programMeta !== "undefined" && programMeta.program === "essentials") {
    const settings = rpeSettings();
    const plans = ["mid", "low"].map(band => {
      const [exercise] = athConditioningSession(band, settings);
      return [exercise.name, exercise.target, band === "low" ? 2 : 3, exercise.detail];
    });
    plans.push(["Recovery walk", 15, 2, foundryExerciseCues["Recovery walk"].join(" ")]);
    return {plans, reason:"Foundry Strength — optional conversational conditioning. Choose walking, a stationary bike or a rowing machine on Day 4. Skip conditioning if pain is present."};
  }
  if (typeof programMeta !== "undefined" && programMeta.program === "functional") {
    const settings=rpeSettings();
    return {plans:["high","mid","low"].map((band,i)=>[["Brisk intervals + recovery","Steady aerobic work","Easy recovery"][i],[30,28,20][i],[7,4,2][i],athConditioningSession(week%4===3&&band==="high"?"mid":band,settings).map(ex=>ex.detail).join(" ")]),reason:"Functional Performance — match conditioning to readiness; weeks 4 and 8 reduce intensity. Skip if pain is present."};
  }
  if (typeof programMeta !== "undefined" && programMeta.program === "ignition") {
    const settings=rpeSettings();
    return { plans:["mid","low"].map(band=>{const [ex]=athConditioningSession(band,settings);return [ex.name,ex.target,3,ex.detail];}),reason:"IGNITION — easy conversational recovery only; leave at least one rest day between contrast sessions. Skip if pain or illness is present." };
  }
  if (typeof programMeta !== "undefined" && programMeta.program === "tut") {
    const settings=rpeSettings();
    return {plans:["high","mid","low"].map(band=>{const [ex]=athConditioningSession(band,settings);return [ex.name,ex.target,band==="low"?2:3,ex.detail];}),reason:"PULSE tempo block — optional conversational conditioning between tempo days. Choose walking, a stationary bike or a rowing machine on Day 4. Skip if pain is present."};
  }
  if (typeof programMeta !== "undefined" && programMeta.program === "vise") {
    const settings=rpeSettings();
    return {plans:["high","mid","low"].map((band,i)=>{const [ex]=athConditioningSession(week%4===3&&band==="high"?"mid":band,settings);return [ex.name,ex.target,[6,4,2][i],ex.detail];}),reason:"VISE — an optional walk that follows your readiness: brisk walking intervals when fresh (a steady ride or row on the bike or rower), a steady brisk walk when middling, an easy walk when running low. Weeks 4 and 8 skip the intervals. Skip if pain is present."};
  }
  if (typeof programMeta !== "undefined" && programMeta.program === "cobalt") {
    const settings=rpeSettings();
    return {plans:["high","low"].map((band,i)=>{const [ex]=athConditioningSession(band,settings);return [ex.name,ex.target,[3,2][i],ex.detail];}),reason:"COBALT — easy Zone 2 cardio that supports recovery between muscle days: about 40 minutes when fresh (30 on a MID day), an easy 20 when running low. Skip if pain is present."};
  }
  if (typeof programMeta !== "undefined" && programMeta.program === "alloy") {
    const settings=rpeSettings();
    return {plans:["high","mid","low"].map((band,i)=>{const [ex]=athConditioningSession(week%4===3&&band==="high"?"mid":band,settings);return [ex.name,ex.target,[8,4,2][i],ex.detail];}),reason:"ALLOY — the engine day follows your readiness: the Norwegian 4×4 when fresh, Zone 2 when middling, an easy session when running low. Weeks 4 and 8 skip the 4×4. Skip if pain is present."};
  }
  const {plans,reason} = recommendedConditioning(week);
  // Deload week: the engine already answers with the recovery plans.
  if (typeof cgaTemplateUnload === "function" ? cgaTemplateUnload(week) : week===unloadWeek) return {plans,reason};
  const previous = new Date(dateKey+"T12:00:00");
  let recentHard = false;
  for (let day=0;day<2;day++) {
    previous.setDate(previous.getDate()-1);
    const prior = entries[localDateKey(previous)];
    if (prior?.finished && Number(prior.rpe)>=6) recentHard = true;
  }
  // A harder logged effort in the previous two days overrides the week's
  // plans with the recovery set, as before.
  if (recentHard) {
    const swap = weekday%2===0;
    return {plans:[recoveryPlans[0],recoveryPlans[swap ? 1 : 2],recoveryPlans[swap ? 2 : 1]],
      reason:"You logged a harder effort in the previous two days. Today’s choices are easier."};
  }
  // On a lifting day (Mon/Wed/Fri) the week's reason gains the caution.
  return {plans,reason:[1,3,5].includes(weekday) ?
    reason+" Lifting day — keep it easy and short if you also lift today." : reason};
}

let conditioningDate = localDateKey();
const conditioningCurrent = () => state.conditioning?.[conditioningDate] ?? {};
const conditioningWeek = () => Number(conditioningCurrent().week ?? state.week);

function renderConditioning() {
  const log = conditioningCurrent();
  const week = conditioningWeek();
  const {plans,reason} = choicesFor(conditioningDate,week,state.conditioning ?? {});
  const history = Object.entries(state.conditioning ?? {}).filter(([,entry])=>entry.finished)
    .sort((a,b)=>b[0].localeCompare(a[0]));
  // The log's activity types follow the account's equipment: Jason has
  // no bike (v25 made the treadmill his standing modality), while Megan's
  // list is exactly what it has always been.
  const types = typeof programMeta !== "undefined" && programMeta.program === "megan"
    ? ["Run","Run–walk","Walk","Bike","Other"]
    : typeof programMeta !== "undefined" && ["rpe", "athlete", "furnace", "functional", "essentials", "alloy", "tut", "ignition", "cobalt", "vise"].includes(programMeta.program)
    ? ["Run","Run–walk","Walk","Treadmill","Bike","Rowing","Other"]
    : ["Run","Run–walk","Walk","Treadmill","Other"];
  const dateLabel = new Date(conditioningDate+"T12:00:00").toLocaleDateString(undefined,{weekday:"long",month:"short",day:"numeric"});
  return `<div class="layout conditioning-layout"><aside class="panel sidebar">
    <h2>Conditioning history</h2>${history.length ? `<ul class="history">${history.map(([date,entry])=>
      `<li><div><strong>${escapeHTML(entry.activity)}</strong><small>${date} · ${entry.minutes} min${entry.miles ? " · "+entry.miles+" mi" : ""}</small></div>
      <button type="button" class="button" data-conditioning-history="${date}" aria-label="Open conditioning log for ${date}">Open</button></li>`).join("")}</ul>` :
      '<p class="muted">Saved conditioning sessions will appear here.</p>'}
    <p class="muted connected-link"><a href="/connected">Connected equipment</a> — log rides, runs and rows from Echelon, Peloton, NordicTrack and other home equipment.</p></aside>
    <section class="panel"><div class="session-head"><div><p class="eyebrow">${dateLabel}</p><h2>Conditioning</h2></div></div>
    <div class="conditioning-filters"><label class="field">Session date<input id="conditioning-date" type="date" min="2000-01-01" max="2100-12-31" value="${conditioningDate}"></label>
    <label class="field">Training week<select id="conditioning-week">${typeof cgaCycleWeekOptions === "function" ? cgaCycleWeekOptions(week) : weeks.map((item,index)=>`<option value="${index}" ${week===index?"selected":""}>Week ${index+1} · ${item.phase}</option>`).join("")}</select></label></div>
    <section class="exercise"><h3>Choose one session</h3><p>${reason}</p><div class="conditioning-choices">
      ${plans.map(([name,minutes,rpe,steps],index)=>`<article class="set-card choice">
        <div class="set-target"><strong>${name}</strong><span>${minutes} min · RPE ${rpe}/10</span></div><p>${steps}</p>
        ${typeof howToHTML === "function" ? howToHTML({name},true) : ""}
        <button class="button" type="button" data-plan="${index}" aria-label="Select ${name}" aria-pressed="${log.plan===name}">${log.plan===name?"Selected":"Select"}</button></article>`).join("")}
    </div></section>
    <section class="exercise" id="conditioning-log"><h3>Log what you did</h3>
      <p>${log.plan ? "Selected plan · "+escapeHTML(log.plan) : "Use this log for any run or conditioning session."}</p>
      <form id="conditioning-form"><div class="conditioning-fields">
        <label class="field">Activity<select name="activity" required><option value="">Choose activity</option>
          ${types.map(type=>`<option ${log.activity===type?"selected":""}>${type}</option>`).join("")}</select></label>
        <label class="field">Actual minutes<input name="minutes" type="number" min="1" max="600" step="1" inputmode="numeric" value="${escapeHTML(log.minutes)}" required></label>
        <label class="field">Distance (mi)<input name="miles" type="number" min="0.01" max="250" step="0.01" inputmode="decimal" value="${escapeHTML(log.miles)}" placeholder="Optional"></label>
        <label class="field">Session RPE<input name="rpe" type="number" min="1" max="10" step="0.5" inputmode="decimal" value="${escapeHTML(log.rpe)}" placeholder="1–10" required></label>
      </div><label class="field">Notes<textarea name="note" rows="2" placeholder="Route, intervals or how you felt">${escapeHTML(log.note)}</textarea></label>
      <div class="actions"><button type="submit" class="button primary">${log.finished?"Update conditioning log":"Save conditioning log"}</button><span id="conditioning-status" role="status">${log.finished?"Saved in this browser":""}</span></div></form>
    </section></section></div>`;
}

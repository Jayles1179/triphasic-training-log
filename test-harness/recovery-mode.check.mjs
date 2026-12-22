import assert from "node:assert/strict";
import jsdom from "jsdom";
const {JSDOM, requestInterceptor} = jsdom;

// The live smoke loads the deployed shell from the public edge. A single
// transient asset fetch failure used to abort boot with "Could not load
// script"; retry once before letting a genuine outage fail the check.
const retryTransientResources = requestInterceptor(async request => {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(request);
      if (attempt < 2 && !response.ok) {
        await new Promise(resolve => setTimeout(resolve, 250));
        continue;
      }
      return response;
    } catch (error) {
      if (attempt >= 2) throw error;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
  }
});

export async function checkRecoveryMode(html, origin, {screened = false} = {}) {
  let remote = {sessions:{}, conditioning:{}};
  const dom = new JSDOM(html, {
    url: origin + "/",
    resources: {interceptors: [retryTransientResources]},
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.CSS ??= {};
      window.CSS.escape ??= value => String(value).replace(/[^a-z0-9_-]/gi, char => "\\" + char);
      window.Element.prototype.scrollIntoView ??= () => {};
      window.structuredClone = structuredClone;
      window.fetch = async (path, init) => {
        if (path !== "/api/journal") return new Response(null, {status:404});
        if (init?.method === "PATCH") remote = window.mergeJournal(remote, JSON.parse(init.body));
        return Response.json(remote);
      };
    }
  });
  const {window} = dom;
  const doc = window.document;
  try {
    const until = Date.now() + 12000;
    while (doc.querySelector("#journal-status")?.textContent !== "Log synced" && Date.now() < until) {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(doc.querySelector("#journal-status")?.textContent, "Log synced");
    const buttons = () => [...doc.querySelectorAll(".cga-recovery [data-cga-recovery-band]")];
    const recovery = () => doc.querySelector(".cga-recovery");
    assert.match(recovery().textContent, /Complete your readiness check/);
    assert.equal(buttons().length, 0);
    window.eval('rpeDraft().illness = "below"; render()');
    assert.match(recovery().textContent, /Rest today/);
    assert.doesNotMatch(recovery().textContent, /easy walk/);
    window.eval(`rpeCheckinDraft = null; state.sessions["0-0"] = {
      band:"high", anchor:"squat", occupationalTier:2,
      readinessScore:{version:"readiness-v2", tier:2, total:70, overrides:[]},
      sets:{"rpe-squat":{"0":{load:185,value:5,rpe:7,done:true}}}
    }; render()`);
    recovery().querySelector("summary").click();
    assert.ok(recovery().open);
    assert.deepEqual(buttons().map(button => button.dataset.cgaRecoveryBand), ["mid","low"]);
    assert.match(recovery().textContent, /easy walk/);
    assert.equal(window.eval('currentRecord().band'), "high", "Opening recovery changed the plan");
    // Even a stale or forged recovery action cannot choose a higher tier.
    buttons()[0].dataset.cgaRecoveryBand = "high";
    buttons()[0].click();
    assert.equal(window.eval('currentRecord().band'), "high");
    buttons().at(-1).click();
    assert.equal(window.eval('currentRecord().band'), "low");
    assert.equal(window.eval('currentRecord().sets["rpe-squat"][0].done'), true);
    assert.equal(window.eval('currentRecord().readinessScore.tier'), 2);
    assert.ok(window.eval('getSession(0,0,currentRecord()).exercises.every(ex => ex.cap <= 7)'));
    if (screened) {
      assert.ok(window.eval('getSession(0,0,currentRecord()).exercises.every(ex => !ex.weighted && ex.cap <= 5)'));
    }
    assert.equal(buttons().length, 0);
    window.eval('currentRecord().band = "high"; currentRecord().occupationalTier = 3; render()');
    assert.deepEqual(buttons().map(button => button.dataset.cgaRecoveryBand), ["low"]);
    window.eval('currentRecord().checkin = {fatigue:[{area:"knee",kind:"pain"}]}; render()');
    assert.equal(buttons().length, 0);
    assert.match(recovery().textContent, /Stop any movement that hurts/);
    window.eval('delete currentRecord().checkin; currentRecord().occupationalHold = true; render()');
    assert.equal(buttons().length, 0);
    assert.match(recovery().textContent, /recommends rest/);
    window.eval('currentRecord().occupationalHold = false; currentRecord().readinessScore.restRecommended = true; render()');
    assert.equal(buttons().length, 0);
    assert.doesNotMatch(recovery().textContent, /easy walk/);
  } finally {
    dom.window.close();
  }
}

if (import.meta.main) {
  const origin = "http://127.0.0.1:8765";
  const html = await (await fetch(origin)).text();
  const rpeShell = html.replace('src="program.js', 'src="program-rpe.js')
    .replace('name="program-id" content="triphasic"', 'name="program-id" content="rpe"');
  await checkRecoveryMode(rpeShell, origin);
  const screening = '{&quot;status&quot;:&quot;pending_clearance&quot;}';
  await checkRecoveryMode(rpeShell.replace('name="screening" content=""',
    `name="screening" content="${screening}"`), origin, {screened:true});
  console.log("PASS Recovery mode: readiness required, only lower bands, existing caps and logged sets kept, rest on illness, pain or readiness hold.");
}

import assert from "node:assert/strict";
import {JSDOM} from "jsdom";
import {mockJournalResponse} from "./mock-journal-response.mjs";

export async function checkVoiceSet(html, origin) {
  let attempt;
  // The production test account uses RPE, which opens on its readiness
  // picker until a band is selected. Seed only the disposable journal.
  const sessions = html.includes('src="program-rpe.js') ?
    {"0-0":{sets:{}, band:"mid", anchor:"squat"}} : {};
  let remote = {sessions, conditioning:{}};
  const patches = [];
  const dom = new JSDOM(html, {
    url: origin + "/",
    resources: "usable",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.CSS ??= {};
      window.CSS.escape ??= value => String(value).replace(/[^a-z0-9_-]/gi, char => "\\" + char);
      window.Element.prototype.scrollIntoView ??= () => {};
      window.structuredClone = structuredClone;
      window.HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
      window.HTMLDialogElement.prototype.close ??= function () { this.open = false; };
      window.fetch = async (path, init) => {
        // Isolate the journal while running the actual served app, even on production.
        if (path === "/api/journal") {
          return mockJournalResponse(window,remote,init,patch=>{
            patches.push(patch);
            remote=window.mergeJournal(remote,patch);
            return remote;
          });
        }
        return new Response(null, {status:404});
      };
      window.SpeechRecognition = class {
        start() { attempt = this; }
        abort() { this.aborted = true; }
        hear(transcript, isFinal = true) {
          const result = [{transcript}];
          result.isFinal = isFinal;
          this.onresult({resultIndex:0, results:[result]});
        }
      };
    }
  });
  const {window} = dom;
  const doc = window.document;
  const find = selector => doc.querySelector(selector);
  const waitFor = async (condition, message) => {
    const until = Date.now() + 12000;
    while (!condition() && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 25));
    assert.ok(condition(), message);
  };
  try {
    await waitFor(() => find("#journal-status")?.textContent === "Log synced", "Fixture journal never loaded");
    const card = [...doc.querySelectorAll(".set-card")].find(row =>
      row.querySelector("[data-cga-voice-set]") && row.querySelector('input[data-field="load"]') &&
      row.querySelector('input[data-field="value"][step="1"][max="100"]'));
    assert.ok(card, "Missing eligible weighted voice set");
    const entry = () => Object.values(remote.sessions).flatMap(session =>
      Object.values(session.sets ?? {}).flatMap(Object.values)).find(row => row.done);
    const journal = () => window.localStorage.getItem("triphasic-training-journal-v2:" +
      find('meta[name="journal-account"]').content);
    const initial = journal();
    const initialPatchCount = patches.length;
    const open = () => {
      card.querySelector("[data-cga-voice-set]").click();
      assert.ok(find(".cga-voice-review[open]"), "Review failed to open");
      find("[data-voice-listen]").click();
    };

    open();
    attempt.hear("weight 185 result 5 rpe 7", false);
    assert.ok(find('.cga-voice-review [type="submit"]').disabled);
    attempt.hear("weight one hundred eighty-five, result five, R P E seven point five");
    assert.deepEqual([...doc.querySelectorAll(".cga-voice-fields input")].map(input => input.value), ["185","5","7.5"]);
    assert.equal(journal(), initial, "Transcription changed the local journal");
    find("[data-voice-cancel]").click();
    assert.ok(attempt.aborted);
    attempt.hear("weight 400 result 5 rpe 10");
    assert.equal(find(".cga-voice-review"), null);
    assert.equal(journal(), initial, "Cancelled voice entry changed the journal");
    assert.equal(patches.length, initialPatchCount);

    open();
    attempt.hear("weight -185 result 5 rpe 12");
    const form = find(".cga-voice-review form");
    assert.equal(form.checkValidity(), false);
    form.querySelector('[type="submit"]').click();
    assert.equal(journal(), initial);
    find("[data-voice-listen]").click();
    attempt.hear("weight 185 result 5 rpe 7.5");
    const fields = form.querySelectorAll("input");
    fields[2].value = "8";
    form.querySelector('[type="submit"]').click();
    await waitFor(entry, "Confirmed voice set never synced");
    assert.deepEqual({...entry()}, {load:"185", value:"5", rpe:"8", done:true});
    assert.equal(patches.length, initialPatchCount + 1);
  } finally {
    dom.window.close();
  }
}

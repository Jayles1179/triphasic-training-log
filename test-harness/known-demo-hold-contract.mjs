import assert from "node:assert/strict";

// Temporary, exact exception for the positively identified wrong bench-supported
// row image (#111/#256). No generic hold/unknown-name exception is permitted.
const ROW = "Bench-supported dumbbell row";
export function assertDemoOrKnownHold(api,name) {
  if (name === ROW && api.exerciseDemoHeld(name)) {
    assert.deepEqual(Object.keys(api.exerciseDemoHolds),[ROW],"only the reviewed known-wrong key may be held");
    assert.equal(api.exerciseVideoPin(name),null);
    assert.equal(api.exerciseVideoURL(name),null);
    assert.equal(api.exerciseVideoEmbedURL(name),null);
    assert.equal(api.exercisePhotoFor(name),null);
    assert.equal(api.cgaPhotoDemonstrations[name]?.slug,"bench-supported-dumbbell-row-878fe61a","preserve exact source provenance");
    const cue=api.exerciseTechniqueCue(name);
    assert.match(cue,/Chest on an incline bench.*one dumbbell.*chest on the pad.*familiar alternative or skip/);
    assert.match(api.exerciseInlineDemoHTML(name),/Visual guide under review/);
    assert.doesNotMatch(api.exerciseInlineDemoHTML(name),/<(?:img|iframe|video|a)\b|https?:\/\//i);
    for(const html of [api.exerciseVideoLink(name),api.exerciseVideoButtonHTML(name)]) {
      assert.match(html,/href="#demo-unavailable"/);
      assert.match(html,/data-demo-unavailable="true"/);
      assert.doesNotMatch(html,/data-(?:demo-photo|video-id|video-local|video-photoreal)=|https?:\/\//i);
    }
    return true;
  }
  assert.ok(!api.exerciseDemoHeld(name),`Unapproved hold for ${name}`);
  assert.ok(api.exerciseVideoPin(name),`Missing demonstration pin for ${name}`);
  assert.match(api.exerciseVideoURL(name)??"",/^(https:\/\/|\/cga-(?:photo|demo|photoreal)-)/,`Missing demonstration video for ${name}`);
  return true;
}

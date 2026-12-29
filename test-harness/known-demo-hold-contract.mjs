import assert from "node:assert/strict";

// The #256 Bench-supported dumbbell row technique-only safety hold was lifted
// in the independently audited #111 replacement PR. No demonstration hold is
// valid now; every exercise must resolve to its own reviewed media demo.
export function assertDemoOrKnownHold(api,name) {
  assert.deepEqual(Object.keys(api.exerciseDemoHolds),[],"No demonstration hold is valid after the approved replacement");
  assert.equal(api.exerciseDemoHeld(name),false,`Unexpected demonstration hold for ${name}`);
  assert.ok(api.exerciseVideoPin(name),`Missing demonstration pin for ${name}`);
  assert.match(api.exerciseVideoURL(name)??"",/^(https:\/\/|\/cga-(?:photo|demo|photoreal)-)/,`Missing demonstration video for ${name}`);
  return true;
}

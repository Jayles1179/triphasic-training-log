import { test } from "node:test";
import assert from "node:assert/strict";
import { planMaintenance, executeMaintenance, easternHour } from "../scripts/offpeak-maintenance-exec.mjs";
// 2026-12-24T07:00Z = 02:00 EST off-peak; 2026-12-24T02:00Z = 21:00 EST not.
const OFF = new Date("2026-12-24T07:00:00Z"), ON = new Date("2026-12-24T02:00:00Z");
test("eastern hour explicit regardless of TZ env", () => {
  assert.equal(easternHour(OFF), 2); assert.equal(easternHour(ON), 21);
});
test("real #242/#244 shapes consumed", () => {
  const p = planMaintenance({ metrics242: { confirmedZombieCount: 3 }, stalled244: { actionable: [{ id: "pr-1", action: "retrigger-audit" }] }, now: OFF });
  assert.equal(p.offPeak, true); assert.equal(p.items.length, 2);
  assert.equal(planMaintenance({ now: ON }).offPeak, false);
});
test("gates: dry-run, rollback, destructive authorization", async () => {
  const p = planMaintenance({ metrics242: { confirmedZombieCount: 1 }, stalled244: { actionable: [{ id: "a" }] }, now: OFF });
  let ran = [];
  assert.match((await executeMaintenance(p, { executor: async i => ran.push(i.id) })).reason, /dry-run/);
  assert.match((await executeMaintenance(p, { authorize: true, executor: async i => ran.push(i.id) })).reason, /rollback/);
  const r = await executeMaintenance(p, { authorize: true, rollbackReady: true, executor: async i => ran.push(i.id) });
  assert.deepEqual(ran, ["stalled:a"]);
  assert.equal(r.executed[0].status, "skipped-destructive-unauthorized");
});
test("bounded retries and abort-all on failure", async () => {
  const p = planMaintenance({ stalled244: { actionable: [{ id: "x" }, { id: "y" }] }, now: OFF });
  let calls = 0;
  const r = await executeMaintenance(p, { authorize: true, rollbackReady: true, executor: async () => { calls++; throw new Error("boom"); } });
  assert.equal(calls, 3); assert.equal(r.aborted, true); assert.equal(r.executed.length, 1);
});

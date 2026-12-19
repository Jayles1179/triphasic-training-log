import assert from "node:assert/strict";
import vm from "node:vm";

export function loadFatigueEngine(source) {
  new vm.Script(source);
  const start = source.indexOf("const cgaFatigueConfig =");
  const end = source.indexOf("// Presentation preference only", start);
  assert.ok(start >= 0 && end > start);
  return vm.runInNewContext(source.slice(start,end) +
    "; ({config:cgaFatigueConfig,fatigue:cgaFatigueState,trend:cgaPerformanceTrend,reduce:cgaReducedLoad,messages:cgaFatigueMessages})");
}

export const workout = (finished, value, rpe, options = {}) => ({
  finished, sets:{row:{0:{done:true, load:100, value, rpe, ...options}}}
});

export const fatigueHistory = () => ({
  first:workout("2026-12-01T12:00:00Z",10,7),
  second:workout("2026-12-08T12:00:00Z",9,8),
  third:workout("2026-12-15T12:00:00Z",8,9)
});

export function checkFatigueDistinction(source) {
  const {config, fatigue, trend, reduce, messages} = loadFatigueEngine(source);
  const now = Date.parse("2026-12-19T12:00:00Z");
  const history = fatigueHistory();
  const hardWorkout = Array.from({length:5}, (_,i) => ({movement:i<3 ? "a" : "b", rpe:8, done:true}));
  const acute = fatigue(hardWorkout, config);
  const singleDay = trend({third:history.third}, "row", config, now);
  assert.equal(singleDay, null);
  assert.equal(reduce(100,100,5,45,acute.reduction), 95);
  assert.match(messages(acute, singleDay).join(" "), /High effort in this workout/);
  assert.doesNotMatch(messages(acute, singleDay).join(" "), /performance trend/i);
  const ongoing = trend(history, "row", config, now);
  assert.equal(ongoing.drop, 20);
  assert.equal(ongoing.rpeRise, 2);
  const fresh = fatigue([],config);
  assert.equal(fresh.reduction, 0);
  assert.match(messages(fresh, ongoing).join(" "), /three comparable training days/);
  assert.doesNotMatch(messages(fresh, ongoing).join(" "), /overtraining|High effort in this workout/i);
}

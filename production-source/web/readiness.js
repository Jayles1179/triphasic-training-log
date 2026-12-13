// Readiness check-in "neck check" (Jason, 2026-12-13; queue task 51).
//
// The check-in now asks first whether the member feels sick, using the
// "neck check" doctors use: symptoms only above the neck (runny nose,
// sneezing, mild sore throat) allow a lighter session; fever, chest,
// stomach or whole-body symptoms mean rest. The rest answer never
// deploys a day (app.js blocks the start button); a head cold is stamped
// on the check-in as illness: "above" and this rule keeps that day at the
// LOW level, whatever the other answers say. The score itself and every
// other rule are unchanged — the six check-in templates share one
// rpeCheckinResult, wrapped here once.
if (typeof rpeCheckinResult === "function") {
  const cgaTemplateCheckinResult = rpeCheckinResult;
  // eslint-disable-next-line no-global-assign
  rpeCheckinResult = function (checkin, experience) {
    const result = cgaTemplateCheckinResult(checkin, experience);
    if (checkin?.illness === "above" && result?.band && result.band !== "low") {
      return { ...result, band: "low", capsFired: [...(result.capsFired ?? []), "head-cold symptoms"] };
    }
    return result;
  };
}

#!/usr/bin/env node
// CGA safe continuation checkpoint (Refs #148). Schema validation + claim
// check to prevent duplicate execution. Pure functions; CLI validates a file.
import { readFileSync } from "node:fs";
export const REQUIRED = ["owner", "branch", "sha", "tests", "audit", "nextAction", "updatedAt"];
export function validateCheckpoint(c) {
  const errors = [];
  for (const k of REQUIRED) if (!c?.[k]) errors.push(`missing ${k}`);
  if (c?.sha && !/^[0-9a-f]{7,40}$/i.test(c.sha)) errors.push("sha not hex");
  if (c?.audit && !["pending", "pass", "fail", "not-required"].includes(c.audit)) errors.push("audit enum");
  if (c?.updatedAt && Number.isNaN(Date.parse(c.updatedAt))) errors.push("updatedAt not date");
  return { valid: errors.length === 0, errors };
}
// Claim: same branch+sha already claimed by another owner within TTL = duplicate.
export function claimCheck(existing, claim, ttlMs = 6 * 3600e3, now = Date.now()) {
  const dup = (existing || []).find(e => e.branch === claim.branch && e.sha === claim.sha
    && e.owner !== claim.owner && now - Date.parse(e.updatedAt) < ttlMs);
  return dup ? { allowed: false, reason: `claimed by ${dup.owner} at ${dup.updatedAt}` } : { allowed: true, reason: "no live duplicate claim" };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const c = JSON.parse(readFileSync(process.argv[2], "utf8"));
    const r = validateCheckpoint(c);
    console.log(JSON.stringify(r));
    process.exit(r.valid ? 0 : 1);
  } catch (e) { console.error(JSON.stringify({ valid: false, errors: [String(e.message || e)] })); process.exit(2); }
}

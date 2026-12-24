// Pure request construction for the existing dedicated production smoke.
// This module cannot sign in or make a network request. Proofs must come
// from the actual served account shell/form and successful journal GET.
import assert from "node:assert/strict";

const token=/^[A-Za-z0-9_-]{43}$/;
function oneProof(html,pattern,message) {
  const matches=[...html.matchAll(pattern)];
  assert.ok(matches.length===1 && token.test(matches[0]?.[1]??""),message);
  return matches[0][1];
}
export function productionSmokeContexts(shellHTML,cookie) {
  assert.ok(shellHTML.includes('name="journal-account" content="cga-production-test"'),"Wrong smoke account; refusing all writes");
  assert.ok(shellHTML.includes('name="program-id" content="rpe"'),"Wrong smoke program; refusing all writes");
  assert.ok(/^triphasic_session=[A-Za-z0-9_-]+$/.test(cookie??""),"Missing valid smoke session cookie");
  const account=oneProof(shellHTML,/<meta name="account-context" content="([A-Za-z0-9_-]{43})">/g,"Missing or ambiguous rendered smoke account context");
  const journal=oneProof(shellHTML,/<meta name="journal-context" content="([A-Za-z0-9_-]{43})">/g,"Missing or ambiguous rendered smoke journal context");
  return {
    accountHeaders:Object.freeze({Cookie:cookie,"X-CGA-Account-Context":account}),
    journalHeaders:Object.freeze({Cookie:cookie,"X-CGA-Journal-Context":journal})
  };
}
export function smokeFinderFields(finderHTML,fields,accountHeaders) {
  assert.ok(finderHTML.includes('action="/programs/profile-match"'),"Missing rendered profile matcher form");
  const proof=oneProof(finderHTML,/name="accountContext" value="([A-Za-z0-9_-]{43})"/g,"Missing or ambiguous rendered finder context");
  assert.ok(proof===accountHeaders["X-CGA-Account-Context"],"Finder account context differs; refusing all writes");
  return new URLSearchParams({...fields,accountContext:proof});
}
export function smokeJournalRevision(response) {
  assert.equal(response.status,200,"Authenticated smoke journal did not load for revision");
  const revision=response.headers.get("X-CGA-Journal-Revision");
  assert.ok(token.test(revision??""),"Missing server-issued journal revision");
  return revision;
}

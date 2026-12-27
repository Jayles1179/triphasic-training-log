// CGA Security Shield #236 Patch 03: GitHub Actions supply-chain pins.
// Every external action in .github/workflows must stay pinned to an exact
// 40-character commit SHA (never a moving tag), and every workflow must
// declare explicit permissions. Mirrors the CSIO verifier checks
// repo-actions-sha-pinned and repo-workflows-least-privilege.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const WORKFLOW_DIR = new URL("../.github/workflows/", import.meta.url);
const workflows = readdirSync(WORKFLOW_DIR).filter(name => /\.ya?ml$/.test(name)).sort();
const read = name => readFileSync(new URL(name, WORKFLOW_DIR), "utf8");

// The approved pins from Patch 03. Changing a version means resolving the new
// release commit and updating this table in the same audited change.
const APPROVED_PINS = {
  "actions/checkout": "d23441a48e516b6c34aea4fa41551a30e30af803",
  "actions/setup-node": "a0853c24544627f65ddf259abe73b1d18a591444",
  "cloudflare/wrangler-action": "9acf94ace14e7dc412b076f2c5c20b8ce93c79cd",
  "actions/upload-artifact": "330a01c490aca151604b8cf639adc76d48f6c5d4",
  "actions/setup-python": "a26af69be951a213d495a4c3e4e4022e16d87065",
  "anthropics/claude-code-action": "eb56b6666facdbd501035f4a0269d8caee2e7a8b",
};

const externalUses = () => {
  const found = [];
  for (const file of workflows) {
    read(file).split("\n").forEach((line, index) => {
      const match = line.match(/^\s*-?\s*uses:\s*([^\s#]+)/);
      if (match && !match[1].startsWith("./")) found.push({ file, line: index + 1, ref: match[1] });
    });
  }
  return found;
};

test("every external GitHub Actions reference is pinned to a 40-character commit SHA", () => {
  assert.ok(workflows.length > 0, "workflow files found");
  const refs = externalUses();
  assert.ok(refs.length >= 15, "expected the full workflow action set");
  for (const { file, line, ref } of refs) {
    const match = ref.match(/^([^@]+)@([0-9a-f]{40})$/);
    assert.ok(match, `${file}:L${line} action is not SHA-pinned: ${ref}`);
  }
});

test("action pins match the approved Patch 03 versions", () => {
  for (const { file, line, ref } of externalUses()) {
    const [action, sha] = ref.split("@");
    assert.ok(Object.hasOwn(APPROVED_PINS, action), `${file}:L${line} unexpected action ${action}`);
    assert.equal(sha, APPROVED_PINS[action], `${file}:L${line} ${action} drifted from the approved pin`);
  }
});

test("no workflow uses a moving major-version tag for an external action", () => {
  for (const file of workflows) {
    const text = read(file);
    for (const match of text.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)([^\n]*)$/gm)) {
      const ref = match[1];
      if (ref.startsWith("./")) continue;
      assert.doesNotMatch(ref, /@(v\d+|main|master)$/, `${file}: moving tag ref ${ref}`);
    }
  }
});

test("every workflow declares top-level permissions", () => {
  for (const file of workflows) {
    assert.match(read(file), /^permissions:/m, `${file} must declare explicit permissions`);
  }
});

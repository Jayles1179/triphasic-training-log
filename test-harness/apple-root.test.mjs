// Real Apple certificates through the Worker's X.509 code (node --test).
// The embedded trust anchor must be Apple Root CA - G3 byte for byte
// (Apple's published SHA-256 fingerprint), and the Worker's DER parser and
// ECDSA chain check must accept Apple's real WWDR G6 intermediate as signed
// by that root (P-384 / SHA-384) — the same path every App Store JWS takes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

// Apple Worldwide Developer Relations - G6 (public certificate,
// https://www.apple.com/certificateauthority/AppleWWDRCAG6.cer).
const WWDR_G6 = "MIIDFjCCApygAwIBAgIUIsGhRwp0c2nvU4YSycafPTjzbNcwCgYIKoZIzj0EAwMwZzEbMBkGA1UEAwwSQXBwbGUgUm9vdCBDQSAtIEczMSYwJAYDVQQLDB1BcHBsZSBDZXJ0aWZpY2F0aW9uIEF1dGhvcml0eTETMBEGA1UECgwKQXBwbGUgSW5jLjELMAkGA1UEBhMCVVMwHhcNMjEwMzE3MjAzNzEwWhcNMzYwMzE5MDAwMDAwWjB1MUQwQgYDVQQDDDtBcHBsZSBXb3JsZHdpZGUgRGV2ZWxvcGVyIFJlbGF0aW9ucyBDZXJ0aWZpY2F0aW9uIEF1dGhvcml0eTELMAkGA1UECwwCRzYxEzARBgNVBAoMCkFwcGxlIEluYy4xCzAJBgNVBAYTAlVTMHYwEAYHKoZIzj0CAQYFK4EEACIDYgAEbsQKC94PrlWmZXnXgtxzdVJL8T0SGYngDRGpngn3N6PT8JMEb7FDi4bBmPhCnZ3/sq6PF/cGcKXWsL5vOteRhyJ45x3ASP7cOB+aao90fcpxSv/EZFbniAbNgZGhIhpIo4H6MIH3MBIGA1UdEwEB/wQIMAYBAf8CAQAwHwYDVR0jBBgwFoAUu7DeoVgziJqkipnevr3rr9rLJKswRgYIKwYBBQUHAQEEOjA4MDYGCCsGAQUFBzABhipodHRwOi8vb2NzcC5hcHBsZS5jb20vb2NzcDAzLWFwcGxlcm9vdGNhZzMwNwYDVR0fBDAwLjAsoCqgKIYmaHR0cDovL2NybC5hcHBsZS5jb20vYXBwbGVyb290Y2FnMy5jcmwwHQYDVR0OBBYEFD8vlCNR01DJmig97bB85c+lkGKZMA4GA1UdDwEB/wQEAwIBBjAQBgoqhkiG92NkBgIBBAIFADAKBggqhkjOPQQDAwNoADBlAjBAXhSq5IyKogMCPtw490BaB677CaEGJXufQB/EqZGd6CSjiCtOnuMTbXVXmxxcxfkCMQDTSPxarZXvNrkxU3TkUMI33yzvFVVRT4wxWJC994OsdcZ4+RGNsYDyR5gmdr0nDGg=";
const source = await readFile(new URL("../production-source/worker/membership.mjs", import.meta.url), "utf8");
const lib = new Function("textEncoder", "ensureAccounts", source +
  "\nreturn {APPLE_ROOT_CA_G3_B64, parseCertificate, certSignedBy, b64ToBytes, OID};")(new TextEncoder(), async () => {});

test("embedded trust anchor is Apple Root CA - G3", () => {
  const der = Buffer.from(lib.APPLE_ROOT_CA_G3_B64, "base64");
  assert.equal(createHash("sha256").update(der).digest("hex").toUpperCase(),
    "63343ABFB89A6A03EBB57E9B3F5FA7BE7C4F5C756F3017B3A8C488C3653E9179");
});
test("real Apple WWDR G6 verifies against the embedded root", async () => {
  const root = lib.parseCertificate(lib.b64ToBytes(lib.APPLE_ROOT_CA_G3_B64));
  const g6 = lib.parseCertificate(lib.b64ToBytes(WWDR_G6));
  assert.equal(root.curveOid, lib.OID.p384);
  assert.ok(g6.extensionOids.includes(lib.OID.appleIntermediate), "G6 carries Apple's intermediate marker");
  assert.equal(await lib.certSignedBy(g6, root), true);
  assert.equal(await lib.certSignedBy(root, g6), false, "the reverse must not verify");
});

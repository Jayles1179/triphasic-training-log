// Test-only certificate chain shaped like Apple's App Store signing chain
// (root P-384 → intermediate with Apple's WWDR marker OID → P-256 leaf with
// the App Store signing marker OID), and an ES256 JWS signer over it.
// Production trusts only Apple Root CA - G3; suites pass this root to the
// worker as APPLE_TEST_ROOT_CA.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sign as cryptoSign } from "node:crypto";

const dir = mkdtempSync(join(tmpdir(), "cga-apple-"));
const ossl = args => execFileSync("openssl", args, { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
export function makeChain(prefix, { leafOid = true, intermediateOid = true } = {}) {
  ossl(["ecparam", "-name", "secp384r1", "-genkey", "-noout", "-out", `${prefix}root.key`]);
  ossl(["req", "-x509", "-new", "-key", `${prefix}root.key`, "-sha384", "-days", "3650", "-subj", "/CN=Test Root", "-out", `${prefix}root.pem`]);
  ossl(["ecparam", "-name", "secp384r1", "-genkey", "-noout", "-out", `${prefix}int.key`]);
  ossl(["req", "-new", "-key", `${prefix}int.key`, "-subj", "/CN=Test WWDR", "-out", `${prefix}int.csr`]);
  writeFileSync(join(dir, `${prefix}int.ext`), `basicConstraints=critical,CA:TRUE\n${intermediateOid ? "1.2.840.113635.100.6.2.1=ASN1:NULL\n" : ""}`);
  ossl(["x509", "-req", "-in", `${prefix}int.csr`, "-CA", `${prefix}root.pem`, "-CAkey", `${prefix}root.key`, "-CAcreateserial", "-sha384", "-days", "3000", "-extfile", `${prefix}int.ext`, "-out", `${prefix}int.pem`]);
  ossl(["ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", `${prefix}leaf.key`]);
  ossl(["req", "-new", "-key", `${prefix}leaf.key`, "-subj", "/CN=Test StoreKit Signing", "-out", `${prefix}leaf.csr`]);
  writeFileSync(join(dir, `${prefix}leaf.ext`), `basicConstraints=critical,CA:FALSE\n${leafOid ? "1.2.840.113635.100.6.11.1=ASN1:NULL\n" : ""}`);
  ossl(["x509", "-req", "-in", `${prefix}leaf.csr`, "-CA", `${prefix}int.pem`, "-CAkey", `${prefix}int.key`, "-CAcreateserial", "-sha256", "-days", "2000", "-extfile", `${prefix}leaf.ext`, "-out", `${prefix}leaf.pem`]);
  const der = name => ossl(["x509", "-in", name, "-outform", "der"]).toString("base64");
  return {
    x5c: [der(`${prefix}leaf.pem`), der(`${prefix}int.pem`), der(`${prefix}root.pem`)],
    leafKey: ossl(["pkcs8", "-topk8", "-nocrypt", "-in", `${prefix}leaf.key`]).toString()
  };
}
const b64url = value => Buffer.from(value).toString("base64url");
export function signJws(payload, chain, { tamper = false } = {}) {
  const head = b64url(JSON.stringify({ alg: "ES256", x5c: chain.x5c }));
  const body = b64url(JSON.stringify(payload));
  const sig = cryptoSign("sha256", Buffer.from(head + "." + body), { key: chain.leafKey, dsaEncoding: "ieee-p1363" });
  if (tamper) sig[5] ^= 0xff;
  return `${head}.${body}.${sig.toString("base64url")}`;
}

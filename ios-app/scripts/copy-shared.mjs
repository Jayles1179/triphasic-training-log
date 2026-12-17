// Copies the shared CGA sources into the app bundle (www/) so the iOS app
// never carries a second, diverging copy: the onboarding matcher from
// production-source/web, and the approved CGA logo embedded in the gateway
// page. Run before `cap sync ios` (npm run sync does both).
import { readFile, writeFile, copyFile } from "node:fs/promises";
const here = new URL("../", import.meta.url);
const source = new URL("../production-source/", here);
await copyFile(new URL("web/onboarding-match.js", source), new URL("www/onboarding-match.js", here));
const worker = await readFile(new URL("worker/index.mjs", source), "utf8");
const logo = worker.match(/data:image\/jpeg;base64,([A-Za-z0-9+/=]+)/)?.[1];
if (!logo) throw new Error("CGA logo not found in the gateway page");
await writeFile(new URL("www/logo.jpg", here), Buffer.from(logo, "base64"));
console.log("Copied onboarding-match.js and logo.jpg into www/");

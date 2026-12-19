import {checkVoiceSet} from "./voice-set-fixture.mjs";

const origin = "http://127.0.0.1:8765";
const html = await (await fetch(origin)).text();
await checkVoiceSet(html, origin);
await checkVoiceSet(html.replace('src="program.js', 'src="program-rpe.js')
  .replace('name="program-id" content="triphasic"', 'name="program-id" content="rpe"'), origin);
console.log("PASS Voice set: interim, invalid and cancelled dictation leave the journal unchanged; explicit confirmation logs edited values once.");

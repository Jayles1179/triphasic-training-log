import {checkVoiceSet} from "./voice-set-fixture.mjs";

const origin = "http://127.0.0.1:8765";
await checkVoiceSet(await (await fetch(origin)).text(), origin);
console.log("PASS Voice set: interim, invalid and cancelled dictation leave the journal unchanged; explicit confirmation logs edited values once.");

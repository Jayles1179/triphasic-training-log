// CGA Pulse consolidation regression checks (Jason, 2026-12-17).
import { readFile } from "node:fs/promises";
const root = new URL("../production-source/", import.meta.url).pathname;
const read = p => readFile(root + p, "utf8");
const [worker, index, app, style, trainer, videos] = await Promise.all([
  read("worker/index.mjs"), read("web/index.html"), read("web/app.js"),
  read("web/style.css"), read("web/trainer.js"), read("web/exercise-videos.js")]);
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failed++; };
check("no truncated TIME UNDER branding", !worker.includes("TIME UNDER<") && !worker.includes('brand:\'TIME UNDER'));
check("CGA Pulse is the tut customer brand, id preserved", worker.includes('brand:\'CGA<span class="brand-light"> PULSE</span>\'') && worker.includes('{id:"tut", name:"CGA Pulse"'));
check("gateway lists CGA Pulse, not separate TUT template", worker.includes("<span>09</span>CGA Pulse") && !worker.includes("<span>09</span>Time Under Tension"));
check("Personal Trainer nav text removed", !index.includes("Personal Trainer") && !trainer.includes(">Personal Trainer"));
check("floating 56px orange PT bubble", index.includes('class="pulse-pt-bubble"') && style.includes(".pulse-pt-bubble{") && style.includes("width:56px;height:56px") && style.includes("background:#FF5A1F"));
check("Jason color tokens", ["#0A0C0F","#12161C","#181E27","#FF5A1F","#22C55E","#F59E0B","#38BDF8"].every(c => style.includes(c)));
check("universal card: COMPLETE SET", app.includes(">COMPLETE SET</button>"));
check("universal card: inline demo + technique", app.includes("exerciseInlineDemoHTML(exercise.name)") && app.includes('class="technique"') && videos.includes("function exerciseInlineDemoHTML"));
check("universal card: name/set/rest header", app.includes('${setNumber} ${index+1}') && app.includes('" · Rest " + rest.text'));
check("RPE guidance present", app.includes("How hard did that feel?"));
check("distance units", app.includes('mi:"Miles"') && app.includes('km:"Kilometres"'));
check("completed collapse + review/edit", app.includes('data-edit-set') && style.includes(".set-card.collapsed .log-row"));
check("vertical tracker rail", style.includes("body.cga-takeover .cga-progress{position:fixed") && style.includes("flex-direction:column"));
check("Pulse today integration", trainer.includes("PULSE TODAY") && trainer.includes("nothing changes your program until you approve it"));
check("control preview clears temporary state", worker.includes("Control Room activity is temporary"));
check("mobile widths guarded", style.includes("@media(max-width:430px)") && style.includes("@media(max-width:340px)"));
console.log(failed ? `\n${failed} pulse-correction checks FAILED` : "\nall pulse-correction checks passed");
process.exit(failed ? 1 : 0);

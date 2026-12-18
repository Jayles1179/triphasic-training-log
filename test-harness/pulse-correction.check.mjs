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
check("universal cards visible pre-start (defect 2026-12-17)", app.includes("let cgaPreviewExpanded = true") && style.includes(".workout-panel.cga-preview:not(.cga-preview-expanded) .set-card{display:block}"));
check("header/tabs/day overflow guards", style.includes("overflow-x:hidden") && style.includes(".tabs{flex-wrap:nowrap;overflow-x:auto") && style.includes("grid-template-columns:repeat(auto-fit,minmax(68px,1fr))"));
check("PT bubble clear of controls + safe-area", style.includes("env(safe-area-inset-bottom)") && style.includes(".pulse-pt-bubble{bottom:calc(88px + env(safe-area-inset-bottom))}"));
check("cache-busting asset version", index.includes("app.js?v=20261217d") && index.includes("style.css?v=20261217d"));
check("single loaded font stack", style.includes('body,.pulse-panel,.pulse-layout .pulse-title h2{font-family:system-ui'));
check("readable label minimum + 48px targets", style.includes("font-size:max(.8rem,12.8px)") && style.includes(".button,.tabs a,.day,.swap-fold{min-height:48px}"));
check("single How-hard label (8:03 PM screenshot)", (app.match(/How hard did that feel\?/g) ?? []).length === 1 && style.includes(".rpe-caption:empty{display:none}"));
check("compact one-row inputs incl loadless", style.includes(".workout-panel .set-card .log-row.loadless") && style.includes("grid-template-columns:repeat(2,minmax(0,1fr))") && style.includes("min-height:48px;height:48px"));
check("embedded demo poster + inline playback", videos.includes("inline-demo-poster") && videos.includes("i.ytimg.com/vi/") && videos.includes("inline-demo-frame"));
check("next line + vertical progress outside focus", app.includes("cga-work-bar-compact") && style.includes(".workout-panel .cga-next-line{display:flex") && style.includes(".workout-panel.cga-active .cga-progress,body.cga-takeover .cga-progress{position:fixed"));
check("PT bubble above timer bar", style.includes("bottom:calc(88px + env(safe-area-inset-bottom))"));
check("technique heading tightened", style.includes(".technique summary{font-size:.95rem"));
console.log(failed ? `\n${failed} pulse-correction checks FAILED` : "\nall pulse-correction checks passed");
process.exit(failed ? 1 : 0);

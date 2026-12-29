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
check("PULSE is the tut customer brand, id preserved", worker.includes('brand:\'PULSE<span class="brand-light"> TRAINING</span>\'') && worker.includes('{id:"tut", name:"PULSE"'));
check("gateway lists PULSE, not separate TUT template", worker.includes("<span>09</span>PULSE") && !worker.includes("<span>09</span>Time Under Tension"));
check("Personal Trainer nav text removed", !index.includes("Personal Trainer") && !trainer.includes(">Personal Trainer"));
check("floating 56px lavender CGA Coach bubble", index.includes('class="pulse-pt-bubble"') && style.includes(".pulse-pt-bubble{") && style.includes("width:56px;height:56px") && style.includes("background:var(--cga-coach)"));
check("distinct CGA palette and semantic state tokens", ["#0C1828","#14263B","#1E344B","#65B8F4","#7CC4FF","#B7A9FF","#22C55E","#F59E0B","#38BDF8"].every(c => style.includes(c)));
check("universal card: COMPLETE SET", app.includes(">COMPLETE SET</button>"));
check("universal card: inline demo + technique", app.includes("exerciseInlineDemoHTML(exercise.name)") && app.includes('class="technique"') && videos.includes("function exerciseInlineDemoHTML"));
check("universal card: name/set/rest header", app.includes('${setNumber} ${index+1}') && app.includes('" · Rest " + rest.text'));
check("RPE guidance present, never optional", app.includes("How hard did that feel? (RPE 1–10)") && !app.includes("RPE (optional)") && !app.includes("data-optional-rpe"));
check("distance units", app.includes('mi:"Miles"') && app.includes('km:"Kilometres"'));
check("completed collapse + review/edit", app.includes('data-edit-set') && style.includes(".set-card.collapsed .log-row"));
check("vertical tracker rail", style.includes("body.cga-takeover .cga-progress{position:fixed") && style.includes("flex-direction:column"));
check("Pulse today integration", trainer.includes("COACH TODAY") && trainer.includes("nothing changes your program until you approve it"));
check("control preview clears temporary state", worker.includes("Control Room activity is temporary"));
check("mobile widths guarded", style.includes("@media(max-width:430px)") && style.includes("@media(max-width:340px)"));
check("universal cards visible pre-start (defect 2026-12-17)", app.includes("let cgaPreviewExpanded = true") && style.includes(".workout-panel.cga-preview:not(.cga-preview-expanded) .set-card{display:block}"));
check("header/tabs/day overflow guards", style.includes("overflow-x:hidden") && style.includes(".tabs{flex-wrap:nowrap;overflow-x:auto") && style.includes("grid-template-columns:repeat(auto-fit,minmax(68px,1fr))"));
check("PT bubble clear of controls + safe-area", style.includes("env(safe-area-inset-bottom)") && style.includes(".pulse-pt-bubble{bottom:calc(118px"));
check("cache-busting asset version", index.includes("app.js?v=20261228-295") && index.includes("style.css?v=20261228-298"));
check("single loaded font stack", style.includes('body,.pulse-panel,.pulse-layout .pulse-title h2{font-family:system-ui'));
check("readable label minimum + 48px targets", style.includes("font-size:max(.8rem,12.8px)") && style.includes(".button,.tabs a,.day,.swap-fold{min-height:48px}"));
check("single How-hard label (8:03 PM screenshot)", (app.match(/How hard did that feel\? \(RPE 1–10\)/g) ?? []).length === 1 && style.includes(".rpe-caption:empty{display:none}"));
check("elegant three-box inputs incl loadless BW", style.includes("grid-template-columns:repeat(3,minmax(0,1fr))") && app.includes("log-tile-value") && app.includes(">BW</span>"));
check("embedded CGA demo area, no third-party thumbnail", videos.includes("cga-demo-art") && !videos.includes("i.ytimg.com") && videos.includes("inline-demo-frame"));
check("next line + vertical progress outside focus", app.includes("cga-work-bar-compact") && style.includes(".workout-panel .cga-next-line{display:flex") && style.includes(".workout-panel.cga-active .cga-progress,body.cga-takeover .cga-progress{position:fixed"));
check("PT bubble above timer dock", style.includes("bottom:calc(118px + env(safe-area-inset-bottom))"));
check("technique heading tightened", style.includes(".technique summary{font-size:.95rem"));
check("elegant depth tokens + shadows (9:30 PM)", style.includes("--cga-elegant-elevated:var(--cga-raised)") && style.includes("box-shadow:0 24px 48px") && style.includes("border-radius:var(--cga-radius-20)"));
check("rail gutter no-clip", style.includes("--cga-rail-gutter:26px") && style.includes("padding-left:calc(var(--cga-rail-gutter)"));
check("single exercise title in card", !app.includes("swapLink(exercise)} · ${setNumber}") && app.includes('class="set-prescription"'));
check("large full-width demo area", style.includes("aspect-ratio:16/9") && style.includes(".inline-demo-poster.cga-demo-art{display:flex"));
check("dock clearance padding", style.includes("--cga-dock-clearance:calc(196px"));
check("original demos replace the blocked examples", videos.includes("cgaOriginalDemos") && videos.includes("brandedDemoBlocklist") && videos.includes('"Broad jump": "broad-jump"') && videos.includes("const cgaDemoPlaceholders = new Set();"));
console.log(failed ? `\n${failed} pulse-correction checks FAILED` : "\nall pulse-correction checks passed");
process.exit(failed ? 1 : 0);


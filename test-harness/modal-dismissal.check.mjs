// Issue #255 — system-wide modal dismissal standard.
//
// Proves the shared modal contract on the real built app: fixed header and
// visible 44px X close button, independently scrollable body, fixed safe-area
// footer ("Got it" on informational panels), focus restoration, exact scroll
// restoration, and no loss of workout position, logged sets, weights, RPE
// values or rest-timer state when a panel is dismissed. Also pins the same
// shell across the demonstration player, readiness gate, feedback dialog,
// workout completion screens, voice review, coach sheet and custom training.
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { JSDOM, VirtualConsole } from "jsdom";

const webDir = new URL("../production-source/web/", import.meta.url);
const css = readFileSync(new URL("style.css", webDir), "utf8");
const app = readFileSync(new URL("app.js", webDir), "utf8");
const videos = readFileSync(new URL("exercise-videos.js", webDir), "utf8");
const voice = readFileSync(new URL("voice-set.js", webDir), "utf8");
const customHtml = readFileSync(new URL("custom-training.html", webDir), "utf8");
const customJs = readFileSync(new URL("custom-training.js", webDir), "utf8");
const indexHtml = readFileSync(new URL("index.html", webDir), "utf8");

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, timeout = 8000, step = 25) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await sleep(step); }
  return fn();
}

// ---------- Static contract: shared shell, safe areas, themes ----------
check("shared modal shell uses one fixed-header / scroll-body / fixed-footer layout",
  css.includes("body.cga-modal-open{position:fixed;left:0;right:0;width:100%;overflow:hidden}") &&
  css.includes(".cga-modal-head{flex:0 0 auto;position:sticky;top:0") &&
  css.includes(".cga-modal-body{flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch") &&
  css.includes(".cga-modal-foot{flex:0 0 auto") &&
  css.includes(".cga-modal{position:fixed;inset:0;margin:auto;"));
check("close control is a visible 44px upper-right X and informational footers carry Got it",
  css.includes(".cga-modal-x{flex:0 0 auto;min-width:44px;min-height:44px") &&
  app.includes('class="cga-modal-x" data-cga-modal-close aria-label="Close ') &&
  app.includes('class="button primary cga-modal-gotit" data-cga-modal-close>Got it</button>'));
check("modal shell respects iPhone safe areas on top, bottom and sides",
  css.includes("max-height:calc(100dvh - 24px - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px))") &&
  css.includes("padding:10px calc(18px + env(safe-area-inset-right,0px)) calc(12px + env(safe-area-inset-bottom,0px)) calc(18px + env(safe-area-inset-left,0px))") &&
  css.includes("padding:14px calc(18px + env(safe-area-inset-right,0px)) 14px calc(18px + env(safe-area-inset-left,0px))") &&
  css.includes("env(safe-area-inset-left,0px)") && css.includes("env(safe-area-inset-right,0px)"));
check("modal shell adapts on phones as a full-width safe-area bottom sheet",
  css.includes("@media(max-width:600px){.cga-modal{width:100%;max-width:none;margin:auto auto 0") &&
  css.includes("max-height:calc(100dvh - env(safe-area-inset-top,0px) - 8px)"));
check("modal shell follows dark and light program themes through shared tokens, not hard-coded colors",
  css.includes("background:var(--panel,#14263B)") && css.includes("color:var(--ink,#F5F7FA)") &&
  css.includes("color:var(--muted,#B8CADB)") && css.includes("border:1px solid var(--line,#45607A)") &&
  css.includes('html[data-program="megan"]{color-scheme:light;'));
check("the shared component owns dismissal, focus return, Tab loop and scroll lock",
  app.includes("function cgaModalSetup(") && app.includes("function cgaModalOpen(") &&
  app.includes("function cgaModalClose(") && app.includes("event.key !== \"Tab\"") &&
  app.includes("!el.closest(\"details:not([open])\")") &&
  app.includes("event.preventDefault(); cgaModalRequestDismiss(dialog);") &&
  app.includes("window.scrollTo(x, y)") && app.includes("back.focus({ preventScroll: true })"));
check("informational modals mount in document.body, outside the phone takeover's hidden #view siblings",
  app.includes("document.body.appendChild(dialog)") &&
  app.includes("const dialog = document.getElementById(\"cga-info-modal\");") &&
  css.includes("body.cga-takeover:not(.cga-circuit) #view>:not(.workout-layout):not(.cga-modal)"));
check("the RPE/band explainer opens in the shared modal without render() or scrollIntoView",
  /if \(openInfoTip === tip && document\.getElementById\("cga-info-modal"\)\) cgaCloseInfoTip\(\);/.test(app) &&
  app.includes("cgaOpenInfoTip(tip, button)") && !/infoPanelHTML\(\)\}/.test(app) &&
  app.includes("function infoPanelHTML() { return \"\"; }"));
check("exercise demonstration pop-up uses the shared shell with X, Got it and clean close",
  videos.includes('dialog.className = "demo-player cga-modal"') &&
  videos.includes("cga-modal-head demo-player-head") && videos.includes("cga-modal-body demo-player-body") &&
  videos.includes("cga-modal-foot") && videos.includes("data-demo-close data-cga-modal-close") &&
  videos.includes(">Got it</button>") && videos.includes("typeof cgaModalOpen === \"function\""));
check("Pre-Flight readiness gate keeps its safety cancel and fixed footer actions",
  app.includes('<dialog class="cga-preflight cga-modal" id="cga-preflight"') &&
  app.includes('class="cga-preflight-close cga-modal-x" data-preflight-cancel') &&
  app.includes('class="cga-modal-body cga-preflight-body"') &&
  app.includes('class="cga-modal-foot cga-preflight-foot"') &&
  app.includes('onDismiss: cgaClosePreflight') &&
  css.includes(".cga-preflight .cga-preflight-body{") && css.includes(".cga-preflight .cga-preflight-foot{"));
check("feedback dialog header and actions stay fixed while its body scrolls",
  css.includes(".cga-fb-dialog{position:relative;width:min(480px,100%);max-height:calc(100dvh - 32px)") &&
  css.includes(".cga-fb-dialog-head{flex:0 0 auto;position:sticky;top:0") &&
  css.includes(".cga-fb-dialog-body{display:grid;gap:10px;flex:1 1 auto;min-height:0;overflow-y:auto") &&
  css.includes(".cga-fb-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px;flex:0 0 auto"));
check("workout notes and summary keep header and X fixed with independent content scroll",
  app.includes('aria-label="Close session notes and return to workout"') &&
  app.includes('aria-label="Close summary and return to programs"') &&
  app.includes('class="cga-end-scroll"') &&
  css.includes(".cga-end-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch") &&
  /\.cga-end-screen\{[^}]*overflow:hidden;display:flex;flex-direction:column/.test(css));
check("voice review uses the shared shell with a visible close X and safe-area footer",
  voice.includes('dialog.className = "cga-voice-review cga-modal"') &&
  voice.includes('class="cga-modal-head"') && voice.includes("data-voice-close") &&
  voice.includes('class="cga-voice-actions cga-modal-foot"') && voice.includes("typeof cgaModalOpen === \"function\""));
check("contextual CGA Coach sheet pins its header and scrolls its body under an X",
  app.includes('class="cga-coach-x" data-cga-coach-close') && app.includes('class="cga-coach-body"') &&
  app.includes("function cgaCloseCoachSheet(") &&
  css.includes("body.cga-coach-sheet .cga-coach-body{flex:1 1 auto;min-height:0;overflow-y:auto"));
check("Coach sheet dismissal returns focus to the Coach button",
  app.includes('const target=document.querySelector("body.cga-takeover .workout-panel .cga-workout-coach")') &&
  app.includes('const opener=cgaCoachOpener;') && app.includes("cgaCoachOpener=bubble;"));
check("workout settings uses the shared modal shell with a persistent 44px X, scrollable body and Close footer",
  app.includes('<dialog class="cga-modal cga-settings-dialog" id="cga-settings-modal"') &&
  app.includes('class="cga-modal-x" data-cga-settings-close data-cga-modal-close aria-label="Close workout settings"') &&
  app.includes('class="cga-modal-body cga-settings-menu"') &&
  app.includes('class="cga-modal-foot"><button type="button" class="button" data-cga-settings-close data-cga-modal-close>Close settings</button>') &&
  app.includes('cgaModalOpen(dialog, { returnFocus: gear, onDismiss: () => cgaCloseSettingsModal(true) })'));
check("workout-summary Escape ignores an open feedback dialog or shared modal",
  app.includes('if (document.querySelector("[data-cga-fb-modal]:not([hidden]), dialog[open]")) return;') &&
  app.includes('if (event.key==="Escape") event.stopPropagation();'));
check("custom training editor and details use the same shell with X and Got it",
  customJs.includes("cga-modal-shell") && customJs.includes("cga-modal-head") &&
  customJs.includes("cga-modal-body") && customJs.includes("cga-modal-foot") &&
  customJs.includes("Got it") && customJs.includes('class="cga-modal-x" data-close') &&
  customHtml.includes(".cga-modal-body{flex:1 1 auto;min-height:0;overflow-y:auto") &&
  customHtml.includes(".cga-modal-foot{flex:0 0 auto") && customHtml.includes("env(safe-area-inset-bottom,0px)"));
check("permanent standard is documented for PRIME, PIVOT and every future modal",
  readFileSync(new URL("../docs/MODAL_DISMISSAL_STANDARD.md", import.meta.url), "utf8").includes("PRIME") &&
  readFileSync(new URL("../docs/MODAL_DISMISSAL_STANDARD.md", import.meta.url), "utf8").includes("PIVOT"));

// ---------- Runtime: real built app in jsdom ----------
const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
function startServer(port) {
  return new Promise((resolve, reject) => {
    const child = spawn("node", ["../local-preview.mjs", String(port)], { cwd: SOURCE_DIR });
    let out = "";
    child.stdout.on("data", chunk => {
      out += chunk;
      if (out.includes(`http://127.0.0.1:${port}`)) resolve(child);
    });
    child.stderr.on("data", chunk => process.stderr.write(`[preview] ${chunk}`));
    child.on("exit", code => reject(new Error(`preview exited early (${code}): ${out}`)));
    setTimeout(() => reject(new Error("preview did not start in time")), 10000);
  });
}
async function loadPage(origin) {
  const nodeFetch = globalThis.fetch;
  const nodeClone = globalThis.structuredClone;
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", () => {});
  const html = await (await nodeFetch(origin + "/")).text();
  const dom = new JSDOM(html, {
    url: origin + "/",
    resources: "usable",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      window.structuredClone = value => nodeClone(value);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape || (value => String(value).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {};
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
        return nodeFetch(url, { ...init });
      };
    }
  });
  const { window } = dom;
  const ready = await until(() => window.document.querySelector(".set-card"), 8000);
  if (!ready) throw new Error("app did not render set cards");
  return dom;
}
const type = (window, input, value) => {
  input.value = String(value);
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
};
const click = (window, element) =>
  element.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));

const PORT = 8980 + Math.floor(Math.random() * 40);
const server = await startServer(PORT);
const origin = `http://127.0.0.1:${PORT}`;
try {
  const dom = await loadPage(origin);
  const { window } = dom;
  const { document } = window;

  // Complete one set so a real rest timer and a recorded set exist.
  const firstCard = document.querySelector(".set-card:not(.recorded)");
  check("fixture opens on a set card with an RPE info button", !!firstCard?.querySelector("[data-info-tip='rpe']"));
  for (const input of firstCard.querySelectorAll("input[data-field]")) {
    type(window, input, input.dataset.field === "load" ? "100" : input.dataset.field === "rpe" ? "7" : "5");
  }
  click(window, firstCard.querySelector("[data-next-set]"));
  const restRunning = await until(() => document.querySelector("#rest-chips")?.hidden === false, 4000);
  check("completing a set logs it and starts the existing rest timer", restRunning &&
    !!document.querySelector(".set-card.recorded") && !document.querySelector("#stop-rest")?.hidden);

  const activeCard = document.querySelector(".set-card.up-next");
  check("the next active set is shown after logging", !!activeCard);
  const loadInput = activeCard.querySelector("input[data-field='load']");
  const repsInput = activeCard.querySelector("input[data-field='value']");
  const rpeInput = activeCard.querySelector("input[data-field='rpe']");
  if (loadInput) type(window, loadInput, "135");
  if (repsInput) type(window, repsInput, "8");
  if (rpeInput) type(window, rpeInput, "8");

  // Simulate a member scrolled deep into the workout; dismissal must restore it.
  Object.defineProperty(window, "scrollY", { value: 420, configurable: true });
  Object.defineProperty(window, "scrollX", { value: 0, configurable: true });
  let restored = null;
  window.scrollTo = (x, y) => { restored = [x, y]; };
  const trigger = activeCard.querySelector("[data-info-tip='rpe']");
  click(window, trigger);

  const modal = document.getElementById("cga-info-modal");
  check("tapping RPE opens the shared modal dialog in place",
    modal?.tagName === "DIALOG" && modal.open === true && modal.getAttribute("aria-modal") === "true" &&
    modal.classList.contains("cga-modal") && modal.classList.contains("info-tip-panel"));
  check("the fixed header shows the title and a visible X close button",
    modal?.querySelector(".cga-modal-head h2")?.textContent === "What is RPE?" &&
    modal?.querySelector(".cga-modal-head .cga-modal-x[data-cga-modal-close]")?.getAttribute("aria-label") === "Close What is RPE?");
  check("the informational content is in an independently scrollable body with the full scale",
    modal?.querySelector(".cga-modal-body")?.classList.contains("cga-modal-body") &&
    modal.querySelectorAll(".cga-modal-body .rpe-row").length === 8 &&
    modal.querySelector(".cga-modal-body").textContent.includes("Rate of Perceived Exertion"));
  const gotIt = modal?.querySelector(".cga-modal-foot .cga-modal-gotit");
  check("a fixed footer carries the Got it button", gotIt?.textContent === "Got it" &&
    gotIt.hasAttribute("data-cga-modal-close"));
  check("the body scroll is locked while open and the modal takes focus",
    document.body.classList.contains("cga-modal-open") && document.body.style.top === "-420px" &&
    document.activeElement === modal.querySelector(".cga-modal-x"));
  check("the open panel is mounted in document.body, never inside #view, and stays visible in takeover",
    modal.parentElement === document.body && !document.querySelector("#view #cga-info-modal") &&
    document.body.contains(modal));
  check("opening the panel preserves the exact workout position and live entries",
    document.querySelector(".set-card.up-next") === activeCard &&
    document.querySelector(".set-card.recorded") !== null &&
    document.querySelector("#rest-chips")?.hidden === false && !document.querySelector("#stop-rest")?.hidden &&
    (loadInput ? loadInput.value === "135" : true) &&
    (repsInput ? repsInput.value === "8" : true) &&
    (rpeInput ? rpeInput.value === "8" : true));

  // Dismiss with the X: exact scroll position, focus on the trigger, timer and values intact.
  click(window, modal.querySelector(".cga-modal-x"));
  await sleep(30);
  check("X dismisses the panel, restores the exact scroll position and returns focus to the trigger",
    !document.getElementById("cga-info-modal") && !document.body.classList.contains("cga-modal-open") &&
    document.body.style.top === "" && restored && restored[0] === 0 && restored[1] === 420 &&
    document.activeElement === trigger);
  check("dismissal keeps the active workout set, logged set, weights, RPE and rest timer",
    document.querySelector(".set-card.up-next") === activeCard &&
    document.querySelector(".set-card.recorded") !== null &&
    document.querySelector("#rest-chips")?.hidden === false && !document.querySelector("#stop-rest")?.hidden &&
    (loadInput ? loadInput.value === "135" : true) &&
    (repsInput ? repsInput.value === "8" : true) &&
    (rpeInput ? rpeInput.value === "8" : true) &&
    activeCard.querySelector("[data-info-tip='rpe']")?.getAttribute("aria-expanded") === "false");

  // Reopen and dismiss with the fixed Got it button.
  click(window, trigger);
  const modal2 = document.getElementById("cga-info-modal");
  check("reopening displays the panel again", !!modal2 && modal2.open === true);
  click(window, modal2.querySelector(".cga-modal-gotit"));
  check("Got it dismisses the panel and returns focus to the trigger",
    !document.getElementById("cga-info-modal") && document.activeElement === trigger &&
    !document.body.classList.contains("cga-modal-open"));

  // Reopen and dismiss with Escape (native cancel) and the backdrop.
  click(window, trigger);
  const modal3 = document.getElementById("cga-info-modal");
  modal3.dispatchEvent(new window.Event("cancel", { cancelable: true }));
  check("Escape (cancel) dismisses the panel without changing the workout",
    !document.getElementById("cga-info-modal") && document.querySelector(".set-card.recorded") !== null &&
    document.querySelector("#rest-chips")?.hidden === false);
  click(window, trigger);
  const modal4 = document.getElementById("cga-info-modal");
  click(window, modal4);
  check("a backdrop tap dismisses the panel", !document.getElementById("cga-info-modal") &&
    !document.body.classList.contains("cga-modal-open"));

  // A second info explainer (readiness band) uses the same shared dialog.
  const bandTrigger = document.querySelector("[data-info-tip='band']");
  if (bandTrigger) {
    click(window, bandTrigger);
    const bandModal = document.getElementById("cga-info-modal");
    check("band/readiness explainer uses the same shared modal shell",
      !!bandModal && bandModal.querySelector(".cga-modal-x") && bandModal.querySelector(".cga-modal-gotit") &&
      bandModal.querySelector(".cga-modal-head h2")?.textContent.includes("HIGH, MID and LOW"));
    click(window, bandModal.querySelector(".cga-modal-x"));
  }

  // --- Regression #255 item 3: Workout settings modal (gear) -----------------
  const gear = () => document.querySelector("#cga-work-bar [data-cga-settings]");
  click(window, gear());
  const settings = await until(() => document.getElementById("cga-settings-modal"), 2000);
  const settingsDialog = document.getElementById("cga-settings-modal");
  check("gear opens Workout settings in the shared modal shell",
    settings && settingsDialog?.tagName === "DIALOG" && (settingsDialog.open === true || settingsDialog.hasAttribute("open")) &&
    settingsDialog.classList.contains("cga-modal") && settingsDialog.classList.contains("cga-settings-dialog") &&
    settingsDialog.querySelector(".cga-modal-head h2")?.textContent === "Workout settings" &&
    settingsDialog.querySelector(".cga-modal-body.cga-settings-menu [data-cga-density=guided]") !== null &&
    gear()?.getAttribute("aria-expanded") === "true");
  check("Workout settings has a visible 44px class X, Close footer and initial focus",
    settingsDialog?.querySelector(".cga-modal-x[data-cga-settings-close][data-cga-modal-close]")?.getAttribute("aria-label") === "Close workout settings" &&
    settingsDialog?.querySelector(".cga-modal-foot [data-cga-modal-close]")?.textContent === "Close settings" &&
    document.activeElement === settingsDialog?.querySelector(".cga-modal-x") &&
    document.body.classList.contains("cga-modal-open"));
  settingsDialog?.dispatchEvent(new window.Event("cancel", { cancelable: true }));
  await sleep(30);
  check("Escape closes Workout settings and returns focus to the gear",
    !document.getElementById("cga-settings-modal") && !document.body.classList.contains("cga-modal-open") &&
    document.activeElement === gear() && gear()?.getAttribute("aria-expanded") === "false");
  click(window, gear());
  await until(() => document.getElementById("cga-settings-modal"), 2000);
  click(window, document.getElementById("cga-settings-modal"));
  await sleep(30);
  check("a backdrop tap closes Workout settings and returns focus to the gear",
    !document.getElementById("cga-settings-modal") && document.activeElement === gear() &&
    !document.body.classList.contains("cga-modal-open"));
  click(window, gear());
  await until(() => document.getElementById("cga-settings-modal"), 2000);
  click(window, document.querySelector("#cga-settings-modal .cga-modal-x"));
  await sleep(30);
  check("the header X closes Workout settings and returns focus to the gear",
    !document.getElementById("cga-settings-modal") && document.activeElement === gear() &&
    !document.body.classList.contains("cga-modal-open"));
  click(window, gear());
  await until(() => document.getElementById("cga-settings-modal"), 2000);
  click(window, document.querySelector("#cga-settings-modal .cga-modal-foot [data-cga-modal-close]"));
  await sleep(30);
  check("Close settings closes the modal and returns focus to the gear without changing the workout",
    !document.getElementById("cga-settings-modal") && document.activeElement === gear() &&
    document.body.classList.contains("cga-takeover") && !!document.querySelector(".set-card.up-next"));

  // --- Regression N1: generic re-render self-heals modal scroll lock -------
  const genericInfo = document.querySelector(".set-card.up-next [data-info-tip='rpe']") || document.querySelector("[data-info-tip='rpe']");
  click(window, genericInfo);
  const genericModal = document.getElementById("cga-info-modal");
  const genericOpened = !!genericModal && document.body.classList.contains("cga-modal-open");
  window.eval("render()");
  if (genericModal?.isConnected) window.cgaModalClose(genericModal, { restoreFocus: false });
  check("open a shared modal, call render(), close, and the scroll lock is released",
    genericOpened && !document.body.classList.contains("cga-modal-open") && document.body.style.top === "" &&
    !document.getElementById("cga-info-modal"));
  window.eval(`(() => {
    const d=document.createElement("dialog");
    d.id="cga-render-detach-modal";
    d.className="cga-modal";
    d.innerHTML='<div class="cga-modal-shell"><div class="cga-modal-head"><h2>Detach test</h2></div></div>';
    document.getElementById("view").appendChild(d);
    cgaModalOpen(d,{});
  })()`);
  const detachedOpen = document.body.classList.contains("cga-modal-open");
  window.eval("render()");
  const detachedDialog = document.getElementById("cga-render-detach-modal");
  if (detachedDialog) window.cgaModalClose(detachedDialog, { restoreFocus: false });
  check("a render that detaches an open modal prunes it and releases the scroll lock",
    detachedOpen && !detachedDialog && !document.body.classList.contains("cga-modal-open") && document.body.style.top === "",
    `before=${detachedOpen} attached=${!!detachedDialog} locked=${document.body.classList.contains("cga-modal-open")} top=${document.body.style.top}`);
  // Connected-but-closed or hidden dialogs are stale too: prune releases the lock.
  window.eval(`(() => {
    const d=document.createElement("dialog"); d.id="cga-prune-closed"; d.className="cga-modal";
    d.innerHTML='<div class="cga-modal-shell"><div class="cga-modal-head"><h2>Prune test</h2></div></div>';
    document.body.appendChild(d); cgaModalOpen(d,{}); d.removeAttribute("open"); cgaModalUnlockScroll();
  })()`);
  check("prune drops a connected dialog that was closed outside the component and releases the lock",
    !document.body.classList.contains("cga-modal-open") && document.body.style.top === "" &&
    window.eval("cgaOpenModals.length") === 0,
    `locked=${document.body.classList.contains("cga-modal-open")} open=${window.eval("cgaOpenModals.length")}`);
  window.eval(`(() => {
    const d=document.getElementById("cga-prune-closed"); if (d) d.remove();
    const h=document.createElement("dialog"); h.id="cga-prune-hidden"; h.className="cga-modal";
    h.innerHTML='<div class="cga-modal-shell"><div class="cga-modal-head"><h2>Prune test</h2></div></div>';
    document.body.appendChild(h); cgaModalOpen(h,{}); h.hidden=true; cgaModalUnlockScroll();
  })()`);
  check("prune drops a connected hidden dialog and releases the lock",
    !document.body.classList.contains("cga-modal-open") && document.body.style.top === "" &&
    window.eval("cgaOpenModals.length") === 0);
  window.eval(`(() => {
    const h=document.getElementById("cga-prune-hidden"); if (h) h.remove();
    const c=document.createElement("dialog"); c.id="cga-close-event"; c.className="cga-modal";
    c.innerHTML='<div class="cga-modal-shell"><div class="cga-modal-head"><h2>Close event</h2></div></div>';
    document.body.appendChild(c); cgaModalOpen(c,{}); c.dispatchEvent(new Event("close"));
  })()`);
  check("a native close event self-heals the shared modal state and scroll lock",
    !document.body.classList.contains("cga-modal-open") && document.body.style.top === "" &&
    window.eval("cgaOpenModals.length") === 0);
  window.eval(`(() => { const c=document.getElementById("cga-close-event"); if (c) c.remove(); })()`);
  // Repeated request-dismiss only invokes onDismiss once.
  window.eval(`(() => {
    window.__dismissCount=0;
    const d=document.createElement("dialog"); d.id="cga-dismiss-once"; d.className="cga-modal";
    d.innerHTML='<div class="cga-modal-shell"><div class="cga-modal-head"><h2>Dismiss once</h2></div></div>';
    const options={onDismiss:()=>{window.__dismissCount++; cgaModalClose(d,{restoreFocus:false});}};
    document.body.appendChild(d); cgaModalSetup(d,options); cgaModalOpen(d,options);
    cgaModalRequestDismiss(d); cgaModalRequestDismiss(d); cgaModalRequestDismiss(d);
  })()`);
  check("repeated dismiss requests close once and invoke onDismiss once without error",
    window.eval("window.__dismissCount") === 1 && !document.body.classList.contains("cga-modal-open") &&
    document.body.style.top === "");
  window.eval(`(() => { const d=document.getElementById("cga-dismiss-once"); if (d) d.remove(); })()`);
  // Two shared modals at once: closing both quickly releases one scroll lock with one unlock.
  window.eval(`(() => {
    window.__dualJsdomUnlocks=0; window.__dualJsdomLocked=false;
    const make = id => {
      const d=document.createElement("dialog"); d.id=id; d.className="cga-modal";
      d.innerHTML='<div class="cga-modal-shell"><div class="cga-modal-head"><h2>'+id+'</h2><button type="button" class="cga-modal-x" data-cga-modal-close aria-label="Close '+id+'">✕</button></div></div>';
      document.body.appendChild(d); cgaModalOpen(d,{}); return d;
    };
    const a=make("cga-dual-a"), b=make("cga-dual-b");
    window.__dualJsdomLocked=document.body.classList.contains("cga-modal-open");
    const observer=new MutationObserver(()=>{const locked=document.body.classList.contains("cga-modal-open"); if(window.__dualJsdomLocked&&!locked)window.__dualJsdomUnlocks++; window.__dualJsdomLocked=locked;});
    observer.observe(document.body,{attributes:true,attributeFilter:["class","style"]});
    a.querySelector(".cga-modal-x").dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true}));
    b.querySelector(".cga-modal-x").dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true}));
    setTimeout(()=>observer.disconnect(),50);
  })()`);
  await sleep(80);
  check("two shared modals open and close quickly with a single scroll unlock and no leftover dialog",
    await window.eval("window.__dualJsdomUnlocks === 1 && !document.body.classList.contains('cga-modal-open') && document.body.style.top === '' && !document.querySelector('dialog[open]')"),
    `unlocks=${window.eval("window.__dualJsdomUnlocks")} locked=${document.body.classList.contains("cga-modal-open")}`);
  window.eval(`(() => { for (const id of ["cga-dual-a","cga-dual-b"]) document.getElementById(id)?.remove(); })()`);
  // A connected body-mounted shared modal is closed by render() before a view swap.
  window.eval(`(() => {
    const d=document.createElement("dialog"); d.id="cga-render-connected"; d.className="cga-modal";
    d.innerHTML='<div class="cga-modal-shell"><div class="cga-modal-head"><h2>Connected render</h2></div></div>';
    document.body.appendChild(d); cgaModalOpen(d,{});
  })()`);
  const connectedOpen = document.body.classList.contains("cga-modal-open");
  window.eval("render()");
  await sleep(30);
  check("render closes a connected open shared modal before the view swap and releases the lock",
    connectedOpen && !document.getElementById("cga-render-connected")?.hasAttribute("open") &&
    !document.body.classList.contains("cga-modal-open") && document.body.style.top === "" &&
    window.eval("cgaOpenModals.length") === 0,
    `before=${connectedOpen} open=${document.getElementById("cga-render-connected")?.open} locked=${document.body.classList.contains("cga-modal-open")}`);
  window.eval(`document.getElementById("cga-render-connected")?.remove()`);

  // --- Regression #255 item 4: Coach sheet focus return ----------------------
  const coachBubble = document.querySelector("body.cga-takeover .workout-panel .cga-workout-coach") || document.querySelector(".pulse-pt-bubble");
  const coachSheet = () => document.querySelector(".workout-panel .set-card.up-next .cga-set-coach");
  check("fixture exposes the CGA Coach button and contextual help",
    !!coachBubble && !!coachSheet());
  if (coachBubble && coachSheet()) {
    click(window, coachBubble);
    await sleep(20);
    check("Coach button opens the Coach sheet and moves focus into it",
      document.body.classList.contains("cga-coach-sheet") && coachSheet()?.open === true &&
      document.activeElement === coachSheet()?.querySelector("summary"));
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await sleep(20);
    check("Escape closes the Coach sheet and returns focus to the Coach button",
      !document.body.classList.contains("cga-coach-sheet") && coachSheet()?.open === false &&
      document.activeElement === coachBubble,
      `sheet=${document.body.classList.contains("cga-coach-sheet")} open=${coachSheet()?.open} active=${document.activeElement?.className || document.activeElement?.tagName}`);
    click(window, coachBubble);
    await sleep(20);
    click(window, coachSheet()?.querySelector(".cga-coach-x[data-cga-coach-close]"));
    await sleep(20);
    check("the Coach sheet X closes it and returns focus to the Coach button",
      !document.body.classList.contains("cga-coach-sheet") && coachSheet()?.open === false &&
      document.activeElement === coachBubble,
      `sheet=${document.body.classList.contains("cga-coach-sheet")} open=${coachSheet()?.open} active=${document.activeElement?.className || document.activeElement?.tagName}`);
  }

  // --- Regression #255 item 2: feedback Escape keeps the summary and draft ---
  const priorFetch = window.fetch;
  window.fetch = (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
    if (url.pathname === "/api/product-feedback") {
      const payload = init.body ? JSON.parse(init.body) : null;
      const data = payload?.action === "invite"
        ? { show: true, question: { id: "v1-usability", version: 1, text: "Was this workout easy to follow?", up: "Easy to follow", down: "Hard to follow" } }
        : { ok: true, recorded: true };
      return Promise.resolve({ ok: true, status: 200, json: async () => data });
    }
    return priorFetch(input, init);
  };
  window.eval(`
    const rec = currentRecord();
    rec.finished = new Date().toISOString();
    rec.workoutElapsedMs = 120000;
    cgaEndStage = "summary";
    cgaEndSession = keyFor(state.week, state.day);
    render();
  `);
  const summaryReady = await until(() => document.querySelector("#cga-end-screen.cga-end-summary [data-cga-fb-write]"), 3000);
  const fbWrite = document.querySelector("[data-cga-fb-write]");
  click(window, fbWrite);
  const fbModal = document.querySelector("[data-cga-fb-modal]");
  const fbText = document.querySelector("[data-cga-fb-text]");
  type(window, fbText, "Great summary");
  const fbOpen = fbModal && !fbModal.hidden;
  fbText.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  await sleep(30);
  check("Escape in the feedback dialog keeps the workout summary and typed draft and restores focus",
    summaryReady && fbOpen && fbModal.hidden === true &&
    document.body.classList.contains("cga-end-summary") &&
    !!document.querySelector("#cga-end-screen.cga-end-summary") &&
    window.eval("cgaEndStage") === "summary" &&
    document.querySelector("[data-cga-fb-text]")?.value === "Great summary" &&
    document.activeElement === document.querySelector("[data-cga-fb-write]"));

  check("the shell loads the versioned shared modal build without adding a paid dependency",
    indexHtml.includes("app.js?v=20261224-modal") && indexHtml.includes("style.css?v=20261224-modal") &&
    !indexHtml.includes("google") && !indexHtml.includes("cdn."));
  dom.window.close();
} finally {
  server.kill();
}

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} modal dismissal checks passed.`);
if (failed.length) {
  console.log("FAILED:\n" + failed.map(f => " - " + f.name).join("\n"));
  process.exit(1);
}

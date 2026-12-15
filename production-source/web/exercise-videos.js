// Exercise demo videos — shared by every program.
//
// STANDING RULE (Jason, 2026-12-14): every exercise on every template —
// today's and every future one — opens a demonstration video when the
// member taps the exercise. This replaced the "Show me how" photo book
// (exercise-media.js + movement-diagrams.js), which covered only part of
// the library.
//
// Jason, 2026-12-14 (later): no search results and no leaving the app.
// Every exercise is pinned to ONE specific demo of that exercise, and the
// demo plays in a pop-up player inside CGA. Videos are free YouTube demos
// played through YouTube's embedded player (youtube-nocookie.com) — no
// paid library, no subscription. To swap in Jason's own filmed demo
// later, change that exercise's entry here.
//
// pinnedExerciseVideos: "Exact exercise name as the templates write it"
// -> "YouTube video id", or "id@seconds" to start the demo partway in.
// exercise-videos.check.mjs fails the build if any exercise a member can
// see (workouts in every week, every Alternatives option, unload swaps,
// conditioning plans) is missing here, and exercise-videos-live.check.mjs
// fails it if any pinned video is gone or no longer allows embedding.
const pinnedExerciseVideos = {};

// The pop-up is for single exercises. These Conditioning-tab plans are
// whole circuits (FURNACE's tier clocks), not a movement anyone can
// demonstrate, so they carry no demo button.
const exerciseVideoNotAnExercise = new Set([
  "HIGH tier — 20-minute circuit",
  "MID tier — 15-minute circuit",
  "LOW tier — 10-minute circuit"
]);

function exerciseVideoPin(name) {
  const pin = pinnedExerciseVideos[name];
  if (!pin) return null;
  const [id, start] = String(pin).split("@");
  return { id, start: Number(start) || 0 };
}

function exerciseVideoURL(name) {
  const pin = exerciseVideoPin(name);
  if (pin) return "https://www.youtube.com/watch?v=" + pin.id + (pin.start ? "&t=" + pin.start + "s" : "");
  // Safety net only: the test suite keeps every name a member can see
  // pinned, so this search link should never be reached in production.
  const movement = String(name).replace(/^Benchmark\s*[—·:-]\s*/i, "").trim();
  return "https://www.youtube.com/results?search_query=" +
    encodeURIComponent(movement + " exercise how to")
      .replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase())
      .replace(/%20/g, "+");
}

// The embedded player for the pop-up: privacy-enhanced domain, muted
// autoplay (browsers block autoplay with sound), looping, inline on
// phones, no unrelated-channel suggestions at the end.
function exerciseVideoEmbedURL(name) {
  const pin = exerciseVideoPin(name);
  if (!pin) return null;
  const params = new URLSearchParams({
    autoplay: "1", mute: "1", playsinline: "1", loop: "1", playlist: pin.id,
    rel: "0", modestbranding: "1"
  });
  if (pin.start) params.set("start", String(pin.start));
  return "https://www.youtube-nocookie.com/embed/" + pin.id + "?" + params.toString();
}

function exerciseVideoEscape(value) {
  return String(value).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// Attributes shared by both link styles. A pinned demo opens in the
// in-app pop-up (data-video-id); the href is the same specific video, for
// a long-press or if scripts fail.
function exerciseVideoAttrs(name) {
  const pin = exerciseVideoPin(name);
  const safe = exerciseVideoEscape(name);
  return `href="${exerciseVideoEscape(exerciseVideoURL(name))}" target="_blank" rel="noopener noreferrer" data-exercise-video="${safe}"` +
    (pin ? ` data-video-id="${exerciseVideoEscape(pin.id)}"` : "");
}

// The exercise name itself, as a link to its demo. The ▶ marker is drawn
// by CSS so the link's text stays exactly the exercise name.
function exerciseVideoLink(name) {
  const safe = exerciseVideoEscape(name);
  return `<a class="exercise-video-link" ${exerciseVideoAttrs(name)} aria-label="${safe} — watch the demo">${safe}</a>`;
}

// A small "Watch how" link, for places where the exercise name sits
// inside a button (an Alternatives option, a conditioning plan, a logged
// set) and so cannot be the link itself.
function exerciseVideoButtonHTML(name, compact = false) {
  if (exerciseVideoNotAnExercise.has(name)) return "";
  const safe = exerciseVideoEscape(name);
  return `<div class="howto${compact ? " compact" : ""}"><a class="howto-video" ${exerciseVideoAttrs(name)} aria-label="Watch how to do ${safe}"><span aria-hidden="true">▶</span> Watch how</a></div>`;
}

// ---- The in-app pop-up player ---------------------------------------------
function exerciseVideoClose() {
  const dialog = document.getElementById("demo-player");
  if (!dialog) return;
  const frame = dialog.querySelector(".demo-player-frame");
  if (frame) frame.innerHTML = ""; // removing the iframe stops playback
  if (typeof dialog.close === "function" && dialog.open) dialog.close();
  dialog.removeAttribute("open");
  dialog.hidden = true;
  const back = exerciseVideoClose.returnFocus;
  exerciseVideoClose.returnFocus = null;
  if (back && document.contains(back)) back.focus();
}

function exerciseVideoOpen(name, trigger) {
  const embed = exerciseVideoEmbedURL(name);
  if (!embed) return false;
  let dialog = document.getElementById("demo-player");
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.id = "demo-player";
    dialog.className = "demo-player";
    dialog.setAttribute("aria-labelledby", "demo-player-title");
    dialog.innerHTML = `<div class="demo-player-head"><h2 id="demo-player-title"></h2>` +
      `<button type="button" class="button demo-player-close" data-demo-close aria-label="Close the demo">Close</button></div>` +
      `<div class="demo-player-frame"></div>`;
    dialog.addEventListener("click", event => {
      if (event.target === dialog || event.target.closest("[data-demo-close]")) exerciseVideoClose();
    });
    dialog.addEventListener("cancel", event => { event.preventDefault(); exerciseVideoClose(); });
    document.body.appendChild(dialog);
  }
  dialog.querySelector("#demo-player-title").textContent = name;
  const iframe = document.createElement("iframe");
  iframe.src = embed;
  iframe.title = name + " — demo";
  iframe.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture; fullscreen");
  iframe.setAttribute("allowfullscreen", "");
  iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
  const frame = dialog.querySelector(".demo-player-frame");
  frame.innerHTML = "";
  frame.appendChild(iframe);
  exerciseVideoClose.returnFocus = trigger || null;
  dialog.hidden = false;
  if (typeof dialog.showModal === "function") { if (!dialog.open) dialog.showModal(); }
  else dialog.setAttribute("open", "");
  dialog.querySelector("[data-demo-close]").focus();
  return true;
}

// One delegated listener covers every demo link the app ever renders.
if (typeof document !== "undefined") {
  document.addEventListener("click", event => {
    const link = event.target.closest?.("a[data-video-id]");
    if (!link || event.defaultPrevented) return;
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (exerciseVideoOpen(link.dataset.exerciseVideo, link)) event.preventDefault();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && document.getElementById("demo-player")?.hasAttribute("open")) exerciseVideoClose();
  });
}

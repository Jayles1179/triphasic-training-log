// Exercise demo videos — shared by every program.
//
// STANDING RULE (Jason, 2026-12-14): every exercise on every template —
// today's and every future one — opens a demonstration video when the
// member taps the exercise. This replaced the "Show me how" photo book
// (exercise-media.js + movement-diagrams.js), which covered only part of
// the library.
//
// How the rule holds for new templates without anyone remembering it:
// no per-exercise list is needed. Any exercise name links to YouTube's
// results for that exercise, so a template's exercises are covered the
// day it ships. exercise-videos.check.mjs signs in to every template on
// the member station (it reads the station's program list, so a new
// template is tested automatically) and fails the build if any exercise
// renders without its video link.
//
// To point one exercise at a specific video or a Canva/other GIF instead
// of the YouTube results, add it here: "Exact exercise name": "https://…".
const pinnedExerciseVideos = {};

function exerciseVideoURL(name) {
  const pinned = pinnedExerciseVideos[name];
  if (pinned) return pinned;
  // Benchmark rows are authored as "Benchmark — broad jump" /
  // "Benchmark · Goblet squat reps": search for the movement itself.
  const movement = String(name).replace(/^Benchmark\s*[—·:-]\s*/i, "").trim();
  return "https://www.youtube.com/results?search_query=" +
    encodeURIComponent(movement + " exercise how to")
      .replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase())
      .replace(/%20/g, "+");
}

function exerciseVideoEscape(value) {
  return String(value).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// The exercise name itself, as a link to its demo (opens in a new tab so
// the member's workout stays where it was). The ▶ marker is drawn by CSS
// so the link's text stays exactly the exercise name.
function exerciseVideoLink(name) {
  const safe = exerciseVideoEscape(name);
  return `<a class="exercise-video-link" href="${exerciseVideoEscape(exerciseVideoURL(name))}" target="_blank" rel="noopener noreferrer" data-exercise-video="${safe}" aria-label="${safe} — watch how it's done (opens a video)">${safe}</a>`;
}

// A small "Watch how" link, for places where the exercise name sits
// inside a button (an Alternatives option, a conditioning plan, a logged
// set) and so cannot be the link itself.
function exerciseVideoButtonHTML(name, compact = false) {
  const safe = exerciseVideoEscape(name);
  return `<div class="howto${compact ? " compact" : ""}"><a class="howto-video" href="${exerciseVideoEscape(exerciseVideoURL(name))}" target="_blank" rel="noopener noreferrer" data-exercise-video="${safe}" aria-label="Watch how to do ${safe} (opens a video)"><span aria-hidden="true">▶</span> Watch how</a></div>`;
}

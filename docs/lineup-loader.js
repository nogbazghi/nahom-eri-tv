// Shared fetch -> message -> retry sequencing for the live lineup. Every
// screen that shows it — app.js (web guide), cast-receiver.js, tv-home.js,
// and tv-player.js (Android TV) — used to hand-copy the exact same three
// steps around lineup-data.js's fetchLineupData() and offline-message.js's
// selectLineupMessage(): fetch, decide (from navigator.onLine + how the
// fetch went) whether to show an offline/error message, and re-run the
// whole thing when the browser's "online" event fires so a visitor who
// drops and regains connectivity recovers with no manual refresh (ticket
// #9's original behavior). Consolidated here (ticket #237, part of spec
// #236) so the four callers can't drift out of sync on that sequencing —
// they still each own what a successful fetch *means* for their own
// screen (which fields to keep, what else to render) and what showing/
// hiding a message looks like in their own DOM.
//
// lineup-data.js's fetchLineupData() interface is untouched — this module
// builds on top of it, it doesn't replace it.
import { fetchLineupData } from "./lineup-data.js";
import { selectLineupMessage } from "./offline-message.js";

// Runs exactly one fetch/message cycle. onData fires only on a successful
// fetch, with the freshly-fetched data — never with stale or partial data,
// matching every existing caller's own never-throws loadLineup(), which
// only ever assigned its local fields inside the try block. onMessage
// always fires, with whatever selectLineupMessage() decides (a message key,
// or null) as its first argument, and this cycle's own fetch outcome
// ("success"/"error") as its second — callers decide for themselves what to
// do next (e.g. "nothing to play until this clears"), the same as each
// inline version already did in its own applyLineupState(), but no longer
// need to reconstruct that outcome themselves (e.g. via a "did onData fire
// this cycle" flag) — this status *is* whether onData fired this cycle,
// computed once, here, and handed to both hooks.
//
// onData firing isn't gated on onMessage's result: a successful fetch while
// navigator.onLine happens to read false still updates a caller's data (the
// inline versions this replaces all did the same — the fetch itself
// succeeding is independent of what the browser's connectivity flag says).
async function loadOnce({ onData, onMessage }) {
  let status = "success";
  let data = null;
  try {
    data = await fetchLineupData();
  } catch (err) {
    status = "error";
  }

  if (data) onData(data);
  onMessage(selectLineupMessage({ online: navigator.onLine, status }), status);
}

// Entry point: runs the initial fetch/message cycle immediately, then wires
// the "online" listener so every later recovery re-runs the same cycle —
// the same order (listener registered, then the initial call fired) every
// existing caller used. No dependency injection, matching this repo's house
// style — fetch/navigator.onLine/the "online" event are all reached into
// directly rather than threaded through as parameters.
export function watchLineup({ onData, onMessage }) {
  window.addEventListener("online", () => {
    loadOnce({ onData, onMessage });
  });

  return loadOnce({ onData, onMessage });
}

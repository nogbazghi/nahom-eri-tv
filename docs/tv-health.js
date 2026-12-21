// Pure "has this failure type already been reported this app load?" dedupe
// logic for the Android TV app health signal (ticket #233, part of #231).
// Mirrors viewership.js's shape (createViewershipState()'s "pure state, no
// DOM/timers/network" split) — the real window.onerror/evaluateJavascript
// glue lives in tv-health-ui.js.
//
// `failureType` is always one of two fixed string literals — "webview_load"
// (the hosted page failed to load, reported via MainActivity.kt's
// onReceivedError → evaluateJavascript bridge) or "js_error" (an uncaught
// script error in the loaded page, via window.onerror). Each is deduped
// independently: a WebView load failure and a JS error happening in the same
// app load both get reported once, not once each combined.
//
// "This app load" means this module's own lifetime — there's no persistence
// across a reload/relaunch, deliberately: a fresh load deserves a fresh
// chance to report (e.g. a failure that recurs on every relaunch is still
// useful signal, not noise to suppress forever).

export function createHealthState() {
  return { reported: new Set() };
}

// True the first time this failureType is asked about for this state, false
// every time after — until markReported() is called, this stays true no
// matter how many times it's asked (asking alone doesn't consume it).
export function shouldReport(state, failureType) {
  return !state.reported.has(failureType);
}

export function markReported(state, failureType) {
  if (state.reported.has(failureType)) return state;
  const reported = new Set(state.reported);
  reported.add(failureType);
  return { ...state, reported };
}

// The entire wire payload — the failure type and nothing else, so the "no
// stack trace, device identifier, or session identifier" privacy floor
// (ADR-0027, GLOSSARY.md's "TV app health signal") is enforced structurally
// by this being the only thing that can be sent.
export function healthBeaconPayload(failureType) {
  return { event: "tv_health", failureType };
}

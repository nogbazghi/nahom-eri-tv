// Wires the pure dedupe decision logic (tv-health.js) up to the two real
// failure sources — window.onerror for "js_error", and a global hook native
// code calls for "webview_load" — and a real fetch() call to the deployed
// Worker (ticket #233, part of #231). Android TV only: imported from
// tv-home.js, which docs/androidtv.html is the only entry point that loads
// — the regular web entry (index.html/app.js) never imports this module, so
// this signal never fires there. Kept separate from tv-health.js itself,
// same split as viewership.js/viewership-ui.js: the decision logic stays
// pure and unit-testable, all the side-effecting (DOM/native-bridge/network)
// code lives here. Untested glue, same role as viewership-ui.js's own
// header comment describes — verified by running the app.
import { createHealthState, shouldReport, markReported, healthBeaconPayload } from "./tv-health.js";

// The same deployed Worker viewership-ui.js posts to (worker/watch-counter.js,
// extended by this ticket with a second accepted payload shape) — one Worker,
// one deployment, not a separate one for this signal.
const HEALTH_BEACON_URL = "https://nahom-eri-tv-watch-counter.nogbazghi.workers.dev";

let state = createHealthState();

// Fire-and-forget POST — a failed or blocked request must never affect the
// app's own operation, so every failure mode is swallowed silently, exactly
// like viewership-ui.js's sendBeacon.
function sendBeacon(failureType) {
  fetch(HEALTH_BEACON_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(healthBeaconPayload(failureType)),
  }).catch(() => {});
}

function reportFailure(failureType) {
  if (!shouldReport(state, failureType)) return;
  state = markReported(state, failureType);
  sendBeacon(failureType);
}

// "webview_load": MainActivity.kt's WebViewClient.onReceivedError override
// calls webView.evaluateJavascript(...) to invoke this exact global function
// name — the two sides must agree on it, since there's no other bridge
// between native code and this page. Installed on `window` (rather than
// exported from this module) because evaluateJavascript can only invoke a
// global, not an ES module export.
window.__neritvReportWebViewLoadFailure = function () {
  reportFailure("webview_load");
};

// "js_error": any uncaught script error in this loaded page. Deliberately
// not wrapped with try/catch anywhere else — window.onerror is the standard
// browser-wide hook for exactly this, same pattern as any crash-reporting
// snippet.
window.onerror = function () {
  reportFailure("js_error");
};

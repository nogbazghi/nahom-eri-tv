import { test } from "node:test";
import assert from "node:assert/strict";

import {
  createHealthState,
  shouldReport,
  markReported,
  healthBeaconPayload,
} from "./tv-health.js";

test("shouldReport: true for a failure type never reported in this state", () => {
  const state = createHealthState();
  assert.equal(shouldReport(state, "webview_load"), true);
});

test("shouldReport: false once that failure type has been marked reported", () => {
  let state = createHealthState();
  state = markReported(state, "webview_load");
  assert.equal(shouldReport(state, "webview_load"), false);
});

test("shouldReport: marking one failure type reported doesn't affect the other", () => {
  let state = createHealthState();
  state = markReported(state, "webview_load");
  assert.equal(shouldReport(state, "js_error"), true);
});

test("shouldReport: stays false no matter how many times it's asked after being marked", () => {
  let state = createHealthState();
  state = markReported(state, "js_error");
  assert.equal(shouldReport(state, "js_error"), false);
  assert.equal(shouldReport(state, "js_error"), false);
});

test("markReported: marking an already-reported failure type again is a no-op", () => {
  let state = createHealthState();
  state = markReported(state, "webview_load");
  const again = markReported(state, "webview_load");
  assert.equal(shouldReport(again, "webview_load"), false);
});

test("markReported: both failure types can be independently marked reported", () => {
  let state = createHealthState();
  state = markReported(state, "webview_load");
  state = markReported(state, "js_error");
  assert.equal(shouldReport(state, "webview_load"), false);
  assert.equal(shouldReport(state, "js_error"), false);
});

test("healthBeaconPayload: carries only the event name and failure type", () => {
  assert.deepEqual(healthBeaconPayload("webview_load"), {
    event: "tv_health",
    failureType: "webview_load",
  });
  assert.deepEqual(Object.keys(healthBeaconPayload("js_error")), ["event", "failureType"]);
});

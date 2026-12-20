import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hasReachedRecordingCap,
  RECORDING_CAP_MS,
  buildVoiceNotePayload,
  buildVoiceNoteQueryString,
  PLATFORM,
  CONTEXT,
} from "./tv-voice-note.js";

test("hasReachedRecordingCap: false just under the cap", () => {
  assert.equal(hasReachedRecordingCap(RECORDING_CAP_MS - 1), false);
});

test("hasReachedRecordingCap: true exactly at the cap", () => {
  assert.equal(hasReachedRecordingCap(RECORDING_CAP_MS), true);
});

test("hasReachedRecordingCap: true past the cap", () => {
  assert.equal(hasReachedRecordingCap(RECORDING_CAP_MS + 5000), true);
});

test("hasReachedRecordingCap: honors an explicit capMs override instead of the default", () => {
  assert.equal(hasReachedRecordingCap(1000, 2000), false);
  assert.equal(hasReachedRecordingCap(2000, 2000), true);
});

test("buildVoiceNotePayload: defaults to this platform's fixed identity and Home-screen context when called with nothing", () => {
  assert.deepEqual(buildVoiceNotePayload(), { platform: PLATFORM, context: CONTEXT });
});

test("buildVoiceNotePayload: an explicit platform/context overrides the defaults", () => {
  assert.deepEqual(
    buildVoiceNotePayload({ platform: "phone-web", context: "Weddings" }),
    { platform: "phone-web", context: "Weddings" },
  );
});

test("buildVoiceNoteQueryString: builds the exact platform/context query string the Worker's audio endpoint expects", () => {
  assert.equal(
    buildVoiceNoteQueryString({ platform: PLATFORM, context: CONTEXT }),
    "platform=androidtv&context=home",
  );
});

test("buildVoiceNoteQueryString: URL-encodes a context value containing special characters, not just concatenating it", () => {
  const result = buildVoiceNoteQueryString({ platform: "androidtv", context: "Weddings & Culture" });
  assert.equal(result, "platform=androidtv&context=Weddings%20%26%20Culture");
  // Guards against a naive implementation that only encodes spaces but
  // forgets "&" — an unencoded "&" would silently corrupt the query string
  // into a third, bogus param instead of a single two-char-encoded context.
  assert.equal(result.split("&").length, 2, "expected exactly two query params, not a value's own & splitting it into a third");
});

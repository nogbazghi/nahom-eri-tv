import { test } from "node:test";
import assert from "node:assert/strict";
import { canSubmitFeedback, buildFeedbackPayload } from "./feedback.js";

test("canSubmitFeedback: true for a non-empty string", () => {
  assert.equal(canSubmitFeedback("Love the Weddings channel!"), true);
});

test("canSubmitFeedback: false for an empty string", () => {
  assert.equal(canSubmitFeedback(""), false);
});

test("canSubmitFeedback: false for a whitespace-only string", () => {
  assert.equal(canSubmitFeedback("   \n\t  "), false);
});

test("canSubmitFeedback: false for null", () => {
  assert.equal(canSubmitFeedback(null), false);
});

test("canSubmitFeedback: false for undefined", () => {
  assert.equal(canSubmitFeedback(undefined), false);
});

test("canSubmitFeedback: false for a non-string value", () => {
  assert.equal(canSubmitFeedback(42), false);
});

test("buildFeedbackPayload: assembles text/platform/context with no contactEmail key when none is given", () => {
  assert.deepEqual(
    buildFeedbackPayload({ text: "Great channel lineup", context: "index.html" }),
    { text: "Great channel lineup", platform: "web", context: "index.html" },
  );
});

test("buildFeedbackPayload: trims surrounding whitespace from text", () => {
  assert.deepEqual(
    buildFeedbackPayload({ text: "  Great channel lineup  ", context: "index.html" }),
    { text: "Great channel lineup", platform: "web", context: "index.html" },
  );
});

test("buildFeedbackPayload: includes a given contactEmail, trimmed", () => {
  assert.deepEqual(
    buildFeedbackPayload({ text: "Please reply", contactEmail: "  viewer@example.com  ", context: "about.html" }),
    { text: "Please reply", platform: "web", context: "about.html", contactEmail: "viewer@example.com" },
  );
});

test("buildFeedbackPayload: omits the contactEmail key entirely (not just undefined) when contactEmail is a whitespace-only string", () => {
  const payload = buildFeedbackPayload({ text: "Anonymous note", contactEmail: "   ", context: "privacy.html" });
  assert.deepEqual(payload, { text: "Anonymous note", platform: "web", context: "privacy.html" });
  assert.equal("contactEmail" in payload, false);
});

test("buildFeedbackPayload: omits the contactEmail key entirely when contactEmail is undefined", () => {
  const payload = buildFeedbackPayload({ text: "Anonymous note", context: "privacy.html" });
  assert.equal("contactEmail" in payload, false);
});

test("buildFeedbackPayload: always sends platform \"web\" regardless of input", () => {
  const payload = buildFeedbackPayload({ text: "hi", context: "feedback.html" });
  assert.equal(payload.platform, "web");
});

// Pure feedback-payload-building logic for the phone/web Feedback form
// (ticket #227, part of spec #224). No DOM, no fetch, no document access —
// mirrors favorites.js/viewership.js's pure/glue split: the actual fetch()
// POST to worker/feedback.js and the success/error rendering live in
// feedback-ui.js, kept separate so this decision logic stays pure and
// unit-testable.
//
// The shape built here must match worker/feedback.js's exact wire contract
// for POST /feedback — see worker/README-feedback.md's "Request contract"
// (text 1-5000 chars required, platform/context required strings,
// contactEmail optional). `context` (the current page, auto-attached per
// spec #224 user story 9) is computed by feedback-ui.js and passed in here
// as a plain string, not derived by this module.

const PLATFORM = "web";

// True once there's a non-empty message to submit — the only client-side
// gate before feedback-ui.js calls fetch(); payload-shape/email-plausibility
// validation is the Worker's own job (worker/feedback.js's
// isValidTextPayload), not duplicated here.
export function canSubmitFeedback(text) {
  return typeof text === "string" && text.trim().length > 0;
}

// Returns the trimmed email, or undefined when there's nothing worth
// sending (omitted entirely, or only whitespace) — mirrors
// worker/feedback.js's buildSubmissionRecord, which omits a field's key
// entirely rather than carrying it as `undefined`.
function normalizedContactEmail(contactEmail) {
  const trimmed = typeof contactEmail === "string" ? contactEmail.trim() : "";
  return trimmed === "" ? undefined : trimmed;
}

// Assembles the exact `{ text, contactEmail?, platform, context }` body
// worker/feedback.js's POST /feedback expects.
export function buildFeedbackPayload({ text, contactEmail, context }) {
  const payload = { text: text.trim(), platform: PLATFORM, context };
  const email = normalizedContactEmail(contactEmail);
  if (email !== undefined) payload.contactEmail = email;
  return payload;
}

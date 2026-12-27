// Wires the pure feedback-payload logic (feedback.js) up to the real
// feedback.html form: reads its fields, posts to worker/feedback.js (ticket
// #225), and renders a success/error state (ticket #227, part of spec
// #224). Kept separate from feedback.js itself — same split as
// favorites.js/favorites-ui.js and viewership.js/viewership-ui.js: the
// decision logic stays pure and unit-tested, all the side-effecting
// (DOM/network) code lives here. Untested glue, verified by running the
// app, same role as viewership-ui.js's own fetch() call — plus the
// mocked-endpoint coverage in docs/browser-tests/feedback-form.test.js.
//
// Critical constraint (see worker/README-feedback.md): the Worker's
// response is ALWAYS 204 on every outcome — accepted, rate-limited, bad
// origin, malformed — so there is no way to distinguish "silently
// rejected" from "accepted" by inspecting the response. This form's error
// state is therefore driven only by fetch() itself throwing/rejecting (a
// real network error, the Worker unreachable), never by the response
// itself; a 204 always renders the same generic success message, which is
// the only honest thing to show given the Worker's own by-design silence.
import { canSubmitFeedback, buildFeedbackPayload } from "./feedback.js";
import { t } from "./i18n-ui.js";

// The deployed Worker from ticket #225 (see worker/README-feedback.md),
// matching viewership-ui.js's own WATCH_BEACON_URL convention.
const FEEDBACK_ENDPOINT = "https://nahom-eri-tv-feedback.nogbazghi.workers.dev/feedback";

// The current page, auto-attached as `context` (spec #224 user story 9) so
// the viewer never has to describe their own setup. Prefers the page the
// viewer actually arrived from (e.g. "index.html" after tapping the
// Feedback nav link while tuned in) over this page's own filename, which
// on its own would say nothing beyond "they were on the Feedback form".
function currentContext() {
  try {
    if (document.referrer) {
      const referrerPath = new URL(document.referrer).pathname.split("/").pop();
      if (referrerPath) return referrerPath;
    }
  } catch {
    // An unparsable referrer falls through to this page's own path below.
  }
  return location.pathname.split("/").pop() || "feedback.html";
}

const form = document.getElementById("feedback-form");
const textField = document.getElementById("feedback-text");
const emailField = document.getElementById("feedback-email");
const submitButton = document.getElementById("feedback-submit");
const statusEl = document.getElementById("feedback-status");

function showStatus(message, kind) {
  if (!statusEl) return;
  statusEl.textContent = message;
  statusEl.className = `feedback-status feedback-status--${kind}`;
  statusEl.hidden = false;
}

function setSubmitting(submitting) {
  submitButton.disabled = submitting;
  textField.disabled = submitting;
  emailField.disabled = submitting;
  submitButton.textContent = submitting ? t("feedbackSubmittingLabel") : t("feedbackSubmitLabel");
}

async function handleSubmit(event) {
  event.preventDefault();

  if (!canSubmitFeedback(textField.value)) {
    showStatus(t("feedbackEmptyErrorMessage"), "error");
    return;
  }

  const payload = buildFeedbackPayload({
    text: textField.value,
    contactEmail: emailField.value,
    context: currentContext(),
  });

  setSubmitting(true);
  try {
    await fetch(FEEDBACK_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    // A 204 is all the Worker ever returns, accepted or not (see the file
    // header above) — this generic thank-you is the only state we can
    // honestly show on success.
    showStatus(t("feedbackSuccessMessage"), "success");
    form.reset();
  } catch {
    // fetch() itself threw: a real network error, or the Worker
    // unreachable — the one case this app CAN detect, so the viewer sees a
    // failure state and keeps their typed text to retry.
    showStatus(t("feedbackErrorMessage"), "error");
  } finally {
    setSubmitting(false);
  }
}

if (form) {
  form.addEventListener("submit", handleSubmit);
}

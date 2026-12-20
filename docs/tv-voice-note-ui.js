// Wires tv-voice-note.js's pure Voice note payload/cap logic up to the real
// browser APIs: getUserMedia/MediaRecorder, a real timer enforcing the
// 60-second cap, and the actual fetch() POST to #225's Worker's audio
// endpoint (ticket #228, part of spec #224). Kept separate from tv-home.js
// and from tv-voice-note.js itself — same split as favorites.js/favorites-ui.js
// and viewership.js/viewership-ui.js: the decision logic stays pure and
// unit-tested, all the side-effecting (microphone/network) code lives here.
// Untested glue, same role as viewership-ui.js's own fetch()/timer calls and
// cast-sender.js's real Cast SDK calls — verified by running the app, per
// spec #224's own Testing Decisions ("the actual fetch()/MediaRecorder glue
// is untested").
//
// Mic-permission denial and submission failure both key off a real
// browser-API rejection — getUserMedia()'s own Promise (denied by
// MainActivity.kt's WebChromeClient.onPermissionRequest override, see its
// own kdoc for why no separate native→JS bridge call is needed for this) and
// fetch() itself throwing/rejecting — never off inspecting the Worker's
// response, which is always an identical 204 on every outcome by design
// (worker/README-feedback.md) — exactly this ticket's own instruction.
import {
  PLATFORM,
  CONTEXT,
  RECORDING_CAP_MS,
  hasReachedRecordingCap,
  buildVoiceNotePayload,
  buildVoiceNoteQueryString,
} from "./tv-voice-note.js";
import { t } from "./i18n-ui.js";

// The Worker from ticket #225 (see worker/README-feedback.md and
// worker/feedback-wrangler.toml's `name = "nahom-eri-tv-feedback"`) — not
// actually deployed anywhere real yet (spec #224's own "Further Notes"), the
// same documented-but-unverified-live situation viewership-ui.js's own
// WATCH_BEACON_URL was in before watch-counter.js's first real deploy.
const FEEDBACK_AUDIO_URL = "https://nahom-eri-tv-feedback.nogbazghi.workers.dev/feedback/audio";

// How long a success/error/mic-denied status message stays visible before
// clearing itself — long enough to read without needing to be dismissed by
// a viewer who has no keyboard to do so with.
const STATUS_HIDE_MS = 6000;

let mediaRecorder = null;
let audioChunks = [];
let capTimer = null;
let statusHideTimer = null;

function labelForState(state) {
  return state === "recording" ? t("voiceNoteControlRecordingLabel") : t("voiceNoteControlIdleLabel");
}

// Exported so tv-home.js's own refreshChromeLanguage() (ticket #190's
// existing language-change hook) can re-apply the current state's label text
// in the newly-active language, the same way it already refreshes every
// other piece of this screen's own chrome text.
export function refreshVoiceNoteControlLabel(controlEl, labelEl) {
  labelEl.textContent = labelForState(controlEl.dataset.state || "idle");
}

function setControlState(controlEl, labelEl, state) {
  controlEl.dataset.state = state;
  controlEl.setAttribute("aria-pressed", String(state === "recording"));
  labelEl.textContent = labelForState(state);
}

function cancelStatusHideTimer() {
  if (statusHideTimer !== null) {
    clearTimeout(statusHideTimer);
    statusHideTimer = null;
  }
}

function showStatus(statusEl, message) {
  cancelStatusHideTimer();
  statusEl.textContent = message;
  statusEl.hidden = false;
  statusHideTimer = setTimeout(() => {
    statusEl.hidden = true;
    statusHideTimer = null;
  }, STATUS_HIDE_MS);
}

function cancelCapTimer() {
  if (capTimer !== null) {
    clearTimeout(capTimer);
    capTimer = null;
  }
}

function stopStream(stream) {
  stream.getTracks().forEach((track) => track.stop());
}

// Fire-and-forget from the caller's perspective (stopRecording() doesn't
// await this) — the control itself already returned to idle by the time this
// resolves/rejects, so a viewer is free to start a new recording immediately
// rather than waiting on the previous submission's own network round-trip.
async function submitRecording(statusEl, blob) {
  const payload = buildVoiceNotePayload({ platform: PLATFORM, context: CONTEXT });
  const query = buildVoiceNoteQueryString(payload);
  try {
    await fetch(`${FEEDBACK_AUDIO_URL}?${query}`, {
      method: "POST",
      headers: { "Content-Type": blob.type || "audio/webm" },
      body: blob,
    });
    showStatus(statusEl, t("voiceNoteSuccessMessage"));
  } catch {
    // A real network/recording error (Worker unreachable, offline, etc.) —
    // never the Worker's own response content, which is always the same
    // empty 204 on every outcome (worker/README-feedback.md) and so can
    // never itself distinguish success from silent rejection.
    showStatus(statusEl, t("voiceNoteErrorMessage"));
  }
}

// Wires the Home screen's one Voice note control (its own one-item
// createListNav region in tv-home.js, ADR-0024's pattern) end to end: press
// to start recording, press again to stop and immediately submit — no
// playback/review step, no confirmation dialog (ticket #228's own
// acceptance criteria). Called once at module load, same as i18n-ui.js's own
// one-time wiring of #lang-toggle — this control is static markup, never
// torn down/rebuilt the way a tile grid re-render is.
export function wireVoiceNoteControl(controlEl, labelEl, statusEl) {
  let stream = null;

  async function startRecording() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      // Covers both an actual permission denial (MainActivity.kt's
      // onPermissionRequest override denied the WebView's own
      // PermissionRequest, so Chromium rejects this Promise with
      // NotAllowedError) and any other getUserMedia failure (no microphone
      // hardware, an already-in-use device, etc.) — ticket #228's own
      // acceptance criterion: a clear message, not a silent failure or a
      // crash, and the control itself stays usable (not permanently hidden).
      showStatus(statusEl, t("voiceNoteMicDeniedMessage"));
      return;
    }

    audioChunks = [];
    mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.addEventListener("dataavailable", (event) => {
      if (event.data.size > 0) audioChunks.push(event.data);
    });
    mediaRecorder.addEventListener("stop", () => {
      stopStream(stream);
      stream = null;
      const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || "audio/webm" });
      audioChunks = [];
      mediaRecorder = null;
      submitRecording(statusEl, blob);
    });

    const startedAtMs = Date.now();
    mediaRecorder.start();
    setControlState(controlEl, labelEl, "recording");

    // Automatic 60s cap (ticket #228) — re-checked via
    // hasReachedRecordingCap() (tv-voice-note.js's own pure decision) rather
    // than assuming the elapsed time always equals RECORDING_CAP_MS exactly,
    // so a future change to how/when this timer actually fires only has to
    // agree with that one pure function, not be re-derived here too.
    capTimer = setTimeout(() => {
      if (mediaRecorder && hasReachedRecordingCap(Date.now() - startedAtMs)) stopRecording();
    }, RECORDING_CAP_MS);
  }

  function stopRecording() {
    cancelCapTimer();
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop(); // triggers the "stop" listener above, which submits
    }
    setControlState(controlEl, labelEl, "idle");
  }

  controlEl.addEventListener("click", () => {
    if (mediaRecorder && mediaRecorder.state === "recording") {
      stopRecording();
    } else {
      startRecording();
    }
  });

  setControlState(controlEl, labelEl, "idle");
}

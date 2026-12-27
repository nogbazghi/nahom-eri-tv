// Pure Voice note decision/payload logic for the Android TV Home screen's
// voice-note control (ticket #228, part of spec #224). No DOM or
// browser-global access — mirrors favorites.js/viewership.js's own pure/glue
// split so this logic stays independently unit-testable (node --test) and
// import-able by the real page's glue module (tv-voice-note-ui.js) alike.

// 60s cap (spec #224/ticket #228's own acceptance criteria) — the Android TV
// client's own hard stop, independent of anything the Worker itself enforces
// (it has none; the cap is purely a client-side recording-length decision).
export const RECORDING_CAP_MS = 60000;

export function hasReachedRecordingCap(elapsedMs, capMs = RECORDING_CAP_MS) {
  return elapsedMs >= capMs;
}

// This control only ever lives on the Home screen, never tied to whichever
// channel happens to be playing (spec #224 user story #5) — so, unlike
// phone/web's own feedback form (ticket #227), context here is a fixed
// string, not a live read of lastFocusedChannel.
export const PLATFORM = "androidtv";
export const CONTEXT = "home";

// Assembles the exact payload shape worker/feedback.js's audio endpoint
// expects (see worker/README-feedback.md's request contract) — pure so the
// shape itself, not the fetch() call built from it, is what's tested. Named
// distinctly from docs/feedback.js's own buildFeedbackPayload() (phone/web's
// text-submission shape) — code review on the integration branch flagged the
// two sibling modules sharing one name for two different payload shapes as
// confusing to grep/cross-reference, even though they never collide at
// runtime (each file imports only its own).
export function buildVoiceNotePayload({ platform = PLATFORM, context = CONTEXT } = {}) {
  return { platform, context };
}

// Serializes buildVoiceNotePayload()'s result into the exact query string
// `POST /feedback/audio?platform=...&context=...` expects (worker/feedback.js
// reads these as query params, not a JSON body — the audio endpoint's body
// is the raw recorded bytes themselves). Both values are URL-encoded, not
// merely concatenated, so a context containing "&" or a space can never
// corrupt the query string into extra/bogus params.
export function buildVoiceNoteQueryString({ platform, context }) {
  return `platform=${encodeURIComponent(platform)}&context=${encodeURIComponent(context)}`;
}

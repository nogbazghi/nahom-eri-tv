// Wires the pure suggest-form decision logic (suggest-form.js) up to the
// DOM: loads the active-channel list, populates the channel picker, and
// handles form submission against the Worker endpoint (ticket #258, part
// of #255). Kept separate from suggest-form.js itself — same split as
// favorites.js/favorites-ui.js, viewership.js/viewership-ui.js: the
// decision logic stays pure and unit-testable, all the side-effecting
// (DOM/fetch) code lives here. Untested glue, same role as
// ios-install-hint-ui.js/viewership-ui.js — verified by Playwright
// (docs/browser-tests/suggest-form.test.js) and by running the app.
import { looksLikeYouTubeUrl, decideSuggestionOutcome, buildSuggestionPayload } from "./suggest-form.js";
import { t, onLanguageChange } from "./i18n-ui.js";

// The deployed Worker's /suggest route (ticket #257), on the same Worker
// as the existing watch beacon (worker/README.md).
const SUGGEST_URL = "https://nahom-eri-tv-watch-counter.nogbazghi.workers.dev/suggest";

const form = document.getElementById("suggest-form");
const channelSelect = document.getElementById("suggest-channel");
const urlInput = document.getElementById("suggest-url");
const noteInput = document.getElementById("suggest-note");
const honeypotInput = document.getElementById("suggest-website");
const submitButton = document.getElementById("suggest-submit");
const statusEl = document.getElementById("suggest-status");

let currentStatusKey = null;

function showStatus(key) {
  currentStatusKey = key;
  statusEl.textContent = t(key);
  statusEl.hidden = false;
}

// Re-render whatever message is currently shown if the visitor switches
// language mid-flow, same pattern app.js/offline-message.js already follow
// for other dynamic chrome text.
onLanguageChange(() => {
  if (currentStatusKey) statusEl.textContent = t(currentStatusKey);
});

function addOption(select, { value, text, disabled = false, selected = false }) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = text;
  option.disabled = disabled;
  option.selected = selected;
  select.appendChild(option);
}

async function loadActiveChannels() {
  try {
    const response = await fetch("data/active-channels.json");
    if (!response.ok) throw new Error(`unexpected status ${response.status}`);
    const { channels } = await response.json();
    // Keeps the disabled/selected placeholder (static markup in
    // suggest.html) rather than clearing it — a visitor who never touches
    // the select must not silently submit against whichever channel
    // happens to load first (spec #255's Q2/Q10 unhurried-utility intent).
    for (const channel of channels) {
      addOption(channelSelect, { value: channel, text: channel });
    }
  } catch {
    channelSelect.innerHTML = "";
    addOption(channelSelect, { value: "", text: t("suggestChannelsLoadErrorLabel"), disabled: true, selected: true });
  }
}

// Maps decideSuggestionOutcome's three outcomes to the i18n key shown for
// each, in one place rather than a chained conditional.
const OUTCOME_MESSAGE_KEYS = {
  success: "suggestSuccessMessage",
  invalid_url: "suggestInvalidUrlMessage",
  error: "suggestErrorMessage",
};

async function submitSuggestion(payload) {
  const response = await fetch(SUGGEST_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return decideSuggestionOutcome(response.status);
}

if (form) {
  loadActiveChannels();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const videoUrl = urlInput.value.trim();
    if (!looksLikeYouTubeUrl(videoUrl)) {
      showStatus("suggestInvalidUrlMessage");
      return;
    }

    const payload = buildSuggestionPayload({
      channelKey: channelSelect.value,
      videoUrl,
      note: noteInput.value,
      honeypot: honeypotInput.value,
    });

    submitButton.disabled = true;
    try {
      const outcome = await submitSuggestion(payload);
      showStatus(OUTCOME_MESSAGE_KEYS[outcome]);
      if (outcome === "success") form.reset();
    } catch {
      showStatus("suggestErrorMessage");
    } finally {
      submitButton.disabled = false;
    }
  });
}

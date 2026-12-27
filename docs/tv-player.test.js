// tv-player.js's first test file (ticket #242, part of spec #236). Covers:
//   - window.NahomEriTV.closePlayerIfOpen() (the new Android native-bridge
//     contract, ADR-0012's "Android TV" section) — checks whether the Player
//     screen (#tv-player-screen) is open, closes it via the existing
//     closePlayerScreen() path if so, and returns whether it was open.
//   - the existing Escape-keydown → closePlayerScreen() path that new
//     function reuses, including its "only while the Player screen is
//     showing" guard.
//
// tv-player.js is a browser module with top-level side effects (it reads
// document.getElementById at import time, registers document/window
// listeners, and kicks off an async lineup fetch) — same shape as
// docs/cast-sender.js, so this follows cast-sender.test.js's established
// pattern: fake the host globals it reads, then import a fresh module
// instance per test via a cache-busting query string. document is a real
// EventTarget (augmented with getElementById/querySelectorAll/
// documentElement) rather than a hand-rolled FakeTarget, so the module's own
// `document.dispatchEvent(new CustomEvent(...))` calls work unmodified, the
// same reasoning cast-sender.test.js already applies to window.
import { test } from "node:test";
import assert from "node:assert/strict";

// Minimal stand-in for every element tv-player.js queries by id at module
// load. Only #tv-player-screen needs real `hidden` behavior for these tests;
// every other id just needs to not throw while refreshChromeLanguage() and
// the rest of the module's top-level wiring run during import.
function fakeElement(overrides = {}) {
  return {
    hidden: false,
    textContent: "",
    disabled: false,
    classList: { add() {}, remove() {} },
    addEventListener() {},
    removeEventListener() {},
    setAttribute() {},
    ...overrides,
  };
}

// window === globalThis in every real browser (same reasoning as
// cast-sender.test.js) — tv-player.js's bare `window.ytIframeApiState` read
// and `window.addEventListener("online", ...)` call need to see the exact
// same object this helper configures.
async function loadFresh(tag) {
  const playerScreenEl = fakeElement({ hidden: true });
  const elementsById = {
    "tv-player-screen": playerScreenEl,
    "player-wrap": fakeElement(),
    "corner-badge": fakeElement(),
    "badge-num": fakeElement(),
    "badge-name": fakeElement(),
    "badge-title": fakeElement(),
    "go-live": fakeElement(),
    "player-stall-fallback": fakeElement(),
    "player-stall-message": fakeElement(),
    "player-stall-retry": fakeElement(),
    "schedule-message": fakeElement(),
    // i18n-ui.js (imported by tv-player.js) also queries this one at its own
    // module load; absent here in every real page that lacks the control,
    // and i18n-ui.js already guards for that with `if (toggleButton)`.
    "lang-toggle": null,
  };

  const document = Object.assign(new EventTarget(), {
    getElementById(id) {
      return Object.prototype.hasOwnProperty.call(elementsById, id) ? elementsById[id] : null;
    },
    querySelectorAll() {
      return [];
    },
    documentElement: {},
  });

  // tv-player.js's own `window.addEventListener("online", ...)` call (it
  // reloads the lineup on reconnect) needs a real listener registry — a
  // separate EventTarget from `document`'s, matching the distinct identity
  // window and document have in a real browser.
  const windowEvents = new EventTarget();
  globalThis.addEventListener = windowEvents.addEventListener.bind(windowEvents);
  globalThis.removeEventListener = windowEvents.removeEventListener.bind(windowEvents);
  globalThis.dispatchEvent = windowEvents.dispatchEvent.bind(windowEvents);
  globalThis.document = document;
  globalThis.window = globalThis;
  // Node's own built-in `navigator` global is a getter-only accessor
  // (unlike a real browser's), so it must be redefined rather than assigned.
  Object.defineProperty(globalThis, "navigator", {
    value: { onLine: true },
    configurable: true,
    writable: true,
  });
  // Keeps constructPlayer() from ever running (no YT global needed) — the
  // IFrame API readiness race is out of scope for this test file.
  globalThis.ytIframeApiState = { ready: false };
  // Avoids a real network call from loadLineup()'s fetchLineupData(): the
  // rejection is swallowed by loadLineup()'s own try/catch (lineupStatus
  // just becomes "error"), same as any other offline load.
  globalThis.fetch = () => Promise.reject(new Error("no network in tests"));

  await import(`./tv-player.js?case=${tag}`);

  return { document, playerScreenEl, window: globalThis.window };
}

test("closePlayerIfOpen() is a no-op and returns false when the Player screen is already closed", async () => {
  const { document, playerScreenEl } = await loadFresh("close-if-open-already-closed");
  playerScreenEl.hidden = true;

  let closeEventFired = false;
  document.addEventListener("neritv:close-player", () => {
    closeEventFired = true;
  });

  const wasOpen = globalThis.window.NahomEriTV.closePlayerIfOpen();

  assert.equal(wasOpen, false);
  assert.equal(playerScreenEl.hidden, true, "must still be closed");
  assert.equal(closeEventFired, false, "must not dispatch neritv:close-player for an already-closed screen");
});

test("closePlayerIfOpen() closes the Player screen and returns true when it was open", async () => {
  const { document, playerScreenEl } = await loadFresh("close-if-open-was-open");
  playerScreenEl.hidden = false;

  let closeEventFired = false;
  document.addEventListener("neritv:close-player", () => {
    closeEventFired = true;
  });

  const wasOpen = globalThis.window.NahomEriTV.closePlayerIfOpen();

  assert.equal(wasOpen, true);
  assert.equal(playerScreenEl.hidden, true, "closePlayerIfOpen() must close it via the same closePlayerScreen() path");
  assert.equal(closeEventFired, true, "closePlayerScreen()'s neritv:close-player dispatch must still fire");
});

test("Escape keydown closes the Player screen while it's open", async () => {
  const { document, playerScreenEl } = await loadFresh("escape-closes-open-screen");
  playerScreenEl.hidden = false;

  let closeEventFired = false;
  document.addEventListener("neritv:close-player", () => {
    closeEventFired = true;
  });

  const escapeKeydown = new Event("keydown");
  escapeKeydown.key = "Escape";
  document.dispatchEvent(escapeKeydown);

  assert.equal(playerScreenEl.hidden, true);
  assert.equal(closeEventFired, true);
});

test("Escape keydown is a no-op while the Player screen is already closed (Home screen owns input)", async () => {
  const { document, playerScreenEl } = await loadFresh("escape-noop-while-closed");
  playerScreenEl.hidden = true;

  let closeEventFired = false;
  document.addEventListener("neritv:close-player", () => {
    closeEventFired = true;
  });

  const escapeKeydown = new Event("keydown");
  escapeKeydown.key = "Escape";
  document.dispatchEvent(escapeKeydown);

  assert.equal(playerScreenEl.hidden, true, "still closed");
  assert.equal(closeEventFired, false, "closePlayerScreen() must not run while the screen isn't showing");
});

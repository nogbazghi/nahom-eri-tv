// Regression guardrail for ticket #209 (part of spec #208, see ADR-0025) —
// the Android TV Player screen (androidtv.html + tv-player.js) equivalent of
// no-audio-control.test.js's phone/web coverage. No equivalent coverage
// existed for this file before this ticket (the existing fake-YT tests only
// ever targeted app.js); this applies the identical fake-`window.YT`-over-
// ephemeral-server pattern, reaching the Player screen the same way
// androidtv-entry.test.js does (focus a tile, press Enter), then asserts:
// `mute()`/`unMute()` are never called, `#unmute` doesn't exist, pressing
// `m` is inert, and a gesture still drives `playVideo()` via ADR-0018's
// unmodified first-gesture-unlock listener.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const DOCS_DIR = path.resolve(fileURLToPath(import.meta.url), "../..");
const ENTRY_PAGE = "androidtv.html";

const CONTENT_TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css" };

function startDocsServer() {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      const filePath = path.join(DOCS_DIR, decodeURIComponent(new URL(req.url, "http://x").pathname));
      try {
        const body = await readFile(filePath);
        res.writeHead(200, { "Content-Type": CONTENT_TYPES[path.extname(filePath)] || "application/octet-stream" });
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end();
      }
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

const PLAYER_STATE = { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, UNSTARTED: -1, CUED: 5 };

// Same fake-player shape as no-audio-control.test.js, extended (like
// androidtv-entry.test.js's own fixture) to also render a fake iframe into
// #player and support loadVideoById(), since tuneChannel()/playAt() in
// tv-player.js call it as part of reaching the Player screen at all.
function fakeIframeApiSource(initialState) {
  return `
    window.__muteCalls = 0;
    window.__unMuteCalls = 0;
    window.YT = {
      PlayerState: ${JSON.stringify(PLAYER_STATE)},
      Player: function (elementId, config) {
        window.__playerConstructed = true;
        const el = document.getElementById(elementId);
        const iframe = document.createElement("iframe");
        iframe.setAttribute("data-fake-yt-player", "true");
        el.appendChild(iframe);
        this._state = ${initialState};
        this.getPlayerState = function () { return this._state; };
        this.getDuration = function () { return 0; };
        this.playVideo = function () {
          window.__playVideoCalls = (window.__playVideoCalls || 0) + 1;
          this._state = window.YT.PlayerState.PLAYING;
        };
        this.stopVideo = function () { this._state = window.YT.PlayerState.ENDED; };
        this.seekTo = function () {};
        this.loadVideoById = function () { this._state = window.YT.PlayerState.PLAYING; };
        this.mute = function () { window.__muteCalls++; };
        this.unMute = function () { window.__unMuteCalls++; };
        const self = this;
        if (config.events && typeof config.events.onReady === "function") {
          setTimeout(function () { config.events.onReady({ target: self }); }, 0);
        }
      },
    };
    if (typeof window.onYouTubeIframeAPIReady === "function") {
      window.onYouTubeIframeAPIReady();
    }
  `;
}

let browser;
let server;
let baseUrl;
before(async () => {
  browser = await chromium.launch();
  server = await startDocsServer();
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
});

// Routed the same way androidtv-entry.test.js does, so the Home screen's
// tile thumbnails/preview clips never reach the real network.
async function routeTileMedia(page) {
  await page.route("https://i.ytimg.com/**", (route) =>
    route.fulfill({ contentType: "image/jpeg", body: Buffer.from([]) })
  );
  await page.route("https://www.youtube.com/embed/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>fake preview</title>" })
  );
}

// Reaches the Player screen the same way a real viewer would: load Home,
// focus the first tile, press Enter — mirroring androidtv-entry.test.js's
// own "opens the Player screen" test, since tv-player.js only constructs
// its YT.Player once the Player screen actually opens.
async function openPlayerScreen(page, initialState) {
  await page.route("https://www.youtube.com/iframe_api", (route) =>
    route.fulfill({ contentType: "application/javascript", body: fakeIframeApiSource(initialState) })
  );
  await routeTileMedia(page);
  const response = await page.goto(`${baseUrl}/${ENTRY_PAGE}`, { waitUntil: "load" });
  assert.ok(response && response.ok(), `expected ${ENTRY_PAGE} to actually be served (got ${response && response.status()})`);
  await page.waitForFunction(() => document.querySelectorAll("#tv-home-grid .tv-tile").length > 0, null, {
    timeout: 2000,
  });

  // Already focused on load (renderHome()'s own initial focusWhere(),
  // ticket #190) — no ArrowRight needed to reach it, and ArrowRight from a
  // tile now reaches its Day view control instead (ticket #267).
  await page.keyboard.press("Enter"); // open the Player screen, tuned to it

  await page.waitForFunction(() => document.getElementById("tv-player-screen").hidden === false, null, {
    timeout: 2000,
  });
  await page.waitForFunction(() => document.getElementById("badge-name").textContent.trim() !== "", null, {
    timeout: 2000,
  });
}

test(`${ENTRY_PAGE} Player screen has no #unmute, and mute()/unMute() are never called during startup`, async () => {
  const page = await browser.newPage();
  try {
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await openPlayerScreen(page, PLAYER_STATE.PLAYING);

    assert.equal(await page.evaluate(() => document.querySelector("#unmute")), null);
    assert.equal(await page.evaluate(() => window.__muteCalls), 0);
    assert.equal(await page.evaluate(() => window.__unMuteCalls), 0);
    assert.deepEqual(errors, [], "expected no page errors during startup");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} Player screen: pressing 'm' is inert`, async () => {
  const page = await browser.newPage();
  try {
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    // Starts already PLAYING so the unrelated gesture-unlock listener has
    // nothing to do on this keypress either, isolating this to the mute
    // assertion (same reasoning as no-audio-control.test.js).
    await openPlayerScreen(page, PLAYER_STATE.PLAYING);

    await page.keyboard.press("m");

    assert.equal(await page.evaluate(() => window.__muteCalls), 0, "expected 'm' to never call mute()");
    assert.equal(await page.evaluate(() => window.__unMuteCalls), 0, "expected 'm' to never call unMute()");
    assert.deepEqual(errors, [], "expected no page errors from pressing 'm'");
  } finally {
    await page.close();
  }
});

// The Enter keypress openPlayerScreen() itself sends to reach the Player
// screen is a real gesture (ADR-0018's listener is armed from the moment
// tv-player.js's module runs, independent of which screen is showing) — it
// already unlocks playback here, so there's no separate gesture left to
// send afterward: this asserts that navigating to the Player screen itself
// produced exactly the one playVideo() call ADR-0018's unmodified listener
// is responsible for.
test(`${ENTRY_PAGE} Player screen: the gesture that opens it still calls playVideo(), and mute()/unMute() are never called`, async () => {
  const page = await browser.newPage();
  try {
    await openPlayerScreen(page, PLAYER_STATE.UNSTARTED);

    assert.equal(await page.evaluate(() => window.__playVideoCalls), 1, "expected playVideo() to be called once");
    assert.equal(await page.evaluate(() => window.__muteCalls), 0);
    assert.equal(await page.evaluate(() => window.__unMuteCalls), 0);
  } finally {
    await page.close();
  }
});

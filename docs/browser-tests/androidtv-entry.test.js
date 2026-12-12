// Guardrail for the Android TV Player screen (ticket #189, part of spec
// #187, replacing the guide/player page this file used to describe — see
// ADR-0023): docs/androidtv.html is the hosted entry page the Android TV
// WebView wrapper loads, and — like docs/firetv.html / docs/webos.html /
// Tizen's tizen-entry.html before it (spec #98) — must never grow a
// Cast-to-TV sender UI, since the TV itself is already the destination
// device, not a sender. Follows the real-browser-load pattern those pages
// established (and ADR-0011's hidden-elements.test.js): asserts what
// actually renders, not a static HTML/text scan.
//
// Served over a local http:// origin (see startDocsServer below), not
// file:// — the Android WebView wrapper loads the real hosted HTTPS page
// (never a bundled local copy), the same constraint already confirmed for
// Tizen/webOS: a file:// origin blocks both the YouTube iframe embed and
// this same-origin fetch("data/videos.json") the player depends on (see
// guide-panel-touch-scroll.test.js's comment on the same issue). Loading
// over http:// here is itself part of what this file checks, not just a
// test-runner convenience.
//
// This file replaces its own former assertions, which described a
// #guide-panel/#guide-toggle page structure that no longer exists once
// ticket #189 restructured this page into a dedicated Player screen — a
// Home-screen round trip (group order, 2D tile navigation, preview clips)
// belongs to ticket #190's own test once that screen exists, per spec
// #187's Testing Decisions.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const DOCS_DIR = path.resolve(fileURLToPath(import.meta.url), "../..");
const ENTRY_PAGE = "androidtv.html";

// Includes ".css" (unlike every other browser-tests file's identical-looking
// map) — this file's full-bleed-viewport test reads real computed styles
// (getComputedStyle), which Chromium only applies to a stylesheet served
// with a correct text/css Content-Type; every other file here only ever
// executes JS/checks the DOM, never computed CSS, so they've never needed it.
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

// A minimal fake YT.Player, firing onReady on the next tick (never
// synchronously — see youtube-player-ready-race.test.js's comment on why
// that distinction matters) so constructPlayer() resolves cleanly without
// ever reaching the real, cross-origin YouTube iframe.
function fakeIframeApiSource() {
  return `
    window.__loadVideoByIdCalls = 0;
    window.YT = {
      PlayerState: ${JSON.stringify(PLAYER_STATE)},
      Player: function (elementId, config) {
        const el = document.getElementById(elementId);
        const iframe = document.createElement("iframe");
        iframe.setAttribute("data-fake-yt-player", "true");
        el.appendChild(iframe);
        this._state = window.YT.PlayerState.UNSTARTED;
        this._muted = false;
        this.getPlayerState = function () { return this._state; };
        this.getDuration = function () { return 0; };
        this.playVideo = function () { this._state = window.YT.PlayerState.PLAYING; };
        this.stopVideo = function () { this._state = window.YT.PlayerState.ENDED; };
        this.seekTo = function () {};
        this.loadVideoById = function () {
          window.__loadVideoByIdCalls++;
          this._state = window.YT.PlayerState.PLAYING;
        };
        this.mute = function () { this._muted = true; };
        this.unMute = function () { this._muted = false; };
        this.isMuted = function () { return this._muted; };
        const self = this;
        if (config.events && typeof config.events.onReady === "function") {
          setTimeout(function () {
            config.events.onReady({ target: self });
          }, 0);
        }
      },
    };
    if (typeof window.onYouTubeIframeAPIReady === "function") {
      window.onYouTubeIframeAPIReady();
    }
  `;
}

// Never calls window.onYouTubeIframeAPIReady at all — models the stall
// this screen's fallback exists for (ticket #172, part of spec #169),
// same fixture shape as youtube-player-stall-fallback.test.js's own.
function neverReadyIframeApiSource() {
  return `
    window.YT = {
      PlayerState: ${JSON.stringify(PLAYER_STATE)},
      Player: function () {},
    };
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

function trackPageErrors(page) {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  return errors;
}

async function gotoEntryPage(page, { iframeApiSource = fakeIframeApiSource() } = {}) {
  await page.route("https://www.youtube.com/iframe_api", (route) =>
    route.fulfill({ contentType: "application/javascript", body: iframeApiSource })
  );
  const response = await page.goto(`${baseUrl}/${ENTRY_PAGE}`, { waitUntil: "load" });
  // Guards every test below against a false pass off a missing/404 page —
  // an absent #cast-button proves nothing if the page itself never loaded.
  assert.ok(response && response.ok(), `expected ${ENTRY_PAGE} to actually be served (got ${response && response.status()})`);
  const playerScreenPresent = await page.evaluate(() => document.getElementById("tv-player-screen") !== null);
  assert.ok(playerScreenPresent, `expected ${ENTRY_PAGE} to render the real Player screen markup, not a blank/error page`);
}

test(`${ENTRY_PAGE} has no Cast sender script tags`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);
    const scriptSrcs = await page.evaluate(() =>
      Array.from(document.querySelectorAll("script[src]")).map((el) => el.getAttribute("src")),
    );
    const castScripts = scriptSrcs.filter(
      (src) => src.includes("cast_sender.js") || src.includes("cast-sender.js") || src.includes("cast-protocol.js"),
    );
    assert.deepEqual(
      castScripts,
      [],
      `expected no Cast-sender script tags on ${ENTRY_PAGE}, found: ${castScripts.join(", ")}`,
    );
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} never shows #cast-button`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);
    const castButtonCount = await page.evaluate(
      () => document.querySelectorAll("#cast-button, .btn-cast").length,
    );
    assert.equal(castButtonCount, 0, `${ENTRY_PAGE} rendered a Cast button in the DOM`);
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} plays full-screen immediately, tuned to a real channel/title via the corner badge`, async () => {
  const page = await browser.newPage();
  try {
    const errors = trackPageErrors(page);
    await gotoEntryPage(page);

    await page.waitForFunction(() => document.querySelector("#player [data-fake-yt-player]") !== null, null, {
      timeout: 2000,
    });

    // Real data/videos.json, fetched same-origin over http:// (never
    // file://) — a non-empty badge is the same real-data guarantee
    // index.html's own functional tests rely on.
    await page.waitForFunction(
      () => document.getElementById("badge-name").textContent.trim() !== "",
      null,
      { timeout: 2000 },
    );
    const badgeTitle = await page.evaluate(() => document.getElementById("badge-title").textContent);
    assert.notEqual(badgeTitle.trim(), "", "expected the corner badge to show the real tuned-in title");

    assert.deepEqual(errors, [], "expected no console errors or page errors");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} enables Go to Live once tuned, and 'l'/'m' keys work exactly like app.js's`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);
    await page.waitForFunction(
      () => document.getElementById("badge-name").textContent.trim() !== "",
      null,
      { timeout: 2000 },
    );

    const goLiveDisabled = await page.evaluate(() => document.getElementById("go-live").disabled);
    assert.equal(goLiveDisabled, false, "expected #go-live to be enabled once tuned to an available channel");

    const unmuteBefore = await page.evaluate(() => document.getElementById("unmute").textContent);
    await page.keyboard.press("m");
    const unmuteAfter = await page.evaluate(() => document.getElementById("unmute").textContent);
    assert.notEqual(unmuteAfter, unmuteBefore, "expected the 'm' shortcut to toggle the unmute button's label");

    // "l" re-tunes the current channel to its live broadcast position
    // (goLive()) — loadVideoById() firing again is the real, observable
    // effect of that re-tune, the same contract app.js's own goLive() has.
    const loadCallsBefore = await page.evaluate(() => window.__loadVideoByIdCalls);
    await page.keyboard.press("l");
    await page.waitForFunction(
      (before) => window.__loadVideoByIdCalls > before,
      loadCallsBefore,
      { timeout: 2000 },
    );
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} shows the player-stall fallback when the player never reaches onReady`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page, { iframeApiSource: neverReadyIframeApiSource() });

    const fallback = page.getByTestId("player-stall-fallback");
    assert.equal(await fallback.isVisible(), false, "fallback should not be visible immediately on load");
    await fallback.waitFor({ state: "visible", timeout: 10000 });

    const retryButton = page.getByTestId("player-stall-retry");
    assert.equal(await retryButton.isVisible(), true, "expected a visible retry affordance once the fallback appears");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} replaces the player with the offline/lineup-error message when the schedule fails to load`, async () => {
  const page = await browser.newPage();
  try {
    await page.route("**/data/videos.json", (route) => route.fulfill({ status: 500, body: "nope" }));
    await gotoEntryPage(page);

    await page.waitForFunction(
      () => document.getElementById("schedule-message").hidden === false,
      null,
      { timeout: 2000 },
    );
    const messageText = await page.evaluate(() => document.getElementById("schedule-message").textContent);
    assert.notEqual(messageText.trim(), "", "expected the schedule-failure message to have real text");

    const badgeName = await page.evaluate(() => document.getElementById("badge-name").textContent);
    assert.equal(badgeName.trim(), "", "expected no channel to be tuned while the schedule failed to load");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} is a fixed, full-bleed viewport with no page-level scrolling`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);
    await page.waitForFunction(() => document.querySelector("#player [data-fake-yt-player]") !== null, null, {
      timeout: 2000,
    });

    const { scrollHeight, clientHeight, bodyOverflow } = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      clientHeight: document.documentElement.clientHeight,
      bodyOverflow: getComputedStyle(document.body).overflow,
    }));
    assert.equal(bodyOverflow, "hidden", "expected <body> to have overflow:hidden on the Player screen");
    assert.ok(
      scrollHeight <= clientHeight,
      `expected no page-level scroll room (scrollHeight ${scrollHeight} > clientHeight ${clientHeight})`,
    );
  } finally {
    await page.close();
  }
});

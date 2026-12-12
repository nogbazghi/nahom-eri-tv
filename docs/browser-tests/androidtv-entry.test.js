// Guardrail for ticket #181 (part of spec #180, Native Android TV app):
// docs/androidtv.html is the hosted entry page the Android TV WebView
// wrapper loads, and — like docs/firetv.html / docs/webos.html / Tizen's
// tizen-entry.html before it (spec #98) — must never grow a Cast-to-TV
// sender UI, since the TV itself is already the destination device, not a
// sender. Follows the real-browser-load pattern those pages established
// (and ADR-0011's hidden-elements.test.js): asserts what actually renders,
// not a static HTML/text scan.
//
// Served over a local http:// origin (see startDocsServer below), not
// file:// — the Android WebView wrapper loads the real hosted HTTPS page
// (never a bundled local copy), the same constraint already confirmed for
// Tizen/webOS: a file:// origin blocks both the YouTube iframe embed and
// this same-origin fetch("data/videos.json") the guide's channel rows
// depend on (see guide-panel-touch-scroll.test.js's comment on the same
// issue). Loading over http:// here is itself part of what this file
// checks, not just a test-runner convenience.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const DOCS_DIR = path.resolve(fileURLToPath(import.meta.url), "../..");
const ENTRY_PAGE = "androidtv.html";

const CONTENT_TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json" };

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
        this.loadVideoById = function () {};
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

async function gotoEntryPage(page) {
  await page.route("https://www.youtube.com/iframe_api", (route) =>
    route.fulfill({ contentType: "application/javascript", body: fakeIframeApiSource() })
  );
  const response = await page.goto(`${baseUrl}/${ENTRY_PAGE}`, { waitUntil: "load" });
  // Guards every test below against a false pass off a missing/404 page —
  // an absent #cast-button proves nothing if the page itself never loaded.
  assert.ok(response && response.ok(), `expected ${ENTRY_PAGE} to actually be served (got ${response && response.status()})`);
  const guidePanelPresent = await page.evaluate(() => document.getElementById("guide-panel") !== null);
  assert.ok(guidePanelPresent, `expected ${ENTRY_PAGE} to render the real #guide-panel markup, not a blank/error page`);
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

test(`${ENTRY_PAGE} renders and plays the guide/player the same as index.html`, async () => {
  const page = await browser.newPage();
  try {
    const errors = trackPageErrors(page);
    await gotoEntryPage(page);

    await page.waitForFunction(() => document.querySelector("#player [data-fake-yt-player]") !== null, null, {
      timeout: 2000,
    });

    // Real data/videos.json, fetched same-origin over http:// (never
    // file://) — a non-empty guide is the same real-data guarantee
    // index.html's own functional tests rely on.
    await page.waitForFunction(
      () => document.querySelectorAll("#guide-toggle").length === 1,
      null,
      { timeout: 2000 },
    );

    assert.deepEqual(errors, [], "expected no console errors or page errors");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} supports keyboard-equivalent D-pad guide navigation (open, move, select, close)`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);
    await page.waitForFunction(() => document.querySelector("#player [data-fake-yt-player]") !== null, null, {
      timeout: 2000,
    });

    // "g" (the existing keyboard-shortcut equivalent of a D-pad press while
    // the guide is closed) opens the guide, same as on index.html.
    await page.keyboard.press("g");
    const guideOpenAfterG = await page.evaluate(() => document.getElementById("guide-panel").hidden === false);
    assert.ok(guideOpenAfterG, "expected #guide-panel to be open (not hidden) after pressing 'g'");

    await page.waitForFunction(
      () => document.querySelectorAll("#guide-rows .guide-row").length > 0,
      null,
      { timeout: 2000 },
    );

    const focusedChannelBefore = await page.evaluate(() => document.activeElement?.dataset?.channel ?? null);

    // ArrowDown (the keyboard equivalent of a D-pad Down press) moves focus
    // within the already-open guide, same roving-focus list as index.html's.
    await page.keyboard.press("ArrowDown");
    const focusedChannelAfter = await page.evaluate(() => document.activeElement?.dataset?.channel ?? null);
    assert.notEqual(
      focusedChannelAfter,
      focusedChannelBefore,
      "expected ArrowDown to move roving focus to a different guide row",
    );

    // Enter (the keyboard equivalent of a D-pad Select press) activates the
    // focused row, tuning that channel.
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      (name) => document.getElementById("toolbar-chan").textContent.includes(name),
      focusedChannelAfter,
      { timeout: 2000 },
    );

    // Escape (the keyboard equivalent of a D-pad/remote Back press) closes
    // the guide panel first, matching the Back-button UX this platform's
    // native wrapper bridges into a synthetic Escape (ticket #183) — this
    // test only exercises the web-side half of that contract.
    await page.keyboard.press("Escape");
    const guideOpenAfterEscape = await page.evaluate(() => document.getElementById("guide-panel").hidden === false);
    assert.ok(!guideOpenAfterEscape, "expected Escape to close #guide-panel");
  } finally {
    await page.close();
  }
});

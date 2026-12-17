// Regression guardrail for ticket #209 (part of spec #208, see ADR-0025):
// the player used to start muted and expose a "tap to unmute" pill with an
// undocumented `m` keyboard shortcut — all removed, with no replacement
// mechanism. This asserts the externally observable contract of that
// removal on the phone/web guide (index.html/app.js): `window.YT.Player`'s
// `mute()`/`unMute()` are never called at any point in the page's
// lifecycle, `#unmute` doesn't exist in the DOM, pressing `m` has no effect,
// and ADR-0018's first-gesture-unlock listener still calls `playVideo()`
// exactly as it did before this change — same fake-`window.YT`-over-
// ephemeral-server Playwright harness as autoplay-gesture-unlock.test.js.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const DOCS_DIR = path.resolve(fileURLToPath(import.meta.url), "../..");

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

// A fake window.YT.Player that records every mute()/unMute() call on
// window.__muteCalls/__unMuteCalls (in addition to the existing
// window.__playVideoCalls convention other files in this directory use), so
// a regression that reintroduces either call is caught even though neither
// has any other observable effect once #unmute is gone.
function fakeIframeApiSource(initialState) {
  return `
    window.__playVideoCalls = 0;
    window.__muteCalls = 0;
    window.__unMuteCalls = 0;
    window.YT = {
      PlayerState: ${JSON.stringify(PLAYER_STATE)},
      Player: function (elementId, config) {
        window.__playerConstructed = true;
        this._state = ${initialState};
        this.getPlayerState = function () { return this._state; };
        this.playVideo = function () {
          window.__playVideoCalls++;
          this._state = window.YT.PlayerState.PLAYING;
        };
        this.loadVideoById = function () {};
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

test("#unmute does not exist, and mute()/unMute() are never called during startup", async () => {
  const page = await browser.newPage();
  try {
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.route("https://www.youtube.com/iframe_api", (route) =>
      route.fulfill({ contentType: "application/javascript", body: fakeIframeApiSource(PLAYER_STATE.PLAYING) })
    );
    await page.goto(`${baseUrl}/index.html`, { waitUntil: "load" });
    await page.waitForFunction(() => window.__playerConstructed === true);

    assert.equal(await page.evaluate(() => document.querySelector("#unmute")), null);
    assert.equal(await page.evaluate(() => window.__muteCalls), 0);
    assert.equal(await page.evaluate(() => window.__unMuteCalls), 0);
    assert.deepEqual(errors, [], "expected no page errors during startup");
  } finally {
    await page.close();
  }
});

test("pressing 'm' is inert: no mute()/unMute() call, no error", async () => {
  const page = await browser.newPage();
  try {
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    // Starts already PLAYING so the unrelated gesture-unlock listener (every
    // keydown is a qualifying gesture, see ADR-0018) has nothing to do on
    // this keypress either, isolating this test to the mute assertion.
    await page.route("https://www.youtube.com/iframe_api", (route) =>
      route.fulfill({ contentType: "application/javascript", body: fakeIframeApiSource(PLAYER_STATE.PLAYING) })
    );
    await page.goto(`${baseUrl}/index.html`, { waitUntil: "load" });
    await page.waitForFunction(() => window.__playerConstructed === true);

    await page.keyboard.press("m");

    assert.equal(await page.evaluate(() => window.__muteCalls), 0, "expected 'm' to never call mute()");
    assert.equal(await page.evaluate(() => window.__unMuteCalls), 0, "expected 'm' to never call unMute()");
    assert.deepEqual(errors, [], "expected no page errors from pressing 'm'");
  } finally {
    await page.close();
  }
});

test("a gesture still calls playVideo(), and mute()/unMute() are never called", async () => {
  const page = await browser.newPage();
  try {
    await page.route("https://www.youtube.com/iframe_api", (route) =>
      route.fulfill({ contentType: "application/javascript", body: fakeIframeApiSource(PLAYER_STATE.UNSTARTED) })
    );
    await page.goto(`${baseUrl}/index.html`, { waitUntil: "load" });
    await page.waitForFunction(() => window.__playerConstructed === true);

    await page.click("body");

    assert.equal(await page.evaluate(() => window.__playVideoCalls), 1, "expected playVideo() to be called once");
    assert.equal(await page.evaluate(() => window.__muteCalls), 0);
    assert.equal(await page.evaluate(() => window.__unMuteCalls), 0);
  } finally {
    await page.close();
  }
});

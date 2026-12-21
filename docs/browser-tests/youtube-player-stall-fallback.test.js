// Ticket #172 (part of spec #169): a stalled player — for *any* reason, not
// just the stale-cache cause ticket #164/#171 diagnosed — otherwise leaves
// #player blank forever with no indication anything is wrong. This file
// reuses youtube-player-ready-race.test.js's fake-iframe_api-script
// interception technique (same DOCS_DIR/startDocsServer/trackPageErrors
// helpers, duplicated here rather than factored out — every existing
// browser-tests file does the same, there's no shared test-helpers module
// to reuse), but configures the fake script to *never* invoke
// window.onYouTubeIframeAPIReady at all, so constructPlayer() is never
// called and onReady never fires — the stall this ticket is actually about.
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

// A fake `iframe_api` script that never calls window.onYouTubeIframeAPIReady
// at all — modeling the API script loading but YouTube's own widget never
// reporting readiness (or, equally, the script failing to load at all; from
// app.js's perspective these look identical: constructPlayer() is simply
// never invoked). This is a *different* fixture inaccuracy on purpose from
// youtube-player-ready-race.test.js's two fakes, which both eventually call
// the callback — this one is the one case this ticket's fallback exists for.
function neverReadyIframeApiSource() {
  return `
    window.__playerConstructCount = 0;
    window.YT = {
      PlayerState: ${JSON.stringify(PLAYER_STATE)},
      Player: function () {
        window.__playerConstructCount++;
      },
    };
    // Deliberately: no call to window.onYouTubeIframeAPIReady().
  `;
}

// A fake `iframe_api` script that *does* become ready, immediately and
// synchronously (mirrors youtube-player-ready-race.test.js's "immediately"
// fixture) — used by the negative test below to confirm the stall fallback
// never appears when the player comes up normally and promptly.
function readyImmediatelyIframeApiSource() {
  return `
    window.__playerConstructCount = 0;
    window.YT = {
      PlayerState: ${JSON.stringify(PLAYER_STATE)},
      Player: function (elementId, config) {
        window.__playerConstructCount++;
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

// ADR-0028's Cloudflare Web Analytics beacon (index.html's own <script defer
// src="https://static.cloudflareinsights.com/beacon.min.js">) is unreachable
// from this sandboxed test run — stubbed to a trivial empty response so it
// neither fails (which trackPageErrors above would catch) nor depends on
// whether this environment can actually reach Cloudflare's CDN.
async function routeWebAnalyticsBeacon(page) {
  await page.route("https://static.cloudflareinsights.com/beacon.min.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body: "" })
  );
}

test("the fallback never appears while the player is still within its stall window and comes up normally", async () => {
  const page = await browser.newPage();
  try {
    const errors = trackPageErrors(page);
    await page.route("https://www.youtube.com/iframe_api", (route) =>
      route.fulfill({ contentType: "application/javascript", body: readyImmediatelyIframeApiSource() })
    );
    await routeWebAnalyticsBeacon(page);
    await page.goto(`${baseUrl}/index.html`, { waitUntil: "load" });

    await page.waitForFunction(() => window.__playerConstructCount === 1, null, { timeout: 2000 });

    // Page-level DOM assertion only — never reaches into app.js's
    // module-scoped playerReady/playerStallTimeoutId state. A short
    // waitFor(visible) that's expected to time out is how "never becomes
    // visible" is asserted without reaching past the DOM.
    const fallback = page.getByTestId("player-stall-fallback");
    let becameVisible = true;
    try {
      await fallback.waitFor({ state: "visible", timeout: 500 });
    } catch {
      becameVisible = false;
    }
    assert.equal(
      becameVisible,
      false,
      "the stall fallback should never become visible when the player reaches onReady promptly"
    );
    assert.deepEqual(errors, [], "expected no console errors or page errors");
  } finally {
    await page.close();
  }
});

test("a retry fallback appears when the player never reaches onReady within the stall window", async () => {
  const page = await browser.newPage();
  try {
    await page.route("https://www.youtube.com/iframe_api", (route) =>
      route.fulfill({ contentType: "application/javascript", body: neverReadyIframeApiSource() })
    );
    await routeWebAnalyticsBeacon(page);
    await page.goto(`${baseUrl}/index.html`, { waitUntil: "load" });

    const fallback = page.getByTestId("player-stall-fallback");
    const retryButton = page.getByTestId("player-stall-retry");

    // Not visible right away — the stall window hasn't elapsed yet.
    assert.equal(await fallback.isVisible(), false, "fallback should not be visible immediately on load");

    await fallback.waitFor({ state: "visible", timeout: 10000 });
    assert.equal(await retryButton.isVisible(), true, "expected a visible retry affordance once the fallback appears");
  } finally {
    await page.close();
  }
});

test("tapping retry reloads the page for real, not just a DOM mutation", async () => {
  const page = await browser.newPage();
  try {
    await page.route("https://www.youtube.com/iframe_api", (route) =>
      route.fulfill({ contentType: "application/javascript", body: neverReadyIframeApiSource() })
    );
    await routeWebAnalyticsBeacon(page);
    await page.goto(`${baseUrl}/index.html`, { waitUntil: "load" });

    const retryButton = page.getByTestId("player-stall-retry");
    await page.getByTestId("player-stall-fallback").waitFor({ state: "visible", timeout: 10000 });

    // A real window.location.reload() tears down and re-creates the whole
    // JS realm — any value set directly on `window` (as opposed to e.g.
    // localStorage, which survives a reload on purpose) disappears. A mere
    // DOM mutation (hiding the fallback, say) would leave this marker
    // standing, so its disappearance is what distinguishes a real reload
    // from any other retry implementation.
    await page.evaluate(() => {
      window.__beforeRetryMarker = true;
    });

    await Promise.all([page.waitForEvent("load"), retryButton.click()]);

    const markerSurvived = await page.evaluate(() => window.__beforeRetryMarker === true);
    assert.equal(markerSurvived, false, "expected retry to trigger a real page reload, not a DOM-only change");
  } finally {
    await page.close();
  }
});

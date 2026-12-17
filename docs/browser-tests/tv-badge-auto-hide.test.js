// Ticket #214 (part of spec #211): smoke-level coverage for tv-player.js's
// independent mirror of app.js's Corner badge auto-hide/reveal behavior
// (ticket #213, see badge-auto-hide.test.js for the full behavioral matrix
// exercised there against index.html). This file only needs to prove the
// mirror is actually wired up against the real docs/androidtv.html —
// hide-after-idle, then reveal-on-gesture — plus the one behavior unique to
// a TV remote: a D-pad button press dispatches as a synthetic `keydown`,
// which must count as a reveal the same way a real keypress does elsewhere
// (GLOSSARY.md's User gesture entry).
//
// Reuses androidtv-entry.test.js's real-browser-load/ephemeral-static-server
// harness (duplicated here rather than factored out — every existing
// browser-tests file does the same), swapped to badge-auto-hide.test.js's
// synchronous-onStateChange fake Player so tv-player.js's real
// onPlayerStateChange()-driven reveal/hide logic runs for real, instead of
// androidtv-entry.test.js's own onReady-only fake.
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

// Same synchronous-onStateChange fake as badge-auto-hide.test.js: real
// playVideo()/loadVideoById() transition state and notify
// onPlayerStateChange() together, so tv-player.js's real
// armBadgeAutoHideTimer()/clearBadgeAutoHideTimer() wiring runs for real
// instead of being bypassed.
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
        const self = this;
        const fireStateChange = function () {
          if (config.events && typeof config.events.onStateChange === "function") {
            config.events.onStateChange({ data: self._state, target: self });
          }
        };
        this.getPlayerState = function () { return this._state; };
        this.getDuration = function () { return 0; };
        this.playVideo = function () {
          this._state = window.YT.PlayerState.PLAYING;
          fireStateChange();
        };
        this.pauseVideo = function () {
          this._state = window.YT.PlayerState.PAUSED;
          fireStateChange();
        };
        this.stopVideo = function () {
          this._state = window.YT.PlayerState.ENDED;
          fireStateChange();
        };
        this.seekTo = function () {};
        // Real YouTube autoplays a freshly loaded video — modeled the same
        // way as a direct playVideo() call, same reasoning as
        // badge-auto-hide.test.js.
        this.loadVideoById = function () {
          this._state = window.YT.PlayerState.PLAYING;
          fireStateChange();
        };
        window.__player = this;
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

// Every test's tile thumbnails/preview clips would otherwise hit the real
// i.ytimg.com/youtube.com network — same routing as androidtv-entry.test.js.
async function routeTileMedia(page) {
  await page.route("https://i.ytimg.com/**", (route) =>
    route.fulfill({ contentType: "image/jpeg", body: Buffer.from([]) })
  );
  await page.route("https://www.youtube.com/embed/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>fake preview</title>" })
  );
}

const BADGE_AUTO_HIDE_MS = 4000;

function isBadgeHidden(page) {
  return page.evaluate(() => document.getElementById("corner-badge").classList.contains("is-hidden"));
}

// Opens androidtv.html against the real lineup data, selects the first Home
// screen tile to open the Player screen, and waits until the (fake) player
// has reached PLAYING — the baseline this test's assertions start from. The
// page's clock is installed only after that real-time startup settles, same
// reasoning as badge-auto-hide.test.js's openPlayingPage().
async function openTunedPlayerScreen(browser, baseUrl) {
  const page = await browser.newPage();
  await page.route("https://www.youtube.com/iframe_api", (route) =>
    route.fulfill({ contentType: "application/javascript", body: fakeIframeApiSource() })
  );
  await routeTileMedia(page);
  const response = await page.goto(`${baseUrl}/${ENTRY_PAGE}`, { waitUntil: "load" });
  assert.ok(response && response.ok(), `expected ${ENTRY_PAGE} to actually be served (got ${response && response.status()})`);
  await page.waitForFunction(() => document.querySelectorAll("#tv-home-grid .tv-tile").length > 0, null, {
    timeout: 2000,
  });

  await page.keyboard.press("ArrowRight"); // focus the first tile
  await page.keyboard.press("Enter"); // open the Player screen, tuned to it

  await page.waitForFunction(
    () => window.__player && window.__player.getPlayerState() === 1 /* PLAYING */,
    null,
    { timeout: 10000 }
  );

  await page.clock.install();
  // The idle timer armed by the real PLAYING transition above was scheduled
  // against *real* wall-clock time, before the fake clock took over —
  // re-firing playVideo() (a no-op on player state; it's already PLAYING)
  // re-arms a fresh timer under the now-installed fake clock, so this test
  // starts from a deterministic, fake-clock-controlled baseline.
  await page.evaluate(() => window.__player.playVideo());
  return page;
}

test(`${ENTRY_PAGE}'s Player screen hides the Corner badge after BADGE_AUTO_HIDE_MS, then reveals it on a remote D-pad press (synthetic keydown)`, async () => {
  const page = await openTunedPlayerScreen(browser, baseUrl);
  try {
    assert.equal(await isBadgeHidden(page), false, "expected the badge visible right after tuning in");

    await page.clock.runFor(BADGE_AUTO_HIDE_MS - 500);
    assert.equal(await isBadgeHidden(page), false, "badge should still be visible just before the idle period elapses");

    await page.clock.runFor(1000);
    assert.equal(await isBadgeHidden(page), true, "expected the badge hidden once the idle period has fully elapsed");

    // A real TV remote's D-pad press dispatches as a synthetic `keydown` —
    // this is the ticket #214-specific behavior on top of #213's shared
    // reveal/hide logic.
    await page.evaluate(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });

    assert.equal(
      await isBadgeHidden(page),
      false,
      "expected a synthetic keydown (standing in for a remote D-pad press) to reveal the badge"
    );
  } finally {
    await page.close();
  }
});

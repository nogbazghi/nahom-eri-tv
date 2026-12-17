// Ticket #213 (part of spec #211): the Corner badge auto-hides after
// BADGE_AUTO_HIDE_MS of uninterrupted PLAYING and reappears on a User
// gesture (click/touchstart/keydown — the same vocabulary as the
// autoplay-unlock listener, see GLOSSARY.md), on pause (staying visible for
// its whole duration), on resume, or when a new video/channel is tuned.
//
// Reuses autoplay-gesture-unlock.test.js's/youtube-player-stall-fallback
// .test.js's fake-`YT`-iframe-API-plus-ephemeral-static-server harness
// (duplicated here rather than factored out — every existing
// browser-tests file does the same). Unlike those two, this fake Player's
// playVideo()/pauseVideo()/loadVideoById() all synchronously fire
// onStateChange, like the real widget does, so app.js's actual
// onPlayerStateChange()-driven reveal/hide logic runs for real. The lineup
// itself is NOT mocked: the ephemeral server serves the repo's real
// docs/data/videos.json, so fetchLineupData()'s real fetch() succeeds and
// a real channel switch is exercised via the real guide UI.
//
// Playwright's clock (page.clock) replaces real waits for the idle period —
// installed only once the player has already reached a known PLAYING
// baseline (so the lineup's own real, un-mocked fetch() isn't itself
// starved of real time), then advanced deterministically per assertion.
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

// Served in place of the real https://www.youtube.com/iframe_api script —
// becomes ready synchronously (matching readyImmediatelyIframeApiSource in
// youtube-player-stall-fallback.test.js) so app.js's constructPlayer() runs
// promptly. playVideo()/pauseVideo()/loadVideoById() all synchronously
// invoke config.events.onStateChange, the same callback app.js wires to its
// real onPlayerStateChange() — just like the real widget transitions state
// and notifies listeners together, not state alone.
function fakeIframeApiSource() {
  return `
    window.YT = {
      PlayerState: ${JSON.stringify(PLAYER_STATE)},
      Player: function (elementId, config) {
        this._state = window.YT.PlayerState.UNSTARTED;
        this._muted = false;
        const self = this;
        const fireStateChange = function () {
          if (config.events && typeof config.events.onStateChange === "function") {
            config.events.onStateChange({ data: self._state, target: self });
          }
        };
        this.getPlayerState = function () { return this._state; };
        this.getDuration = function () { return 0; };
        this.mute = function () { this._muted = true; };
        this.unMute = function () { this._muted = false; };
        this.isMuted = function () { return this._muted; };
        this.seekTo = function () {};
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
        // Real YouTube autoplays a freshly loaded video — modeled here the
        // same way as a direct playVideo() call, since from app.js's
        // perspective (and this feature's) the two are indistinguishable.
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

const BADGE_AUTO_HIDE_MS = 4000;

function isBadgeHidden(page) {
  return page.evaluate(() => document.getElementById("corner-badge").classList.contains("is-hidden"));
}

// Opens index.html against the real lineup data and waits until the real
// app has tuned an initial channel and the (fake) player has reached
// PLAYING — the same baseline every test below starts from. The page's
// clock is installed only after that real-time startup settles, so the
// lineup's genuine fetch() isn't itself frozen.
async function openPlayingPage(browser, baseUrl) {
  const page = await browser.newPage();
  await page.route("https://www.youtube.com/iframe_api", (route) =>
    route.fulfill({ contentType: "application/javascript", body: fakeIframeApiSource() })
  );
  await page.goto(`${baseUrl}/index.html`, { waitUntil: "load" });
  await page.waitForFunction(
    () => window.__player && window.__player.getPlayerState() === 1 /* PLAYING */,
    null,
    { timeout: 10000 }
  );
  await page.clock.install();
  // The idle timer armed by the real PLAYING transition above was scheduled
  // against *real* wall-clock time, before the fake clock took over — the
  // fake clock only controls timers created from here on. Re-firing
  // playVideo() (a no-op on player state; it's already PLAYING) re-arms a
  // fresh timer under the now-installed fake clock, so every test below
  // starts from a deterministic, fake-clock-controlled baseline.
  await page.evaluate(() => window.__player.playVideo());
  return page;
}

test("the badge auto-hides after BADGE_AUTO_HIDE_MS of uninterrupted playing", async () => {
  const page = await openPlayingPage(browser, baseUrl);
  try {
    assert.equal(await isBadgeHidden(page), false, "expected the badge visible right after tuning in");

    await page.clock.runFor(BADGE_AUTO_HIDE_MS - 500);
    assert.equal(await isBadgeHidden(page), false, "badge should still be visible just before the idle period elapses");

    await page.clock.runFor(1000);
    assert.equal(await isBadgeHidden(page), true, "expected the badge hidden once the idle period has fully elapsed");
  } finally {
    await page.close();
  }
});

for (const gestureType of ["click", "touchstart", "keydown"]) {
  test(`a ${gestureType} reveals the badge while playing, and it re-arms rather than staying pinned`, async () => {
    const page = await openPlayingPage(browser, baseUrl);
    try {
      await page.clock.runFor(BADGE_AUTO_HIDE_MS);
      assert.equal(await isBadgeHidden(page), true, "test setup invalid: badge should be hidden before the gesture");

      await page.evaluate((type) => {
        const event = type === "keydown" ? new KeyboardEvent(type) : new Event(type, { bubbles: true });
        document.dispatchEvent(event);
      }, gestureType);

      assert.equal(await isBadgeHidden(page), false, `expected a ${gestureType} to reveal the badge`);

      // Re-arms rather than disabling itself: nothing else happens, and the
      // exact same idle period hides it again.
      await page.clock.runFor(BADGE_AUTO_HIDE_MS - 500);
      assert.equal(await isBadgeHidden(page), false, "badge should still be visible just before the re-armed period elapses");
      await page.clock.runFor(1000);
      assert.equal(await isBadgeHidden(page), true, "expected the badge to auto-hide again after reappearing");
    } finally {
      await page.close();
    }
  });
}

test("mouse movement alone, with no click, does not reveal the badge", async () => {
  const page = await openPlayingPage(browser, baseUrl);
  try {
    await page.clock.runFor(BADGE_AUTO_HIDE_MS);
    assert.equal(await isBadgeHidden(page), true, "test setup invalid: badge should be hidden before moving the mouse");

    await page.mouse.move(50, 50);
    await page.mouse.move(120, 80);

    assert.equal(await isBadgeHidden(page), true, "mouse movement alone must not reveal the badge");
  } finally {
    await page.close();
  }
});

test("the badge stays visible for the entire duration the video is paused, with no countdown running", async () => {
  const page = await openPlayingPage(browser, baseUrl);
  try {
    await page.evaluate(() => window.__player.pauseVideo());
    assert.equal(await isBadgeHidden(page), false, "expected the badge visible immediately on pause");

    // Far beyond the idle period — if a countdown were still (wrongly)
    // running from before the pause, this would hide it.
    await page.clock.runFor(BADGE_AUTO_HIDE_MS * 3);
    assert.equal(await isBadgeHidden(page), false, "badge must stay visible for the whole paused duration, however long");
  } finally {
    await page.close();
  }
});

test("resuming playback immediately reveals the badge and restarts the idle countdown", async () => {
  const page = await openPlayingPage(browser, baseUrl);
  try {
    await page.evaluate(() => window.__player.pauseVideo());
    await page.clock.runFor(BADGE_AUTO_HIDE_MS * 2); // still paused — stays visible regardless

    await page.evaluate(() => window.__player.playVideo());
    assert.equal(await isBadgeHidden(page), false, "expected the badge visible immediately on resume");

    await page.clock.runFor(BADGE_AUTO_HIDE_MS - 500);
    assert.equal(await isBadgeHidden(page), false, "badge should still be visible just before the restarted countdown elapses");
    await page.clock.runFor(1000);
    assert.equal(await isBadgeHidden(page), true, "expected the badge to auto-hide once the restarted countdown elapses");
  } finally {
    await page.close();
  }
});

test("switching to a new channel reveals the badge with the new channel/title and restarts the countdown", async () => {
  const page = await openPlayingPage(browser, baseUrl);
  try {
    const initialChannel = await page.evaluate(() => document.getElementById("badge-name").textContent);

    await page.clock.runFor(BADGE_AUTO_HIDE_MS);
    assert.equal(await isBadgeHidden(page), true, "test setup invalid: badge should be hidden before switching channel");

    await page.click("#guide-toggle");
    const otherRow = page.locator(`.guide-row[data-channel]:not([data-channel="${initialChannel}"])`).first();
    const otherChannel = await otherRow.getAttribute("data-channel");
    await otherRow.click();

    assert.equal(await isBadgeHidden(page), false, "expected the badge visible immediately after switching channel");
    assert.equal(
      await page.evaluate(() => document.getElementById("badge-name").textContent),
      otherChannel,
      "expected the badge to show the newly-tuned channel's name"
    );

    await page.clock.runFor(BADGE_AUTO_HIDE_MS - 500);
    assert.equal(await isBadgeHidden(page), false, "badge should still be visible just before the restarted countdown elapses");
    await page.clock.runFor(1000);
    assert.equal(await isBadgeHidden(page), true, "expected the badge to auto-hide once the restarted countdown (from the switch) elapses");
  } finally {
    await page.close();
  }
});

test("the Go to Live control's visibility is unaffected by the badge auto-hiding or reappearing", async () => {
  const page = await openPlayingPage(browser, baseUrl);
  try {
    const goLiveVisibilityBefore = await page.locator("#go-live").evaluate((el) => ({
      hidden: el.hidden,
      hasIsHiddenClass: el.classList.contains("is-hidden"),
      display: getComputedStyle(el).display,
    }));

    await page.clock.runFor(BADGE_AUTO_HIDE_MS);
    assert.equal(await isBadgeHidden(page), true, "test setup invalid: badge should be hidden by now");

    const goLiveVisibilityAfter = await page.locator("#go-live").evaluate((el) => ({
      hidden: el.hidden,
      hasIsHiddenClass: el.classList.contains("is-hidden"),
      display: getComputedStyle(el).display,
    }));

    assert.deepEqual(
      goLiveVisibilityAfter,
      goLiveVisibilityBefore,
      "Go to Live's own visibility must be untouched by the Corner badge auto-hiding"
    );
    assert.equal(goLiveVisibilityAfter.hasIsHiddenClass, false, "Go to Live should never receive the badge's is-hidden class");
  } finally {
    await page.close();
  }
});

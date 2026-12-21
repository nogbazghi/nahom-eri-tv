// Guardrail for the Android TV Home screen (ticket #190, part of spec #187,
// replacing this file's own former Player-screen-only coverage — see
// ADR-0023 and ticket #189's prior version of this file). docs/androidtv.html
// is the hosted entry page the Android TV WebView wrapper loads, and — like
// docs/firetv.html / docs/webos.html / Tizen's tizen-entry.html before it
// (spec #98) — must never grow a Cast-to-TV sender UI, since the TV itself
// is already the destination device, not a sender. Follows the
// real-browser-load pattern those pages established (and ADR-0011's
// hidden-elements.test.js): asserts what actually renders, not a static
// HTML/text scan.
//
// Served over a local http:// origin (see startDocsServer below), not
// file:// — the Android WebView wrapper loads the real hosted HTTPS page
// (never a bundled local copy), the same constraint already confirmed for
// Tizen/webOS: a file:// origin blocks both the YouTube iframe embed and
// this same-origin fetch("data/videos.json") the Home screen's tiles depend
// on (see guide-panel-touch-scroll.test.js's comment on the same issue).
//
// Exercises ticket #190's own acceptance criteria in one file (the same
// "single browser test" pattern its own predecessor already used, spanning
// several `test()` blocks): group order, 2D grid navigation, a preview clip
// appearing/disappearing on focus, tile selection opening the Player screen
// tuned to the real channel, and Back (Escape) returning to Home — plus the
// carried-over no-Cast-surface guardrail.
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

// A minimal fake YT.Player, firing onReady on the next tick (never
// synchronously — see youtube-player-ready-race.test.js's comment on why
// that distinction matters) so tv-player.js's constructPlayer() resolves
// cleanly without ever reaching the real, cross-origin YouTube iframe.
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
        this.loadVideoById = function () { this._state = window.YT.PlayerState.PLAYING; };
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

// Every test's tile thumbnails/preview clips would otherwise hit the real
// i.ytimg.com/youtube.com network — routed to trivial fulfillments instead,
// the same no-real-YouTube-dependency philosophy as the iframe_api fake
// above, just for the two other real-network URLs this screen's tiles use.
async function routeTileMedia(page) {
  await page.route("https://i.ytimg.com/**", (route) =>
    route.fulfill({ contentType: "image/jpeg", body: Buffer.from([]) })
  );
  await page.route("https://www.youtube.com/embed/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>fake preview</title>" })
  );
}

// ADR-0028's Cloudflare Web Analytics beacon (docs/androidtv.html's own
// <script defer src="https://static.cloudflareinsights.com/beacon.min.js">)
// is unreachable from this sandboxed test run, same no-real-network-
// dependency reasoning as routeTileMedia above — stubbed to a trivial empty
// response so it neither fails (which `trackPageErrors` would catch) nor
// depends on whether this environment can actually reach Cloudflare's CDN.
async function routeWebAnalyticsBeacon(page) {
  await page.route("https://static.cloudflareinsights.com/beacon.min.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body: "" })
  );
}

async function gotoEntryPage(page) {
  await page.route("https://www.youtube.com/iframe_api", (route) =>
    route.fulfill({ contentType: "application/javascript", body: fakeIframeApiSource() })
  );
  await routeTileMedia(page);
  await routeWebAnalyticsBeacon(page);
  const response = await page.goto(`${baseUrl}/${ENTRY_PAGE}`, { waitUntil: "load" });
  // Guards every test below against a false pass off a missing/404 page —
  // an absent #cast-button proves nothing if the page itself never loaded.
  assert.ok(response && response.ok(), `expected ${ENTRY_PAGE} to actually be served (got ${response && response.status()})`);
  await page.waitForFunction(() => document.querySelectorAll("#tv-home-grid .tv-tile").length > 0, null, {
    timeout: 2000,
  });
}

function focusedChannel(page) {
  return page.evaluate(() => document.activeElement?.dataset?.channel ?? null);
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

test(`${ENTRY_PAGE} renders tile groups in order: Live events, then Favorites, then the full Channel list`, async () => {
  const page = await browser.newPage();
  try {
    const errors = trackPageErrors(page);

    // A real favorite, seeded the same way a viewer's own browsing would
    // persist one — before navigation, so tv-home.js's own readFavorites()
    // picks it up on load, same as favorites-ui.js's real contract.
    await page.addInitScript(() => {
      localStorage.setItem("eriTvFavorites", JSON.stringify(["Weddings"]));
    });

    // Real docs/data/videos.json has no currently-visible Live event at
    // any given moment this test happens to run — augmented (not replaced)
    // with one synthetic, always-visible entry so this group's presence
    // and position are deterministic, while schedules/videos stay real.
    await page.route(`${baseUrl}/data/videos.json`, async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      data.liveEvents = [
        {
          id: "live-event-fixture",
          displayName: "Fixture Live Event",
          title: "Fixture Live Event",
          scheduledStart: new Date().toISOString(),
        },
      ];
      await route.fulfill({ response, json: data });
    });

    await gotoEntryPage(page);
    await page.waitForFunction(
      () => document.querySelectorAll(".tv-group-heading").length === 3,
      null,
      { timeout: 2000 },
    );

    const headings = await page.evaluate(() =>
      Array.from(document.querySelectorAll(".tv-group-heading")).map((el) => el.textContent),
    );
    assert.deepEqual(headings, ["Live events", "Favorites", "Channels"]);

    const favoritesGroupChannels = await page.evaluate(() => {
      const headings = Array.from(document.querySelectorAll(".tv-group-heading"));
      const favoritesSection = headings.find((h) => h.textContent === "Favorites").closest(".tv-group");
      return Array.from(favoritesSection.querySelectorAll(".tv-tile")).map((t) => t.dataset.channel);
    });
    assert.deepEqual(favoritesGroupChannels, ["Weddings"]);

    assert.deepEqual(errors, [], "expected no console errors or page errors");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} moves focus through the 2D tile grid with the D-pad-equivalent arrow keys`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    // No tile has roving focus until the grid is first touched — same
    // "first press establishes a starting point" contract as createListNav.
    await page.keyboard.press("ArrowRight");
    const afterRight = await focusedChannel(page);
    assert.notEqual(afterRight, null, "expected ArrowRight to focus a tile");

    await page.keyboard.press("ArrowDown");
    const afterDown = await focusedChannel(page);
    assert.notEqual(afterDown, afterRight, "expected ArrowDown to move focus to a different tile");

    await page.keyboard.press("ArrowUp");
    const afterUp = await focusedChannel(page);
    assert.equal(afterUp, afterRight, "expected ArrowUp to undo the preceding ArrowDown");

    await page.keyboard.press("ArrowLeft");
    const afterLeft = await focusedChannel(page);
    assert.notEqual(afterLeft, afterUp, "expected ArrowLeft to move focus away from where ArrowRight landed");
  } finally {
    await page.close();
  }
});

// Regression guardrail: getColumnCount() derives the grid's column count
// from rendered layout (gridWidth/tileWidth), which must account for the
// grid's own column gap or it overcounts columns once enough accumulated
// gap width is involved — a viewport wide enough for many columns (a real
// 4K TV, not just this headless browser's default size) is exactly where
// that miscount would have put Up/Down one tile off from the column
// directly above/below. Checked geometrically (bounding boxes), not by
// re-deriving the column-count formula here too.
test(`${ENTRY_PAGE} ArrowDown/ArrowRight land on the tile directly below/right, even at a wide TV viewport`, async () => {
  const page = await browser.newPage({ viewport: { width: 3840, height: 2160 } });
  try {
    await gotoEntryPage(page);

    await page.keyboard.press("ArrowRight"); // establish initial focus
    const startBox = await page.evaluate(() => document.activeElement.getBoundingClientRect().toJSON());

    await page.keyboard.press("ArrowDown");
    const downBox = await page.evaluate(() => document.activeElement.getBoundingClientRect().toJSON());
    assert.ok(
      Math.abs(downBox.left - startBox.left) < 2,
      `expected ArrowDown to land directly below the same column (left ${startBox.left} vs ${downBox.left})`,
    );
    assert.ok(downBox.top > startBox.top, "expected ArrowDown to move to a lower row");

    await page.keyboard.press("ArrowRight");
    const rightBox = await page.evaluate(() => document.activeElement.getBoundingClientRect().toJSON());
    assert.ok(Math.abs(rightBox.top - downBox.top) < 2, "expected ArrowRight to stay in the same row");
    assert.ok(rightBox.left > downBox.left, "expected ArrowRight to move further right");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} shows a muted preview clip on focus, replacing the thumbnail, and removes it on blur`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    await page.keyboard.press("ArrowRight"); // focus the first tile
    const channel = await focusedChannel(page);
    assert.notEqual(channel, null, "test setup invalid: expected a tile to be focused");

    const tileSelector = `.tv-tile[data-channel="${channel}"]`;
    await page.waitForSelector(`${tileSelector} iframe.tv-tile-preview`, { timeout: 2000 });
    const previewSrc = await page.$eval(`${tileSelector} iframe.tv-tile-preview`, (el) => el.src);
    assert.ok(previewSrc.includes("mute=1"), "expected the preview clip to always be muted");
    assert.ok(previewSrc.includes("autoplay=1"), "expected the preview clip to autoplay");
    // The preview must agree with the Player screen on *where* in the video
    // it is, not just which video (spec #187's own decision) — asserting a
    // start= param exists at all is the regression guard for the actual bug
    // this caught: the embed URL previously had none, always restarting
    // every preview at 0:00 regardless of the real broadcast position.
    assert.match(previewSrc, /[?&]start=\d+/, "expected the preview clip to seek to the real broadcast offset");

    await page.keyboard.press("ArrowRight"); // move focus away
    await page.waitForFunction(
      (selector) => document.querySelector(`${selector} iframe.tv-tile-preview`) === null,
      tileSelector,
      { timeout: 2000 },
    );
  } finally {
    await page.close();
  }
});

// Ticket #221 (part of spec #220, ADR-0026): a long-press on a focused tile
// toggles its favorite status instead of opening the Player screen; a short
// press keeps opening it exactly as before.
test(`${ENTRY_PAGE} long-press on a tile toggles its favorited state instead of opening the Player screen; short-press still opens it`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    await page.keyboard.press("ArrowRight"); // focus the first tile
    const channel = await focusedChannel(page);
    assert.notEqual(channel, null, "test setup invalid: expected a tile to be focused");
    const tileSelector = `.tv-tile[data-channel="${channel}"]`;

    const before = await page.$eval(tileSelector, (el) => el.getAttribute("aria-label"));

    await page.keyboard.down("Enter");
    await page.waitForTimeout(700); // past the ~600ms long-press threshold
    await page.keyboard.up("Enter");

    const homeHiddenAfterLongPress = await page.evaluate(
      () => document.getElementById("tv-home-screen").hidden,
    );
    assert.equal(homeHiddenAfterLongPress, false, "expected a long-press to NOT open the Player screen");

    const afterLongPress = await page.$eval(tileSelector, (el) => el.getAttribute("aria-label"));
    assert.notEqual(afterLongPress, before, "expected the long-press to change the tile's aria-label");

    // Short press (quick down+up) on the same now-focused tile still opens
    // the Player screen, unchanged.
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await page.waitForFunction(() => document.getElementById("tv-player-screen").hidden === false, null, {
      timeout: 2000,
    });
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} holding a long-press well past the threshold toggles the favorite exactly once`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    await page.keyboard.press("ArrowRight");
    const channel = await focusedChannel(page);
    assert.notEqual(channel, null, "test setup invalid: expected a tile to be focused");
    const tileSelector = `.tv-tile[data-channel="${channel}"]`;
    const before = await page.$eval(tileSelector, (el) => el.getAttribute("aria-label"));

    await page.keyboard.down("Enter");
    await page.waitForTimeout(1500); // well past the ~600ms threshold, not just past it
    await page.keyboard.up("Enter");

    const after = await page.$eval(tileSelector, (el) => el.getAttribute("aria-label"));
    assert.notEqual(after, before, "expected exactly one toggle, not zero");

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("eriTvFavorites") ?? "[]"));
    assert.equal(
      stored.filter((name) => name === channel).length,
      1,
      "expected the channel to appear exactly once in storage, not toggled back off by a second firing",
    );
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} a long-press adds the tile to the Favorites section and keeps D-pad focus on it`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    // No pre-existing favorites — the Favorites section shouldn't exist yet.
    const headingsBefore = await page.evaluate(() =>
      Array.from(document.querySelectorAll(".tv-group-heading")).map((el) => el.textContent),
    );
    assert.ok(!headingsBefore.includes("Favorites"), "test setup invalid: expected no Favorites section yet");

    await page.keyboard.press("ArrowRight");
    const channel = await focusedChannel(page);
    assert.notEqual(channel, null, "test setup invalid: expected a tile to be focused");

    await page.keyboard.down("Enter");
    await page.waitForTimeout(700);
    await page.keyboard.up("Enter");

    await page.waitForFunction(
      () => Array.from(document.querySelectorAll(".tv-group-heading")).some((el) => el.textContent === "Favorites"),
      null,
      { timeout: 2000 },
    );

    const favoritesGroupChannels = await page.evaluate(() => {
      const heading = Array.from(document.querySelectorAll(".tv-group-heading")).find(
        (el) => el.textContent === "Favorites",
      );
      return Array.from(heading.closest(".tv-group").querySelectorAll(".tv-tile")).map((t) => t.dataset.channel);
    });
    assert.ok(favoritesGroupChannels.includes(channel), "expected the toggled channel in the new Favorites section");

    const refocusedChannel = await focusedChannel(page);
    assert.equal(refocusedChannel, channel, "expected D-pad focus to stay on the toggled channel's tile after the re-render");

    // The stable full-list copy, not the Favorites-section one that can
    // vanish on a later un-favorite — same reasoning app.js's own
    // onFavoriteToggled() already established.
    const refocusedInFavorites = await page.evaluate(
      () => document.activeElement.closest(".tv-group--favorites") !== null,
    );
    assert.equal(refocusedInFavorites, false, "expected focus on the full-list copy, not the Favorites-section one");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} a long-press on a Live event tile is a no-op`, async () => {
  const page = await browser.newPage();
  try {
    // Same synthetic always-visible Live event fixture as the group-order
    // test above, so this one is deterministic regardless of when it runs.
    await page.route(`${baseUrl}/data/videos.json`, async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      data.liveEvents = [
        {
          id: "live-event-fixture",
          displayName: "Fixture Live Event",
          title: "Fixture Live Event",
          scheduledStart: new Date().toISOString(),
        },
      ];
      await route.fulfill({ response, json: data });
    });
    await gotoEntryPage(page);
    await page.waitForFunction(() => document.querySelectorAll(".tv-group-heading").length >= 1, null, {
      timeout: 2000,
    });

    // renderHome()'s own initial focusWhere() already lands on index 0 (the
    // Live events group renders first) the moment the page loads, before any
    // key is pressed — no ArrowRight needed to get there.
    const focusedIsLiveEvent = await page.evaluate(
      () => document.activeElement?.closest(".tv-tile") !== null && document.activeElement?.dataset?.channel === undefined,
    );
    assert.ok(focusedIsLiveEvent, "test setup invalid: expected the Live event tile already focused on initial load");

    const storedBefore = await page.evaluate(() => localStorage.getItem("eriTvFavorites"));

    await page.keyboard.down("Enter");
    await page.waitForTimeout(700);
    await page.keyboard.up("Enter");

    const storedAfter = await page.evaluate(() => localStorage.getItem("eriTvFavorites"));
    assert.equal(storedAfter, storedBefore, "expected a long-press on a Live event tile to change nothing in storage");

    const homeHidden = await page.evaluate(() => document.getElementById("tv-home-screen").hidden);
    assert.equal(homeHidden, false, "expected the Home screen to still be showing (no Player screen opened either)");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} a mouse long-press (mousedown/mouseup) toggles the favorite the same way; a short click still opens the Player screen`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    const tile = page.locator(".tv-tile[data-channel]").first();
    const channel = await tile.evaluate((el) => el.dataset.channel);
    const before = await tile.evaluate((el) => el.getAttribute("aria-label"));

    await tile.hover();
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();

    const homeHiddenAfterLongPress = await page.evaluate(
      () => document.getElementById("tv-home-screen").hidden,
    );
    assert.equal(homeHiddenAfterLongPress, false, "expected a mouse long-press to NOT open the Player screen");

    const afterLongPress = await page.$eval(`.tv-tile[data-channel="${channel}"]`, (el) => el.getAttribute("aria-label"));
    assert.notEqual(afterLongPress, before, "expected the mouse long-press to change the tile's aria-label");

    // A short, normal click on the same (now re-rendered) tile still opens
    // the Player screen, unchanged.
    await page.locator(`.tv-tile[data-channel="${channel}"]`).first().click();
    await page.waitForFunction(() => document.getElementById("tv-player-screen").hidden === false, null, {
      timeout: 2000,
    });
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} opens the Player screen tuned to the selected channel, and Escape returns to Home`, async () => {
  const page = await browser.newPage();
  try {
    const errors = trackPageErrors(page);
    await gotoEntryPage(page);

    await page.keyboard.press("ArrowRight");
    const channel = await focusedChannel(page);
    assert.notEqual(channel, null, "test setup invalid: expected a tile to be focused");

    await page.keyboard.press("Enter");

    await page.waitForFunction(() => document.getElementById("tv-player-screen").hidden === false, null, {
      timeout: 2000,
    });
    const homeHiddenAfterOpen = await page.evaluate(() => document.getElementById("tv-home-screen").hidden);
    assert.equal(homeHiddenAfterOpen, true, "expected the Home screen to hide once the Player screen opens");

    await page.waitForFunction(
      () => document.getElementById("badge-name").textContent.trim() !== "",
      null,
      { timeout: 2000 },
    );
    const badgeName = await page.evaluate(() => document.getElementById("badge-name").textContent);
    assert.equal(badgeName, channel, "expected the Player screen to tune to the exact channel the tile selected");

    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.getElementById("tv-home-screen").hidden === false, null, {
      timeout: 2000,
    });
    const playerHiddenAfterEscape = await page.evaluate(() => document.getElementById("tv-player-screen").hidden);
    assert.equal(playerHiddenAfterEscape, true, "expected Escape to hide the Player screen");

    const refocusedChannel = await focusedChannel(page);
    assert.equal(refocusedChannel, channel, "expected returning to Home to refocus the tile that was opened");

    assert.deepEqual(errors, [], "expected no console errors or page errors");
  } finally {
    await page.close();
  }
});

// Ticket #196 (part of #195): the language toggle becomes a two-position
// switch, with the same two fixed labels always present regardless of which
// language is currently active — this is what makes them "fixed" rather
// than translated chrome text (data-i18n would swap them out).
test(`${ENTRY_PAGE} language switch shows both fixed labels, un-translated in either active language`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    const labels = await page.evaluate(() =>
      Array.from(document.querySelectorAll("#lang-toggle .lang-switch-label")).map((el) => el.textContent),
    );
    assert.deepEqual(labels, ["English", "ትግርኛ"]);

    await page.click("#lang-toggle");
    await page.waitForFunction(() => document.documentElement.lang === "ti", null, { timeout: 2000 });

    const labelsAfterSwitch = await page.evaluate(() =>
      Array.from(document.querySelectorAll("#lang-toggle .lang-switch-label")).map((el) => el.textContent),
    );
    assert.deepEqual(labelsAfterSwitch, ["English", "ትግርኛ"], "expected both labels to stay fixed after switching");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} activating the language switch flips aria-checked, its visual indicator, and <html lang>`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    const before = await page.evaluate(() => {
      const button = document.getElementById("lang-toggle");
      return {
        role: button.getAttribute("role"),
        checked: button.getAttribute("aria-checked"),
        lang: document.documentElement.lang,
        thumbLeft: document.querySelector(".lang-switch-thumb").getBoundingClientRect().left,
      };
    });
    assert.equal(before.role, "switch");
    assert.equal(before.checked, "false", "expected English (the default) to start unchecked");
    assert.equal(before.lang, "en");

    await page.click("#lang-toggle");
    await page.waitForFunction(() => document.documentElement.lang === "ti", null, { timeout: 2000 });
    await page.waitForTimeout(200); // let the thumb's CSS transition finish before measuring it

    const after = await page.evaluate(() => {
      const button = document.getElementById("lang-toggle");
      return {
        checked: button.getAttribute("aria-checked"),
        lang: document.documentElement.lang,
        thumbLeft: document.querySelector(".lang-switch-thumb").getBoundingClientRect().left,
      };
    });
    assert.equal(after.checked, "true");
    assert.equal(after.lang, "ti");
    assert.ok(
      after.thumbLeft > before.thumbLeft,
      `expected the visual indicator to move toward the Tigrinya label (before ${before.thumbLeft}, after ${after.thumbLeft})`,
    );
  } finally {
    await page.close();
  }
});

// ADR-0024: the language switch is its own one-item navigable region above
// the tile grid, not an item inside it.
test(`${ENTRY_PAGE} ArrowUp from the top tile row reaches the language switch; ArrowDown returns to the last-remembered tile; Left/Right there are no-ops`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    await page.keyboard.press("ArrowRight"); // establish focus on a top-row tile
    const topRowChannel = await focusedChannel(page);
    assert.notEqual(topRowChannel, null, "test setup invalid: expected a tile to be focused");

    await page.keyboard.press("ArrowUp");
    let focusedId = await page.evaluate(() => document.activeElement?.id ?? null);
    assert.equal(focusedId, "lang-toggle", "expected ArrowUp from the top row to focus the language switch");

    const langBeforeLeftRight = await page.evaluate(() => document.documentElement.lang);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowRight");
    focusedId = await page.evaluate(() => document.activeElement?.id ?? null);
    const langAfterLeftRight = await page.evaluate(() => document.documentElement.lang);
    assert.equal(focusedId, "lang-toggle", "expected Left/Right to leave focus on the switch");
    assert.equal(langAfterLeftRight, langBeforeLeftRight, "expected Left/Right to leave the language unchanged");

    await page.keyboard.press("ArrowDown");
    const refocusedChannel = await focusedChannel(page);
    assert.equal(
      refocusedChannel,
      topRowChannel,
      "expected ArrowDown from the switch to return focus to the last-remembered tile, not always the first",
    );
  } finally {
    await page.close();
  }
});

// Ticket #228 (part of spec #224): the Voice note control is a third
// navigable region, chained one further ArrowUp above the language switch
// (see tv-home.js's own ARROW_HANDLERS comment) — this only covers D-pad
// reachability/focus, not real microphone recording, which Playwright has no
// seam for (hand-verified instead, see android-tv/device-observations.md).
test(`${ENTRY_PAGE} ArrowUp from the language switch reaches the Voice note control; ArrowDown returns to the switch; Left/Right there are no-ops`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    await page.keyboard.press("ArrowRight"); // establish focus on a top-row tile
    await page.keyboard.press("ArrowUp"); // reach the language switch (existing ADR-0024 behavior)
    let focusedId = await page.evaluate(() => document.activeElement?.id ?? null);
    assert.equal(focusedId, "lang-toggle", "test setup invalid: expected the language switch focused first");

    await page.keyboard.press("ArrowUp");
    focusedId = await page.evaluate(() => document.activeElement?.id ?? null);
    assert.equal(focusedId, "tv-voice-note-control", "expected ArrowUp from the language switch to reach the Voice note control");

    await page.keyboard.press("ArrowLeft");
    focusedId = await page.evaluate(() => document.activeElement?.id ?? null);
    assert.equal(focusedId, "tv-voice-note-control", "expected ArrowLeft on the Voice note control to be a no-op");

    await page.keyboard.press("ArrowRight");
    focusedId = await page.evaluate(() => document.activeElement?.id ?? null);
    assert.equal(focusedId, "tv-voice-note-control", "expected ArrowRight on the Voice note control to be a no-op");

    await page.keyboard.press("ArrowDown");
    focusedId = await page.evaluate(() => document.activeElement?.id ?? null);
    assert.equal(focusedId, "lang-toggle", "expected ArrowDown from the Voice note control to return to the language switch");
  } finally {
    await page.close();
  }
});

// Confirms the existing tile-grid/language-switch navigation stays exactly
// as ticket #196 established it — the acceptance criterion that this new
// region must not disrupt it, not just that the new region itself works.
test(`${ENTRY_PAGE} the feedback control doesn't disrupt the tile grid's or language switch's existing D-pad navigation`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    await page.keyboard.press("ArrowRight");
    const topRowChannel = await focusedChannel(page);
    assert.notEqual(topRowChannel, null, "test setup invalid: expected a tile to be focused");

    await page.keyboard.press("ArrowUp");
    let focusedId = await page.evaluate(() => document.activeElement?.id ?? null);
    assert.equal(focusedId, "lang-toggle", "expected ArrowUp from the top row to still reach the language switch first");

    const langBeforeLeftRight = await page.evaluate(() => document.documentElement.lang);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowRight");
    focusedId = await page.evaluate(() => document.activeElement?.id ?? null);
    const langAfterLeftRight = await page.evaluate(() => document.documentElement.lang);
    assert.equal(focusedId, "lang-toggle", "expected Left/Right to still leave focus on the switch, unchanged");
    assert.equal(langAfterLeftRight, langBeforeLeftRight, "expected Left/Right to still leave the language unchanged");

    await page.keyboard.press("ArrowDown");
    const refocusedChannel = await focusedChannel(page);
    assert.equal(
      refocusedChannel,
      topRowChannel,
      "expected ArrowDown from the switch to still return focus to the last-remembered tile",
    );
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} is a fixed viewport at the page level, even though the Home screen's own tile grid may scroll`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    const { scrollHeight, clientHeight, bodyOverflow } = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      clientHeight: document.documentElement.clientHeight,
      bodyOverflow: getComputedStyle(document.body).overflow,
    }));
    assert.equal(bodyOverflow, "hidden", "expected <body> to have overflow:hidden regardless of which screen is showing");
    assert.ok(
      scrollHeight <= clientHeight,
      `expected no page-level scroll room (scrollHeight ${scrollHeight} > clientHeight ${clientHeight})`,
    );
  } finally {
    await page.close();
  }
});

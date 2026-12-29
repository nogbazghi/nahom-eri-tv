// Day view on the Android TV Home screen (ticket #267, part of spec #264):
// a read-only, per-channel listing of docs/schedule.js's dayViewEntries()
// output for today, opened from a new Day view control on each Channel
// tile. Follows androidtv-entry.test.js's own real-browser-load pattern
// (served over local http://, not file://) and its fake YT IFrame API/tile-
// media routing, so this file has no real youtube.com network dependency.
//
// dayViewEntries()'s own math (midnight/repeat/wraparound) is covered by
// docs/schedule.test.js (ticket #265) — this file only covers the Android
// TV UI wiring: the control's D-pad reachability, the overlay it opens, and
// non-interference with the tile's existing long-press-favorite/
// short-press-play gestures.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startDocsServer } from "./test-server.js";

const ENTRY_PAGE = "androidtv.html";

function fakeIframeApiSource() {
  return `
    window.YT = { PlayerState: {}, Player: function () {} };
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

async function routeTileMedia(page) {
  await page.route("https://i.ytimg.com/**", (route) =>
    route.fulfill({ contentType: "image/jpeg", body: Buffer.from([]) })
  );
  await page.route("https://www.youtube.com/embed/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>fake preview</title>" })
  );
}

async function routeWebAnalyticsBeacon(page) {
  await page.route("https://static.cloudflareinsights.com/beacon.min.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body: "" })
  );
}

// Augments (not replaces) the real lineup with one synthetic Channel that
// has no videos at all — isChannelAvailable() (docs/channel-availability.js)
// makes its tile aria-disabled (and so unreachable by D-pad/keyboard focus,
// same as every other unavailable channel), but its Day view control is
// still rendered and still directly clickable, the same way a mouse/touch
// viewer would reach it — exercising dayViewEntries()'s own empty-array
// path (total duration 0) without needing D-pad focus to get there.
async function routeFixtureLineup(page) {
  await page.route(`${baseUrl}/data/videos.json`, async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.schedules["Fixture Empty Day View Channel"] = { scheduleStart: new Date().toISOString() };
    stampApprovedAtFixture(data);
    await route.fulfill({ response, json: data });
  });
}

// Stamps approvedAt (ticket #277/#278, part of spec #274) onto two real
// fixture videos so this file's own badge tests don't depend on
// videos.json's actual, slowly-drifting content: Catholic's sole video
// (whose lineup repeats many times within a single day — see
// totalDuration()) gets a recent approvedAt, to cover both "shows the
// badge at all" and "shows it on every repeated occurrence, not just the
// first" in one channel; one of Kebire's videos gets a stale approvedAt,
// alongside its channel-mates' already-missing approvedAt, to cover both
// the "old" and "missing" no-badge cases together.
const RECENTLY_APPROVED_VIDEO_ID = "iVqanlGxwqU"; // Catholic's only video
const STALE_APPROVED_VIDEO_ID = "un4pHBAkIag"; // one of Kebire's videos
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function stampApprovedAtFixture(data) {
  const nowMs = Date.now();
  for (const video of data.videos) {
    if (video.id === RECENTLY_APPROVED_VIDEO_ID) {
      video.approvedAt = new Date(nowMs - ONE_DAY_MS).toISOString();
    } else if (video.id === STALE_APPROVED_VIDEO_ID) {
      video.approvedAt = new Date(nowMs - 30 * ONE_DAY_MS).toISOString();
    }
  }
}

async function gotoEntryPage(page) {
  await page.route("https://www.youtube.com/iframe_api", (route) =>
    route.fulfill({ contentType: "application/javascript", body: fakeIframeApiSource() })
  );
  await routeTileMedia(page);
  await routeWebAnalyticsBeacon(page);
  await routeFixtureLineup(page);
  const response = await page.goto(`${baseUrl}/${ENTRY_PAGE}`, { waitUntil: "load" });
  assert.ok(response && response.ok(), `expected ${ENTRY_PAGE} to actually be served (got ${response && response.status()})`);
  await page.waitForFunction(() => document.querySelectorAll("#tv-home-grid .tv-tile").length > 0, null, {
    timeout: 2000,
  });
}

function focusedChannel(page) {
  return page.evaluate(() => document.activeElement?.dataset?.channel ?? null);
}

function overlayHidden(page) {
  return page.evaluate(() => document.getElementById("tv-dayview-overlay").hidden);
}

test(`${ENTRY_PAGE} ArrowRight from a focused Channel tile reaches its own Day view control; ArrowLeft returns to the tile`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    // Already focused on load (renderHome()'s own initial focusWhere()).
    const channel = await focusedChannel(page);
    assert.notEqual(channel, null, "test setup invalid: expected a tile to be focused");

    await page.keyboard.press("ArrowRight");
    const focusedIsThisTilesControl = await page.evaluate((ch) => {
      const active = document.activeElement;
      if (!active || !active.classList.contains("tv-tile-dayview-control")) return false;
      const sibling = active.closest(".tv-tile-wrap")?.querySelector(".tv-tile");
      return sibling?.dataset?.channel === ch;
    }, channel);
    assert.ok(focusedIsThisTilesControl, "expected ArrowRight to focus this tile's own Day view control");

    // Already all the way right — a no-op, not a crash/stray focus move.
    await page.keyboard.press("ArrowRight");
    const stillOnControl = await page.evaluate(
      () => document.activeElement?.classList?.contains("tv-tile-dayview-control") ?? false,
    );
    assert.ok(stillOnControl, "expected a second ArrowRight on the control to be a no-op");

    await page.keyboard.press("ArrowLeft");
    const refocused = await focusedChannel(page);
    assert.equal(refocused, channel, "expected ArrowLeft to return focus to the originating tile");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} activating the Day view control opens a read-only list of today's entries, auto-scrolled to "now"`, async () => {
  const page = await browser.newPage();
  try {
    // Spies on scrollIntoView before any page script runs, so
    // openDayView()'s auto-scroll-to-now call (docs/tv-home.js) is
    // observable without depending on real layout/geometry.
    await page.addInitScript(() => {
      window.__scrolledClassNames = [];
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (...args) {
        window.__scrolledClassNames.push(this.className);
        return original.apply(this, args);
      };
    });
    await gotoEntryPage(page);

    const channel = await focusedChannel(page);
    assert.notEqual(channel, null, "test setup invalid: expected a tile to be focused");

    await page.keyboard.press("ArrowRight"); // reach this tile's Day view control
    await page.keyboard.press("Enter"); // activate it

    await page.waitForFunction(() => document.getElementById("tv-dayview-overlay").hidden === false, null, {
      timeout: 2000,
    });

    const heading = await page.evaluate(() => document.getElementById("tv-dayview-heading").textContent);
    assert.equal(heading, channel, "expected the overlay to name the channel it was opened for");

    const entryCount = await page.evaluate(
      () => document.querySelectorAll("#tv-dayview-list .tv-dayview-entry").length,
    );
    assert.ok(entryCount > 0, "expected at least one entry for an available channel's today");

    // Read-only — no per-entry tap action (spec #264's own decision).
    const anyEntryIsButton = await page.evaluate(() =>
      Array.from(document.querySelectorAll(".tv-dayview-entry")).some((el) => el.tagName === "BUTTON"),
    );
    assert.equal(anyEntryIsButton, false, "expected entries to be plain, non-interactive list items");

    const nowEntries = await page.evaluate(
      () => document.querySelectorAll(".tv-dayview-entry--now").length,
    );
    assert.equal(nowEntries, 1, "expected exactly one entry marked as now");

    const scrolledToNow = await page.evaluate(() =>
      window.__scrolledClassNames.some((className) => className.includes("tv-dayview-entry--now")),
    );
    assert.ok(scrolledToNow, "expected the \"now\" entry to be auto-scrolled into view on open");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} a channel with nothing scheduled shows the same "nothing scheduled" state as the row-based guide`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    // This fixture channel's tile is aria-disabled (zero videos) and so
    // unreachable by D-pad focus — its Day view control is clicked
    // directly instead, the same way a mouse/touch viewer would reach it.
    const control = page.locator('.tv-tile-dayview-control[aria-label^="Fixture Empty Day View Channel"]');
    await control.click();

    await page.waitForFunction(() => document.getElementById("tv-dayview-overlay").hidden === false, null, {
      timeout: 2000,
    });

    const listHidden = await page.evaluate(() => document.getElementById("tv-dayview-list").hidden);
    assert.equal(listHidden, true, "expected the entry list to be hidden for an empty day");

    const emptyHidden = await page.evaluate(() => document.getElementById("tv-dayview-empty").hidden);
    assert.equal(emptyHidden, false, "expected the \"nothing scheduled\" message to show");

    const emptyText = await page.evaluate(() => document.getElementById("tv-dayview-empty").textContent);
    assert.equal(emptyText, "Nothing scheduled", "expected the same copy the row-based guide's empty cells use");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} Escape closes the Day view and returns focus to the tile it was opened from`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    const channel = await focusedChannel(page);
    assert.notEqual(channel, null, "test setup invalid: expected a tile to be focused");

    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("tv-dayview-overlay").hidden === false, null, {
      timeout: 2000,
    });

    await page.keyboard.press("Escape");
    const hiddenAfterEscape = await overlayHidden(page);
    assert.equal(hiddenAfterEscape, true, "expected Escape to close the overlay");

    const refocused = await focusedChannel(page);
    assert.equal(refocused, channel, "expected Escape to return focus to the originating tile");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} clicking the close button also closes the Day view and returns focus to the originating tile`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    const channel = await focusedChannel(page);
    assert.notEqual(channel, null, "test setup invalid: expected a tile to be focused");

    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("tv-dayview-overlay").hidden === false, null, {
      timeout: 2000,
    });

    await page.click("#tv-dayview-close");
    const hiddenAfterClose = await overlayHidden(page);
    assert.equal(hiddenAfterClose, true, "expected the close button to close the overlay");

    const refocused = await focusedChannel(page);
    assert.equal(refocused, channel, "expected closing to return focus to the originating tile");
  } finally {
    await page.close();
  }
});

// Ticket #267's own acceptance criteria: the new control must not collide
// with the tile's existing long-press-favorite (ADR-0026) or
// short-press-open-Player gestures — same keyboard flows
// androidtv-entry.test.js's own long-press tests already cover, re-asserted
// here with the Day view control now present as the tile's sibling.
test(`${ENTRY_PAGE} the Day view control doesn't interfere with the tile's own long-press-favorite/short-press-play gestures`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    const channel = await focusedChannel(page);
    assert.notEqual(channel, null, "test setup invalid: expected a tile to be focused");
    const tileSelector = `.tv-tile[data-channel="${channel}"]`;
    const before = await page.$eval(tileSelector, (el) => el.getAttribute("aria-label"));

    await page.keyboard.down("Enter");
    await page.waitForTimeout(700); // past the ~600ms long-press threshold
    await page.keyboard.up("Enter");

    const homeHiddenAfterLongPress = await page.evaluate(() => document.getElementById("tv-home-screen").hidden);
    assert.equal(homeHiddenAfterLongPress, false, "expected the long-press to still NOT open the Player screen");

    const afterLongPress = await page.$eval(tileSelector, (el) => el.getAttribute("aria-label"));
    assert.notEqual(afterLongPress, before, "expected the long-press to still toggle the favorite");

    // Short press on the same tile still opens the Player screen, unchanged.
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await page.waitForFunction(() => document.getElementById("tv-player-screen").hidden === false, null, {
      timeout: 2000,
    });
  } finally {
    await page.close();
  }
});

// Ticket #280 (part of spec #274): covers the "New this week" badge for
// tv-home.js's own, independently duplicated renderDayViewEntries() —
// the Android TV Home rendering path. #279 (not part of this change)
// covers the same badge for the row-based Guide's day-view-ui.js.
test(`${ENTRY_PAGE} a Day view entry for a recently approved video shows the "New this week" badge, on every repeated occurrence`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    const control = page.locator('.tv-tile-dayview-control[aria-label^="Catholic"]');
    await control.click();

    await page.waitForFunction(() => document.getElementById("tv-dayview-overlay").hidden === false, null, {
      timeout: 2000,
    });

    const entryCount = await page.evaluate(
      () => document.querySelectorAll("#tv-dayview-list .tv-dayview-entry").length,
    );
    assert.ok(entryCount > 1, "test setup invalid: expected Catholic's single, short video to repeat within today");

    const badgeCount = await page.evaluate(
      () => document.querySelectorAll("#tv-dayview-list .tv-dayview-entry-new-badge").length,
    );
    assert.equal(badgeCount, entryCount, "expected every occurrence of the recently approved video to show the badge");

    const badgeText = await page.evaluate(
      () => document.querySelector("#tv-dayview-list .tv-dayview-entry-new-badge").textContent,
    );
    assert.equal(badgeText, "New this week");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} a Day view entry for a video with an old or missing approvedAt shows no "New this week" badge`, async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    const control = page.locator('.tv-tile-dayview-control[aria-label^="Kebire"]');
    await control.click();

    await page.waitForFunction(() => document.getElementById("tv-dayview-overlay").hidden === false, null, {
      timeout: 2000,
    });

    const entryCount = await page.evaluate(
      () => document.querySelectorAll("#tv-dayview-list .tv-dayview-entry").length,
    );
    assert.ok(entryCount > 0, "test setup invalid: expected at least one entry for Kebire's today");

    // Kebire mixes one video with a stale approvedAt and several with none at
    // all (the fixture's real, un-stamped default) — neither qualifies.
    const badgeCount = await page.evaluate(
      () => document.querySelectorAll("#tv-dayview-list .tv-dayview-entry-new-badge").length,
    );
    assert.equal(badgeCount, 0, "expected no badge for an old or missing approvedAt");
  } finally {
    await page.close();
  }
});

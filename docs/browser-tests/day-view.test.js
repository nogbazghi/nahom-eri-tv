// End-to-end coverage for the Day view (ticket #266, part of spec #264):
// app.js's own DOM wiring around day-view-ui.js's rendering and schedule.js's
// dayViewEntries(), neither of which a node --test unit test can exercise —
// a real row actually opening the panel, auto-scroll-to-now, the "nothing
// scheduled" state, close-returns-focus, and the ArrowRight-in/ArrowLeft-out
// keyboard path. Same fixed-fixture approach as guide-filter.test.js, for the
// same reason: real channel names/counts change often.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startDocsServer } from "./test-server.js";

// "Alpha Channel" has a real lineup to walk a day across; "Empty Channel" has
// none, for the "nothing scheduled" state. scheduleStart is set far enough
// in the past that "Alpha Channel"'s first video is airing right now, so
// auto-scroll-to-now has a predictable target: Math.floor(nowOffset / 600)
// video "a" (0-5min, 10-15min, ...), both 600s (10min) long so "now" always
// lands inside whichever of the two is currently playing — this test only
// asserts *an* entry is marked "now" and scrolled to, not which one, so the
// exact wall-clock alignment doesn't matter.
function fixtureLineup() {
  return {
    videos: [
      { id: "alpha-1", title: "Alpha Morning Show", duration: 600, channels: ["Alpha Channel"] },
      { id: "alpha-2", title: "Alpha Afternoon Show", duration: 600, channels: ["Alpha Channel"] },
    ],
    schedules: {
      "Alpha Channel": { scheduleStart: "2020-01-01T00:00:00.000Z" },
      "Empty Channel": { scheduleStart: "2020-01-01T00:00:00.000Z" },
    },
    liveEvents: [],
  };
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

async function openGuideWithFixture(page) {
  await page.route("**/data/videos.json", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(fixtureLineup()) })
  );
  await page.goto(`${baseUrl}/index.html`, { waitUntil: "load" });
  await page.click("#guide-toggle");
  await page.waitForSelector("#guide-rows > .guide-row[data-channel]");
}

function rowLocator(page, channelName) {
  return page.locator(`.guide-row[data-channel="${channelName}"]`);
}

test("clicking a Channel row's Day view control opens the panel listing its entries, auto-scrolled to the 'now' entry", async () => {
  const page = await browser.newPage();
  try {
    await openGuideWithFixture(page);

    await rowLocator(page, "Alpha Channel").locator(".day-view-toggle").click();

    assert.equal(await page.isHidden("#day-view-panel"), false);
    assert.equal(await page.textContent("#day-view-channel-name"), "Alpha Channel");
    const entryCount = await page.locator(".day-view-entry").count();
    assert.ok(entryCount > 0, "expected at least one rendered entry for a channel with a real lineup");

    const nowEntries = page.locator(".day-view-entry.now");
    assert.equal(await nowEntries.count(), 1, "exactly one entry should be marked as 'now'");
    assert.equal(
      await nowEntries.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const listRect = el.closest(".day-view-list").getBoundingClientRect();
        // scrollIntoView({block: "center"}) should land the entry within the
        // scrollable list's own viewport, not merely "somewhere in the DOM".
        return rect.top >= listRect.top - 1 && rect.bottom <= listRect.bottom + 1;
      }),
      true,
      "the 'now' entry should be scrolled into the list's visible area"
    );
  } finally {
    await page.close();
  }
});

test("a channel with nothing scheduled shows the 'nothing scheduled' state instead of a blank list", async () => {
  const page = await browser.newPage();
  try {
    await openGuideWithFixture(page);

    // force: true — Playwright's actionability check treats this button as
    // "not enabled" because its ancestor row carries aria-disabled="true"
    // (an unavailable channel's row, per buildChannelRow()), even though the
    // button itself has no `disabled` attribute and is functionally
    // clickable, deliberately, same as the Favorite toggle on the same kind
    // of row (see buildChannelRow()'s own comment on this).
    await rowLocator(page, "Empty Channel").locator(".day-view-toggle").click({ force: true });

    assert.equal(await page.isHidden("#day-view-panel"), false);
    assert.equal(await page.locator(".day-view-entry").count(), 0);
    assert.equal(await page.locator(".day-view-empty").count(), 1);
    assert.equal(await page.textContent(".day-view-empty"), "Nothing scheduled");
  } finally {
    await page.close();
  }
});

test("closing the Day view (via its close button) returns focus to the row it was opened from", async () => {
  const page = await browser.newPage();
  try {
    await openGuideWithFixture(page);

    await rowLocator(page, "Alpha Channel").locator(".day-view-toggle").click();
    await page.click("#day-view-close");

    assert.equal(await page.isHidden("#day-view-panel"), true);
    assert.equal(
      await page.evaluate(() => document.activeElement.dataset.channel),
      "Alpha Channel"
    );
  } finally {
    await page.close();
  }
});

test("Escape while the Day view is open closes it and returns focus to the row, without closing the whole guide", async () => {
  const page = await browser.newPage();
  try {
    await openGuideWithFixture(page);

    await rowLocator(page, "Alpha Channel").locator(".day-view-toggle").click();
    await page.keyboard.press("Escape");

    assert.equal(await page.isHidden("#day-view-panel"), true);
    assert.equal(await page.isHidden("#guide-panel"), false, "Escape should close only the Day view, not the whole guide");
    assert.equal(
      await page.evaluate(() => document.activeElement.dataset.channel),
      "Alpha Channel"
    );
  } finally {
    await page.close();
  }
});

test("ArrowRight from a focused Channel row moves focus to its Day view control; ArrowLeft moves focus back to the row", async () => {
  const page = await browser.newPage();
  try {
    await openGuideWithFixture(page);

    await rowLocator(page, "Alpha Channel").focus();
    await page.keyboard.press("ArrowRight");

    assert.equal(
      await page.evaluate(() => document.activeElement.classList.contains("day-view-toggle")),
      true,
      "ArrowRight should move focus onto the focused row's Day view control"
    );

    await page.keyboard.press("ArrowLeft");
    assert.equal(
      await page.evaluate(() => document.activeElement.dataset.channel),
      "Alpha Channel",
      "ArrowLeft should move focus back to the row"
    );
  } finally {
    await page.close();
  }
});

test("ArrowDown on a focused Day view control returns focus to its own row, rather than jumping past it to the next row", async () => {
  const page = await browser.newPage();
  try {
    await openGuideWithFixture(page);

    await rowLocator(page, "Alpha Channel").focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");

    assert.equal(
      await page.evaluate(() => document.activeElement.dataset.channel),
      "Alpha Channel",
      "ArrowDown from the control should land back on its own row, not guideNav's next row"
    );
  } finally {
    await page.close();
  }
});

test("Backspace ('Back') on a focused Day view control returns focus to the row without opening the panel", async () => {
  const page = await browser.newPage();
  try {
    await openGuideWithFixture(page);

    await rowLocator(page, "Alpha Channel").focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Backspace");

    assert.equal(await page.isHidden("#day-view-panel"), true, "Back on the control, before it opens the panel, shouldn't open it");
    assert.equal(
      await page.evaluate(() => document.activeElement.dataset.channel),
      "Alpha Channel"
    );
  } finally {
    await page.close();
  }
});

test("Enter on a focused Day view control opens the panel", async () => {
  const page = await browser.newPage();
  try {
    await openGuideWithFixture(page);

    await rowLocator(page, "Alpha Channel").focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");

    assert.equal(await page.isHidden("#day-view-panel"), false);
    assert.equal(await page.textContent("#day-view-channel-name"), "Alpha Channel");
  } finally {
    await page.close();
  }
});

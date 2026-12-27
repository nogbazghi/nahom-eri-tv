// End-to-end coverage for the Channel filter (ticket #261, part of spec
// #248): app.js's own DOM wiring around docs/guide-filter.js's pure
// matching, which guide-filter.test.js already covers in isolation. This
// file only exercises what that unit test can't: real rows actually
// appearing/disappearing in the live guide, the clear button/Escape/close
// reset paths, and that Live events/Favorites stay untouched.
//
// data/videos.json is intercepted with a small fixed fixture rather than
// the real, actively-curated one — real channel names/counts change often
// (see docs/agents's curation notes), and this test needs to name exact
// channels to assert against.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startDocsServer } from "./test-server.js";

const CHANNEL_NAMES = ["Alpha Channel", "Beta Channel", "Gamma Network"];

function fixtureLineup() {
  const schedules = {};
  const videos = [];
  for (const name of CHANNEL_NAMES) {
    schedules[name] = { scheduleStart: "2026-01-01T00:00:00.000Z" };
    // One video per channel so every row renders available (not
    // aria-disabled) and so guideNav — which skips aria-disabled rows
    // entirely — has something real to focus (ticket #262, part of spec
    // #248).
    videos.push({ id: `${name}-1`, title: `${name} video`, duration: 600, channels: [name] });
  }
  return {
    videos,
    schedules,
    liveEvents: [
      {
        id: "live1",
        displayName: "Live Wedding",
        title: "Live Wedding — Live",
        channel: "Alpha Channel",
        scheduledStart: new Date().toISOString(),
      },
    ],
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

async function openGuideWithFixture(page, { favorites = [] } = {}) {
  await page.addInitScript((favs) => {
    localStorage.setItem("eriTvFavorites", JSON.stringify(favs));
  }, favorites);
  await page.route("**/data/videos.json", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(fixtureLineup()) })
  );
  await page.goto(`${baseUrl}/index.html`, { waitUntil: "load" });
  await page.click("#guide-toggle");
  await page.waitForSelector("#guide-rows > .guide-row[data-channel]");
}

function channelListNames(page) {
  return page.$$eval("#guide-rows > .guide-row[data-channel] .guide-chan .name", (els) =>
    els.map((el) => el.textContent)
  );
}

function favoritesNames(page) {
  return page.$$eval(".guide-favorites .guide-row[data-channel] .guide-chan .name", (els) =>
    els.map((el) => el.textContent)
  );
}

test("typing filters the Channel list section's rows, case-insensitively, by substring", async () => {
  const page = await browser.newPage();
  try {
    await openGuideWithFixture(page);

    await page.fill("#guide-filter-input", "alpha");
    assert.deepEqual(await channelListNames(page), ["Alpha Channel"]);

    await page.fill("#guide-filter-input", "NET");
    assert.deepEqual(await channelListNames(page), ["Gamma Network"]);
  } finally {
    await page.close();
  }
});

test("Live events and Favorites sections are untouched by the Channel filter", async () => {
  const page = await browser.newPage();
  try {
    await openGuideWithFixture(page, { favorites: ["Beta Channel"] });

    await page.fill("#guide-filter-input", "alpha");

    assert.deepEqual(await channelListNames(page), ["Alpha Channel"]);
    assert.deepEqual(await favoritesNames(page), ["Beta Channel"]);
    assert.equal(
      await page.locator("#guide-rows > .guide-row[data-live-event-video-id]").count(),
      1,
      "the Live event row should still be rendered regardless of the Channel filter query"
    );
  } finally {
    await page.close();
  }
});

test("the clear button restores the full Channel list and empties the input", async () => {
  const page = await browser.newPage();
  try {
    await openGuideWithFixture(page);

    await page.fill("#guide-filter-input", "alpha");
    assert.deepEqual(await channelListNames(page), ["Alpha Channel"]);
    assert.equal(await page.isHidden("#guide-filter-clear"), false);

    await page.click("#guide-filter-clear");

    assert.equal(await page.inputValue("#guide-filter-input"), "");
    assert.deepEqual(await channelListNames(page), CHANNEL_NAMES);
    assert.equal(await page.isHidden("#guide-filter-clear"), true);
  } finally {
    await page.close();
  }
});

test("Escape while the filter input is focused clears the filter without closing the guide", async () => {
  const page = await browser.newPage();
  try {
    await openGuideWithFixture(page);

    await page.fill("#guide-filter-input", "alpha");
    await page.locator("#guide-filter-input").press("Escape");

    assert.equal(await page.inputValue("#guide-filter-input"), "");
    assert.deepEqual(await channelListNames(page), CHANNEL_NAMES);
    assert.equal(await page.isHidden("#guide-panel"), false, "Escape in the filter input should not close the guide");
  } finally {
    await page.close();
  }
});

test("a 'No channels match' message appears when the query matches nothing, and disappears once it matches again", async () => {
  const page = await browser.newPage();
  try {
    await openGuideWithFixture(page);

    assert.equal(await page.isHidden("#guide-filter-empty"), true);

    await page.fill("#guide-filter-input", "zzz-no-match");
    assert.equal(await page.isHidden("#guide-filter-empty"), false);
    assert.deepEqual(await channelListNames(page), []);

    await page.fill("#guide-filter-input", "alpha");
    assert.equal(await page.isHidden("#guide-filter-empty"), true);
  } finally {
    await page.close();
  }
});

test("Down-arrow and Enter from the filter input hand focus to the first visible matching row", async () => {
  const page = await browser.newPage();
  try {
    await openGuideWithFixture(page);
    await page.fill("#guide-filter-input", "Channel"); // matches Alpha Channel, Beta Channel — not Gamma Network

    await page.locator("#guide-filter-input").press("ArrowDown");
    assert.equal(
      await page.evaluate(() => document.activeElement.dataset.channel),
      "Alpha Channel"
    );

    await page.locator("#guide-filter-input").focus();
    await page.locator("#guide-filter-input").press("Enter");
    assert.equal(
      await page.evaluate(() => document.activeElement.dataset.channel),
      "Alpha Channel"
    );
  } finally {
    await page.close();
  }
});

test("typing further moves focus off a row the new query just hid, onto the first still-visible match", async () => {
  const page = await browser.newPage();
  try {
    await openGuideWithFixture(page);
    await page.fill("#guide-filter-input", "Channel"); // matches Alpha Channel, Beta Channel
    await page.locator("#guide-filter-input").press("ArrowDown");
    assert.equal(
      await page.evaluate(() => document.activeElement.dataset.channel),
      "Alpha Channel"
    );

    await page.fill("#guide-filter-input", "Beta"); // hides Alpha Channel, the currently-focused row

    assert.deepEqual(await channelListNames(page), ["Beta Channel"]);
    assert.equal(
      await page.evaluate(() => document.activeElement.dataset.channel),
      "Beta Channel",
      "focus should move to the first still-visible matching row rather than vanish"
    );
  } finally {
    await page.close();
  }
});

test("Down-arrow does nothing, and a focused row's disappearance leaves focus alone, when the query matches no channels", async () => {
  const page = await browser.newPage();
  try {
    await openGuideWithFixture(page, { favorites: ["Beta Channel"] });
    await page.fill("#guide-filter-input", "Alpha");
    await page.locator("#guide-filter-input").press("ArrowDown");
    assert.equal(
      await page.evaluate(() => document.activeElement.dataset.channel),
      "Alpha Channel"
    );

    await page.fill("#guide-filter-input", "zzz-no-match");

    assert.deepEqual(await channelListNames(page), []);
    assert.equal(
      await page.evaluate(() => document.activeElement && document.activeElement.closest(".guide-favorites") !== null),
      false,
      "focus should never land on the Favorites section's copy as a fallback for an empty Channel list section"
    );

    await page.locator("#guide-filter-input").focus();
    await page.locator("#guide-filter-input").press("ArrowDown");
    assert.equal(
      await page.evaluate(() => document.activeElement.id),
      "guide-filter-input",
      "ArrowDown should leave focus in the input when no Channel list row is available to hand off to"
    );
  } finally {
    await page.close();
  }
});

test("the filter resets to empty when the guide closes, and stays reset on reopen", async () => {
  const page = await browser.newPage();
  try {
    await openGuideWithFixture(page);

    await page.fill("#guide-filter-input", "alpha");
    assert.deepEqual(await channelListNames(page), ["Alpha Channel"]);

    await page.click("#guide-toggle"); // close
    await page.click("#guide-toggle"); // reopen
    await page.waitForSelector("#guide-rows > .guide-row[data-channel]");

    assert.equal(await page.inputValue("#guide-filter-input"), "");
    assert.deepEqual(await channelListNames(page), CHANNEL_NAMES);
  } finally {
    await page.close();
  }
});

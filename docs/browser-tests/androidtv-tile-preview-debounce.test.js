// Regression guardrail for the Android TV Home screen's "choppy tile
// navigation" bug: diagnosed by driving real D-pad input against the real
// YouTube preview embed and measuring main-thread longtasks/dropped frames
// (see tv-home.js's PREVIEW_DEBOUNCE_MS comment). Root cause was timing, not
// rendering, so this test can't assert on jank directly (device/CPU
// dependent, would be flaky in CI) — it instead asserts the actual lever
// that caused it: PREVIEW_DEBOUNCE_MS must be long enough that continuous
// browsing (D-pad presses at a normal "glance, then move on" cadence) never
// bootstraps the real preview embed, while a genuine pause still does.
//
// Follows androidtv-entry.test.js's own real-browser-load pattern (served
// over local http://, not file:// — same fetch("data/videos.json")/iframe
// constraint) and its fake YT IFrame API / tile-media routing, so this test
// has no real youtube.com network dependency and stays fast/deterministic.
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

async function gotoEntryPage(page) {
  await page.route("https://www.youtube.com/iframe_api", (route) =>
    route.fulfill({ contentType: "application/javascript", body: fakeIframeApiSource() })
  );
  await page.route("https://i.ytimg.com/**", (route) =>
    route.fulfill({ contentType: "image/jpeg", body: Buffer.from([]) })
  );
  await page.route("https://www.youtube.com/embed/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>fake preview</title>" })
  );
  const response = await page.goto(`${baseUrl}/${ENTRY_PAGE}`, { waitUntil: "load" });
  assert.ok(response && response.ok(), `expected ${ENTRY_PAGE} to actually be served (got ${response && response.status()})`);
  await page.waitForFunction(() => document.querySelectorAll("#tv-home-grid .tv-tile").length > 0, null, {
    timeout: 2000,
  });
}

// A real viewer scanning the grid pauses on each tile only briefly before
// moving to the next one — nowhere near a deliberate "stop and look" pause.
// This is comfortably inside normal browsing cadence and, before the fix,
// comfortably past the old 200ms debounce too.
const CONTINUOUS_BROWSE_PACE_MS = 300;

test("continuous D-pad browsing never bootstraps the real preview embed mid-walk", async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("ArrowRight");
      await page.waitForTimeout(CONTINUOUS_BROWSE_PACE_MS);
      const previewCount = await page.evaluate(
        () => document.querySelectorAll(".tv-tile-preview").length,
      );
      assert.equal(
        previewCount,
        0,
        `expected no preview embed while still actively browsing (tile ${i}), but found ${previewCount}`,
      );
    }
  } finally {
    await page.close();
  }
});

test("a genuine pause (no further input) still starts the preview embed", async () => {
  const page = await browser.newPage();
  try {
    await gotoEntryPage(page);

    await page.keyboard.press("ArrowRight");
    await page.waitForSelector(".tv-tile-preview", { timeout: 2000 });
  } finally {
    await page.close();
  }
});

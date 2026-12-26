// Drives the real suggest.html page (ticket #258, part of #255) in a real
// browser: the seams a pure node:test can't reach — actual form submission,
// actual fetch calls, actual rendered honeypot visibility/tab order. Mirrors
// autoplay-gesture-unlock.test.js's ephemeral-static-server pattern, since
// suggest-form-ui.js is a `type="module"` script Chromium won't load over
// `file://`. Both network calls (data/active-channels.json, the Worker's
// /suggest endpoint) are intercepted so this test is fast, deterministic,
// and never touches the real deployed Worker.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const DOCS_DIR = path.resolve(fileURLToPath(import.meta.url), "../..");
// Chromium enforces strict MIME-type checking on stylesheets — without an
// explicit ".css" entry here, style.css gets served as
// application/octet-stream (the fallback below) and is silently never
// applied, which looked like every CSS rule in this test simply not
// existing (position/clip computed to their default "auto") until this
// was tracked down.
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

const FIXTURE_CHANNELS = ["History", "Weddings"];
const SUGGEST_URL = "https://nahom-eri-tv-watch-counter.nogbazghi.workers.dev/suggest";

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

async function openSuggestPage(browser, { workerStatus = 200 } = {}) {
  const page = await browser.newPage();
  const workerCalls = [];
  await page.route("**/data/active-channels.json", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify({ channels: FIXTURE_CHANNELS }) }),
  );
  await page.route(SUGGEST_URL, (route) => {
    workerCalls.push(route.request().postDataJSON());
    route.fulfill({ status: workerStatus, contentType: "application/json", body: "{}" });
  });
  await page.goto(`${baseUrl}/suggest.html`, { waitUntil: "load" });
  // +1: the static placeholder option stays in place (never cleared), so a
  // visitor who doesn't touch the select can't silently submit against
  // whichever channel happened to load first.
  await page.waitForFunction(
    (count) => document.getElementById("suggest-channel").options.length === count,
    FIXTURE_CHANNELS.length + 1,
  );
  return { page, workerCalls };
}

test("the channel select lists the placeholder followed by exactly the active channels the page fetched", async () => {
  const { page } = await openSuggestPage(browser);
  try {
    const optionValues = await page.$$eval("#suggest-channel option", (opts) => opts.map((o) => o.value));
    assert.deepEqual(optionValues, ["", ...FIXTURE_CHANNELS]);

    const placeholderSelected = await page.$eval("#suggest-channel", (el) => el.value === "");
    assert.ok(placeholderSelected, "the placeholder should remain selected until the visitor picks a channel");
  } finally {
    await page.close();
  }
});

test("a non-YouTube URL shows the validation error and makes no request to the Worker", async () => {
  const { page, workerCalls } = await openSuggestPage(browser);
  try {
    await page.selectOption("#suggest-channel", FIXTURE_CHANNELS[0]);
    await page.fill("#suggest-url", "https://example.com/not-a-youtube-link");
    await page.click("#suggest-submit");

    const statusText = await page.textContent("#suggest-status");
    assert.match(statusText, /doesn't look like a YouTube link/i);
    assert.equal(workerCalls.length, 0, "a malformed URL must never reach the Worker");
  } finally {
    await page.close();
  }
});

test("a well-formed submission shows the generic success message and posts the right payload", async () => {
  const { page, workerCalls } = await openSuggestPage(browser, { workerStatus: 200 });
  try {
    await page.selectOption("#suggest-channel", "History");
    await page.fill("#suggest-url", "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    await page.fill("#suggest-note", "great documentary");
    await page.click("#suggest-submit");

    await page.waitForFunction(() => !document.getElementById("suggest-status").hidden);
    const statusText = await page.textContent("#suggest-status");
    assert.match(statusText, /we'll take a look/i);

    assert.equal(workerCalls.length, 1);
    assert.equal(workerCalls[0].channelKey, "History");
    assert.equal(workerCalls[0].videoUrl, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    assert.equal(workerCalls[0].note, "great documentary");
    assert.equal(workerCalls[0].honeypot, "");
  } finally {
    await page.close();
  }
});

test("a backend failure shows the honest error message, distinct from success", async () => {
  const { page } = await openSuggestPage(browser, { workerStatus: 502 });
  try {
    await page.selectOption("#suggest-channel", FIXTURE_CHANNELS[0]);
    await page.fill("#suggest-url", "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    await page.click("#suggest-submit");

    await page.waitForFunction(() => !document.getElementById("suggest-status").hidden);
    const statusText = await page.textContent("#suggest-status");
    assert.match(statusText, /something went wrong/i);
  } finally {
    await page.close();
  }
});

test("the honeypot field is present in the DOM but not visible or reachable by tab order", async () => {
  const { page } = await openSuggestPage(browser);
  try {
    const honeypot = await page.$("#suggest-website");
    assert.ok(honeypot, "the honeypot field should exist in the DOM for a bot to find");

    const tabIndex = await honeypot.evaluate((el) => el.tabIndex);
    assert.equal(tabIndex, -1, "the honeypot must not be reachable by Tab order");

    // The honeypot is wrapped in a .visually-hidden ancestor that clips to
    // a zero-area rect — neither a bounding-box check on the input itself
    // nor Playwright's own isVisible() heuristic notices ancestor `clip`
    // (confirmed: isVisible() reports true here despite nothing being
    // painted), so this checks the actual rendered style directly instead,
    // same approach hidden-elements.test.js takes for the [hidden] rule.
    const clipStyle = await honeypot.evaluate((el) => getComputedStyle(el.closest(".visually-hidden")).clip);
    assert.match(
      clipStyle,
      /rect\(0px,?\s*0px,?\s*0px,?\s*0px\)/,
      `expected the honeypot's .visually-hidden ancestor to be clipped to zero area, got clip: "${clipStyle}"`,
    );
  } finally {
    await page.close();
  }
});

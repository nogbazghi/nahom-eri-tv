// Guardrail for the phone/web Feedback form (ticket #227, part of spec
// #224): docs/feedback.html + docs/feedback-ui.js. worker/feedback.js (its
// own ticket #225) isn't deployed anywhere live in this sandbox, and its
// response is ALWAYS 204 on every outcome by design (see
// worker/README-feedback.md) — so this suite mocks the Worker's endpoint
// via page.route(), the same pattern androidtv-entry.test.js already
// established for the YouTube iframe/thumbnail fakes, rather than needing a
// live deployed backend (spec #224's own Testing Decisions).
//
// Served over a local http:// origin, not file:// — feedback-ui.js's own
// fetch() POST and this test's document.referrer assertions both depend on
// a real origin, same constraint androidtv-entry.test.js's own file header
// already documents for same-origin fetch()/iframe embeds.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const DOCS_DIR = path.resolve(fileURLToPath(import.meta.url), "../..");
const ENTRY_PAGE = "feedback.html";
const FEEDBACK_ENDPOINT_PATTERN = "https://nahom-eri-tv-feedback.nogbazghi.workers.dev/feedback";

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

async function gotoEntryPage(page) {
  const response = await page.goto(`${baseUrl}/${ENTRY_PAGE}`, { waitUntil: "load" });
  assert.ok(response && response.ok(), `expected ${ENTRY_PAGE} to actually be served (got ${response && response.status()})`);
}

test(`${ENTRY_PAGE} submits the right payload (no email) and shows a success state on a mocked 204`, async () => {
  const page = await browser.newPage();
  try {
    const errors = trackPageErrors(page);
    let capturedRequest = null;
    await page.route(FEEDBACK_ENDPOINT_PATTERN, (route) => {
      capturedRequest = { method: route.request().method(), body: route.request().postDataJSON() };
      route.fulfill({ status: 204 });
    });

    await gotoEntryPage(page);
    await page.fill("#feedback-text", "Love the Weddings channel!");
    await page.click("#feedback-submit");

    await page.waitForFunction(() => document.getElementById("feedback-status").hidden === false, null, { timeout: 2000 });

    assert.ok(capturedRequest, "expected the mocked /feedback endpoint to receive a request");
    assert.equal(capturedRequest.method, "POST");
    assert.deepEqual(capturedRequest.body, {
      text: "Love the Weddings channel!",
      platform: "web",
      context: "feedback.html",
    });
    assert.equal("contactEmail" in capturedRequest.body, false, "expected no contactEmail key when the field was left blank");

    const statusText = await page.textContent("#feedback-status");
    assert.equal(statusText, "Thanks for your feedback!");
    const statusClass = await page.getAttribute("#feedback-status", "class");
    assert.ok(statusClass.includes("feedback-status--success"));

    assert.deepEqual(errors, [], "expected no console errors or page errors");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} includes a trimmed contactEmail in the payload when the optional field is filled in`, async () => {
  const page = await browser.newPage();
  try {
    let capturedBody = null;
    await page.route(FEEDBACK_ENDPOINT_PATTERN, (route) => {
      capturedBody = route.request().postDataJSON();
      route.fulfill({ status: 204 });
    });

    await gotoEntryPage(page);
    await page.fill("#feedback-text", "Please reply if you can");
    await page.fill("#feedback-email", "  viewer@example.com  ");
    await page.click("#feedback-submit");

    await page.waitForFunction(() => document.getElementById("feedback-status").hidden === false, null, { timeout: 2000 });

    assert.equal(capturedBody.contactEmail, "viewer@example.com");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} auto-attaches the referring page as context, not just this page's own name`, async () => {
  const page = await browser.newPage();
  try {
    let capturedBody = null;
    await page.route(FEEDBACK_ENDPOINT_PATTERN, (route) => {
      capturedBody = route.request().postDataJSON();
      route.fulfill({ status: 204 });
    });

    await page.goto(`${baseUrl}/index.html`, { waitUntil: "load" });
    await page.click('a[href="feedback.html"]');
    await page.waitForURL(`${baseUrl}/feedback.html`);

    await page.fill("#feedback-text", "Found via the nav link");
    await page.click("#feedback-submit");
    await page.waitForFunction(() => document.getElementById("feedback-status").hidden === false, null, { timeout: 2000 });

    assert.equal(capturedBody.context, "index.html");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} shows a failure state the viewer can retry when the request itself fails (network error)`, async () => {
  const page = await browser.newPage();
  try {
    await page.route(FEEDBACK_ENDPOINT_PATTERN, (route) => route.abort("failed"));

    await gotoEntryPage(page);
    await page.fill("#feedback-text", "Does this ever get through?");
    await page.click("#feedback-submit");

    await page.waitForFunction(() => document.getElementById("feedback-status").hidden === false, null, { timeout: 2000 });

    const statusText = await page.textContent("#feedback-status");
    assert.equal(statusText, "Something went wrong sending your feedback. Check your connection and try again.");
    const statusClass = await page.getAttribute("#feedback-status", "class");
    assert.ok(statusClass.includes("feedback-status--error"));

    // The viewer's typed text must survive a failed submission so they can
    // retry without retyping it (spec #224 user story 22).
    const textValue = await page.inputValue("#feedback-text");
    assert.equal(textValue, "Does this ever get through?");

    const submitDisabled = await page.getAttribute("#feedback-submit", "disabled");
    assert.equal(submitDisabled, null, "expected the submit control to be usable again after a failure, to allow retrying");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} shows a validation error and never calls the Worker when submitted with empty text`, async () => {
  const page = await browser.newPage();
  try {
    let requestCount = 0;
    await page.route(FEEDBACK_ENDPOINT_PATTERN, (route) => {
      requestCount += 1;
      route.fulfill({ status: 204 });
    });

    await gotoEntryPage(page);
    // Remove the native `required` constraint so the click actually reaches
    // this app's own submit handler instead of being blocked by the
    // browser's built-in form validation — the point of this test is this
    // app's own canSubmitFeedback() gate, not the browser's.
    await page.evaluate(() => document.getElementById("feedback-text").removeAttribute("required"));
    await page.click("#feedback-submit");

    await page.waitForFunction(() => document.getElementById("feedback-status").hidden === false, null, { timeout: 2000 });

    const statusText = await page.textContent("#feedback-status");
    assert.equal(statusText, "Please write some feedback before sending.");
    assert.equal(requestCount, 0, "expected no request to the Worker for empty feedback text");
  } finally {
    await page.close();
  }
});

test(`${ENTRY_PAGE} has a Feedback link in index.html's, about.html's, and privacy.html's nav`, async () => {
  for (const sourcePage of ["index.html", "about.html", "privacy.html"]) {
    const page = await browser.newPage();
    try {
      const response = await page.goto(`${baseUrl}/${sourcePage}`, { waitUntil: "load" });
      assert.ok(response && response.ok(), `expected ${sourcePage} to actually be served`);
      const href = await page.getAttribute('.site-nav a[href="feedback.html"]', "href");
      assert.equal(href, "feedback.html", `expected ${sourcePage}'s nav to link to feedback.html`);
    } finally {
      await page.close();
    }
  }
});

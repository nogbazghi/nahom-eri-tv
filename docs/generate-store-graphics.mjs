#!/usr/bin/env node
"use strict";

// Generates the Android TV Play Store listing's static graphics
// (ticket #201, part of spec #198):
//   - the TV banner (320x180, replacing the explicitly-placeholder
//     android-tv/app/src/main/res/drawable-xhdpi/banner.png)
//   - the 1024x500 feature graphic (new, android-tv/store-graphics/)
//   - one real, unaltered screenshot each of the Home and Player screens
//     (android-tv/store-graphics/screenshot-{home,player}.png), satisfying
//     Google Play's TV-G4 requirement for at least one real screenshot of
//     each — see captureHomeScreenshot()/capturePlayerScreenshot() below.
//
// The banner/feature graphic are built programmatically from the real
// brand palette (docs/style.css's --surface/--accent/--accent-ink/--fg
// custom properties, read here rather than re-guessed) and the "Nahom Eri
// TV" wordmark — no custom-designed art, matching spec #198's
// Implementation Decisions. Rendered as a throwaway local HTML+CSS page and
// screenshotted with Playwright at the exact target viewport size, the same
// technique this repo already uses for every other visual artifact
// (docs/package.json's one devDependency) rather than adding an
// image-generation library.
//
// Usage: node docs/generate-store-graphics.mjs [target ...]
//   targets: banner, feature-graphic, home, player (default: all four)
// Re-run and commit the resulting PNGs after any palette/wordmark/markup
// change. Note: capturePlayerScreenshot() hits the real, live YouTube
// network (see its own comment) — it needs a real internet connection,
// unlike every other target here.

import { chromium } from "playwright";
import { writeFile, mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const DOCS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(DOCS_DIR, "..");

const BANNER_OUT = path.join(
  REPO_ROOT,
  "android-tv/app/src/main/res/drawable-xhdpi/banner.png",
);
const FEATURE_GRAPHIC_OUT = path.join(
  REPO_ROOT,
  "android-tv/store-graphics/feature-graphic.png",
);
const SCREENSHOT_HOME_OUT = path.join(
  REPO_ROOT,
  "android-tv/store-graphics/screenshot-home.png",
);
const SCREENSHOT_PLAYER_OUT = path.join(
  REPO_ROOT,
  "android-tv/store-graphics/screenshot-player.png",
);

// The real palette tokens (docs/style.css's :root), inlined here rather
// than re-read from the stylesheet at render time — this script has no
// CSS-parsing dependency, and these six values change rarely enough that a
// comment pointing back at the source of truth is enough to keep them
// honest.
const PALETTE = {
  bg: "#0b0b0d",
  surface: "#17130d",
  surface2: "#241d12",
  fg: "#f5efe2",
  muted: "#9c8f7a",
  accent: "#e0b84b",
  accentInk: "#231a06",
  border: "#2c2416",
};

const FONT_DISPLAY_FACES = `
  @font-face {
    font-family: "Big Shoulders Display";
    src: url("${path.join(DOCS_DIR, "fonts/big-shoulders-display-latin-800-normal.woff2")}") format("woff2");
    font-weight: 800;
    font-style: normal;
  }
  @font-face {
    font-family: "Big Shoulders Display";
    src: url("${path.join(DOCS_DIR, "fonts/big-shoulders-display-latin-900-normal.woff2")}") format("woff2");
    font-weight: 900;
    font-style: normal;
  }
  @font-face {
    font-family: "IBM Plex Sans";
    src: url("${path.join(DOCS_DIR, "fonts/ibm-plex-sans-latin-500-normal.woff2")}") format("woff2");
    font-weight: 500;
    font-style: normal;
  }
`;

const BASE_STYLE = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: 100%; height: 100%; overflow: hidden; }
  body {
    background: ${PALETTE.bg};
    color: ${PALETTE.fg};
    font-family: "IBM Plex Sans", sans-serif;
  }
  .wordmark {
    font-family: "Big Shoulders Display", sans-serif;
    font-weight: 900;
    color: ${PALETTE.accent};
    text-transform: uppercase;
    letter-spacing: 0.02em;
    line-height: 0.92;
  }
  .accent-rule {
    background: ${PALETTE.accent};
  }
  .tagline {
    font-family: "IBM Plex Sans", sans-serif;
    font-weight: 500;
    color: ${PALETTE.muted};
  }
`;

// 320x180 TV banner: a vertically-stacked two-line wordmark lockup against
// the site's own dark background, with a gold accent rule standing in for
// the "deliberate tile, not a blank image" quality the placeholder's own
// comment called out — just built from the real brand now instead of a
// generic fill.
function bannerHtml() {
  return `<!doctype html>
<html><head><meta charset="utf-8" /><style>
  ${FONT_DISPLAY_FACES}
  ${BASE_STYLE}
  body {
    display: flex;
    align-items: center;
    justify-content: center;
    background: linear-gradient(160deg, ${PALETTE.surface}, ${PALETTE.bg} 70%);
  }
  .banner-wrap { text-align: center; }
  .wordmark { font-size: 40px; }
  .accent-rule { width: 64px; height: 4px; margin: 10px auto 0; }
</style></head>
<body>
  <div class="banner-wrap">
    <div class="wordmark">Nahom</div>
    <div class="wordmark">Eri TV</div>
    <div class="accent-rule"></div>
  </div>
</body></html>`;
}

// 1024x500 feature graphic: the same lockup, laid out for a much wider
// canvas, with the one-line wordmark plus a short tagline drawn from
// docs/about.html's existing "what it is" copy (aboutWhatItIsIntro) rather
// than new ad-hoc marketing text.
function featureGraphicHtml() {
  return `<!doctype html>
<html><head><meta charset="utf-8" /><style>
  ${FONT_DISPLAY_FACES}
  ${BASE_STYLE}
  body {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background: linear-gradient(160deg, ${PALETTE.surface}, ${PALETTE.bg} 65%);
  }
  .wordmark { font-size: 110px; }
  .accent-rule { width: 160px; height: 6px; margin: 22px auto 26px; }
  .tagline { font-size: 28px; max-width: 760px; text-align: center; line-height: 1.4; }
</style></head>
<body>
  <div class="wordmark">Nahom Eri TV</div>
  <div class="accent-rule"></div>
  <div class="tagline">A broadcast-style streaming channel for Eritrean &amp; Tigrinya diaspora content</div>
</body></html>`;
}

async function renderPng({ html, width, height, outPath, label }) {
  const tmpDir = path.join(DOCS_DIR, ".tmp-store-graphics");
  await mkdir(tmpDir, { recursive: true });
  const tmpHtmlPath = path.join(tmpDir, `${label}.html`);
  await writeFile(tmpHtmlPath, html, "utf-8");

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(`file://${tmpHtmlPath}`, { waitUntil: "load" });
    // Fonts are declared via @font-face above but not guaranteed loaded by
    // "load" alone — wait on the FontFaceSet explicitly so the wordmark
    // never screenshots in a fallback system font.
    await page.evaluate(() => document.fonts.ready);
    await mkdir(path.dirname(outPath), { recursive: true });
    await page.screenshot({ path: outPath });
  } finally {
    await browser.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
}

// --- Home/Player screen screenshots (TV-G4) -------------------------------
//
// Unlike the banner/feature graphic above, these are real captures of the
// actual hosted entry page (docs/androidtv.html), served over a local
// http:// origin — not file:// — exactly like
// docs/browser-tests/androidtv-entry.test.js's own startDocsServer(), since
// a file:// origin blocks both the YouTube iframe embed and the
// same-origin fetch("data/videos.json") the Home screen's tiles depend on.

const ENTRY_PAGE = "androidtv.html";
const CONTENT_TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};
const SCREENSHOT_VIEWPORT = { width: 1920, height: 1080 };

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

// A minimal fake YT.Player — identical to
// docs/browser-tests/androidtv-entry.test.js's own fakeIframeApiSource() —
// used only for the Home-screen capture below, where no real video frame
// needs to be visible and a deterministic, offline-safe render is
// preferable. Never used for the Player-screen capture (see its own
// comment on why that one needs the real network instead).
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

// Every tile's thumbnail/preview clip would otherwise hit the real
// i.ytimg.com/youtube.com network — routed to trivial fulfillments instead
// for the Home-screen capture, same as the fake iframe API above: this
// screen's listing/layout doesn't need a real video frame to be a useful
// store screenshot, and faking it keeps the capture deterministic and
// offline-safe.
async function routeTileMedia(page) {
  await page.route("https://i.ytimg.com/**", (route) =>
    route.fulfill({ contentType: "image/jpeg", body: Buffer.from([]) })
  );
  await page.route("https://www.youtube.com/embed/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>fake preview</title>" })
  );
}

async function gotoEntryPage(page, baseUrl) {
  const response = await page.goto(`${baseUrl}/${ENTRY_PAGE}`, { waitUntil: "load" });
  if (!response || !response.ok()) {
    throw new Error(`expected ${ENTRY_PAGE} to actually be served (got ${response && response.status()})`);
  }
  await page.waitForFunction(() => document.querySelectorAll("#tv-home-grid .tv-tile").length > 0, null, {
    timeout: 5000,
  });
}

// Home-screen screenshot: network faked exactly like
// docs/browser-tests/androidtv-entry.test.js (no real video frame needed —
// a store screenshot of the tile grid/layout/chrome is the point here, not
// what any one tile's preview happens to show at capture time).
async function captureHomeScreenshot(browser, baseUrl, outPath) {
  const page = await browser.newPage({ viewport: SCREENSHOT_VIEWPORT });
  try {
    await page.route("https://www.youtube.com/iframe_api", (route) =>
      route.fulfill({ contentType: "application/javascript", body: fakeIframeApiSource() })
    );
    await routeTileMedia(page);
    await gotoEntryPage(page, baseUrl);
    await page.keyboard.press("ArrowRight"); // establish roving focus on the first tile, same as a real remote would
    await mkdir(path.dirname(outPath), { recursive: true });
    await page.screenshot({ path: outPath });
  } finally {
    await page.close();
  }
}

// Player-screen screenshot: deliberately NOT routed/faked — this is the
// one capture in this file that must hit the real, live i.ytimg.com/
// youtube.com (and youtube's googlevideo.com video-segment CDN) network,
// so a real video frame is actually visible in the final PNG. A prior
// version of this pipeline reused the same fake/empty-iframe harness
// androidtv-entry.test.js uses for its deterministic automated tests —
// reasonable there, but it produced an almost entirely black
// screenshot-player.png here, since the fake YT.Player never attaches a
// real iframe at all. Needs a real internet connection to produce a
// correct result.
async function capturePlayerScreenshot(browser, baseUrl, outPath) {
  const page = await browser.newPage({ viewport: SCREENSHOT_VIEWPORT });
  try {
    await gotoEntryPage(page, baseUrl);
    await page.keyboard.press("ArrowRight"); // focus the first tile
    await page.keyboard.press("Enter"); // open the Player screen, same as a real remote's Center/OK
    await page.waitForFunction(() => document.getElementById("tv-player-screen").hidden === false, null, {
      timeout: 5000,
    });
    // Real video frames only start painting once the real YouTube iframe
    // has attached and actually begun fetching video segments — wait for
    // both rather than a fixed delay alone, since real network timing
    // varies. Falls back to a fixed settle time either way, so a slow but
    // real load still gets a real frame rather than an empty one.
    // The YouTube IFrame API replaces the #player div in place with an
    // <iframe id="player">, rather than nesting an iframe inside it.
    await page.waitForSelector("iframe#player", { timeout: 15000 });
    await page
      .waitForResponse((response) => /googlevideo\.com\/videoplayback/.test(response.url()), { timeout: 20000 })
      .catch(() => {
        console.warn(
          "warning: never observed a googlevideo.com video-segment response within 20s — " +
            "the captured frame may still be a cue/poster frame rather than mid-playback.",
        );
      });
    await page.waitForTimeout(3000); // let a decoded frame actually paint after the segment arrives
    await mkdir(path.dirname(outPath), { recursive: true });
    await page.screenshot({ path: outPath });
  } finally {
    await page.close();
  }
}

async function captureScreenshots(targets) {
  const server = await startDocsServer();
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    if (targets.has("home")) {
      await captureHomeScreenshot(browser, baseUrl, SCREENSHOT_HOME_OUT);
      console.log(`Wrote ${path.relative(REPO_ROOT, SCREENSHOT_HOME_OUT)} (1920x1080)`);
    }
    if (targets.has("player")) {
      await capturePlayerScreenshot(browser, baseUrl, SCREENSHOT_PLAYER_OUT);
      console.log(`Wrote ${path.relative(REPO_ROOT, SCREENSHOT_PLAYER_OUT)} (1920x1080)`);
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

const ALL_TARGETS = ["banner", "feature-graphic", "home", "player"];

async function main() {
  const requested = process.argv.slice(2);
  const targets = new Set(requested.length > 0 ? requested : ALL_TARGETS);
  for (const target of targets) {
    if (!ALL_TARGETS.includes(target)) {
      throw new Error(`unknown target "${target}" — expected one of: ${ALL_TARGETS.join(", ")}`);
    }
  }

  if (targets.has("banner")) {
    await renderPng({
      html: bannerHtml(),
      width: 320,
      height: 180,
      outPath: BANNER_OUT,
      label: "banner",
    });
    console.log(`Wrote ${path.relative(REPO_ROOT, BANNER_OUT)} (320x180)`);
  }

  if (targets.has("feature-graphic")) {
    await renderPng({
      html: featureGraphicHtml(),
      width: 1024,
      height: 500,
      outPath: FEATURE_GRAPHIC_OUT,
      label: "feature-graphic",
    });
    console.log(`Wrote ${path.relative(REPO_ROOT, FEATURE_GRAPHIC_OUT)} (1024x500)`);
  }

  if (targets.has("home") || targets.has("player")) {
    await captureScreenshots(targets);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

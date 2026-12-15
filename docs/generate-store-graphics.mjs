#!/usr/bin/env node
"use strict";

// Generates the Android TV Play Store listing's two static graphics
// (ticket #201, part of spec #198):
//   - the TV banner (320x180, replacing the explicitly-placeholder
//     android-tv/app/src/main/res/drawable-xhdpi/banner.png)
//   - the 1024x500 feature graphic (new, android-tv/store-graphics/)
//
// Built programmatically from the real brand palette (docs/style.css's
// --surface/--accent/--accent-ink/--fg custom properties, read here rather
// than re-guessed) and the "Nahom Eri TV" wordmark — no custom-designed art,
// matching spec #198's Implementation Decisions. Rendered as a throwaway
// local HTML+CSS page and screenshotted with Playwright at the exact target
// viewport size, the same technique this repo already uses for every other
// visual artifact (docs/package.json's one devDependency) rather than
// adding an image-generation library.
//
// Usage: node docs/generate-store-graphics.js
// Re-run and commit the resulting PNGs after any palette/wordmark change.

import { chromium } from "playwright";
import { writeFile, mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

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

async function main() {
  await renderPng({
    html: bannerHtml(),
    width: 320,
    height: 180,
    outPath: BANNER_OUT,
    label: "banner",
  });
  console.log(`Wrote ${path.relative(REPO_ROOT, BANNER_OUT)} (320x180)`);

  await renderPng({
    html: featureGraphicHtml(),
    width: 1024,
    height: 500,
    outPath: FEATURE_GRAPHIC_OUT,
    label: "feature-graphic",
  });
  console.log(`Wrote ${path.relative(REPO_ROOT, FEATURE_GRAPHIC_OUT)} (1024x500)`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

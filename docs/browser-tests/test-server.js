// Shared ephemeral static file server for Playwright browser tests (retro
// follow-up, 2026-12). Extracted after this exact boilerplate was
// independently duplicated across six browser-tests files — three of them
// (autoplay-gesture-unlock, youtube-player-stall-fallback,
// youtube-player-ready-race) missing a ".css" entry in CONTENT_TYPES, which
// silently blocks the stylesheet from applying (Chromium enforces strict
// MIME-type checking on stylesheets) rather than erroring. A test that
// never needed CSS to actually render never noticed; docs/suggest.html's
// honeypot-visibility test did, and the fix belongs here once, not in every
// file that didn't happen to need it yet.
//
// `type="module"` scripts (app.js, suggest-form-ui.js, etc.) won't load over
// `file://` in Chromium, so any test exercising one needs a real origin —
// this gives each test its own ephemeral one for its lifetime, not a
// project-level dev server.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const DOCS_DIR = path.resolve(fileURLToPath(import.meta.url), "../..");

const CONTENT_TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".css": "text/css",
};

export function startDocsServer() {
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

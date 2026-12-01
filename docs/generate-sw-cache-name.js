#!/usr/bin/env node
"use strict";

// Derives sw.js's CACHE_NAME from the content of every shell-asset file
// (ADR-0020, ticket #171). CACHE_NAME must only ever be produced by this
// script — never hand-edited — so that changing a shell asset without
// regenerating it is caught by CI instead of silently shipping a stale
// shell (the #164/#168 incident).
//
// Usage:
//   node docs/generate-sw-cache-name.js           # check mode: exits non-zero on mismatch
//   node docs/generate-sw-cache-name.js --write   # rewrites sw.js's CACHE_NAME in place
//
// Re-run this (in --write mode) and commit the result after any change to
// a shell-asset file or to shell-assets.json itself — mirrors
// worker/generate_channels.py's role for worker/channels.generated.js.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SHELL_ASSETS_PATH = fileURLToPath(
  new URL("./shell-assets.json", import.meta.url),
);
const SW_PATH = fileURLToPath(new URL("./sw.js", import.meta.url));

const CACHE_NAME_LINE_PATTERN = /^const CACHE_NAME = "eri-tv-shell-([^"]+)";$/m;

/**
 * Pure function: hashes an ordered list of { path, contents } entries
 * (contents as a string or Buffer) into one deterministic hex digest.
 * Sensitive to any entry's path or contents, and to the entries' order —
 * reordering shell-assets.json changes the result just as editing a file's
 * bytes does.
 */
export function computeShellHash(entries) {
  const hash = createHash("sha256");
  for (const { path, contents } of entries) {
    hash.update(path);
    hash.update("\0");
    hash.update(contents);
    hash.update("\0");
  }
  return hash.digest("hex").slice(0, 16);
}

/**
 * Reads the real shell-asset list and every listed file's current bytes off
 * disk, in the same { path, contents } shape computeShellHash expects.
 */
export function readShellAssetEntries() {
  const shellAssets = JSON.parse(readFileSync(SHELL_ASSETS_PATH, "utf8"));
  return shellAssets.map((assetPath) => {
    // "./" precaches the root URL, which the server resolves to index.html's
    // bytes — so its content input is index.html's own file contents.
    const diskPath = assetPath === "./" ? "index.html" : assetPath;
    return {
      path: assetPath,
      contents: readFileSync(fileURLToPath(new URL(diskPath, import.meta.url))),
    };
  });
}

export function computeCacheName() {
  return `eri-tv-shell-${computeShellHash(readShellAssetEntries())}`;
}

export function readCommittedCacheName() {
  const swSource = readFileSync(SW_PATH, "utf8");
  const match = swSource.match(CACHE_NAME_LINE_PATTERN);
  if (!match) {
    throw new Error(
      `sw.js does not contain a CACHE_NAME in the eri-tv-shell-<hash> form (looked for ${CACHE_NAME_LINE_PATTERN})`,
    );
  }
  return `eri-tv-shell-${match[1]}`;
}

function writeCacheName(cacheName) {
  const swSource = readFileSync(SW_PATH, "utf8");
  if (!CACHE_NAME_LINE_PATTERN.test(swSource)) {
    throw new Error(
      `sw.js does not contain a CACHE_NAME in the eri-tv-shell-<hash> form (looked for ${CACHE_NAME_LINE_PATTERN})`,
    );
  }
  const updated = swSource.replace(
    CACHE_NAME_LINE_PATTERN,
    `const CACHE_NAME = "${cacheName}";`,
  );
  writeFileSync(SW_PATH, updated);
}

function main() {
  const write = process.argv.includes("--write");
  const freshCacheName = computeCacheName();

  if (write) {
    writeCacheName(freshCacheName);
    console.log(`Wrote CACHE_NAME = "${freshCacheName}" to docs/sw.js`);
    return;
  }

  const committedCacheName = readCommittedCacheName();
  if (committedCacheName !== freshCacheName) {
    console.error(
      `docs/sw.js's CACHE_NAME is stale.\n` +
        `  committed: ${committedCacheName}\n` +
        `  expected:  ${freshCacheName}\n` +
        `Run \`node docs/generate-sw-cache-name.js --write\` and commit the result.`,
    );
    process.exitCode = 1;
    return;
  }

  console.log(`docs/sw.js's CACHE_NAME is up to date (${committedCacheName}).`);
}

// Only run the CLI when this file is executed directly (e.g. `node
// docs/generate-sw-cache-name.js`), not when imported by the test suite.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}

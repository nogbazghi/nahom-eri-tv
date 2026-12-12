import { test } from "node:test";
import assert from "node:assert/strict";

import {
  computeShellHash,
  computeCacheName,
  readCommittedCacheName,
} from "./generate-sw-cache-name.js";

test("computeShellHash: is deterministic for the same entries", () => {
  const entries = [
    { path: "index.html", contents: "<html>hello</html>" },
    { path: "app.js", contents: "console.log('hi');" },
  ];

  assert.equal(computeShellHash(entries), computeShellHash(entries));
});

test("computeShellHash: changing one entry's contents changes the hash", () => {
  const before = [
    { path: "index.html", contents: "<html>hello</html>" },
    { path: "app.js", contents: "console.log('hi');" },
  ];
  const after = [
    { path: "index.html", contents: "<html>hello</html>" },
    { path: "app.js", contents: "console.log('bye');" },
  ];

  assert.notEqual(computeShellHash(before), computeShellHash(after));
});

test("computeShellHash: leaving every entry's contents untouched keeps the hash stable", () => {
  const entries = [
    { path: "index.html", contents: "<html>hello</html>" },
    { path: "app.js", contents: "console.log('hi');" },
  ];
  const unchangedCopy = [
    { path: "index.html", contents: "<html>hello</html>" },
    { path: "app.js", contents: "console.log('hi');" },
  ];

  assert.equal(computeShellHash(entries), computeShellHash(unchangedCopy));
});

// CI staleness gate: recompute the hash from the REAL, currently-committed
// shell-asset files (via the module's own file-reading helper, so this test
// can never drift from what --write actually does) and assert it matches
// the CACHE_NAME actually committed in sw.js. If this fails, someone changed
// a shell asset (or shell-assets.json) without re-running
// `node docs/generate-sw-cache-name.js --write` and committing the result.
test("CI staleness gate: sw.js's committed CACHE_NAME matches a freshly computed hash of the real shell assets", () => {
  const freshCacheName = computeCacheName();
  const committedCacheName = readCommittedCacheName();

  assert.equal(
    committedCacheName,
    freshCacheName,
    "CACHE_NAME in docs/sw.js is stale — run `node docs/generate-sw-cache-name.js --write` and commit the result",
  );
});

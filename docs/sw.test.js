import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

// Ticket #170: SHELL_ASSETS moves out of sw.js into docs/shell-assets.json,
// and the install handler fetches + parses it instead of using an inline
// array. This is the independent, hand-copied source of truth for "the
// paths that used to be SHELL_ASSETS" — it must NOT be derived from either
// file under test, or the test could pass by construction.
const EXPECTED_SHELL_ASSETS = [
  "./",
  "index.html",
  "about.html",
  "privacy.html",
  "suggest.html",
  "feedback.html",
  "style.css",
  "app.js",
  "lineup-data.js",
  "lineup-loader.js",
  "guide-sections.js",
  "guide-filter.js",
  "cast-sender.js",
  "cast-protocol.js",
  "offline-message.js",
  "nav.js",
  "safe-storage.js",
  "feedback.js",
  "feedback-ui.js",
  "ios-install-hint.js",
  "ios-install-hint-ui.js",
  "suggest-form.js",
  "suggest-form-ui.js",
  "i18n.js",
  "i18n-ui.js",
  "i18n/strings.en.js",
  "i18n/strings.ti.js",
  "manifest.webmanifest",
  "fonts/ibm-plex-sans-latin-400-normal.woff2",
  "fonts/ibm-plex-sans-latin-500-normal.woff2",
  "fonts/ibm-plex-sans-latin-600-normal.woff2",
  "fonts/ibm-plex-sans-latin-700-normal.woff2",
  "fonts/ibm-plex-mono-latin-400-normal.woff2",
  "fonts/ibm-plex-mono-latin-500-normal.woff2",
  "fonts/ibm-plex-mono-latin-600-normal.woff2",
  "fonts/big-shoulders-display-latin-700-normal.woff2",
  "fonts/big-shoulders-display-latin-800-normal.woff2",
  "fonts/big-shoulders-display-latin-900-normal.woff2",
  "fonts/noto-sans-ethiopic-ethiopic-400-normal.woff2",
  "fonts/noto-sans-ethiopic-ethiopic-600-normal.woff2",
  "fonts/noto-sans-ethiopic-ethiopic-700-normal.woff2",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-512-maskable.png",
  "icons/apple-touch-icon.png",
  "icons/favicon-32.png",
  "icons/favicon-16.png",
];

const SW_PATH = fileURLToPath(new URL("./sw.js", import.meta.url));
const SHELL_ASSETS_PATH = fileURLToPath(
  new URL("./shell-assets.json", import.meta.url),
);

function readShellAssetsFile() {
  return JSON.parse(readFileSync(SHELL_ASSETS_PATH, "utf8"));
}

// Loads sw.js (a classic, non-module script) into a sandboxed context with
// fake self/caches/fetch, so both its install and fetch handlers can be
// exercised through their real public seam: dispatching the real
// ExtendableEvents. shellAssetsResponse feeds both the install handler's own
// fetch("shell-assets.json") and the fetch handler's shellAssetPathsPromise
// (ADR-0022) — every cache starts empty (a cache miss / nothing precached
// yet), mirroring a fresh visit, so the latter always falls through to a
// real fetch() too, same as the install handler's own.
function loadServiceWorker({ shellAssetsResponse = readShellAssetsFile() } = {}) {
  const listeners = new Map();
  const cacheStore = new Map();
  const fetchCalls = [];
  const cachePutCalls = [];

  function fakeCache(name) {
    if (!cacheStore.has(name)) {
      cacheStore.set(name, []);
    }
    return {
      async addAll(requests) {
        cacheStore.get(name).push(...requests);
      },
      async put(request) {
        cachePutCalls.push(String(request.url));
      },
      async match() {
        return undefined;
      },
    };
  }

  const caches = {
    async open(name) {
      return fakeCache(name);
    },
    async keys() {
      return [...cacheStore.keys()];
    },
    async delete() {
      return true;
    },
    async match() {
      return undefined;
    },
  };

  async function fakeFetch(resource) {
    const url = String(resource.url ?? resource);
    fetchCalls.push(url);
    if (url.includes("shell-assets.json")) {
      return {
        ok: true,
        async json() {
          return shellAssetsResponse;
        },
      };
    }
    return {
      ok: true,
      clone() {
        return this;
      },
    };
  }

  const selfTarget = {
    addEventListener(type, listener) {
      const existing = listeners.get(type) || [];
      existing.push(listener);
      listeners.set(type, existing);
    },
    skipWaiting() {},
    location: new URL("https://example.test/"),
    clients: { claim: async () => {} },
  };

  const context = vm.createContext({
    self: selfTarget,
    caches,
    fetch: fakeFetch,
    URL,
    console,
  });

  vm.runInContext(readFileSync(SW_PATH, "utf8"), context, {
    filename: SW_PATH,
  });

  async function dispatchInstall() {
    const waitUntilPromises = [];
    const event = {
      waitUntil(promise) {
        waitUntilPromises.push(promise);
      },
    };
    for (const listener of listeners.get("install") || []) {
      listener(event);
    }
    await Promise.all(waitUntilPromises);
  }

  async function dispatchFetch(url) {
    let respondWithPromise = null;
    const event = {
      request: { method: "GET", url },
      respondWith(promise) {
        respondWithPromise = promise;
      },
    };
    for (const listener of listeners.get("fetch") || []) {
      listener(event);
    }
    return respondWithPromise ? await respondWithPromise : undefined;
  }

  return { dispatchInstall, dispatchFetch, cacheStore, fetchCalls, cachePutCalls };
}

test("docs/shell-assets.json lists exactly the same paths the service worker used to hardcode", () => {
  const actual = readShellAssetsFile();
  assert.deepEqual(actual, EXPECTED_SHELL_ASSETS);
});

test("docs/shell-assets.json does not include data/videos.json (ADR-0002)", () => {
  const actual = readShellAssetsFile();
  assert.equal(
    actual.some((path) => path.endsWith("data/videos.json")),
    false,
  );
});

test("install handler fetches shell-assets.json and precaches exactly those files", async () => {
  const shellAssets = readShellAssetsFile();
  const sw = loadServiceWorker({ shellAssetsResponse: shellAssets });

  await sw.dispatchInstall();

  assert.ok(
    sw.fetchCalls.some((url) => url.includes("shell-assets.json")),
    "install handler should fetch shell-assets.json",
  );
  const cachedFileLists = [...sw.cacheStore.values()];
  assert.equal(cachedFileLists.length, 1, "exactly one cache should be opened");
  assert.deepEqual(cachedFileLists[0], shellAssets);
});

test("a precached shell-asset path is cache-first and gets cached on a miss", async () => {
  const sw = loadServiceWorker();

  await sw.dispatchFetch("https://example.test/index.html");

  assert.ok(sw.fetchCalls.includes("https://example.test/index.html"));
  assert.deepEqual(sw.cachePutCalls, ["https://example.test/index.html"]);
});

// Regression test: curation-review.html and its own JS are deliberately
// excluded from shell-assets.json (it's a live admin tool, not a cacheable
// shell page), but before this fix the fetch handler cache-first'd *any*
// same-origin GET, so it got opportunistically cached on first visit anyway
// and never invalidated — a returning reviewer could get stuck on a JS
// bundle from before a dashboard fix shipped (ADR-0022).
test("a same-origin path that is not a precached shell asset passes straight to network and is never cached", async () => {
  const sw = loadServiceWorker();

  await sw.dispatchFetch("https://example.test/curation-review-ui.js");

  assert.ok(sw.fetchCalls.includes("https://example.test/curation-review-ui.js"));
  assert.deepEqual(sw.cachePutCalls, [], "a non-shell-asset response must never be cached");
});

test("the live broadcast schedule is still always network, never cached (ADR-0002)", async () => {
  const sw = loadServiceWorker();

  await sw.dispatchFetch("https://example.test/data/videos.json");

  // The schedule-data branch responds via fetch(request) directly, without
  // ever awaiting shellAssetPathsPromise — but that promise still starts
  // eagerly the moment the worker's top-level code runs (module-eval time),
  // regardless of what's dispatched afterward, so a "shell-assets.json"
  // fetch is always present alongside it.
  assert.ok(sw.fetchCalls.includes("https://example.test/data/videos.json"));
  assert.deepEqual(sw.cachePutCalls, []);
});

test("a cross-origin request is never intercepted", async () => {
  const sw = loadServiceWorker();

  const result = await sw.dispatchFetch("https://www.youtube.com/iframe_api");

  assert.equal(result, undefined, "fetch handler should not call respondWith for a cross-origin request");
  assert.ok(
    !sw.fetchCalls.includes("https://www.youtube.com/iframe_api"),
    "the cross-origin URL itself must never be fetched by the service worker",
  );
  assert.deepEqual(sw.cachePutCalls, []);
});

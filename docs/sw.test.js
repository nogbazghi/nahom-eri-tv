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
  "style.css",
  "app.js",
  "cast-sender.js",
  "cast-protocol.js",
  "offline-message.js",
  "nav.js",
  "ios-install-hint.js",
  "ios-install-hint-ui.js",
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
// fake self/caches/fetch, so its install handler can be exercised through
// its real public seam: dispatching the "install" ExtendableEvent.
function loadServiceWorker({ shellAssetsResponse }) {
  const listeners = new Map();
  const cacheStore = new Map();
  const fetchCalls = [];

  function fakeCache(name) {
    if (!cacheStore.has(name)) {
      cacheStore.set(name, []);
    }
    return {
      async addAll(requests) {
        cacheStore.get(name).push(...requests);
      },
      async put() {},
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
    const url = String(resource);
    fetchCalls.push(url);
    if (url.includes("shell-assets.json")) {
      return {
        ok: true,
        async json() {
          return shellAssetsResponse;
        },
      };
    }
    throw new Error(`Unexpected fetch in test: ${url}`);
  }

  const selfTarget = {
    addEventListener(type, listener) {
      const existing = listeners.get(type) || [];
      existing.push(listener);
      listeners.set(type, existing);
    },
    skipWaiting() {},
    location: { origin: "https://example.test" },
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

  return { dispatchInstall, cacheStore, fetchCalls };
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

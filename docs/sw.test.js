import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const SW_PATH = fileURLToPath(new URL("./sw.js", import.meta.url));

// Loads sw.js (a classic, non-module script) into a sandboxed context with
// fake self/caches/fetch, so its fetch handler can be exercised through its
// real public seam: dispatching the "fetch" ExtendableEvent. Every cache
// starts empty (a cache miss), mirroring a fresh visit.
function loadServiceWorker() {
  const listeners = new Map();
  const cachePutCalls = [];
  const networkFetchCalls = [];

  const fakeCache = {
    async match() {
      return undefined;
    },
    async put(request) {
      cachePutCalls.push(String(request.url));
    },
    async addAll() {},
  };
  const caches = {
    async open() {
      return fakeCache;
    },
    async match() {
      return undefined;
    },
    async keys() {
      return [];
    },
    async delete() {
      return true;
    },
  };

  async function fakeFetch(request) {
    networkFetchCalls.push(String(request.url));
    return { ok: true, clone() { return this; } };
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

  const context = vm.createContext({ self: selfTarget, caches, fetch: fakeFetch, URL, console });
  vm.runInContext(readFileSync(SW_PATH, "utf8"), context, { filename: SW_PATH });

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

  return { dispatchFetch, cachePutCalls, networkFetchCalls };
}

test("a precached shell-asset path is cache-first and gets cached on a miss", async () => {
  const sw = loadServiceWorker();

  await sw.dispatchFetch("https://example.test/index.html");

  assert.deepEqual(sw.networkFetchCalls, ["https://example.test/index.html"]);
  assert.deepEqual(sw.cachePutCalls, ["https://example.test/index.html"]);
});

// Regression test: curation-review.html and its own JS are deliberately
// excluded from SHELL_ASSETS (it's a live admin tool, not a cacheable shell
// page), but before this fix the fetch handler cache-first'd *any*
// same-origin GET, so it got opportunistically cached on first visit anyway
// and never invalidated — a returning reviewer could get stuck on a JS
// bundle from before a dashboard fix shipped (ADR-0020).
test("a same-origin path that is not a precached shell asset passes straight to network and is never cached", async () => {
  const sw = loadServiceWorker();

  await sw.dispatchFetch("https://example.test/curation-review-ui.js");

  assert.deepEqual(sw.networkFetchCalls, ["https://example.test/curation-review-ui.js"]);
  assert.deepEqual(sw.cachePutCalls, [], "a non-shell-asset response must never be cached");
});

test("the live broadcast schedule is still always network, never cached (ADR-0002)", async () => {
  const sw = loadServiceWorker();

  await sw.dispatchFetch("https://example.test/data/videos.json");

  assert.deepEqual(sw.networkFetchCalls, ["https://example.test/data/videos.json"]);
  assert.deepEqual(sw.cachePutCalls, []);
});

test("a cross-origin request is never intercepted", async () => {
  const sw = loadServiceWorker();

  const result = await sw.dispatchFetch("https://www.youtube.com/iframe_api");

  assert.equal(result, undefined, "fetch handler should not call respondWith for a cross-origin request");
  assert.deepEqual(sw.networkFetchCalls, []);
  assert.deepEqual(sw.cachePutCalls, []);
});

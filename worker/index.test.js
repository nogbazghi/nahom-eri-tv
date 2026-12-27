import { test } from "node:test";
import assert from "node:assert/strict";

import worker from "./index.js";

function fakeKv(initial = {}) {
  const store = { ...initial };
  return {
    async get(key) {
      return key in store ? store[key] : null;
    },
    async put(key, value) {
      store[key] = value;
    },
    store,
  };
}

const ALLOWED_ORIGIN = "https://nogbazghi.github.io";

test("router: /suggest is handled by the suggestion endpoint, not the watch counter", async () => {
  const env = {
    ALLOWED_ORIGIN,
    GITHUB_REPO: "nogbazghi/nahom-eri-tv",
    GITHUB_TOKEN: "fake-token",
    SUGGESTIONS: fakeKv(),
    fetchImpl: async () => new Response(JSON.stringify({ number: 1 }), { status: 201 }),
  };
  const request = new Request("https://worker.example/suggest", {
    method: "POST",
    headers: { Origin: ALLOWED_ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ channelKey: "history", videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }),
  });

  const response = await worker.fetch(request, env);

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, "received");
});

test("router: any other path (the existing watch beacon's root URL) is handled by the watch counter", async () => {
  const analytics = { writeDataPoint(point) { this.recorded.push(point); }, recorded: [] };
  const env = { ALLOWED_ORIGIN, VIEWERSHIP_ANALYTICS: analytics };
  const request = new Request("https://worker.example/", {
    method: "POST",
    headers: { Origin: ALLOWED_ORIGIN },
    body: JSON.stringify({ channel: "Weddings", platform: "web" }),
  });

  const response = await worker.fetch(request, env);

  assert.equal(response.status, 204);
  assert.equal(analytics.recorded.length, 1);
});

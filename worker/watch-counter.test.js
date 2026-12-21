import { test } from "node:test";
import assert from "node:assert/strict";

import {
  isAllowedOrigin,
  isKnownChannel,
  isKnownPlatform,
  watchDataPoint,
  shouldAcceptWatch,
  recordWatch,
  default as worker,
} from "./watch-counter.js";

const ALLOWED_ORIGIN = "https://nahomeri.tv";
const KNOWN_CHANNELS = ["weddings", "comedy", "kebire"];
const KNOWN_PLATFORMS = ["web", "tv"];

function fakeAnalytics() {
  const recorded = [];
  return {
    writeDataPoint(point) {
      recorded.push(point);
    },
    recorded,
  };
}

function postRequest({ origin, body }) {
  const headers = new Headers();
  if (origin !== undefined) headers.set("Origin", origin);
  return new Request("https://worker.example/watch", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

test("isAllowedOrigin: matches only the exact configured origin", () => {
  assert.equal(isAllowedOrigin(ALLOWED_ORIGIN, ALLOWED_ORIGIN), true);
  assert.equal(isAllowedOrigin("https://evil.example", ALLOWED_ORIGIN), false);
  assert.equal(isAllowedOrigin(null, ALLOWED_ORIGIN), false);
  assert.equal(isAllowedOrigin(undefined, ALLOWED_ORIGIN), false);
});

test("isKnownChannel: matches only channels in the known list", () => {
  assert.equal(isKnownChannel("weddings", KNOWN_CHANNELS), true);
  assert.equal(isKnownChannel("made-up-channel", KNOWN_CHANNELS), false);
});

test("isKnownPlatform: matches only platforms in the fixed allow-list", () => {
  assert.equal(isKnownPlatform("web", KNOWN_PLATFORMS), true);
  assert.equal(isKnownPlatform("tv", KNOWN_PLATFORMS), true);
  assert.equal(isKnownPlatform("android", KNOWN_PLATFORMS), false);
  assert.equal(isKnownPlatform(null, KNOWN_PLATFORMS), false);
  assert.equal(isKnownPlatform(undefined, KNOWN_PLATFORMS), false);
});

test("watchDataPoint: carries the channel as both the sampling index and a blob, plus the platform blob", () => {
  assert.deepEqual(watchDataPoint("Weddings", "web"), {
    indexes: ["Weddings"],
    blobs: ["Weddings", "web"],
    doubles: [1],
  });
});

test("watchDataPoint: a tv watch carries the tv platform blob", () => {
  assert.deepEqual(watchDataPoint("Weddings", "tv"), {
    indexes: ["Weddings"],
    blobs: ["Weddings", "tv"],
    doubles: [1],
  });
});

test("shouldAcceptWatch: accepts a known channel and platform from the allowed origin", () => {
  assert.equal(
    shouldAcceptWatch({
      origin: ALLOWED_ORIGIN,
      channelId: "weddings",
      platform: "web",
      allowedOrigin: ALLOWED_ORIGIN,
      knownChannels: KNOWN_CHANNELS,
      knownPlatforms: KNOWN_PLATFORMS,
    }),
    true,
  );
});

test("shouldAcceptWatch: rejects a missing or incorrect origin even for a known channel and platform", () => {
  assert.equal(
    shouldAcceptWatch({
      origin: null,
      channelId: "weddings",
      platform: "web",
      allowedOrigin: ALLOWED_ORIGIN,
      knownChannels: KNOWN_CHANNELS,
      knownPlatforms: KNOWN_PLATFORMS,
    }),
    false,
  );
  assert.equal(
    shouldAcceptWatch({
      origin: "https://evil.example",
      channelId: "weddings",
      platform: "web",
      allowedOrigin: ALLOWED_ORIGIN,
      knownChannels: KNOWN_CHANNELS,
      knownPlatforms: KNOWN_PLATFORMS,
    }),
    false,
  );
});

test("shouldAcceptWatch: rejects an unknown channel even from the allowed origin with a known platform", () => {
  assert.equal(
    shouldAcceptWatch({
      origin: ALLOWED_ORIGIN,
      channelId: "made-up-channel",
      platform: "web",
      allowedOrigin: ALLOWED_ORIGIN,
      knownChannels: KNOWN_CHANNELS,
      knownPlatforms: KNOWN_PLATFORMS,
    }),
    false,
  );
});

test("shouldAcceptWatch: rejects an unknown platform even for a known channel from the allowed origin", () => {
  assert.equal(
    shouldAcceptWatch({
      origin: ALLOWED_ORIGIN,
      channelId: "weddings",
      platform: "android",
      allowedOrigin: ALLOWED_ORIGIN,
      knownChannels: KNOWN_CHANNELS,
      knownPlatforms: KNOWN_PLATFORMS,
    }),
    false,
  );
});

test("recordWatch: writes one Analytics Engine data point for the channel and platform", () => {
  const analytics = fakeAnalytics();
  recordWatch(analytics, "Weddings", "web");
  assert.deepEqual(analytics.recorded, [
    { indexes: ["Weddings"], blobs: ["Weddings", "web"], doubles: [1] },
  ]);
});

test("recordWatch: repeating writes another data point rather than aggregating client-side", () => {
  const analytics = fakeAnalytics();
  recordWatch(analytics, "Weddings", "web");
  recordWatch(analytics, "Weddings", "web");
  recordWatch(analytics, "Weddings", "tv");
  assert.equal(analytics.recorded.length, 3);
});

test("worker.fetch: a valid Origin, known channel, and known platform writes a data point to Analytics Engine", async () => {
  const analytics = fakeAnalytics();
  const env = { ALLOWED_ORIGIN, VIEWERSHIP_ANALYTICS: analytics };
  // "Weddings" (the Channel/display_name), matching what channels.generated.js
  // actually bakes in — not channels.yaml's lowercase "weddings" source key.
  const request = postRequest({ origin: ALLOWED_ORIGIN, body: { channel: "Weddings", platform: "web" } });

  const response = await worker.fetch(request, env);

  assert.equal(response.status, 204);
  assert.deepEqual(analytics.recorded, [
    { indexes: ["Weddings"], blobs: ["Weddings", "web"], doubles: [1] },
  ]);
});

test("worker.fetch: a tv-platform watch is distinguishable from a web one in the recorded data", async () => {
  const analytics = fakeAnalytics();
  const env = { ALLOWED_ORIGIN, VIEWERSHIP_ANALYTICS: analytics };

  await worker.fetch(
    postRequest({ origin: ALLOWED_ORIGIN, body: { channel: "Weddings", platform: "tv" } }),
    env,
  );

  assert.equal(analytics.recorded.length, 1);
  assert.equal(analytics.recorded[0].blobs[1], "tv");
});

test("worker.fetch: a missing Origin is rejected and writes nothing", async () => {
  const analytics = fakeAnalytics();
  const env = { ALLOWED_ORIGIN, VIEWERSHIP_ANALYTICS: analytics };
  const request = postRequest({ body: { channel: "weddings", platform: "web" } });

  const response = await worker.fetch(request, env);

  assert.equal(response.status, 204);
  assert.deepEqual(analytics.recorded, []);
});

test("worker.fetch: an incorrect Origin is rejected and writes nothing", async () => {
  const analytics = fakeAnalytics();
  const env = { ALLOWED_ORIGIN, VIEWERSHIP_ANALYTICS: analytics };
  const request = postRequest({ origin: "https://evil.example", body: { channel: "weddings", platform: "web" } });

  const response = await worker.fetch(request, env);

  assert.equal(response.status, 204);
  assert.deepEqual(analytics.recorded, []);
});

test("worker.fetch: an unknown channel identifier is rejected, writing nothing", async () => {
  const analytics = fakeAnalytics();
  const env = { ALLOWED_ORIGIN, VIEWERSHIP_ANALYTICS: analytics };
  const request = postRequest({ origin: ALLOWED_ORIGIN, body: { channel: "made-up-channel", platform: "web" } });

  const response = await worker.fetch(request, env);

  assert.equal(response.status, 204);
  assert.deepEqual(analytics.recorded, []);
});

test("worker.fetch: an unknown platform is rejected, writing nothing", async () => {
  const analytics = fakeAnalytics();
  const env = { ALLOWED_ORIGIN, VIEWERSHIP_ANALYTICS: analytics };
  const request = postRequest({ origin: ALLOWED_ORIGIN, body: { channel: "weddings", platform: "android" } });

  const response = await worker.fetch(request, env);

  assert.equal(response.status, 204);
  assert.deepEqual(analytics.recorded, []);
});

test("worker.fetch: an OPTIONS preflight gets CORS headers so the browser allows the real POST through", async () => {
  const analytics = fakeAnalytics();
  const env = { ALLOWED_ORIGIN, VIEWERSHIP_ANALYTICS: analytics };
  const request = new Request("https://worker.example/watch", {
    method: "OPTIONS",
    headers: { Origin: ALLOWED_ORIGIN },
  });

  const response = await worker.fetch(request, env);

  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), ALLOWED_ORIGIN);
  assert.equal(response.headers.get("Access-Control-Allow-Methods"), "POST");
});

test("worker.fetch: repeating a valid POST writes another data point rather than aggregating", async () => {
  const analytics = fakeAnalytics();
  const env = { ALLOWED_ORIGIN, VIEWERSHIP_ANALYTICS: analytics };

  await worker.fetch(postRequest({ origin: ALLOWED_ORIGIN, body: { channel: "Weddings", platform: "web" } }), env);
  await worker.fetch(postRequest({ origin: ALLOWED_ORIGIN, body: { channel: "Weddings", platform: "web" } }), env);

  assert.equal(analytics.recorded.length, 2);
});

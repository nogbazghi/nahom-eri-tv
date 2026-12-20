import { test } from "node:test";
import assert from "node:assert/strict";

import {
  isAllowedOrigin,
  isoDateKey,
  rateLimitKey,
  isUnderRateLimit,
  isPlausibleEmail,
  isValidTextPayload,
  isValidAudioMeta,
  isAllowedAudioContentType,
  shouldAcceptTextSubmission,
  shouldAcceptAudioSubmission,
  sanitizeKeySegment,
  contentTypeToExtension,
  buildAudioObjectKey,
  buildAudioUrl,
  buildSubmissionRecord,
  buildEmailNotification,
  isExpired,
  getSubmissionCount,
  incrementSubmissionCount,
  sweepExpiredSubmissions,
  default as worker,
} from "./feedback.js";

function fakeKv(initial = {}) {
  const store = { ...initial };
  return {
    async get(key) {
      return key in store ? store[key] : null;
    },
    async put(key, value) {
      store[key] = value;
    },
    async delete(key) {
      delete store[key];
    },
    async list() {
      return { keys: Object.keys(store).map((name) => ({ name })), list_complete: true };
    },
    store,
  };
}

function fakeR2(initial = {}) {
  const store = { ...initial };
  return {
    async put(key, value, options) {
      store[key] = { value, options };
    },
    async delete(key) {
      delete store[key];
    },
    store,
  };
}

const ALLOWED_ORIGIN = "https://nogbazghi.github.io";

test("isAllowedOrigin: matches only the exact configured origin", () => {
  assert.equal(isAllowedOrigin(ALLOWED_ORIGIN, ALLOWED_ORIGIN), true);
  assert.equal(isAllowedOrigin("https://evil.example", ALLOWED_ORIGIN), false);
  assert.equal(isAllowedOrigin(null, ALLOWED_ORIGIN), false);
  assert.equal(isAllowedOrigin(undefined, ALLOWED_ORIGIN), false);
});

test("isoDateKey: formats a UTC calendar day as YYYY-MM-DD", () => {
  assert.equal(isoDateKey(new Date("2026-11-18T23:59:59Z")), "2026-11-18");
  assert.equal(isoDateKey(new Date("2026-01-05T00:00:00Z")), "2026-01-05");
});

test("rateLimitKey: combines the client IP and the current UTC day", () => {
  assert.equal(
    rateLimitKey("203.0.113.9", new Date("2026-11-18T23:59:59Z")),
    "203.0.113.9:2026-11-18",
  );
});

test("isUnderRateLimit: accepts counts below the daily cap, rejects at or above it", () => {
  assert.equal(isUnderRateLimit(0, 5), true);
  assert.equal(isUnderRateLimit(4, 5), true);
  assert.equal(isUnderRateLimit(5, 5), false);
  assert.equal(isUnderRateLimit(6, 5), false);
});

test("isPlausibleEmail: a light shape check, not full RFC validation", () => {
  assert.equal(isPlausibleEmail("viewer@example.com"), true);
  assert.equal(isPlausibleEmail("not-an-email"), false);
  assert.equal(isPlausibleEmail("missing-domain@"), false);
  assert.equal(isPlausibleEmail(""), false);
  assert.equal(isPlausibleEmail(undefined), false);
});

test("isValidTextPayload: requires non-empty text, platform, and context", () => {
  assert.equal(
    isValidTextPayload({ text: "Love the Weddings channel!", platform: "phone-web", context: "home" }),
    true,
  );
  assert.equal(isValidTextPayload({ text: "", platform: "phone-web", context: "home" }), false);
  assert.equal(isValidTextPayload({ text: "   ", platform: "phone-web", context: "home" }), false);
  assert.equal(isValidTextPayload({ text: "hi", platform: "", context: "home" }), false);
  assert.equal(isValidTextPayload({ text: "hi", platform: "phone-web", context: "" }), false);
  assert.equal(isValidTextPayload({ text: 42, platform: "phone-web", context: "home" }), false);
  assert.equal(isValidTextPayload({ platform: "phone-web", context: "home" }), false);
});

test("isValidTextPayload: rejects text past the length cap, accepts at the boundary", () => {
  assert.equal(isValidTextPayload({ text: "a".repeat(5000), platform: "phone-web", context: "home" }), true);
  assert.equal(isValidTextPayload({ text: "a".repeat(5001), platform: "phone-web", context: "home" }), false);
});

test("isValidTextPayload: an absent contactEmail is fine; a present one must be plausible", () => {
  assert.equal(isValidTextPayload({ text: "hi", platform: "phone-web", context: "home" }), true);
  assert.equal(
    isValidTextPayload({
      text: "hi",
      platform: "phone-web",
      context: "home",
      contactEmail: "viewer@example.com",
    }),
    true,
  );
  assert.equal(
    isValidTextPayload({ text: "hi", platform: "phone-web", context: "home", contactEmail: "nope" }),
    false,
  );
});

test("isValidAudioMeta: requires non-empty platform and context, nothing else", () => {
  assert.equal(isValidAudioMeta({ platform: "android-tv", context: "home" }), true);
  assert.equal(isValidAudioMeta({ platform: "", context: "home" }), false);
  assert.equal(isValidAudioMeta({ platform: "android-tv", context: "" }), false);
  assert.equal(isValidAudioMeta({ platform: null, context: "home" }), false);
});

test("isAllowedAudioContentType: accepts any audio/* MIME type, case-insensitively", () => {
  assert.equal(isAllowedAudioContentType("audio/webm"), true);
  assert.equal(isAllowedAudioContentType("Audio/MP4"), true);
  assert.equal(isAllowedAudioContentType("video/webm"), false);
  assert.equal(isAllowedAudioContentType(null), false);
  assert.equal(isAllowedAudioContentType(undefined), false);
});

const VALID_TEXT_PAYLOAD = { text: "hi", platform: "phone-web", context: "home" };
const VALID_AUDIO_META = { platform: "android-tv", context: "home" };

test("shouldAcceptTextSubmission: accepts a valid payload from the allowed origin under the cap", () => {
  assert.equal(
    shouldAcceptTextSubmission({
      origin: ALLOWED_ORIGIN,
      allowedOrigin: ALLOWED_ORIGIN,
      payload: VALID_TEXT_PAYLOAD,
      submissionCountToday: 0,
      maxPerDay: 5,
    }),
    true,
  );
});

test("shouldAcceptTextSubmission: rejects a wrong origin even with an otherwise-valid payload", () => {
  assert.equal(
    shouldAcceptTextSubmission({
      origin: "https://evil.example",
      allowedOrigin: ALLOWED_ORIGIN,
      payload: VALID_TEXT_PAYLOAD,
      submissionCountToday: 0,
      maxPerDay: 5,
    }),
    false,
  );
});

test("shouldAcceptTextSubmission: rejects a malformed payload even from the allowed origin", () => {
  assert.equal(
    shouldAcceptTextSubmission({
      origin: ALLOWED_ORIGIN,
      allowedOrigin: ALLOWED_ORIGIN,
      payload: { text: "", platform: "phone-web", context: "home" },
      submissionCountToday: 0,
      maxPerDay: 5,
    }),
    false,
  );
});

test("shouldAcceptTextSubmission: rejects once the daily cap is already reached", () => {
  assert.equal(
    shouldAcceptTextSubmission({
      origin: ALLOWED_ORIGIN,
      allowedOrigin: ALLOWED_ORIGIN,
      payload: VALID_TEXT_PAYLOAD,
      submissionCountToday: 5,
      maxPerDay: 5,
    }),
    false,
  );
});

test("shouldAcceptAudioSubmission: accepts valid meta and an audio content type from the allowed origin", () => {
  assert.equal(
    shouldAcceptAudioSubmission({
      origin: ALLOWED_ORIGIN,
      allowedOrigin: ALLOWED_ORIGIN,
      meta: VALID_AUDIO_META,
      contentType: "audio/webm",
      submissionCountToday: 0,
      maxPerDay: 5,
    }),
    true,
  );
});

test("shouldAcceptAudioSubmission: rejects a non-audio content type", () => {
  assert.equal(
    shouldAcceptAudioSubmission({
      origin: ALLOWED_ORIGIN,
      allowedOrigin: ALLOWED_ORIGIN,
      meta: VALID_AUDIO_META,
      contentType: "text/plain",
      submissionCountToday: 0,
      maxPerDay: 5,
    }),
    false,
  );
});

test("shouldAcceptAudioSubmission: rejects a wrong origin, invalid meta, or an over-cap count", () => {
  const base = {
    allowedOrigin: ALLOWED_ORIGIN,
    meta: VALID_AUDIO_META,
    contentType: "audio/webm",
    submissionCountToday: 0,
    maxPerDay: 5,
  };
  assert.equal(shouldAcceptAudioSubmission({ ...base, origin: "https://evil.example" }), false);
  assert.equal(shouldAcceptAudioSubmission({ ...base, origin: ALLOWED_ORIGIN, meta: { platform: "", context: "home" } }), false);
  assert.equal(shouldAcceptAudioSubmission({ ...base, origin: ALLOWED_ORIGIN, submissionCountToday: 5 }), false);
});

test("sanitizeKeySegment: lowercases and strips anything unsafe for a storage key", () => {
  assert.equal(sanitizeKeySegment("android-tv"), "android-tv");
  assert.equal(sanitizeKeySegment("Android TV"), "android-tv");
  assert.equal(sanitizeKeySegment("../../etc/passwd"), "etc-passwd");
  assert.equal(sanitizeKeySegment(""), "unknown");
  assert.equal(sanitizeKeySegment(null), "unknown");
});

test("contentTypeToExtension: maps known audio MIME types, falls back for unknown ones", () => {
  assert.equal(contentTypeToExtension("audio/webm"), "webm");
  assert.equal(contentTypeToExtension("audio/ogg"), "ogg");
  assert.equal(contentTypeToExtension("audio/mp4"), "m4a");
  assert.equal(contentTypeToExtension("audio/mpeg"), "mp3");
  assert.equal(contentTypeToExtension("audio/wav"), "wav");
  assert.equal(contentTypeToExtension("audio/x-made-up"), "bin");
  assert.equal(contentTypeToExtension(null), "bin");
});

// Regression guardrail (code review caught this on the integration branch):
// a real Content-Type header from the one actual caller — the browser's own
// MediaRecorder default on Android TV — carries codec parameters
// (e.g. "audio/webm;codecs=opus"), not the bare MIME type. Matching the
// full string verbatim meant every real submission fell through to ".bin".
test("contentTypeToExtension: strips codec parameters before matching", () => {
  assert.equal(contentTypeToExtension("audio/webm;codecs=opus"), "webm");
  assert.equal(contentTypeToExtension("audio/webm; codecs=opus"), "webm");
  assert.equal(contentTypeToExtension("audio/ogg;codecs=opus"), "ogg");
  assert.equal(contentTypeToExtension("AUDIO/WEBM;codecs=opus"), "webm");
});

test("buildAudioObjectKey: namespaces by sanitized platform and gives the submission its own file", () => {
  assert.equal(
    buildAudioObjectKey({ platform: "android-tv", id: "abc-123", contentType: "audio/webm" }),
    "android-tv/abc-123.webm",
  );
});

test("buildAudioUrl: joins the public base URL and the object key without double slashes", () => {
  assert.equal(buildAudioUrl("https://pub-example.r2.dev", "android-tv/abc.webm"), "https://pub-example.r2.dev/android-tv/abc.webm");
  assert.equal(buildAudioUrl("https://pub-example.r2.dev/", "android-tv/abc.webm"), "https://pub-example.r2.dev/android-tv/abc.webm");
});

test("buildSubmissionRecord: carries exactly the given fields, dropping ones that are undefined", () => {
  const record = buildSubmissionRecord({
    id: "abc-123",
    createdAt: "2026-11-18T00:00:00.000Z",
    platform: "phone-web",
    context: "home",
    text: "hi",
  });
  assert.deepEqual(record, {
    id: "abc-123",
    createdAt: "2026-11-18T00:00:00.000Z",
    platform: "phone-web",
    context: "home",
    text: "hi",
  });
  assert.equal("contactEmail" in record, false);
  assert.equal("r2Key" in record, false);
});

test("buildEmailNotification: a text submission's email includes the message body", () => {
  const record = buildSubmissionRecord({
    id: "abc-123",
    createdAt: "2026-11-18T00:00:00.000Z",
    platform: "phone-web",
    context: "home",
    text: "Love the Weddings channel!",
    contactEmail: "viewer@example.com",
  });
  const email = buildEmailNotification({
    from: "feedback@nahomeri.tv",
    to: "nahom360@gmail.com",
    record,
  });
  assert.equal(email.from, "feedback@nahomeri.tv");
  assert.equal(email.to, "nahom360@gmail.com");
  assert.match(email.subject, /phone-web/);
  assert.match(email.text, /Love the Weddings channel!/);
  assert.match(email.text, /viewer@example\.com/);
  assert.match(email.text, /home/);
});

test("buildEmailNotification: a Voice note's email links to the stored audio instead of the text", () => {
  const record = buildSubmissionRecord({
    id: "abc-123",
    createdAt: "2026-11-18T00:00:00.000Z",
    platform: "android-tv",
    context: "home",
    r2Key: "android-tv/abc-123.webm",
  });
  const email = buildEmailNotification({
    from: "feedback@nahomeri.tv",
    to: "nahom360@gmail.com",
    record,
    audioUrl: "https://pub-example.r2.dev/android-tv/abc-123.webm",
  });
  assert.match(email.text, /https:\/\/pub-example\.r2\.dev\/android-tv\/abc-123\.webm/);
  assert.doesNotMatch(email.text, /Message:/);
});

test("isExpired: false just under 90 days old, true just past it", () => {
  const createdAt = "2026-09-01T00:00:00.000Z";
  const justUnder = new Date("2026-11-29T00:00:00.000Z"); // 89 days later
  const justOver = new Date("2026-12-01T00:00:00.000Z"); // 91 days later
  assert.equal(isExpired(createdAt, justUnder, 90), false);
  assert.equal(isExpired(createdAt, justOver, 90), true);
});

test("getSubmissionCount: a fresh key reads as zero", async () => {
  const kv = fakeKv();
  assert.equal(await getSubmissionCount(kv, "203.0.113.9:2026-11-18"), 0);
});

test("incrementSubmissionCount: increments a fresh key from nothing to 1, and again to 2", async () => {
  const kv = fakeKv();
  await incrementSubmissionCount(kv, "203.0.113.9:2026-11-18");
  assert.equal(kv.store["203.0.113.9:2026-11-18"], "1");
  await incrementSubmissionCount(kv, "203.0.113.9:2026-11-18");
  assert.equal(kv.store["203.0.113.9:2026-11-18"], "2");
});

test("sweepExpiredSubmissions: deletes expired records and their R2 audio, keeps fresh ones", async () => {
  const kv = fakeKv({
    expired: JSON.stringify({ id: "expired", createdAt: "2026-01-01T00:00:00.000Z", r2Key: "android-tv/expired.webm" }),
    fresh: JSON.stringify({ id: "fresh", createdAt: "2026-12-01T00:00:00.000Z", text: "still within window" }),
  });
  const r2 = fakeR2({ "android-tv/expired.webm": { value: "audio bytes" } });

  await sweepExpiredSubmissions(kv, r2, new Date("2026-12-19T00:00:00.000Z"), 90);

  assert.equal("expired" in kv.store, false);
  assert.equal("android-tv/expired.webm" in r2.store, false);
  assert.equal("fresh" in kv.store, true);
});

test("sweepExpiredSubmissions: an expired text submission (no r2Key) is removed from KV without touching R2", async () => {
  const kv = fakeKv({
    expired: JSON.stringify({ id: "expired", createdAt: "2026-01-01T00:00:00.000Z", text: "old feedback" }),
  });
  const r2 = fakeR2();

  await sweepExpiredSubmissions(kv, r2, new Date("2026-12-19T00:00:00.000Z"), 90);

  assert.equal("expired" in kv.store, false);
  assert.deepEqual(r2.store, {});
});

function fakeEnv(overrides = {}) {
  const sentEmails = [];
  return {
    ALLOWED_ORIGIN,
    RATE_LIMITS: fakeKv(),
    FEEDBACK_RECORDS: fakeKv(),
    FEEDBACK_AUDIO: fakeR2(),
    RESEND_API_KEY: "test-key",
    FEEDBACK_FROM_EMAIL: "feedback@nahomeri.tv",
    MAINTAINER_EMAIL: "nahom360@gmail.com",
    AUDIO_PUBLIC_BASE_URL: "https://pub-example.r2.dev",
    async fetchImpl(url, options) {
      sentEmails.push({ url, options });
      return new Response(null, { status: 200 });
    },
    sentEmails,
    ...overrides,
  };
}

const TEST_CLIENT_IP = "203.0.113.1";

function textRequest({ origin, body, clientIp = TEST_CLIENT_IP }) {
  const headers = new Headers({ "Content-Type": "application/json", "CF-Connecting-IP": clientIp });
  if (origin !== undefined) headers.set("Origin", origin);
  return new Request("https://worker.example/feedback", { method: "POST", headers, body: JSON.stringify(body) });
}

function audioRequest({ origin, platform, context, contentType, body, clientIp = TEST_CLIENT_IP }) {
  const url = new URL("https://worker.example/feedback/audio");
  if (platform !== undefined) url.searchParams.set("platform", platform);
  if (context !== undefined) url.searchParams.set("context", context);
  const headers = new Headers({ "CF-Connecting-IP": clientIp });
  if (origin !== undefined) headers.set("Origin", origin);
  if (contentType !== undefined) headers.set("Content-Type", contentType);
  return new Request(url, { method: "POST", headers, body });
}

test("worker.fetch: an OPTIONS preflight gets CORS headers so the browser allows the real POST through", async () => {
  const env = fakeEnv();
  const request = new Request("https://worker.example/feedback", {
    method: "OPTIONS",
    headers: { Origin: ALLOWED_ORIGIN },
  });

  const response = await worker.fetch(request, env);

  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), ALLOWED_ORIGIN);
  assert.equal(response.headers.get("Access-Control-Allow-Methods"), "POST");
});

test("worker.fetch: a valid text submission is recorded, rate-limited, and emailed", async () => {
  const env = fakeEnv();
  const request = textRequest({
    origin: ALLOWED_ORIGIN,
    body: { text: "Love the Weddings channel!", contactEmail: "viewer@example.com", platform: "phone-web", context: "home" },
  });

  const response = await worker.fetch(request, env);

  assert.equal(response.status, 204);
  assert.equal(await getSubmissionCount(env.RATE_LIMITS, rateLimitKey("203.0.113.1", new Date())), 1);
  assert.equal(Object.keys(env.FEEDBACK_RECORDS.store).length, 1);
  assert.equal(env.sentEmails.length, 1);
  const sentBody = JSON.parse(env.sentEmails[0].options.body);
  assert.match(sentBody.text, /Love the Weddings channel!/);
  assert.equal(env.sentEmails[0].options.headers.Authorization, "Bearer test-key");
});

test("worker.fetch: a wrong Origin on a text submission is rejected and records nothing", async () => {
  const env = fakeEnv();
  const request = textRequest({
    origin: "https://evil.example",
    body: { text: "hi", platform: "phone-web", context: "home" },
  });

  const response = await worker.fetch(request, env);

  assert.equal(response.status, 204);
  assert.deepEqual(env.FEEDBACK_RECORDS.store, {});
  assert.equal(env.sentEmails.length, 0);
});

test("worker.fetch: malformed JSON is rejected the same way as any other invalid submission", async () => {
  const env = fakeEnv();
  const headers = new Headers({ "Content-Type": "application/json", Origin: ALLOWED_ORIGIN });
  const request = new Request("https://worker.example/feedback", { method: "POST", headers, body: "not json" });

  const response = await worker.fetch(request, env);

  assert.equal(response.status, 204);
  assert.deepEqual(env.FEEDBACK_RECORDS.store, {});
});

test("worker.fetch: a 6th submission in one UTC day from the same IP is silently dropped", async () => {
  const env = fakeEnv();
  for (let i = 0; i < 5; i++) {
    await worker.fetch(
      textRequest({ origin: ALLOWED_ORIGIN, body: { text: `feedback #${i}`, platform: "phone-web", context: "home" } }),
      env,
    );
  }
  assert.equal(env.sentEmails.length, 5);

  const response = await worker.fetch(
    textRequest({ origin: ALLOWED_ORIGIN, body: { text: "feedback #6", platform: "phone-web", context: "home" } }),
    env,
  );

  assert.equal(response.status, 204);
  assert.equal(env.sentEmails.length, 5);
  assert.equal(Object.keys(env.FEEDBACK_RECORDS.store).length, 5);
});

test("worker.fetch: a valid Voice note upload stores the audio in R2 and links it in the email", async () => {
  const env = fakeEnv();
  const request = audioRequest({
    origin: ALLOWED_ORIGIN,
    platform: "android-tv",
    context: "home",
    contentType: "audio/webm",
    body: new Blob(["pretend audio bytes"]),
  });

  const response = await worker.fetch(request, env);

  assert.equal(response.status, 204);
  const r2Keys = Object.keys(env.FEEDBACK_AUDIO.store);
  assert.equal(r2Keys.length, 1);
  assert.match(r2Keys[0], /^android-tv\/.+\.webm$/);
  assert.equal(env.sentEmails.length, 1);
  const sentBody = JSON.parse(env.sentEmails[0].options.body);
  assert.match(sentBody.text, new RegExp(`Voice note: https://pub-example\\.r2\\.dev/${r2Keys[0].replace(/\./g, "\\.")}`));
});

test("worker.fetch: a Voice note upload with a non-audio Content-Type is rejected and stores nothing", async () => {
  const env = fakeEnv();
  const request = audioRequest({
    origin: ALLOWED_ORIGIN,
    platform: "android-tv",
    context: "home",
    contentType: "text/plain",
    body: new Blob(["not audio"]),
  });

  const response = await worker.fetch(request, env);

  assert.equal(response.status, 204);
  assert.deepEqual(env.FEEDBACK_AUDIO.store, {});
  assert.equal(env.sentEmails.length, 0);
});

test("worker.scheduled: sweeps expired submissions on the Cron Trigger", async () => {
  const env = fakeEnv();
  env.FEEDBACK_RECORDS.store.expired = JSON.stringify({
    id: "expired",
    createdAt: "2026-01-01T00:00:00.000Z",
    text: "old",
  });

  await worker.scheduled({ scheduledTime: new Date("2026-12-19T00:00:00.000Z").getTime() }, env, {});

  assert.equal("expired" in env.FEEDBACK_RECORDS.store, false);
});

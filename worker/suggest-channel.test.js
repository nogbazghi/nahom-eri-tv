import { test } from "node:test";
import assert from "node:assert/strict";

import {
  extractYouTubeVideoId,
  isHoneypotFilled,
  rateLimitKvKey,
  recordAndCheckRateLimit,
  RATE_LIMIT_MAX_PER_HOUR,
  dedupKvKey,
  recordAndCheckDuplicate,
  buildIssueTitle,
  buildIssueBody,
  createGitHubIssue,
  findMatchingIssue,
  decideFailureReport,
  reportEndpointFailure,
  default as worker,
} from "./suggest-channel.js";

const ALLOWED_ORIGIN = "https://nogbazghi.github.io";
const GITHUB_REPO = "nogbazghi/nahom-eri-tv";

function postRequest({ origin, body }) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (origin !== undefined) headers.set("Origin", origin);
  return new Request("https://worker.example/suggest", { method: "POST", headers, body: JSON.stringify(body) });
}

function baseEnv(overrides = {}) {
  return {
    ALLOWED_ORIGIN,
    GITHUB_REPO,
    GITHUB_TOKEN: "fake-token",
    SUGGESTIONS: fakeKv(),
    fetchImpl: async () => new Response(JSON.stringify({ number: 1 }), { status: 201 }),
    ...overrides,
  };
}

const VALID_BODY = { channelKey: "history", videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", note: "" };

function fakeGithubFetch({ status = 201, body = {} } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  };
  return { fetchImpl, calls };
}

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

test("extractYouTubeVideoId: a standard watch URL yields its video id", () => {
  assert.equal(extractYouTubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
});

test("extractYouTubeVideoId: a youtu.be short link yields its video id", () => {
  assert.equal(extractYouTubeVideoId("https://youtu.be/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
});

test("extractYouTubeVideoId: a shorts URL yields its video id", () => {
  assert.equal(extractYouTubeVideoId("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
});

test("extractYouTubeVideoId: an m.youtube.com watch URL yields its video id", () => {
  assert.equal(extractYouTubeVideoId("https://m.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
});

test("extractYouTubeVideoId: a non-YouTube URL yields null", () => {
  assert.equal(extractYouTubeVideoId("https://example.com/watch?v=dQw4w9WgXcQ"), null);
});

test("extractYouTubeVideoId: a YouTube URL with no recognizable video id yields null", () => {
  assert.equal(extractYouTubeVideoId("https://www.youtube.com/"), null);
  assert.equal(extractYouTubeVideoId("https://www.youtube.com/watch?v=short"), null);
});

test("extractYouTubeVideoId: not a URL at all yields null", () => {
  assert.equal(extractYouTubeVideoId("not a url"), null);
  assert.equal(extractYouTubeVideoId(""), null);
  assert.equal(extractYouTubeVideoId(undefined), null);
});

test("isHoneypotFilled: empty, missing, or undefined honeypot is not filled", () => {
  assert.equal(isHoneypotFilled(""), false);
  assert.equal(isHoneypotFilled(undefined), false);
  assert.equal(isHoneypotFilled(null), false);
});

test("isHoneypotFilled: any non-empty honeypot value counts as filled", () => {
  assert.equal(isHoneypotFilled("x"), true);
  assert.equal(isHoneypotFilled("http://spam.example"), true);
});

test("rateLimitKvKey: combines the IP and the current hourly window", () => {
  assert.equal(rateLimitKvKey("1.2.3.4", new Date("2026-11-18T05:30:00Z")), "ratelimit:1.2.3.4:2026-11-18T05");
});

test("recordAndCheckRateLimit: allows requests under the limit, incrementing the count", async () => {
  const kv = fakeKv();
  const date = new Date("2026-11-18T05:30:00Z");

  const limited = await recordAndCheckRateLimit(kv, "1.2.3.4", date);

  assert.equal(limited, false);
  assert.equal(kv.store[rateLimitKvKey("1.2.3.4", date)], "1");
});

test("recordAndCheckRateLimit: blocks once the limit is reached, without incrementing further", async () => {
  const kv = fakeKv();
  const date = new Date("2026-11-18T05:30:00Z");
  const key = rateLimitKvKey("1.2.3.4", date);

  for (let i = 0; i < RATE_LIMIT_MAX_PER_HOUR; i++) {
    assert.equal(await recordAndCheckRateLimit(kv, "1.2.3.4", date), false);
  }
  assert.equal(await recordAndCheckRateLimit(kv, "1.2.3.4", date), true);
  assert.equal(kv.store[key], String(RATE_LIMIT_MAX_PER_HOUR));
});

test("recordAndCheckRateLimit: a different IP has its own independent count", async () => {
  const kv = fakeKv();
  const date = new Date("2026-11-18T05:30:00Z");

  for (let i = 0; i < RATE_LIMIT_MAX_PER_HOUR; i++) {
    await recordAndCheckRateLimit(kv, "1.2.3.4", date);
  }

  assert.equal(await recordAndCheckRateLimit(kv, "5.6.7.8", date), false);
});

test("dedupKvKey: namespaces by video id", () => {
  assert.equal(dedupKvKey("dQw4w9WgXcQ"), "suggested:dQw4w9WgXcQ");
});

test("recordAndCheckDuplicate: a video id never seen before is not a duplicate", async () => {
  const kv = fakeKv();

  const isDuplicate = await recordAndCheckDuplicate(kv, "dQw4w9WgXcQ");

  assert.equal(isDuplicate, false);
  assert.equal(kv.store[dedupKvKey("dQw4w9WgXcQ")], "1");
});

test("recordAndCheckDuplicate: a video id already recorded is a duplicate", async () => {
  const kv = fakeKv({ [dedupKvKey("dQw4w9WgXcQ")]: "1" });

  const isDuplicate = await recordAndCheckDuplicate(kv, "dQw4w9WgXcQ");

  assert.equal(isDuplicate, true);
});

test("buildIssueTitle: names the channel and video id", () => {
  assert.equal(
    buildIssueTitle({ channelKey: "history", videoId: "dQw4w9WgXcQ" }),
    "Suggestion: history — dQw4w9WgXcQ",
  );
});

test("buildIssueBody: includes the channel, video URL, and note", () => {
  const body = buildIssueBody({
    channelKey: "history",
    videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    note: "great documentary",
  });

  assert.match(body, /history/);
  assert.match(body, /https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ/);
  assert.match(body, /great documentary/);
  assert.match(body, /not yet validated/i);
});

test("buildIssueBody: an absent note renders as none rather than blank or undefined", () => {
  const body = buildIssueBody({
    channelKey: "history",
    videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    note: "",
  });

  assert.doesNotMatch(body, /undefined/);
  assert.match(body, /none/i);
});

test("createGitHubIssue: posts the title/body/labels to the repo's issues endpoint and returns the issue number", async () => {
  const { fetchImpl, calls } = fakeGithubFetch({ status: 201, body: { number: 42 } });

  const result = await createGitHubIssue({
    fetchImpl,
    repo: "nogbazghi/nahom-eri-tv",
    token: "fake-token",
    title: "Suggestion: history — dQw4w9WgXcQ",
    body: "the body",
    labels: ["needs-triage", "public-submission"],
  });

  assert.deepEqual(result, { ok: true, issueNumber: 42 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.github.com/repos/nogbazghi/nahom-eri-tv/issues");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.Authorization, "Bearer fake-token");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    title: "Suggestion: history — dQw4w9WgXcQ",
    body: "the body",
    labels: ["needs-triage", "public-submission"],
  });
});

test("createGitHubIssue: a non-2xx response is reported as a failure, not thrown", async () => {
  const { fetchImpl } = fakeGithubFetch({ status: 401, body: { message: "Bad credentials" } });

  const result = await createGitHubIssue({
    fetchImpl,
    repo: "nogbazghi/nahom-eri-tv",
    token: "bad-token",
    title: "t",
    body: "b",
    labels: [],
  });

  assert.equal(result.ok, false);
  assert.match(result.error, /401/);
});

test("findMatchingIssue: finds the issue whose title exactly matches", () => {
  const issues = [
    { number: 1, title: "Curation pipeline health" },
    { number: 2, title: "Suggestion endpoint health" },
  ];
  assert.deepEqual(findMatchingIssue(issues, "Suggestion endpoint health"), issues[1]);
});

test("findMatchingIssue: no match (fuzzy/substring doesn't count) yields null", () => {
  const issues = [{ number: 1, title: "Suggestion endpoint health report" }];
  assert.equal(findMatchingIssue(issues, "Suggestion endpoint health"), null);
});

test("decideFailureReport: an unlabeled standing issue should get needs-triage added", () => {
  const decision = decideFailureReport({ alreadyLabeledNeedsTriage: false, detail: "GitHub API returned 401" });
  assert.equal(decision.shouldAddLabel, true);
  assert.match(decision.commentBody, /GitHub API returned 401/);
});

test("decideFailureReport: an already-labeled standing issue isn't re-labeled", () => {
  const decision = decideFailureReport({ alreadyLabeledNeedsTriage: true, detail: "GitHub API returned 401" });
  assert.equal(decision.shouldAddLabel, false);
});

test("reportEndpointFailure: creates the standing issue if it doesn't exist, then comments and labels it", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.startsWith("https://api.github.com/search/issues")) {
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }
    if (url.endsWith("/issues") && init.method === "POST") {
      return new Response(JSON.stringify({ number: 99 }), { status: 201 });
    }
    return new Response(JSON.stringify({}), { status: 201 });
  };

  await reportEndpointFailure({
    fetchImpl,
    repo: "nogbazghi/nahom-eri-tv",
    token: "fake-token",
    detail: "GitHub API returned 401",
  });

  const commentCall = calls.find((c) => c.url.endsWith("/issues/99/comments"));
  const labelCall = calls.find((c) => c.url.endsWith("/issues/99/labels"));
  assert.ok(commentCall, "expected a comment to be posted to the standing issue");
  assert.match(JSON.parse(commentCall.init.body).body, /GitHub API returned 401/);
  assert.ok(labelCall, "expected needs-triage to be added to a freshly-created standing issue");
});

test("reportEndpointFailure: reuses an existing standing issue and doesn't re-add an existing label", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.startsWith("https://api.github.com/search/issues")) {
      return new Response(
        JSON.stringify({
          items: [{ number: 7, title: "Suggestion endpoint health", labels: [{ name: "needs-triage" }] }],
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({}), { status: 201 });
  };

  await reportEndpointFailure({ fetchImpl, repo: "nogbazghi/nahom-eri-tv", token: "fake-token", detail: "boom" });

  assert.ok(calls.some((c) => c.url.endsWith("/issues/7/comments")));
  assert.ok(!calls.some((c) => c.url.endsWith("/issues/7/labels")));
  assert.ok(!calls.some((c) => c.url.endsWith("/issues") && c.init.method === "POST"));
});

test("worker.fetch: a well-formed request creates an issue and returns the generic success response", async () => {
  const calls = [];
  const env = baseEnv({
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ number: 5 }), { status: 201 });
    },
  });

  const response = await worker.fetch(postRequest({ origin: ALLOWED_ORIGIN, body: VALID_BODY }), env);

  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
  const payload = JSON.parse(calls[0].init.body);
  assert.match(payload.title, /history/);
  assert.deepEqual(payload.labels, ["needs-triage", "public-submission"]);
});

test("worker.fetch: a non-matching Origin returns the generic success response without creating an issue", async () => {
  const calls = [];
  const env = baseEnv({ fetchImpl: async (url, init) => (calls.push({ url, init }), new Response("{}", { status: 201 })) });

  const response = await worker.fetch(postRequest({ origin: "https://evil.example", body: VALID_BODY }), env);

  assert.equal(response.status, 200);
  assert.equal(calls.length, 0);
});

test("worker.fetch: a filled honeypot returns the generic success response without creating an issue", async () => {
  const calls = [];
  const env = baseEnv({ fetchImpl: async (url, init) => (calls.push({ url, init }), new Response("{}", { status: 201 })) });

  const response = await worker.fetch(
    postRequest({ origin: ALLOWED_ORIGIN, body: { ...VALID_BODY, honeypot: "spam" } }),
    env,
  );

  assert.equal(response.status, 200);
  assert.equal(calls.length, 0);
});

test("worker.fetch: a malformed (non-YouTube) URL returns a distinct validation-error response", async () => {
  const calls = [];
  const env = baseEnv({ fetchImpl: async (url, init) => (calls.push({ url, init }), new Response("{}", { status: 201 })) });

  const response = await worker.fetch(
    postRequest({ origin: ALLOWED_ORIGIN, body: { ...VALID_BODY, videoUrl: "not a youtube url" } }),
    env,
  );

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("worker.fetch: a rate-limited request returns the identical generic success response, creating no issue", async () => {
  const calls = [];
  const kv = fakeKv();
  const env = baseEnv({
    SUGGESTIONS: kv,
    fetchImpl: async (url, init) => (calls.push({ url, init }), new Response(JSON.stringify({ number: 1 }), { status: 201 })),
  });

  for (let i = 0; i < RATE_LIMIT_MAX_PER_HOUR; i++) {
    await worker.fetch(
      postRequest({ origin: ALLOWED_ORIGIN, body: { ...VALID_BODY, videoUrl: `https://youtu.be/dQw4w9WgXc${i}` } }),
      env,
    );
  }
  calls.length = 0;

  const response = await worker.fetch(
    postRequest({ origin: ALLOWED_ORIGIN, body: { ...VALID_BODY, videoUrl: "https://youtu.be/dQw4w9WgXcZ" } }),
    env,
  );

  assert.equal(response.status, 200);
  assert.equal(calls.length, 0);
});

test("worker.fetch: a deduped (already-suggested) video returns the identical generic success response, creating no issue", async () => {
  const calls = [];
  const env = baseEnv({
    fetchImpl: async (url, init) => (calls.push({ url, init }), new Response(JSON.stringify({ number: 1 }), { status: 201 })),
  });

  await worker.fetch(postRequest({ origin: ALLOWED_ORIGIN, body: VALID_BODY }), env);
  calls.length = 0;

  const response = await worker.fetch(postRequest({ origin: ALLOWED_ORIGIN, body: VALID_BODY }), env);

  assert.equal(response.status, 200);
  assert.equal(calls.length, 0);
});

test("worker.fetch: a GitHub API failure reports to the standing health issue and returns an honest failure response", async () => {
  const calls = [];
  const env = baseEnv({
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (url.startsWith("https://api.github.com/search/issues")) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      if (url.endsWith("/repos/nogbazghi/nahom-eri-tv/issues") && init.method === "POST") {
        const isSuggestionIssue = JSON.parse(init.body).title.includes("history");
        if (isSuggestionIssue) {
          return new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401 });
        }
        return new Response(JSON.stringify({ number: 77 }), { status: 201 });
      }
      return new Response(JSON.stringify({}), { status: 201 });
    },
  });

  const response = await worker.fetch(postRequest({ origin: ALLOWED_ORIGIN, body: VALID_BODY }), env);

  assert.equal(response.status, 502);
  assert.ok(calls.some((c) => c.url.endsWith("/issues/77/comments")));
});

test("worker.fetch: an OPTIONS preflight gets CORS headers so the browser allows the real POST through", async () => {
  const env = baseEnv();
  const request = new Request("https://worker.example/suggest", {
    method: "OPTIONS",
    headers: { Origin: ALLOWED_ORIGIN },
  });

  const response = await worker.fetch(request, env);

  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), ALLOWED_ORIGIN);
  assert.equal(response.headers.get("Access-Control-Allow-Methods"), "POST");
});

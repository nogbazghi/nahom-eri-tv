// Regression coverage for issue #145: getFileContent must request GitHub's
// raw media type and read the response as text, not JSON+base64 — the
// Contents API's default media type omits `content` entirely (returning
// `""`, not valid base64) once a file exceeds its 1MB inline-content limit,
// which crashed the review dashboard. Everything else in this file stays
// untested real-network glue per its header comment (same as
// favorites-ui.js/i18n-ui.js) — this one path gets a test because it's the
// specific thing that broke and will keep recurring as videos.json grows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createGithubClient } from "./curation-review-github-client.js";

test("getFileContent: requests the raw media type and returns the body as plain text", async (t) => {
  let capturedAccept;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    capturedAccept = options.headers.Accept;
    return {
      ok: true,
      text: async () => "raw file content, any size — no base64, no JSON wrapper",
      json: async () => {
        throw new Error("json() should not be called for a raw request — this is the bug #145 fixes");
      },
    };
  });

  const client = createGithubClient("fake-token");
  const content = await client.getFileContent("sha123", "docs/data/videos.json");

  assert.equal(content, "raw file content, any size — no base64, no JSON wrapper");
  assert.equal(capturedAccept, "application/vnd.github.raw+json");
});

// Regression coverage for the #143 incident (ADR-0020): finishReview commits
// the write-back, then immediately tried to merge — but branch protection's
// required status checks can't have run yet against a commit seconds old, so
// GitHub's merge endpoint reliably 405'd. waitForMergeable polls the PR's
// mergeable_state through the two states a fresh commit passes through
// ("unknown" while GitHub computes it, "blocked" while checks are still
// running) before returning, so the caller only attempts the merge once it
// can actually succeed.
test("waitForMergeable: polls through 'unknown' then 'blocked' and returns once mergeable_state is 'clean'", async (t) => {
  const states = ["unknown", "blocked", "clean"];
  let callCount = 0;
  t.mock.method(globalThis, "fetch", async () => {
    const mergeable_state = states[callCount];
    callCount++;
    return { ok: true, json: async () => ({ mergeable_state }) };
  });

  const client = createGithubClient("fake-token");
  await client.waitForMergeable(143, { pollIntervalMs: 1 });

  assert.equal(callCount, 3, "should have polled until the third response, which was 'clean'");
});

test("waitForMergeable: throws immediately on a real conflict ('dirty'), without waiting out the timeout", async (t) => {
  t.mock.method(globalThis, "fetch", async () => ({
    ok: true,
    json: async () => ({ mergeable_state: "dirty" }),
  }));

  const client = createGithubClient("fake-token");

  await assert.rejects(
    () => client.waitForMergeable(99, { pollIntervalMs: 1, timeoutMs: 50 }),
    /conflict/,
  );
});

test("waitForMergeable: times out if mergeable_state never resolves out of 'blocked'", async (t) => {
  t.mock.method(globalThis, "fetch", async () => ({
    ok: true,
    json: async () => ({ mergeable_state: "blocked" }),
  }));

  const client = createGithubClient("fake-token");

  await assert.rejects(
    () => client.waitForMergeable(7, { pollIntervalMs: 1, timeoutMs: 20 }),
    /[Tt]imed out/,
  );
});

test("listOpenPulls: still uses the default JSON media type and parses a JSON body, unaffected by the raw-content fix", async (t) => {
  let capturedAccept;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    capturedAccept = options.headers.Accept;
    return {
      ok: true,
      json: async () => [
        { number: 1, head: { ref: "curation/weekly-update", sha: "abc" }, html_url: "https://example.com/pr/1" },
      ],
      text: async () => {
        throw new Error("text() should not be called for a non-raw request");
      },
    };
  });

  const client = createGithubClient("fake-token");
  const pulls = await client.listOpenPulls();

  assert.deepEqual(pulls, [
    { number: 1, headRef: "curation/weekly-update", headSha: "abc", htmlUrl: "https://example.com/pr/1" },
  ]);
  assert.equal(capturedAccept, "application/vnd.github+json");
});

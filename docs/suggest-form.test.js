import { test } from "node:test";
import assert from "node:assert/strict";

import { looksLikeYouTubeUrl, decideSuggestionOutcome, buildSuggestionPayload } from "./suggest-form.js";

test("looksLikeYouTubeUrl: a standard watch URL is accepted", () => {
  assert.equal(looksLikeYouTubeUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), true);
});

test("looksLikeYouTubeUrl: a youtu.be short link is accepted", () => {
  assert.equal(looksLikeYouTubeUrl("https://youtu.be/dQw4w9WgXcQ"), true);
});

test("looksLikeYouTubeUrl: a shorts link is accepted", () => {
  assert.equal(looksLikeYouTubeUrl("https://www.youtube.com/shorts/dQw4w9WgXcQ"), true);
});

test("looksLikeYouTubeUrl: a non-YouTube URL is rejected", () => {
  assert.equal(looksLikeYouTubeUrl("https://example.com/watch?v=dQw4w9WgXcQ"), false);
});

test("looksLikeYouTubeUrl: a YouTube URL with no recognizable video id is rejected", () => {
  assert.equal(looksLikeYouTubeUrl("https://www.youtube.com/"), false);
});

test("looksLikeYouTubeUrl: not a URL at all is rejected", () => {
  assert.equal(looksLikeYouTubeUrl("not a url"), false);
  assert.equal(looksLikeYouTubeUrl(""), false);
});

test("decideSuggestionOutcome: 200 is success", () => {
  assert.equal(decideSuggestionOutcome(200), "success");
});

test("decideSuggestionOutcome: 400 is invalid_url", () => {
  assert.equal(decideSuggestionOutcome(400), "invalid_url");
});

test("decideSuggestionOutcome: 502 (and any other non-200/400 status) is error", () => {
  assert.equal(decideSuggestionOutcome(502), "error");
  assert.equal(decideSuggestionOutcome(500), "error");
  assert.equal(decideSuggestionOutcome(0), "error");
});

test("buildSuggestionPayload: trims the URL and note, and includes the honeypot as-is", () => {
  assert.deepEqual(
    buildSuggestionPayload({ channelKey: "History", videoUrl: "  https://youtu.be/dQw4w9WgXcQ  ", note: "  great video  ", honeypot: "" }),
    { channelKey: "History", videoUrl: "https://youtu.be/dQw4w9WgXcQ", note: "great video", honeypot: "" },
  );
});

test("buildSuggestionPayload: a missing/empty note becomes an empty string, not undefined", () => {
  const payload = buildSuggestionPayload({ channelKey: "History", videoUrl: "https://youtu.be/dQw4w9WgXcQ", note: "", honeypot: "" });
  assert.equal(payload.note, "");
});

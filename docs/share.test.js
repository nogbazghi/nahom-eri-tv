import { test } from "node:test";
import assert from "node:assert/strict";
import {
  channelShareLink,
  shareMessage,
  whatsAppShareUrl,
  liveEventShareLink,
  resolveLiveEventFromShareLink,
} from "./share.js";

test("channelShareLink: composes the existing ?channel=<slug> URL scheme", () => {
  assert.equal(channelShareLink("fenkil-diaspora"), "?channel=fenkil-diaspora");
});

test("shareMessage: composes the canonical share-message text with the channel's display_name and link", () => {
  assert.equal(
    shareMessage("Fenkil", "https://nahomeri.tv/?channel=fenkil"),
    "Watch Fenkil live on Nahom Eri TV: https://nahomeri.tv/?channel=fenkil",
  );
});

test("shareMessage: uses the name verbatim, with no extra escaping or trimming", () => {
  assert.equal(
    shareMessage("Welday & Senait's Wedding", "https://nahomeri.tv/?live=abc123"),
    "Watch Welday & Senait's Wedding live on Nahom Eri TV: https://nahomeri.tv/?live=abc123",
  );
});

test("whatsAppShareUrl: builds a wa.me link with the message URL-encoded in the text param", () => {
  assert.equal(
    whatsAppShareUrl("Watch Fenkil live on Nahom Eri TV: https://nahomeri.tv/?channel=fenkil"),
    "https://wa.me/?text=Watch%20Fenkil%20live%20on%20Nahom%20Eri%20TV%3A%20https%3A%2F%2Fnahomeri.tv%2F%3Fchannel%3Dfenkil",
  );
});

test("whatsAppShareUrl: percent-encodes characters special to a message (&, ', :) so they survive as literal text", () => {
  assert.equal(
    whatsAppShareUrl("Welday & Senait's Wedding: https://nahomeri.tv/?live=abc123"),
    "https://wa.me/?text=Welday%20%26%20Senait's%20Wedding%3A%20https%3A%2F%2Fnahomeri.tv%2F%3Flive%3Dabc123",
  );
});

test("liveEventShareLink: composes the ?live=<videoId> URL scheme, keyed on the Live event's own video id", () => {
  assert.equal(liveEventShareLink("abc123"), "?live=abc123");
});

test("resolveLiveEventFromShareLink: returns the matching Live event when its video id is still a current Live event row", () => {
  const liveEvents = [
    { id: "abc123", displayName: "Welday & Senait's Wedding", title: "Live Stream", scheduledStart: "2026-01-01T00:00:00.000Z" },
    { id: "def456", displayName: "Another Event", title: "Another Title", scheduledStart: "2026-02-01T00:00:00.000Z" },
  ];
  assert.deepEqual(resolveLiveEventFromShareLink("abc123", liveEvents), liveEvents[0]);
});

test("resolveLiveEventFromShareLink: returns null when no current Live event row has that video id (aged out of the guide)", () => {
  const liveEvents = [
    { id: "abc123", displayName: "Welday & Senait's Wedding", title: "Live Stream", scheduledStart: "2026-01-01T00:00:00.000Z" },
  ];
  assert.equal(resolveLiveEventFromShareLink("stale-id", liveEvents), null);
});

test("resolveLiveEventFromShareLink: returns null against an empty liveEvents list", () => {
  assert.equal(resolveLiveEventFromShareLink("abc123", []), null);
});

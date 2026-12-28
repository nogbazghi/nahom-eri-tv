import { test } from "node:test";
import assert from "node:assert/strict";

import {
  totalDuration,
  currentPosition,
  videosForChannel,
  channelNowState,
  dayViewEntries,
  isNewThisWeek,
} from "./schedule.js";

test("totalDuration: sums the duration of every video in the list", () => {
  const videos = [{ duration: 30 }, { duration: 45 }, { duration: 15 }];
  assert.equal(totalDuration(videos), 90);
});

test("totalDuration: zero for an empty list", () => {
  assert.equal(totalDuration([]), 0);
});

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

test("isNewThisWeek: true for an approvedAt just under 7 days old", () => {
  const nowMs = 1_000_000_000_000;
  const video = { approvedAt: new Date(nowMs - SEVEN_DAYS_MS + 1000).toISOString() };
  assert.equal(isNewThisWeek(video, nowMs), true);
});

test("isNewThisWeek: false for an approvedAt just over 7 days old", () => {
  const nowMs = 1_000_000_000_000;
  const video = { approvedAt: new Date(nowMs - SEVEN_DAYS_MS - 1000).toISOString() };
  assert.equal(isNewThisWeek(video, nowMs), false);
});

test("isNewThisWeek: false for a video with no approvedAt field", () => {
  const nowMs = 1_000_000_000_000;
  assert.equal(isNewThisWeek({}, nowMs), false);
});

test("isNewThisWeek: false for a future-dated approvedAt (clock-skew guard)", () => {
  const nowMs = 1_000_000_000_000;
  const video = { approvedAt: new Date(nowMs + 1000).toISOString() };
  assert.equal(isNewThisWeek(video, nowMs), false);
});

test("videosForChannel: keeps only videos whose channels list includes the given channel", () => {
  const allVideos = [
    { id: "a", channels: ["Kids"] },
    { id: "b", channels: ["Kids", "News"] },
    { id: "c", channels: ["News"] },
  ];
  assert.deepEqual(videosForChannel(allVideos, "Kids"), [allVideos[0], allVideos[1]]);
});

test("videosForChannel: empty list for a channel nothing is scheduled on", () => {
  const allVideos = [{ id: "a", channels: ["News"] }];
  assert.deepEqual(videosForChannel(allVideos, "Kids"), []);
});

test("currentPosition: a position partway through the first video", () => {
  const videos = [{ duration: 60 }, { duration: 60 }];
  const scheduleStartMs = Date.now() - 20_000; // 20s into the lineup
  const { index, offset } = currentPosition(videos, scheduleStartMs);
  assert.equal(index, 0);
  assert.equal(offset, 20);
});

test("currentPosition: wraps past the end of the lineup back to the start", () => {
  const videos = [{ duration: 60 }, { duration: 60 }];
  // 150s elapsed against a 120s lineup wraps to 30s into the cycle -> video 0, offset 30.
  const scheduleStartMs = Date.now() - 150_000;
  const { index, offset } = currentPosition(videos, scheduleStartMs);
  assert.equal(index, 0);
  assert.equal(offset, 30);
});

test("currentPosition: a channel with an empty video list has no position", () => {
  assert.deepEqual(currentPosition([], Date.now()), { index: -1, offset: 0 });
});

test("channelNowState: combines a channel's videos with its current position", () => {
  const allVideos = [
    { id: "a", channels: ["Kids"], duration: 60 },
    { id: "b", channels: ["Kids"], duration: 60 },
  ];
  const schedules = { Kids: { scheduleStart: new Date(Date.now() - 20_000).toISOString() } };
  const { videos, index, offset } = channelNowState(allVideos, schedules, "Kids");
  assert.deepEqual(videos, allVideos);
  assert.equal(index, 0);
  assert.equal(offset, 20);
});

test("channelNowState: a channel with an empty video list reports no position", () => {
  const allVideos = [{ id: "a", channels: ["News"], duration: 60 }];
  const schedules = { Kids: { scheduleStart: new Date().toISOString() } };
  const { videos, index, offset } = channelNowState(allVideos, schedules, "Kids");
  assert.deepEqual(videos, []);
  assert.equal(index, -1);
  assert.equal(offset, 0);
});

test("dayViewEntries: an empty video list returns no entries", () => {
  const dayStartMs = 0;
  const dayEndMs = 24 * 60 * 60 * 1000;
  assert.deepEqual(dayViewEntries([], 0, dayStartMs, dayEndMs), []);
});

test("dayViewEntries: a lineup with zero total duration returns no entries", () => {
  const videos = [{ duration: 0 }, { duration: 0 }];
  const dayStartMs = 0;
  const dayEndMs = 24 * 60 * 60 * 1000;
  assert.deepEqual(dayViewEntries(videos, 0, dayStartMs, dayEndMs), []);
});

test("dayViewEntries: a lineup starting exactly at dayStartMs returns its entries in order", () => {
  const videos = [{ id: "a", duration: 60 }, { id: "b", duration: 90 }];
  const scheduleStartMs = 0;
  const dayStartMs = 0;
  const dayEndMs = 150_000; // exactly one full cycle (60s + 90s), in ms
  assert.deepEqual(dayViewEntries(videos, scheduleStartMs, dayStartMs, dayEndMs), [
    { video: videos[0], startMs: 0, endMs: 60_000 },
    { video: videos[1], startMs: 60_000, endMs: 150_000 },
  ]);
});

test("dayViewEntries: an entry already in progress at dayStartMs keeps its true pre-boundary startMs", () => {
  const videos = [{ id: "a", duration: 60 }, { id: "b", duration: 90 }];
  const scheduleStartMs = 0;
  // dayStartMs falls 20s into video "a"'s airing, which itself started at t=0 — before dayStartMs.
  const dayStartMs = 20_000;
  const dayEndMs = 170_000;
  const entries = dayViewEntries(videos, scheduleStartMs, dayStartMs, dayEndMs);
  assert.deepEqual(entries[0], { video: videos[0], startMs: 0, endMs: 60_000 });
});

test("dayViewEntries: an entry from a prior cycle already in progress at dayStartMs starts before t=0", () => {
  const videos = [{ id: "a", duration: 60 }, { id: "b", duration: 90 }];
  // The lineup's schedule start (130s) is itself mid-way through a cycle relative to
  // dayStartMs=0, so the airing in progress at dayStartMs began in the previous cycle.
  const scheduleStartMs = 130_000;
  const dayStartMs = 0;
  const dayEndMs = 150_000;
  const entries = dayViewEntries(videos, scheduleStartMs, dayStartMs, dayEndMs);
  assert.deepEqual(entries[0], { video: videos[0], startMs: -20_000, endMs: 40_000 });
});

test("dayViewEntries: preserves sub-second precision when dayStartMs isn't second-aligned with scheduleStartMs", () => {
  const videos = [{ id: "a", duration: 60 }, { id: "b", duration: 90 }];
  const scheduleStartMs = 0;
  // 20.5s into video "a"'s airing — not a whole number of seconds.
  const dayStartMs = 20_500;
  const dayEndMs = 100_000;
  const entries = dayViewEntries(videos, scheduleStartMs, dayStartMs, dayEndMs);
  assert.deepEqual(entries[0], { video: videos[0], startMs: 0, endMs: 60_000 });
});

test("dayViewEntries: covers every real occurrence for a lineup that loops more than once in a day, leaving the trailing entry unclipped", () => {
  const videos = [{ id: "a", duration: 60 }, { id: "b", duration: 90 }];
  const scheduleStartMs = 0;
  const dayStartMs = 0;
  // One cycle is 150s; ask for a window that spans two full cycles plus 10s into a third,
  // so the last entry (video "a") runs 10s past dayEndMs and must not be clipped.
  const dayEndMs = 310_000;
  const entries = dayViewEntries(videos, scheduleStartMs, dayStartMs, dayEndMs);
  assert.deepEqual(entries, [
    { video: videos[0], startMs: 0, endMs: 60_000 },
    { video: videos[1], startMs: 60_000, endMs: 150_000 },
    { video: videos[0], startMs: 150_000, endMs: 210_000 },
    { video: videos[1], startMs: 210_000, endMs: 300_000 },
    { video: videos[0], startMs: 300_000, endMs: 360_000 },
  ]);
});

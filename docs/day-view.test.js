import { test } from "node:test";
import assert from "node:assert/strict";

import { localDayBounds, nowEntryIndex, formatEntryTime } from "./day-view.js";

test("localDayBounds: a midday timestamp returns that same local calendar day's midnight-to-midnight bounds", () => {
  const nowMs = new Date(2026, 5, 15, 14, 30, 0).getTime(); // June 15 2026, 14:30 local
  const { dayStartMs, dayEndMs } = localDayBounds(nowMs);
  assert.equal(dayStartMs, new Date(2026, 5, 15, 0, 0, 0, 0).getTime());
  assert.equal(dayEndMs, new Date(2026, 5, 16, 0, 0, 0, 0).getTime());
});

test("localDayBounds: a timestamp just before local midnight stays within that same day, not the next one", () => {
  const nowMs = new Date(2026, 5, 15, 23, 59, 59, 999).getTime();
  const { dayStartMs, dayEndMs } = localDayBounds(nowMs);
  assert.equal(dayStartMs, new Date(2026, 5, 15, 0, 0, 0, 0).getTime());
  assert.equal(dayEndMs, new Date(2026, 5, 16, 0, 0, 0, 0).getTime());
});

test("nowEntryIndex: the entry whose [startMs, endMs) window contains nowMs", () => {
  const entries = [
    { startMs: 0, endMs: 60_000 },
    { startMs: 60_000, endMs: 150_000 },
  ];
  assert.equal(nowEntryIndex(entries, 90_000), 1);
});

test("nowEntryIndex: a boundary instant belongs to the entry it starts, not the one it ends", () => {
  const entries = [
    { startMs: 0, endMs: 60_000 },
    { startMs: 60_000, endMs: 150_000 },
  ];
  assert.equal(nowEntryIndex(entries, 60_000), 1);
});

test("nowEntryIndex: -1 for an empty entries list (the 'nothing scheduled' case)", () => {
  assert.equal(nowEntryIndex([], Date.now()), -1);
});

test("formatEntryTime: zero-pads single-digit hours and minutes", () => {
  assert.equal(formatEntryTime(new Date(2026, 0, 1, 5, 7, 0).getTime()), "05:07");
});

test("formatEntryTime: a time already double-digit on both sides", () => {
  assert.equal(formatEntryTime(new Date(2026, 0, 1, 23, 45, 0).getTime()), "23:45");
});

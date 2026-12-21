import { test } from "node:test";
import assert from "node:assert/strict";

import { buildGuideSections } from "./guide-sections.js";

const START = new Date("2026-06-15T18:00:00.000Z");
const START_MS = START.getTime();
const HOUR_MS = 60 * 60 * 1000;

function eventAt(overrides = {}) {
  return {
    id: "abc123",
    displayName: "Test Wedding",
    title: "Test Wedding — Live",
    channel: "Organizer Channel",
    scheduledStart: START.toISOString(),
    ...overrides,
  };
}

test("all three sections present: Live events, Favorites, Channels, in that order", () => {
  const event = eventAt();
  const sections = buildGuideSections([event], START_MS, ["Beta"], ["Alpha", "Beta", "Gamma"]);
  assert.deepEqual(sections, [
    { kind: "liveEvents", items: [event] },
    { kind: "favorites", items: ["Beta"] },
    { kind: "channels", items: ["Alpha", "Beta", "Gamma"] },
  ]);
});

test("Live events section omitted when no live events are currently visible", () => {
  const expired = eventAt({ scheduledStart: new Date(START_MS - 100 * HOUR_MS).toISOString() });
  const sections = buildGuideSections([expired], START_MS, ["Beta"], ["Alpha", "Beta", "Gamma"]);
  assert.deepEqual(sections, [
    { kind: "favorites", items: ["Beta"] },
    { kind: "channels", items: ["Alpha", "Beta", "Gamma"] },
  ]);
});

test("Favorites section omitted when no favorites are visible (none stored yet)", () => {
  const event = eventAt();
  const sections = buildGuideSections([event], START_MS, [], ["Alpha", "Beta", "Gamma"]);
  assert.deepEqual(sections, [
    { kind: "liveEvents", items: [event] },
    { kind: "channels", items: ["Alpha", "Beta", "Gamma"] },
  ]);
});

test("Favorites section omitted when the only stored favorite no longer exists as a channel", () => {
  const sections = buildGuideSections([], START_MS, ["RemovedChannel"], ["Alpha", "Beta"]);
  assert.deepEqual(sections, [{ kind: "channels", items: ["Alpha", "Beta"] }]);
});

test("both optional sections omitted: only the full channel list remains", () => {
  const sections = buildGuideSections([], START_MS, [], ["Alpha", "Beta", "Gamma"]);
  assert.deepEqual(sections, [{ kind: "channels", items: ["Alpha", "Beta", "Gamma"] }]);
});

test("the full channel list section is always present, even when channelNames is empty", () => {
  const sections = buildGuideSections([], START_MS, [], []);
  assert.deepEqual(sections, [{ kind: "channels", items: [] }]);
});

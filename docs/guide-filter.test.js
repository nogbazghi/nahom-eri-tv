import { test } from "node:test";
import assert from "node:assert/strict";
import { matchesChannelFilter, filterChannelNames } from "./guide-filter.js";

test("matchesChannelFilter: true when the query is a substring of display_name, same case", () => {
  assert.equal(matchesChannelFilter("Kebire", "Kebire"), true);
});

test("matchesChannelFilter: matches regardless of case", () => {
  assert.equal(matchesChannelFilter("kebire", "Kebire"), true);
  assert.equal(matchesChannelFilter("KEBIRE", "kebire"), true);
});

test("matchesChannelFilter: matches a substring found anywhere in display_name, not just a prefix", () => {
  assert.equal(matchesChannelFilter("bir", "Kebire"), true);
});

test("matchesChannelFilter: an empty query matches every display_name", () => {
  assert.equal(matchesChannelFilter("", "Kebire"), true);
  assert.equal(matchesChannelFilter("", ""), true);
});

test("matchesChannelFilter: false when the query isn't found anywhere in display_name", () => {
  assert.equal(matchesChannelFilter("Zara", "Kebire"), false);
});

test("filterChannelNames: keeps only names matching the query, preserving their original order", () => {
  assert.deepEqual(
    filterChannelNames("ara", ["Kebire", "Zara", "Habesha", "Sahara"]),
    ["Zara", "Sahara"],
  );
});

test("filterChannelNames: an empty query returns every channel name, in order", () => {
  assert.deepEqual(
    filterChannelNames("", ["Kebire", "Zara", "Habesha"]),
    ["Kebire", "Zara", "Habesha"],
  );
});

test("filterChannelNames: returns an empty list when nothing matches", () => {
  assert.deepEqual(filterChannelNames("nomatch", ["Kebire", "Zara"]), []);
});

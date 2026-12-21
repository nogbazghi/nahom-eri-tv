// lineup-loader.js reaches directly into the ambient fetch, navigator.onLine,
// and the window "online" event (no dependency injection, matching this
// repo's house style) — same reason cast-sender.test.js fakes those globals
// rather than passing them in: see that file's own comment for why
// `globalThis.window = globalThis` is needed for the module's bare `window`
// references to resolve.
import { test } from "node:test";
import assert from "node:assert/strict";

import { watchLineup } from "./lineup-loader.js";
import { LINEUP_FAILURE_MESSAGE_KEY } from "./offline-message.js";

function fakeResponse(body, ok = true, status = 200) {
  return { ok, status, json: async () => body };
}

function setGlobals({ online, fetchImpl }) {
  const events = new EventTarget();
  globalThis.window = globalThis;
  globalThis.addEventListener = events.addEventListener.bind(events);
  globalThis.removeEventListener = events.removeEventListener.bind(events);
  globalThis.dispatchEvent = events.dispatchEvent.bind(events);
  // Node's own global `navigator` (added in recent Node versions) is a
  // getter-only accessor, so a plain assignment throws — redefine it
  // instead, same as a real browser's navigator.onLine would vary.
  Object.defineProperty(globalThis, "navigator", {
    value: { onLine: online },
    configurable: true,
    writable: true,
  });
  globalThis.fetch = fetchImpl;
  return events;
}

test("online + successful fetch: onData gets the parsed lineup, onMessage gets null", async () => {
  const data = { videos: [{ id: "a" }], schedules: { ChannelA: {} }, liveEvents: [] };
  setGlobals({ online: true, fetchImpl: async () => fakeResponse(data) });

  const calls = { data: [], message: [] };
  await watchLineup({
    onData: (d) => calls.data.push(d),
    onMessage: (m) => calls.message.push(m),
  });

  assert.deepEqual(calls.data, [data]);
  assert.deepEqual(calls.message, [null]);
});

test("online + failed fetch (bad status): onData never fires, onMessage gets the shared failure key", async () => {
  setGlobals({ online: true, fetchImpl: async () => fakeResponse({}, false, 500) });

  const calls = { data: [], message: [] };
  await watchLineup({
    onData: (d) => calls.data.push(d),
    onMessage: (m) => calls.message.push(m),
  });

  assert.deepEqual(calls.data, []);
  assert.deepEqual(calls.message, [LINEUP_FAILURE_MESSAGE_KEY]);
});

test("online + rejected fetch (network error): onData never fires, onMessage gets the shared failure key", async () => {
  setGlobals({
    online: true,
    fetchImpl: async () => {
      throw new Error("network down");
    },
  });

  const calls = { data: [], message: [] };
  await watchLineup({
    onData: (d) => calls.data.push(d),
    onMessage: (m) => calls.message.push(m),
  });

  assert.deepEqual(calls.data, []);
  assert.deepEqual(calls.message, [LINEUP_FAILURE_MESSAGE_KEY]);
});

test("offline, even with a successful fetch: onData still fires (the fetch itself succeeded), but onMessage still shows the failure key", async () => {
  const data = { videos: [], schedules: {}, liveEvents: [] };
  setGlobals({ online: false, fetchImpl: async () => fakeResponse(data) });

  const calls = { data: [], message: [] };
  await watchLineup({
    onData: (d) => calls.data.push(d),
    onMessage: (m) => calls.message.push(m),
  });

  assert.deepEqual(calls.data, [data]);
  assert.deepEqual(calls.message, [LINEUP_FAILURE_MESSAGE_KEY]);
});

test("recovers on the browser's 'online' event: a second fetch/message cycle runs, with no manual retry call needed", async () => {
  const firstData = { videos: [], schedules: {}, liveEvents: [] };
  const secondData = { videos: [{ id: "b" }], schedules: { ChannelB: {} }, liveEvents: [] };
  let fetchCount = 0;
  const events = setGlobals({
    online: false,
    fetchImpl: async () => {
      fetchCount += 1;
      return fakeResponse(fetchCount === 1 ? firstData : secondData);
    },
  });

  const calls = { data: [], message: [] };
  await watchLineup({
    onData: (d) => calls.data.push(d),
    onMessage: (m) => calls.message.push(m),
  });

  assert.equal(fetchCount, 1);
  assert.deepEqual(calls.message, [LINEUP_FAILURE_MESSAGE_KEY], "offline on the initial load, so the failure message shows");

  // Connectivity returns: navigator.onLine flips true, then the browser
  // fires "online" — watchLineup() re-runs the same cycle with no extra
  // call from the caller.
  globalThis.navigator.onLine = true;
  events.dispatchEvent(new Event("online"));
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(fetchCount, 2);
  assert.deepEqual(calls.data, [firstData, secondData]);
  assert.deepEqual(calls.message, [LINEUP_FAILURE_MESSAGE_KEY, null], "back online with a successful retry clears the message");
});

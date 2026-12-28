// End-to-end coverage for ADR-0035/ticket #285 (part of spec #282): a
// ?live=<videoId> Share link whose Live event has already aged out of the
// guide (no current Live event row has that video id) must show an explicit
// "this event has ended" state with a path back to the channel list —
// never a silent fallthrough to default Channel selection, never an
// off-site redirect to the raw YouTube video. share.test.js already covers
// resolveLiveEventFromShareLink()'s own matching/no-match/empty-list logic
// in isolation; this file only exercises what that unit test can't: the
// real startup bootstrap actually reaching this state and rendering it.
//
// data/videos.json is intercepted with a small fixed fixture (one Live
// event, with a video id deliberately different from the one requested in
// the URL below), same reasoning as guide-filter.test.js/day-view.test.js:
// real channel/Live-event data changes often and this test needs to name
// an exact, guaranteed-absent video id.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startDocsServer } from "./test-server.js";

const PLAYER_STATE = { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, UNSTARTED: -1, CUED: 5 };

// A fake `iframe_api` script that becomes ready immediately (mirrors
// youtube-player-stall-fallback.test.js's own fixture of the same name) —
// needed here because app.js's tryStartPlayback() (where the ?live=
// bootstrap resolution lives, alongside the existing ?channel= one) only
// runs once playerReady is true, same gate a normal Channel startup goes
// through.
function readyImmediatelyIframeApiSource() {
  return `
    window.YT = {
      PlayerState: ${JSON.stringify(PLAYER_STATE)},
      Player: function (elementId, config) {
        const el = document.getElementById(elementId);
        const iframe = document.createElement("iframe");
        iframe.setAttribute("data-fake-yt-player", "true");
        el.appendChild(iframe);
        this._state = window.YT.PlayerState.UNSTARTED;
        this._muted = false;
        this.getPlayerState = function () { return this._state; };
        this.getDuration = function () { return 0; };
        this.playVideo = function () { this._state = window.YT.PlayerState.PLAYING; };
        this.stopVideo = function () { this._state = window.YT.PlayerState.ENDED; };
        this.seekTo = function () {};
        this.loadVideoById = function (opts) { window.__lastLoadedVideoId = opts && opts.videoId; };
        this.mute = function () { this._muted = true; };
        this.unMute = function () { this._muted = false; };
        this.isMuted = function () { return this._muted; };
        const self = this;
        if (config.events && typeof config.events.onReady === "function") {
          setTimeout(function () {
            config.events.onReady({ target: self });
          }, 0);
        }
      },
    };
    if (typeof window.onYouTubeIframeAPIReady === "function") {
      window.onYouTubeIframeAPIReady();
    }
  `;
}

function fixtureLineup() {
  return {
    videos: [{ id: "alpha-1", title: "Alpha Morning Show", duration: 600, channels: ["Alpha Channel"] }],
    schedules: {
      "Alpha Channel": { scheduleStart: "2020-01-01T00:00:00.000Z", default: true },
    },
    // "current-live-id" is the only Live event the guide currently knows
    // about — the URL below requests a different id, modeling a Share link
    // opened after its own event has already been removed from the guide.
    liveEvents: [
      {
        id: "current-live-id",
        displayName: "Still Live Wedding",
        title: "Still Live Wedding — Live",
        channel: "Alpha Channel",
        scheduledStart: new Date().toISOString(),
      },
    ],
  };
}

let browser;
let server;
let baseUrl;
before(async () => {
  browser = await chromium.launch();
  server = await startDocsServer();
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
});

// ADR-0028's Cloudflare Web Analytics beacon is unreachable from this
// sandboxed test run — stubbed the same way youtube-player-stall-
// fallback.test.js does, so it neither errors nor depends on real network
// access.
async function routeWebAnalyticsBeacon(page) {
  await page.route("https://static.cloudflareinsights.com/beacon.min.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body: "" })
  );
}

test("opening a stale ?live=<videoId> link (its event already aged out of the guide) shows the 'ended' state, with a path back to the channel list", async () => {
  const page = await browser.newPage();
  try {
    await page.route("**/data/videos.json", (route) =>
      route.fulfill({ contentType: "application/json", body: JSON.stringify(fixtureLineup()) })
    );
    await page.route("https://www.youtube.com/iframe_api", (route) =>
      route.fulfill({ contentType: "application/javascript", body: readyImmediatelyIframeApiSource() })
    );
    await routeWebAnalyticsBeacon(page);

    await page.goto(`${baseUrl}/index.html?live=stale-video-id`, { waitUntil: "load" });

    const fallback = page.getByTestId("live-event-ended-fallback");
    await fallback.waitFor({ state: "visible", timeout: 5000 });
    assert.equal(
      await page.textContent("#live-event-ended-message"),
      "This event has ended.",
      "expected the 'ended' message to render"
    );
    assert.equal(
      await page.textContent("#live-event-ended-back"),
      "Back to channel list",
      "expected a labeled path back to the channel list"
    );

    // Never a silent fallthrough to default Channel selection, and never an
    // off-site redirect — the still-live event's own video id should never
    // have been handed to the player while the 'ended' state is showing.
    const loadedVideoId = await page.evaluate(() => window.__lastLoadedVideoId);
    assert.equal(loadedVideoId, undefined, "expected no video to have been loaded while the 'ended' state is showing");

    // Tapping the back affordance actually leads back into the channel
    // list, rather than merely dismissing the message.
    await page.getByTestId("live-event-ended-back").click();
    assert.equal(await fallback.isHidden(), true, "expected the 'ended' state to clear once back is tapped");
    assert.equal(await page.isHidden("#guide-panel"), false, "expected tapping back to open the guide/channel list");

    // The recovery must be durable across a refresh: switchChannel() (which
    // the back button calls into, via pickInitialChannel()) has to strip
    // the stale ?live= param, not just add ?channel= alongside it — left in
    // place, a refresh would hand the stale id straight back to
    // tryStartPlayback()'s ?live= resolution (it runs before ?channel= is
    // ever consulted) and re-show this same "ended" state instead of
    // staying on the channel just picked via this button.
    const search = await page.evaluate(() => window.location.search);
    assert.equal(search.includes("live="), false, "expected the stale ?live= param to be removed from the URL");
    assert.equal(search.includes("channel="), true, "expected ?channel= to be present after recovering via the back button");
  } finally {
    await page.close();
  }
});

// The Android TV Player screen (ticket #189, part of spec #187): a
// dedicated, full-screen embedded YouTube IFrame player with the same
// corner badge, Go to Live, and player-stall fallback behavior as the
// phone/web guide/player — just living on its own screen rather than
// beneath an overlay guide. A new module, not a refactor of app.js (spec
// #187's "new modules, not a refactor" decision): it imports the same
// shared pure modules app.js already depends on (schedule.js,
// channel-availability.js, lineup-loader.js, i18n-ui.js, viewership-ui.js)
// directly, so this screen can never drift out of sync with how a Channel
// switch/tune is actually computed elsewhere, without touching app.js
// itself or anything that depends on it unmodified.
//
// The Android TV Home screen (ticket #190, docs/tv-home.js) is this
// screen's entry point: selecting a Channel tile there opens this screen
// already tuned to that Channel, and this screen's own Back/Escape returns
// to Home. The two screens deliberately never import each other — they
// coordinate purely via two custom document events ("neritv:open-player",
// "neritv:close-player"), the same decoupling idiom app.js already uses for
// cast-sender.js ("neritv:channel"/"neritv:cast-session") so neither side
// needs to know the other's internals, just the event contract. Live events
// and Favorites are Home-screen concerns (grouping Channel tiles) with
// nothing to show on a screen that's always tuned to exactly one Channel,
// so neither live-events.js nor favorites.js is imported here. Casting is
// likewise absent entirely — this is a native TV app's own entry page,
// never a Cast sender (spec #180) — so there's no cast-sender.js import and
// no "neritv:channel"/"neritv:cast-session" event wiring to keep in sync.
import { watchLineup } from "./lineup-loader.js";
import { t, onLanguageChange } from "./i18n-ui.js";
import { channelNowState as channelNowStatePure } from "./schedule.js";
import { isChannelAvailable } from "./channel-availability.js";
import {
  setPlatform,
  retuneWatchTracking,
  notePlaybackPlaying,
  notePlaybackInterrupted,
} from "./viewership-ui.js";

// Android TV's own entry point (as opposed to app.js, the regular web
// entry) — set once, at module load, per ADR-0027/ticket #232, so
// viewership-ui.js's beacon can tell TV watches from web watches.
setPlatform("tv");

let allVideos = [];
let schedules = {};
let channelNames = [];
let currentChannel = null;
let currentVideos = [];
let currentIndex = -1;
let player = null;
let playerReady = false;

// The Channel most recently requested via "neritv:open-player", waiting on
// whichever of playerReady/lineupStatus isn't ready yet — see attemptTune()
// below. Cleared the moment a tune actually starts; null the rest of the
// time, including while this screen isn't even open.
let pendingChannel = null;

// Mirrors app.js's own lineupEmpty/playerStalled tracking — kept so a
// language toggle can re-render whichever of these is currently showing
// without guessing from the DOM (see refreshChromeLanguage() below).
let lineupEmpty = false;
let playerStalled = false;
let playerStallTimeoutId = null;

let lineupStatus = "success";
let scheduleMessage = null;
// True for the span between onLineupData() and onLineupMessage() within one
// lineup-loader.js fetch cycle — see app.js's own copy of this flag for why
// it's needed to recover a precise success/error lineupStatus the same way
// the old hand-rolled loadLineup() tracked it.
let lineupDataArrivedThisCycle = false;

const playerScreenEl = document.getElementById("tv-player-screen");
const playerWrap = document.getElementById("player-wrap");
const cornerBadge = document.getElementById("corner-badge");
const badgeNum = document.getElementById("badge-num");
const badgeName = document.getElementById("badge-name");
const badgeTitle = document.getElementById("badge-title");
const goLiveButton = document.getElementById("go-live");
const playerStallFallback = document.getElementById("player-stall-fallback");
const playerStallMessageEl = document.getElementById("player-stall-message");
const playerStallRetryButton = document.getElementById("player-stall-retry");
const scheduleMessageEl = document.getElementById("schedule-message");

function channelNowState(channelName) {
  return channelNowStatePure(allVideos, schedules, channelName);
}

// lineup-loader.js's onData hook: fires only on a successful fetch, with
// the freshly-fetched lineup (see ticket #237, consolidating what used to
// be this file's own hand-rolled loadLineup()).
function onLineupData(data) {
  allVideos = data.videos;
  schedules = data.schedules;
  channelNames = Object.keys(schedules);
  lineupDataArrivedThisCycle = true;
}

function renderScheduleMessage() {
  scheduleMessageEl.textContent = scheduleMessage ? t(scheduleMessage) : "";
  scheduleMessageEl.hidden = !scheduleMessage;
}

// lineup-loader.js's onMessage hook: fires after every fetch cycle, via the
// same pure selectLineupMessage() app.js uses, deciding whether the
// offline/schedule-failure message should replace the player — see tv.css
// for how #schedule-message is laid out as a full takeover of #player-wrap
// on this screen, the Player-screen equivalent of app.js's "message
// replaces the guide" treatment. In practice the Home screen
// (docs/tv-home.js) already fetches the same lineup to build its tile grid
// and gates tile selection on that succeeding, so this screen's own
// schedule-failure message is a defense-in-depth fallback for this
// screen's independent fetch failing on its own, not the common path.
function onLineupMessage(message) {
  lineupStatus = lineupDataArrivedThisCycle ? "success" : "error";
  lineupDataArrivedThisCycle = false;

  scheduleMessage = message;
  renderScheduleMessage();

  if (scheduleMessage) return; // nothing to play until this clears

  attemptTune();
}

// Fires once both halves of this screen's own startup are ready
// (playerReady, via onPlayerReady; lineupStatus, via lineup-loader.js's
// onData/onMessage hooks above) AND a
// Channel has actually been requested — these three gates resolve
// independently and in any order: the Home screen can dispatch
// "neritv:open-player" before this screen's own lineup fetch or YouTube
// player construction have finished (they're each a separate network
// round-trip), so the request is remembered in pendingChannel until
// whichever is still outstanding catches up.
function attemptTune() {
  if (!playerReady) return;
  if (lineupStatus !== "success") return;
  if (pendingChannel === null) return;

  const channel = pendingChannel;
  pendingChannel = null;
  tuneChannel(channel);
}

// The Home screen (ticket #190) dispatches this on tile selection, already
// having hidden itself — see the module comment above for the event
// contract. Always re-tunes, even to the Channel already showing: selecting
// a tile means "show me this Channel's real live position right now", the
// same semantics as app.js's switchChannel() re-selecting the current
// channel (e.g. via Go to Live).
document.addEventListener("neritv:open-player", (event) => {
  playerScreenEl.hidden = false;
  pendingChannel = event.detail.channel;
  attemptTune();
});

// Returns to the Home screen — this screen hides itself and lets Home react
// to the matching "neritv:close-player" event, rather than reaching into
// Home's own DOM directly (same mutual-ignorance contract as the open side
// above).
function closePlayerScreen() {
  playerScreenEl.hidden = true;
  document.dispatchEvent(new CustomEvent("neritv:close-player"));
}

// Ticket #242 (part of spec #236), ADR-0012's "Android TV" section: the
// Back-button bridge in android-tv's MainActivity.kt used to reach directly
// into this screen's DOM (querying #tv-player-screen's `hidden` state via a
// raw evaluateJavascript string) to decide whether to close the Player
// screen or fall through to Android's default Back behavior. That left the
// native/web contract pinned to this module's own markup, free to change
// out from under it with no compiler or test signal.
//
// window.NahomEriTV is this codebase's first window.* bridge namespace —
// deliberately a plain named function, not another "neritv:*" document
// event: the native side needs a synchronous return value (was the Player
// screen open) to decide its own fallback behavior, which a fire-and-forget
// event pair can't give it.
window.NahomEriTV = {
  closePlayerIfOpen() {
    const wasOpen = !playerScreenEl.hidden;
    if (wasOpen) closePlayerScreen();
    return wasOpen;
  },
};

function setBadge({ num, name, title }) {
  badgeNum.textContent = num;
  badgeName.textContent = name;
  badgeTitle.textContent = title;
  revealBadge();
  armBadgeAutoHideTimer();
}

// Ticket #214 (part of spec #211): mirrors app.js's own auto-hide/reveal
// behavior (ticket #213) independently in this module, per this codebase's
// deliberate duplication convention rather than a shared module — hides the
// Corner badge after BADGE_AUTO_HIDE_MS of uninterrupted PLAYING, reappearing
// on any User gesture (see AUTOPLAY_GESTURE_EVENTS below, which this reuses
// — keydown alone already covers remote D-pad presses, since those dispatch
// as synthetic keydown events, per GLOSSARY.md's User gesture entry), on
// pause, on resume, or on a new Channel (via setBadge() above). One timer per
// player instance — armBadgeAutoHideTimer() always clears whatever's already
// running first, so repeated triggers restart the countdown instead of
// compounding it.
const BADGE_AUTO_HIDE_MS = 4000;
let badgeAutoHideTimeoutId = null;

function hideBadge() {
  cornerBadge.classList.add("is-hidden");
}

function revealBadge() {
  cornerBadge.classList.remove("is-hidden");
}

function armBadgeAutoHideTimer() {
  clearTimeout(badgeAutoHideTimeoutId);
  badgeAutoHideTimeoutId = setTimeout(hideBadge, BADGE_AUTO_HIDE_MS);
}

// Cleared outright (not just left to fire later) whenever the player is
// PAUSED — per spec, the badge stays visible for the paused state's entire
// duration, with no countdown running underneath it.
function clearBadgeAutoHideTimer() {
  clearTimeout(badgeAutoHideTimeoutId);
  badgeAutoHideTimeoutId = null;
}

function updateBadge(video, channelName) {
  const num = channelNames.indexOf(channelName) + 1;
  setBadge({ num: String(num).padStart(2, "0"), name: channelName, title: video.title });
}

// Same single source of truth as app.js's updateGoLiveButton() — no Live
// event branch here, since this screen never tunes one (see module
// comment above).
function updateGoLiveButton() {
  goLiveButton.disabled = !isChannelAvailable(currentVideos);
}

function showEmptyState() {
  lineupEmpty = true;
  playerWrap.classList.add("is-unavailable");
  badgeNum.textContent = "";
  badgeName.textContent = "";
  badgeTitle.textContent = t("nothingInLineupLabel");
  updateGoLiveButton();
}

function clearEmptyState() {
  lineupEmpty = false;
  playerWrap.classList.remove("is-unavailable");
}

function playAt(index, offsetSeconds) {
  clearEmptyState();
  currentIndex = index;
  const video = currentVideos[index];
  updateBadge(video, currentChannel);
  updateGoLiveButton();
  player.loadVideoById({ videoId: video.id, startSeconds: offsetSeconds });
}

// Used when a video ends or errors out mid-playback — same "just move on
// within the current channel" behavior as app.js's advanceToNext().
function advanceToNext() {
  if (currentVideos.length === 0) return;
  playAt((currentIndex + 1) % currentVideos.length, 0);
}

// Tunes to a Channel's real live broadcast position — schedule.js's
// channelNowState (index + offset into the cyclic lineup), the same
// computation app.js's switchChannel()/Go to Live already rely on — not
// simply the channel's first video (ticket #189's core requirement).
function tuneChannel(name) {
  currentChannel = name;
  retuneWatchTracking(name);

  const { videos, index, offset } = channelNowState(name);
  currentVideos = videos;

  if (!isChannelAvailable(currentVideos)) {
    showEmptyState();
    return;
  }
  playAt(index, offset);
}

// Re-tunes the current channel to its live broadcast position and resumes
// playback — identical in effect to app.js's goLive() for a Channel (the
// Live-event branch doesn't apply here, see module comment above).
function goLive() {
  if (!currentChannel || !isChannelAvailable(currentVideos)) return;
  tuneChannel(currentChannel);
}

function onPlayerReady() {
  if (playerStallTimeoutId !== null) {
    clearTimeout(playerStallTimeoutId);
    playerStallTimeoutId = null;
  }
  playerReady = true;
  attemptTune();
}

// Same stall window as app.js's PLAYER_STALL_TIMEOUT_MS (ticket #172, part
// of spec #169) — this screen's fallback must appear on the same timeline,
// not merely show the same markup.
const PLAYER_STALL_TIMEOUT_MS = 6000;

function renderPlayerStallFallback() {
  playerStallMessageEl.textContent = t("playerStallMessage");
  playerStallRetryButton.textContent = t("playerStallRetryLabel");
}

function showPlayerStallFallback() {
  playerStalled = true;
  renderPlayerStallFallback();
  playerStallFallback.hidden = false;
}

playerStallRetryButton.addEventListener("click", () => {
  // A full reload, not a retry-in-place — same reasoning as app.js's own
  // retry button.
  window.location.reload();
});

function onPlayerStateChange(event) {
  // Feeds the per-Channel watch-qualification tracking (ticket #115, part
  // of #113) — same PLAYING/PAUSED/ENDED handling as app.js's
  // onPlayerStateChange().
  if (event.data === YT.PlayerState.PLAYING) {
    notePlaybackPlaying();
    revealBadge();
    armBadgeAutoHideTimer();
  } else if (event.data === YT.PlayerState.PAUSED) {
    notePlaybackInterrupted();
    revealBadge();
    clearBadgeAutoHideTimer();
  }

  if (event.data === YT.PlayerState.ENDED) {
    advanceToNext();
  }
}

function onPlayerError() {
  advanceToNext();
}

// Re-renders every piece of chrome text this module owns, in the
// newly-active language — same role as app.js's refreshChromeLanguage(),
// minus the guide-toggle/toolbar text this screen doesn't have.
function refreshChromeLanguage() {
  goLiveButton.textContent = t("goLiveLabel");
  if (lineupEmpty) showEmptyState();
  if (playerStalled) renderPlayerStallFallback();
  renderScheduleMessage();
}

onLanguageChange(refreshChromeLanguage);
refreshChromeLanguage();

goLiveButton.addEventListener("click", goLive);

// Same "l" keyboard shortcut as app.js — real TV remotes have no direct
// equivalent for it (same situation already true of today's androidtv.html,
// which reused app.js verbatim), kept for parity rather than dropped
// silently. Escape is this screen's Back — the same key the native Android
// Back-button bridge dispatches as a synthetic keydown (ticket #183;
// updating that bridge to target this screen instead of the old
// #guide-panel is ticket #191, not this one) — returning to the Home screen
// ticket #190 added, mirroring app.js's own Escape-closes-guide convention.
// No arrow-key handling here: this screen has nothing to move focus through.
document.addEventListener("keydown", (event) => {
  if (playerScreenEl.hidden) return; // the Home screen owns input while it's showing

  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;

  if (key === "l") {
    goLive();
    return;
  }

  if (event.key === "Escape") {
    closePlayerScreen();
  }
});

// Creating the player and loading the lineup are independent of each
// other (see attemptTune() above) — same race as app.js's own
// constructPlayer() wiring.
function constructPlayer() {
  player = new YT.Player("player", {
    height: "100%",
    width: "100%",
    playerVars: {
      autoplay: 1,
      controls: 1,
      playsinline: 1,
    },
    events: {
      onReady: onPlayerReady,
      onStateChange: onPlayerStateChange,
      onError: onPlayerError,
    },
  });
}

// window.ytIframeApiState (set up synchronously in androidtv.html, before
// this deferred module can run) and this module's own execution race each
// other — same ticket #164 handling as app.js.
if (window.ytIframeApiState.ready) {
  constructPlayer();
} else {
  window.ytIframeApiState.onReady = constructPlayer;
}

// Armed unconditionally — covers the IFrame API script never arriving at
// all (fully offline, say), same as app.js's own stall-fallback arming.
playerStallTimeoutId = setTimeout(showPlayerStallFallback, PLAYER_STALL_TIMEOUT_MS);

// Safari/WebKit blocks forced playback of the cross-origin YouTube iframe
// without a real user gesture (ADR-0018) — same unlock-on-gesture wiring
// as app.js, carried over unchanged (user story #14 of spec #187).
const AUTOPLAY_GESTURE_EVENTS = ["click", "touchstart", "keydown"];

function nudgePlaybackOnGesture() {
  if (!player) return; // not constructed yet; leave listeners armed for the next gesture
  if (player.getPlayerState() !== YT.PlayerState.PLAYING) {
    player.playVideo();
  }
  AUTOPLAY_GESTURE_EVENTS.forEach((type) =>
    document.removeEventListener(type, nudgePlaybackOnGesture)
  );
}

AUTOPLAY_GESTURE_EVENTS.forEach((type) =>
  document.addEventListener(type, nudgePlaybackOnGesture)
);

// Ticket #214 (part of spec #211): reuses the exact same User gesture
// vocabulary as the autoplay-unlock listener just above, but as its own
// independent listener that's never removed — the autoplay-unlock one
// disarms itself after its first successful nudge, while this one needs to
// keep firing for the life of this screen. Reveals the badge unconditionally
// (a no-op while PAUSED, since it's already visible then); only restarts the
// idle countdown if the player is actually PLAYING right now, matching the
// state-hook rule in #211.
function revealBadgeOnGesture() {
  revealBadge();
  if (player && player.getPlayerState() === YT.PlayerState.PLAYING) {
    armBadgeAutoHideTimer();
  }
}

AUTOPLAY_GESTURE_EVENTS.forEach((type) =>
  document.addEventListener(type, revealBadgeOnGesture)
);

// Fetches the lineup, decides the offline/error message, and auto-recovers
// on the browser's "online" event — same as app.js, via lineup-loader.js.
watchLineup({ onData: onLineupData, onMessage: onLineupMessage });

// The Android TV Player screen (ticket #189, part of spec #187): a
// dedicated, full-screen embedded YouTube IFrame player with the same
// corner badge, Go to Live, unmute, and player-stall fallback behavior as
// the phone/web guide/player — just living on its own screen rather than
// beneath an overlay guide. A new module, not a refactor of app.js (spec
// #187's "new modules, not a refactor" decision): it imports the same
// shared pure modules app.js already depends on (schedule.js,
// channel-availability.js, lineup-data.js, offline-message.js, i18n-ui.js,
// viewership-ui.js) directly, so this screen can never drift out of sync
// with how a Channel switch/tune is actually computed elsewhere, without
// touching app.js itself or anything that depends on it unmodified.
//
// No Home screen exists yet (that's ticket #190) — this screen opens
// directly to the same initial-channel selection app.js's own
// pickInitialChannel() uses (see pickInitialChannel() below, deliberately
// duplicated rather than extracted: it's temporary entry behavior ticket
// #190 supersedes once a Home screen exists to select a Channel from
// instead, not a seam worth sharing). Live events and Favorites are
// Home-screen concerns (grouping Channel tiles) with nothing to show on a
// screen that's always tuned to exactly one Channel, so neither
// live-events.js nor favorites.js is imported here. Casting is likewise
// absent entirely — this is a native TV app's own entry page, never a
// Cast sender (spec #180) — so there's no cast-sender.js import and no
// "neritv:channel"/"neritv:cast-session" event wiring to keep in sync.
import { fetchLineupData } from "./lineup-data.js";
import { selectLineupMessage } from "./offline-message.js";
import { t, onLanguageChange } from "./i18n-ui.js";
import { channelNowState as channelNowStatePure } from "./schedule.js";
import { isChannelAvailable } from "./channel-availability.js";
import {
  retuneWatchTracking,
  notePlaybackPlaying,
  notePlaybackInterrupted,
} from "./viewership-ui.js";

let allVideos = [];
let schedules = {};
let channelNames = [];
let currentChannel = null;
let currentVideos = [];
let currentIndex = -1;
let player = null;
let playerReady = false;

// Mirrors app.js's own lineupEmpty/playerStalled tracking — kept so a
// language toggle can re-render whichever of these is currently showing
// without guessing from the DOM (see refreshChromeLanguage() below).
let lineupEmpty = false;
let playerStalled = false;
let playerStallTimeoutId = null;

let lineupStatus = "success";
let scheduleMessage = null;

const playerWrap = document.getElementById("player-wrap");
const badgeNum = document.getElementById("badge-num");
const badgeName = document.getElementById("badge-name");
const badgeTitle = document.getElementById("badge-title");
const unmuteButton = document.getElementById("unmute");
const goLiveButton = document.getElementById("go-live");
const playerStallFallback = document.getElementById("player-stall-fallback");
const playerStallMessageEl = document.getElementById("player-stall-message");
const playerStallRetryButton = document.getElementById("player-stall-retry");
const scheduleMessageEl = document.getElementById("schedule-message");

function slug(name) {
  return name.toLowerCase();
}

function channelNowState(channelName) {
  return channelNowStatePure(allVideos, schedules, channelName);
}

// Same never-throws contract as app.js's loadLineup(): a failure is
// recorded in lineupStatus, never left as an unhandled rejection.
async function loadLineup() {
  try {
    const data = await fetchLineupData();
    allVideos = data.videos;
    schedules = data.schedules;
    channelNames = Object.keys(schedules);
    lineupStatus = "success";
  } catch (err) {
    lineupStatus = "error";
  }
}

function renderScheduleMessage() {
  scheduleMessageEl.textContent = scheduleMessage ? t(scheduleMessage) : "";
  scheduleMessageEl.hidden = !scheduleMessage;
}

// Decides, via the same pure selectLineupMessage() app.js uses, whether
// the offline/schedule-failure message should replace the player — see
// tv.css for how #schedule-message is laid out as a full takeover of
// #player-wrap on this screen, the Player-screen equivalent of app.js's
// "message replaces the guide" treatment.
function applyLineupState() {
  scheduleMessage = selectLineupMessage({ online: navigator.onLine, status: lineupStatus });
  renderScheduleMessage();

  if (scheduleMessage) return; // nothing to play until this clears

  tryStartPlayback();
}

function tryStartPlayback() {
  if (!playerReady) return;
  if (currentChannel !== null) return; // already playing, e.g. a later retry
  if (lineupStatus !== "success") return;

  const initialChannel = pickInitialChannel();
  if (initialChannel === null) {
    showEmptyState();
    return;
  }
  tuneChannel(initialChannel);
}

// Identical selection logic to app.js's pickInitialChannel() — see the
// module comment above for why this is deliberately duplicated rather
// than shared.
function pickInitialChannel() {
  if (channelNames.length === 0) return null;

  const params = new URLSearchParams(window.location.search);
  const requested = params.get("channel");
  if (requested) {
    const match = channelNames.find((name) => slug(name) === requested.toLowerCase());
    if (match) return match;
  }

  const defaultChannel = channelNames.find((name) => schedules[name] && schedules[name].default);
  if (defaultChannel) return defaultChannel;

  return channelNames[0];
}

function setBadge({ num, name, title }) {
  badgeNum.textContent = num;
  badgeName.textContent = name;
  badgeTitle.textContent = title;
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
  player.mute();
  playerReady = true;
  tryStartPlayback();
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
  } else if (event.data === YT.PlayerState.PAUSED) {
    notePlaybackInterrupted();
  }

  if (event.data === YT.PlayerState.ENDED) {
    advanceToNext();
  }
}

function onPlayerError() {
  advanceToNext();
}

function toggleMute() {
  if (!player) return;
  if (player.isMuted()) {
    player.unMute();
    unmuteButton.textContent = t("tapToMuteLabel");
  } else {
    player.mute();
    unmuteButton.textContent = t("tapToUnmuteLabel");
  }
}

// Re-renders every piece of chrome text this module owns, in the
// newly-active language — same role as app.js's refreshChromeLanguage(),
// minus the guide-toggle/toolbar text this screen doesn't have.
function refreshChromeLanguage() {
  unmuteButton.textContent =
    player && !player.isMuted() ? t("tapToMuteLabel") : t("tapToUnmuteLabel");
  goLiveButton.textContent = t("goLiveLabel");
  if (lineupEmpty) showEmptyState();
  if (playerStalled) renderPlayerStallFallback();
  renderScheduleMessage();
}

onLanguageChange(refreshChromeLanguage);
refreshChromeLanguage();

unmuteButton.addEventListener("click", toggleMute);
goLiveButton.addEventListener("click", goLive);

// Same "m"/"l" keyboard shortcuts as app.js — real TV remotes have no
// direct equivalent for these (same situation already true of today's
// androidtv.html, which reused app.js verbatim), kept for parity rather
// than dropped silently. No guide to open/close on this screen, so unlike
// app.js there's nothing for the arrow keys or Escape to do here yet.
document.addEventListener("keydown", (event) => {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;

  if (key === "m") {
    toggleMute();
    return;
  }

  if (key === "l") {
    goLive();
  }
});

// Creating the player and loading the lineup are independent of each
// other (see tryStartPlayback() above) — same race as app.js's own
// constructPlayer() wiring.
function constructPlayer() {
  player = new YT.Player("player", {
    height: "100%",
    width: "100%",
    playerVars: {
      autoplay: 1,
      mute: 1,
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

// Auto-recovery: when connectivity returns, reload the schedule with no
// manual refresh required — same as app.js.
window.addEventListener("online", () => {
  loadLineup().then(applyLineupState);
});

loadLineup().then(applyLineupState);

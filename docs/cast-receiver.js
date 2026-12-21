// Cast receiver page: plays the live broadcast when docs/cast-receiver.html
// is opened directly in a browser (ticket #37), and also when launched as an
// actual Cast session and handed a channel via a "tune" message from
// docs/cast-sender.js (ticket #39, part of spec #35). The receiver also has
// its own D-pad-navigable channel menu and remote playback controls. It
// reuses
// the same shared modules app.js uses for position math (schedule.js) and
// fetch/offline-message sequencing (lineup-loader.js) so the two surfaces
// can never drift out of sync or duplicate buggy math.
import { watchLineup } from "./lineup-loader.js";
import { t } from "./i18n-ui.js";
import { currentPosition, videosForChannel } from "./schedule.js";
import { TUNE_NAMESPACE, TUNE_MESSAGE_TYPE } from "./cast-protocol.js";
import { isChannelAvailable } from "./channel-availability.js";
import { createReceiverChannelMenu } from "./cast-receiver-menu.js";

let allVideos = [];
let schedules = {};
let channelNames = [];
let currentChannel = null;
let currentVideos = [];
let currentIndex = -1;
let player = null;
let playerReady = false;

// Outcome of the most recent lineup-loader.js fetch cycle — "success" or
// "error". Paired with navigator.onLine by selectLineupMessage() (inside
// lineup-loader.js) to decide whether to show the offline/error message
// instead of playing.
let lineupStatus = "success";
// True for the span between onLineupData() and onLineupMessage() within one
// lineup-loader.js fetch cycle — see app.js's own copy of this flag for why
// it's needed to recover a precise success/error lineupStatus the same way
// the old hand-rolled loadLineup() tracked it.
let lineupDataArrivedThisCycle = false;

// A channel requested via a "tune" message that arrived before both the
// player and the lineup were ready to act on it — applied as soon as
// tryStartPlayback()'s own readiness check passes, in place of the default
// channel it would otherwise pick.
let pendingTuneChannel = null;

const messageEl = document.getElementById("receiver-message");
const channelMenu = createReceiverChannelMenu({
  document,
  menuOverlay: document.getElementById("channel-menu-overlay"),
  channelList: document.getElementById("channel-list"),
  menuToggle: document.getElementById("channel-menu-toggle"),
  getCurrentChannel: () => currentChannel,
  onSelectChannel: tuneToChannel,
});

// lineup-loader.js's onData hook: fires only on a successful fetch. Renders
// the channel menu here (rather than gating it on applyLineupState's "no
// message" check, same as the old hand-rolled loadLineup() didn't gate it
// either) so the menu reflects the latest lineup as soon as it's fetched.
function onLineupData(data) {
  allVideos = data.videos;
  schedules = data.schedules;
  channelNames = Object.keys(schedules);
  channelMenu.render(
    channelNames.map((name) => ({
      name,
      available: isChannelAvailable(videosForChannel(allVideos, name)),
    }))
  );
  lineupDataArrivedThisCycle = true;
}

function pickDefaultChannel() {
  if (channelNames.length === 0) return null;
  const defaultChannel = channelNames.find((name) => schedules[name] && schedules[name].default);
  return defaultChannel || channelNames[0];
}

function showMessage(text) {
  messageEl.textContent = text;
  messageEl.hidden = false;
}

function hideMessage() {
  messageEl.hidden = true;
}

// lineup-loader.js's onMessage hook: fires after every fetch cycle. Shows
// the shared offline/error message when the fetch itself failed or the
// browser is offline; otherwise lets playback start.
function onLineupMessage(message) {
  lineupStatus = lineupDataArrivedThisCycle ? "success" : "error";
  lineupDataArrivedThisCycle = false;

  if (message) {
    showMessage(t(message));
    return;
  }

  tryStartPlayback();
}

// Starts playback once both halves of startup are ready: the YouTube player
// (playerReady) and a successfully-loaded lineup (lineupStatus) — same
// two-sided wait as app.js's tryStartPlayback().
function tryStartPlayback() {
  if (!playerReady) return;
  if (currentChannel !== null) return;
  if (lineupStatus !== "success") return;

  const requested = pendingTuneChannel;
  pendingTuneChannel = null;
  if (requested !== null) tuneTo(requested);
  if (currentChannel !== null) return; // the requested tune succeeded

  const defaultChannel = pickDefaultChannel();
  if (defaultChannel === null) {
    showMessage(t("nothingInLineupLabel"));
    return;
  }
  tuneTo(defaultChannel);
}

// Switches to the given channel, computing its live broadcast position
// fresh (never the position at page load) — same approach as app.js's
// switchChannel(). Silently ignored if the name doesn't match a known
// channel, same as a stale/bad "tune" message would be. Shared by
// tryStartPlayback() (the default-channel path) and tuneToChannel() (an
// incoming "tune" message), so there's exactly one place that computes
// "what's playing right now" and hands it to the player.
function tuneTo(channelName) {
  if (!channelNames.includes(channelName)) return;

  currentChannel = channelName;
  currentVideos = videosForChannel(allVideos, channelName);
  const scheduleStartMs = new Date(schedules[channelName].scheduleStart).getTime();
  const { index, offset } = currentPosition(currentVideos, scheduleStartMs);

  if (index === -1) {
    showMessage(t("nothingInLineupLabel"));
    return;
  }

  playAt(index, offset);
}

// Entry point for an incoming "tune" message. Applies it immediately once
// both the player and the lineup are ready; otherwise queues it for
// tryStartPlayback() to pick up once they are.
function tuneToChannel(channelName) {
  if (playerReady && lineupStatus === "success") {
    tuneTo(channelName);
  } else {
    pendingTuneChannel = channelName;
  }
}

function playAt(index, offsetSeconds) {
  hideMessage();
  currentIndex = index;
  const video = currentVideos[index];
  player.loadVideoById({ videoId: video.id, startSeconds: offsetSeconds });
}

// Used when a video ends or errors out mid-playback — just move on within
// the current channel, same as app.js's advanceToNext().
function advanceToNext() {
  if (currentVideos.length === 0) return;
  playAt((currentIndex + 1) % currentVideos.length, 0);
}

function onPlayerReady() {
  playerReady = true;
  tryStartPlayback();
}

function onPlayerStateChange(event) {
  if (event.data === YT.PlayerState.ENDED) {
    advanceToNext();
  }
}

// On a video load/playback error, silently advance — same philosophy as
// app.js's onPlayerError (a bad video shouldn't stall the whole broadcast).
function onPlayerError() {
  advanceToNext();
}

// Cast receivers aren't subject to normal browser autoplay-mute
// restrictions, so playback starts unmuted with no tap-to-unmute step.
//
// window.onYouTubeIframeAPIReady is registered here too, but this module
// script is deferred until after the document parses — the YouTube API's
// own readiness check can fire before that and, finding nothing defined
// yet, skip calling it for good (see the inline shim in cast-receiver.html
// that this checks/overwrites below).
function initYouTubePlayer() {
  player = new YT.Player("player", {
    height: "100%",
    width: "100%",
    playerVars: {
      autoplay: 1,
      mute: 0,
      controls: 0,
      playsinline: 1,
    },
    events: {
      onReady: onPlayerReady,
      onStateChange: onPlayerStateChange,
      onError: onPlayerError,
    },
  });
}

if (window.__ytIframeApiReady) {
  initYouTubePlayer();
} else {
  window.onYouTubeIframeAPIReady = initYouTubePlayer;
}

// Fetches the lineup, decides the offline/error message, and auto-recovers
// on the browser's "online" event — same as app.js, via lineup-loader.js
// (ticket #9's original behavior, consolidated by #237).
watchLineup({ onData: onLineupData, onMessage: onLineupMessage });

// Cast Receiver SDK wiring (ticket #39): listens for the "tune" message
// docs/cast-sender.js sends on session start, and starts the receiver
// lifecycle.
const castReceiverContext = cast.framework.CastReceiverContext.getInstance();
castReceiverContext.addCustomMessageListener(TUNE_NAMESPACE, (event) => {
  const message = event.data;
  if (!message || message.type !== TUNE_MESSAGE_TYPE) return;
  if (typeof message.channel !== "string") return;
  tuneToChannel(message.channel);
});

// Physical remote's play/pause/volume/mute (ticket #41): this receiver
// never issues its own LOAD request (tuning happens entirely via the custom
// "tune" message above), so PlayerManager has no queued media of its own to
// act on. Each interceptor below drives the YouTube IFrame Player directly,
// then calls broadcastStatus() so PlayerManager's own state (and any
// connected sender's remote-control UI) reflects the change — the
// documented pattern for a receiver whose actual playback happens outside
// PlayerManager's default media element.
const playerManager = castReceiverContext.getPlayerManager();

playerManager.setMessageInterceptor(cast.framework.messages.MessageType.PLAY, (request) => {
  if (player) player.playVideo();
  playerManager.broadcastStatus(true);
  return request;
});

playerManager.setMessageInterceptor(cast.framework.messages.MessageType.PAUSE, (request) => {
  if (player) player.pauseVideo();
  playerManager.broadcastStatus(true);
  return request;
});

playerManager.setMessageInterceptor(cast.framework.messages.MessageType.SET_VOLUME, (request) => {
  if (player && request.volume) {
    if (typeof request.volume.level === "number") {
      player.setVolume(Math.round(request.volume.level * 100));
    }
    if (typeof request.volume.muted === "boolean") {
      if (request.volume.muted) {
        player.mute();
      } else {
        player.unMute();
      }
    }
  }
  playerManager.broadcastStatus(true);
  return request;
});

// disableIdleTimeout: this receiver never calls playerManager.load() — video
// plays via the YouTube IFrame API directly, driven by the "tune" message
// above — so CAF has no media session to call "active" and would otherwise
// tear the app down on its default idle timeout shortly after launch.
castReceiverContext.start({ disableIdleTimeout: true });

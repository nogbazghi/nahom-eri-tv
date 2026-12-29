import { watchLineup } from "./lineup-loader.js";
import { t, onLanguageChange } from "./i18n-ui.js";
import {
  currentPosition,
  videosForChannel as videosForChannelPure,
  channelNowState as channelNowStatePure,
} from "./schedule.js";
import { isChannelAvailable } from "./channel-availability.js";
import { createListNav } from "./nav.js";
import { createFavoriteToggle, getFavorites, pruneFavorites } from "./favorites-ui.js";
import { createDayViewControl, renderDayViewEntries } from "./day-view-ui.js";
import { createShareControl, createLiveEventShareControl } from "./share-ui.js";
import { resolveLiveEventFromShareLink } from "./share.js";
import { buildGuideSections } from "./guide-sections.js";
import { filterChannelNames } from "./guide-filter.js";
import {
  setPlatform,
  retuneWatchTracking,
  notePlaybackPlaying,
  notePlaybackInterrupted,
} from "./viewership-ui.js";

// This is the regular web entry point (as opposed to tv-player.js, Android
// TV's own entry point) — set once, at module load, per ADR-0027/ticket
// #232, so viewership-ui.js's beacon can tell web watches from TV watches.
setPlatform("web");

let allVideos = [];
let schedules = {};
let channelNames = [];
let liveEvents = []; // docs/data/videos.json's top-level liveEvents array, as-is
let currentChannel = null;
let currentVideos = [];
// The Live event row currently tuned into, or null while a Channel is tuned
// instead — mutually exclusive with a cyclic-lineup position, since a Live
// event has exactly one video and no lineup to compute a position within
// (ticket #86, part of spec #82). currentChannel is left alone when this is
// set, so e.g. the guide can still remember "the last real channel" for
// openGuide()'s focus restore once a Channel is tuned again — Cast (out of
// scope for Live events here) is told separately, via tuneLiveEvent()'s own
// "neritv:channel" dispatch with a null channel.
let currentLiveEvent = null;
let player = null;
let currentIndex = -1;
let guideOpen = false;
// The Channel filter's current query (docs/guide-filter.js), reset to empty
// every time the guide panel closes (and so also on reopen) — ticket #261,
// part of spec #248. Only ever read by renderGuide(), which re-derives the
// Channel list section's rows from it; never written anywhere but the
// input's own "input" listener and the reset points below.
let channelFilterQuery = "";
// The Channel list section row (by channel name) that currently holds
// keyboard focus, or null — ticket #262, part of spec #248. renderGuide()
// rebuilds every row from scratch on each keystroke, destroying whatever DOM
// node guideNav had focused, and nav.js exposes no getter for its own
// focusedIndex — so this is the only record of "the row guideNav currently
// considers focused" that survives a re-render. Kept in sync by the focusin
// listener below; read by the filter input's "input" listener to recover
// focus afterwards.
let focusedChannelListName = null;
// True while the Day view panel (ticket #266, part of spec #264) is showing
// over the player/guide — tracked the same way guideOpen is, so the global
// keydown handler can treat it as modal (Escape/Back closes it instead of
// whatever Escape/arrow handling would otherwise run) and so closeDayView()
// can no-op if it's somehow called while already closed.
let dayViewOpen = false;
// The Channel row to return keyboard/remote focus to once the Day view
// closes — ticket #266's "closing returns focus to the row it was opened
// from" acceptance criterion. Set by openDayView(), cleared by
// closeDayView(). refreshChromeLanguage() below skips its usual
// renderGuide() while this is set, specifically so a language toggle can't
// rebuild the guide's rows out from under this reference while the Day view
// is open.
let dayViewReturnFocusRow = null;
let playerReady = false;
// True while a Cast session is active and the remote view (#casting-view)
// is showing in place of the local player/guide (ticket #40, part of spec
// #35) — set/cleared by the "neritv:cast-session" listener near the bottom
// of this file, which cast-sender.js dispatches on session start/end.
let casting = false;
// True while the "Nothing in the lineup yet" empty state (showEmptyState())
// is the badge's current content — tracked so a language toggle can
// re-render it correctly without guessing from other state. Cleared the
// moment real playback starts (playAt()).
let lineupEmpty = false;

// True once the player-stall fallback (ticket #172, part of spec #169) is
// showing — tracked the same way lineupEmpty is, so a language toggle while
// stalled can re-render its text without guessing from the DOM. Cleared only
// by a real reload (the fallback's only exit), never set back to false by
// this module itself.
let playerStalled = false;
// setTimeout id for the stall-detection window armed at startup, below;
// cleared the moment onPlayerReady() actually fires. null once cleared (or
// once it has already fired) so clearing twice is harmless.
let playerStallTimeoutId = null;

// True once the Live event "ended" fallback (showLiveEventEndedState(),
// ticket #285 part of spec #282) is showing — tracked the same way
// lineupEmpty/playerStalled are, so a language toggle while it's up can
// re-render its text without guessing from the DOM. Cleared either by
// liveEventEndedBackButton's own handler (the only way out while the
// state is showing) or never set in the first place for any other startup
// path.
let liveEventEnded = false;

// Outcome of the most recent lineup-loader.js fetch cycle — "success" or
// "error". Paired with navigator.onLine by selectLineupMessage() (inside
// lineup-loader.js) to decide what, if anything, replaces the guide. Set
// from onLineupMessage() below, lineup-loader.js's own status arg (computed
// once there, as the single source of truth for this).
let lineupStatus = "success";
// The message currently shown in place of the guide, or null when the real
// schedule is showing. Mirrors scheduleMessageEl so renderGuide() etc. can
// check it without reading back from the DOM.
let scheduleMessage = null;

const CHANNEL_DOT_COLORS = ["var(--accent)", "var(--kebire)", "#9a7fd1", "#d97757"];

// Drives focus through the guide's channel rows — see nav.js. Keyboard and
// touch (swipe) are the two input sources wired up so far; a later TV-stick
// remote feeds the same move()/activate() calls from its own input events.
const guideNav = createListNav({
  getItems: () =>
    Array.from(guideRows.querySelectorAll(".guide-row")).filter(
      (row) => row.getAttribute("aria-disabled") !== "true",
    ),
  onActivate: (row) => {
    if (row.dataset.liveEventVideoId) {
      tuneLiveEventFromRow(row);
    } else {
      switchChannel(row.dataset.channel);
    }
  },
});

const playerWrap = document.getElementById("player-wrap");
const cornerBadge = document.getElementById("corner-badge");
const badgeNum = document.getElementById("badge-num");
const badgeName = document.getElementById("badge-name");
const badgeTitle = document.getElementById("badge-title");
const goLiveButton = document.getElementById("go-live");
const playerStallFallback = document.getElementById("player-stall-fallback");
const playerStallMessageEl = document.getElementById("player-stall-message");
const playerStallRetryButton = document.getElementById("player-stall-retry");
const liveEventEndedFallback = document.getElementById("live-event-ended-fallback");
const liveEventEndedMessageEl = document.getElementById("live-event-ended-message");
const liveEventEndedBackButton = document.getElementById("live-event-ended-back");
const guidePanel = document.getElementById("guide-panel");
const guideRows = document.getElementById("guide-rows");
const guideToggle = document.getElementById("guide-toggle");
const guideFilterInput = document.getElementById("guide-filter-input");
const guideFilterClear = document.getElementById("guide-filter-clear");
const guideFilterEmpty = document.getElementById("guide-filter-empty");
const dayViewPanel = document.getElementById("day-view-panel");
const dayViewChannelNameEl = document.getElementById("day-view-channel-name");
const dayViewListEl = document.getElementById("day-view-list");
const dayViewCloseButton = document.getElementById("day-view-close");
const toolbarChan = document.getElementById("toolbar-chan");
const scheduleMessageEl = document.getElementById("schedule-message");
const localView = document.getElementById("local-view");
const castingView = document.getElementById("casting-view");
const castingDeviceNameEl = document.getElementById("casting-device-name");
const castingChannelNameEl = document.getElementById("casting-channel-name");
const castingChannelList = document.getElementById("casting-channel-list");
const stopCastingButton = document.getElementById("stop-casting");

function slug(name) {
  return name.toLowerCase();
}

// lineup-loader.js's onData hook: fires only on a successful fetch, with
// the freshly-fetched lineup (see ticket #237, consolidating what used to
// be this file's own hand-rolled loadLineup()).
function onLineupData(data) {
  allVideos = data.videos;
  schedules = data.schedules;
  channelNames = Object.keys(schedules);
  pruneFavorites(channelNames);
  liveEvents = data.liveEvents;
}

// lineup-loader.js's onMessage hook: fires after every fetch cycle — the
// initial one and every retry triggered by its own "online" listener — with
// whatever selectLineupMessage() decided (connectivity + how the fetch
// went) and that cycle's own fetch status. Shows the offline/error state or
// lets playback proceed.
function onLineupMessage(message, status) {
  lineupStatus = status;

  scheduleMessage = message;
  renderScheduleMessage();

  if (scheduleMessage) return; // nothing to play until this clears

  tryStartPlayback();
  if (guideOpen) renderGuide(); // refresh an already-open guide after a retry
}

// scheduleMessage holds a docs/i18n.js translation *key* (see
// offline-message.js's LINEUP_FAILURE_MESSAGE_KEY), not display text — it's
// resolved to the active language's string here, at render time, so it
// stays correct across a language toggle with no re-fetch needed.
function renderScheduleMessage() {
  scheduleMessageEl.textContent = scheduleMessage ? t(scheduleMessage) : "";
  scheduleMessageEl.hidden = !scheduleMessage;
}

// Starts playback once both halves of startup are ready: the YouTube player
// (playerReady, via onPlayerReady) and a successfully-loaded lineup
// (lineupStatus). These resolve independently and in either order — notably,
// opening the app with no connection at all means the cross-origin YouTube
// iframe API script never loads and playerReady never becomes true, while
// lineup-loader.js's own fetch (same-origin, independent of the YouTube API)
// still runs and can still report the offline state.
function tryStartPlayback() {
  if (!playerReady) return;
  // Already playing — e.g. a later retry, or whichever of
  // playerReady/the lineup fetch resolved second arriving after the other
  // already started something. liveEventEnded is deliberately NOT part of
  // this guard: either half can resolve first (see the comment just
  // above), so an early call can land here before liveEvents has its real
  // data (still its [] startup default) and wrongly conclude the requested
  // Live event is gone — the same race showEmptyState() below has always
  // tolerated for pickInitialChannel()'s ?channel= case. Leaving
  // liveEventEnded out of the guard lets the *next* call (once the lineup
  // has genuinely loaded) re-resolve and correct it, the same way
  // currentChannel staying null lets a later call correct an early
  // showEmptyState().
  if (currentChannel !== null || currentLiveEvent !== null) return;
  if (lineupStatus !== "success") return;

  // ?live=<videoId> (ticket #285, part of spec #282) is resolved first,
  // the same way ?channel= is resolved inside pickInitialChannel() below —
  // a match tunes straight to that Live event; no match means the event
  // has aged out of the guide (ADR-0035's "ended" state, never a silent
  // fallthrough to the usual default-Channel pick below).
  const requestedLiveEventId = new URLSearchParams(window.location.search).get("live");
  if (requestedLiveEventId) {
    const match = resolveLiveEventFromShareLink(requestedLiveEventId, liveEvents);
    if (match) {
      if (liveEventEnded) hideLiveEventEndedState();
      tuneLiveEvent(match);
    } else {
      showLiveEventEndedState();
    }
    return;
  }

  currentChannel = pickInitialChannel();
  if (currentChannel === null) {
    showEmptyState();
    return;
  }
  switchChannel(currentChannel);
}

function videosForChannel(channelName) {
  return videosForChannelPure(allVideos, channelName);
}

function channelNowState(channelName) {
  return channelNowStatePure(allVideos, schedules, channelName);
}

// The next `count` videos in a channel's own cyclic lineup after whatever is
// playing now, with how many seconds from now each one starts. Wraps around
// for channels with only 1-2 videos, same as advanceToNext() does.
function upcomingForChannel(channelName, count) {
  const { videos, index, offset } = channelNowState(channelName);
  if (index === -1 || videos.length === 0) return [];

  const list = [];
  let startsIn = videos[index].duration - offset;
  for (let i = 1; i <= count; i++) {
    const idx = (index + i) % videos.length;
    list.push({ video: videos[idx], startsInSeconds: startsIn });
    startsIn += videos[idx].duration;
  }
  return list;
}

function formatStartsIn(seconds) {
  const mins = Math.round(seconds / 60);
  if (mins < 1) return "next";
  if (mins < 60) return `+${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem === 0 ? `+${hrs}h` : `+${hrs}h ${rem}m`;
}

// The guide-row countdown for a not-yet-started Live event — same
// min/hour formatting convention as formatStartsIn() above (and, like that
// function, chrome text that isn't run through t(): both describe a
// relative duration, which the i18n copy deck has never covered).
function formatLiveEventCountdown(secondsUntilStart) {
  const mins = Math.max(1, Math.round(secondsUntilStart / 60));
  if (mins < 60) return `Starts in ${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem === 0 ? `Starts in ${hrs}h` : `Starts in ${hrs}h ${rem}m`;
}

// The corner badge + toolbar label's shared shape, whatever is tuned —
// a Channel (updateBadge()) and a Live event (updateLiveEventBadge()) only
// differ in where `num`/`name`/`title` come from, not in which DOM nodes
// get written.
function setBadge({ num, name, title }) {
  badgeNum.textContent = num;
  badgeName.textContent = name;
  badgeTitle.textContent = title;
  toolbarChan.textContent = name;
  revealBadge();
  armBadgeAutoHideTimer();
}

// Ticket #213 (part of spec #211): auto-hides the Corner badge after
// BADGE_AUTO_HIDE_MS of uninterrupted PLAYING, reappearing on any User
// gesture (see AUTOPLAY_GESTURE_EVENTS below, which this reuses), on pause,
// on resume, or on a new video/channel (via setBadge() above). One timer per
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

// Badge equivalent of updateBadge(), for a tuned Live event — no channel
// index to show (a Live event isn't in channelNames), so the num slot
// carries the same 🔴 marker renderGuide() uses for its row instead.
function updateLiveEventBadge(event) {
  setBadge({ num: "🔴", name: event.displayName, title: event.title || event.displayName });
}

// Enabled/disabled state is driven entirely by isChannelAvailable(currentVideos)
// — the same check #53/#54 use for the guide row/player empty state (ticket
// #52) — so all three consumers can never disagree about whether the current
// channel has anything scheduled. A tuned Live event has no lineup to check
// availability against at all, so it's unconditionally enabled instead
// (ticket #86) — "Go to Live" always has a real live edge to jump back to.
function updateGoLiveButton() {
  goLiveButton.disabled = currentLiveEvent ? false : !isChannelAvailable(currentVideos);
}

function showEmptyState() {
  lineupEmpty = true;
  playerWrap.classList.add("is-unavailable");
  badgeNum.textContent = "";
  badgeName.textContent = "";
  badgeTitle.textContent = t("nothingInLineupLabel");
  toolbarChan.textContent = "";
  updateGoLiveButton();
}

// Shared by playAt() and playLiveEvent(): whatever's about to play, the
// empty-state styling from a previous showEmptyState() needs clearing first.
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

// Used when a video ends or errors out mid-playback — just move on within
// the current channel, rather than recomputing the broadcast position
// (which would skip back to wherever the schedule "really" is right now).
// A no-op while a Live event is tuned (currentVideos is always empty then —
// there's exactly one video, not a lineup to advance within).
function advanceToNext() {
  if (currentVideos.length === 0) return;
  playAt((currentIndex + 1) % currentVideos.length, 0);
}

// Tunes the player directly to a Live event's own video id — no lineup,
// no computed position, just that one video (ticket #86, part of spec #82).
function playLiveEvent(event) {
  clearEmptyState();
  currentIndex = -1;
  updateLiveEventBadge(event);
  updateGoLiveButton();
  player.loadVideoById({ videoId: event.id });
}

function tuneLiveEvent(event) {
  currentLiveEvent = event;
  currentVideos = [];
  // A Live event's watch never counts toward the per-Channel viewership
  // signal (ticket #115, part of #113) — tuningId null means it can never
  // qualify, however long it plays.
  retuneWatchTracking(null);
  // Tells cast-sender.js there's no Channel to hand off right now, same
  // contract switchChannel() uses — Live events stay unsupported for Cast
  // (spec #82), so a session started while one is tuned should find nothing
  // to send rather than silently casting whatever Channel played last.
  window.dispatchEvent(new CustomEvent("neritv:channel", { detail: { channel: null } }));
  closeGuide();
  playLiveEvent(event);
}

// Reads the event's own fields back off the row renderGuide() built for it
// (see the data-live-event-* attributes there) — the same dataset-driven
// activation pattern switchChannel(row.dataset.channel) already uses.
function tuneLiveEventFromRow(row) {
  tuneLiveEvent({
    id: row.dataset.liveEventVideoId,
    displayName: row.dataset.liveEventDisplayName,
    title: row.dataset.liveEventTitle,
  });
}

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

// Builds one guide row for a currently-visible Live event — deliberately
// kept the same shape (.guide-row > .guide-chan + .guide-track > .guide-cell)
// as a Channel row below, so the two read as one list rather than two
// different kinds of thing (ticket #86, part of spec #82). Always
// selectable (a visible Live event always has its one video to tune to),
// unlike a Channel row, which can be disabled when nothing's scheduled.
function renderLiveEventRow(event, nowMs) {
  const row = document.createElement("div");
  row.className = "guide-row";
  row.dataset.liveEventVideoId = event.id;
  row.dataset.liveEventDisplayName = event.displayName;
  row.dataset.liveEventTitle = event.title || event.displayName;
  row.tabIndex = -1;
  row.setAttribute("role", "button");
  row.addEventListener("click", () => tuneLiveEventFromRow(row));
  row.addEventListener("keydown", (keyEvent) => {
    if (keyEvent.key === "Enter" || keyEvent.key === " ") {
      keyEvent.preventDefault();
      guideNav.activate();
    }
  });

  const chan = document.createElement("div");
  chan.className = "guide-chan";
  chan.innerHTML =
    `<span class="num mono">🔴</span>` +
    `<span class="dot" style="background:var(--accent)"></span>` +
    `<span class="name"></span>`;
  chan.querySelector(".name").textContent = event.displayName;
  // Appended last, after the row's other content (spec #282's required
  // control-cluster order — a Live event row has no Favorite toggle/Day
  // view control to sit after, unlike a Channel row's buildChannelRow()
  // below) — ticket #285, part of spec #282.
  chan.appendChild(createLiveEventShareControl(event.displayName, event.id));
  row.appendChild(chan);

  const track = document.createElement("div");
  track.className = "guide-track";

  const startMs = new Date(event.scheduledStart).getTime();
  const started = nowMs >= startMs;

  const cell = document.createElement("div");
  cell.className = started ? "guide-cell now" : "guide-cell";
  const start = document.createElement("span");
  start.className = "start mono";
  start.textContent = started
    ? t("nowLabel")
    : formatLiveEventCountdown((startMs - nowMs) / 1000);
  cell.appendChild(start);
  cell.appendChild(document.createTextNode(event.title || event.displayName));
  track.appendChild(cell);

  row.appendChild(track);
  return row;
}

// Rebuilds the whole guide from the current favorites + lineup state, so a
// toggle's Favorites-section copy and full-list copy — and the section's own
// presence — can never drift out of sync with each other (ticket #93, part
// of #89). Passed to createFavoriteToggle() as its onChange.
//
// Refocuses the full-list copy specifically, never the Favorites-section
// one: every channel always has exactly one full-list copy, whichever copy
// was just toggled, so it's the one stable target to land back on — unlike
// the Favorites-section copy, which can vanish out from under an
// un-favorite (or a findIndex() match would otherwise land on the "wrong"
// copy's row, document order being all that distinguishes two rows sharing
// the same dataset.channel).
function onFavoriteToggled(channelName) {
  renderGuide();
  guideNav.focusWhere((row) => isChannelListRow(row) && row.dataset.channel === channelName);
}

// Builds one guide row for a Channel — the shared markup/behavior between a
// favorited channel's copy in the Favorites section and its copy in the full
// channel list (ticket #93, part of #89). `name`'s fixed position in
// channelNames (not wherever it happens to render) decides its row
// number/dot color, so both copies always agree.
function buildChannelRow(name) {
  const position = channelNames.indexOf(name);
  const { videos, index } = channelNowState(name);
  const available = isChannelAvailable(videos);

  const row = document.createElement("div");
  row.className = "guide-row";
  row.dataset.channel = name;
  row.tabIndex = -1; // focus is managed entirely by guideNav, not Tab order
  // A role is required for aria-disabled to be exposed by assistive tech at
  // all — a roleless div's aria-disabled is commonly ignored by screen readers.
  row.setAttribute("role", "button");
  if (available) {
    row.addEventListener("click", () => switchChannel(name));
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault(); // stop Space from also scrolling the page
        guideNav.activate();
      }
    });
  } else {
    row.setAttribute("aria-disabled", "true");
  }

  const chan = document.createElement("div");
  chan.className = "guide-chan";
  const dotColor = CHANNEL_DOT_COLORS[position % CHANNEL_DOT_COLORS.length];
  chan.innerHTML =
    `<span class="num mono">${String(position + 1).padStart(2, "0")}</span>` +
    `<span class="dot" style="background:${dotColor}"></span>` +
    `<span class="name"></span>`;
  chan.querySelector(".name").textContent = name;
  chan.appendChild(createFavoriteToggle(name, onFavoriteToggled));
  // Unconditional, same as the Favorite toggle just above — including on an
  // unavailable (nothing-scheduled) row, since dayViewEntries() naturally
  // returns [] for one and openDayView() already renders that as the same
  // "nothing scheduled" state (ticket #266, part of spec #264). Never added
  // to a Live event row — renderLiveEventRow() below never calls this.
  chan.appendChild(createDayViewControl(() => openDayView(row, name)));
  // Appended last, after both the Favorite toggle and the Day view control
  // (spec #282's required row control-cluster order, ticket #284) — null on
  // a disabled (nothing-scheduled) row or any TV Platform App, in which case
  // there's nothing to append. Never added to a Live event row —
  // renderLiveEventRow() above never calls this (ticket #285, blocked on
  // this one, owns that).
  const shareControl = createShareControl(name, slug(name), available);
  if (shareControl) chan.appendChild(shareControl);
  row.appendChild(chan);

  const track = document.createElement("div");
  track.className = "guide-track";

  if (index === -1) {
    const cell = document.createElement("div");
    cell.className = "guide-cell";
    cell.textContent = t("nothingScheduledLabel");
    track.appendChild(cell);
  } else {
    const nowCell = document.createElement("div");
    nowCell.className = "guide-cell now";
    const nowStart = document.createElement("span");
    nowStart.className = "start mono";
    nowStart.textContent = t("nowLabel");
    nowCell.appendChild(nowStart);
    nowCell.appendChild(document.createTextNode(videos[index].title));
    track.appendChild(nowCell);

    upcomingForChannel(name, 2).forEach(({ video, startsInSeconds }) => {
      const cell = document.createElement("div");
      cell.className = "guide-cell";
      const start = document.createElement("span");
      start.className = "start mono";
      start.textContent = formatStartsIn(startsInSeconds);
      cell.appendChild(start);
      cell.appendChild(document.createTextNode(video.title));
      track.appendChild(cell);
    });
  }

  row.appendChild(track);
  return row;
}

// The Favorites section pinned near the top of the guide (ticket #93, part
// of #89): a heading plus one buildChannelRow() per currently-visible
// favorite, in favorited order. Only ever called with a non-empty list —
// renderGuide() omits the section entirely otherwise.
function buildFavoritesSection(favoriteNames) {
  const section = document.createElement("div");
  section.className = "guide-favorites";

  const heading = document.createElement("div");
  heading.className = "guide-section-heading";
  heading.textContent = t("favoritesSectionLabel");
  section.appendChild(heading);

  favoriteNames.forEach((name) => {
    section.appendChild(buildChannelRow(name));
  });

  return section;
}

function renderGuide() {
  guideRows.innerHTML = "";
  guideNav.reset();

  const nowMs = Date.now();
  const sections = buildGuideSections(liveEvents, nowMs, getFavorites(), channelNames);
  let filteredChannelCount = 0;

  sections.forEach((section) => {
    if (section.kind === "liveEvents") {
      section.items.forEach((event) => {
        guideRows.appendChild(renderLiveEventRow(event, nowMs));
      });
    } else if (section.kind === "favorites") {
      guideRows.appendChild(buildFavoritesSection(section.items));
    } else if (section.kind === "channels") {
      const filteredNames = filterChannelNames(channelFilterQuery, section.items);
      filteredChannelCount = filteredNames.length;
      filteredNames.forEach((name) => {
        guideRows.appendChild(buildChannelRow(name));
      });
    }
  });

  guideFilterEmpty.hidden = filteredChannelCount > 0;
}

function openGuide() {
  guideOpen = true;
  renderGuide();
  guidePanel.hidden = false;
  guideToggle.textContent = t("guideToggleCloseLabel");
  guideToggle.setAttribute("aria-expanded", "true");
  guideNav.focusWhere((row) =>
    currentLiveEvent
      ? row.dataset.liveEventVideoId === currentLiveEvent.id
      : row.dataset.channel === currentChannel,
  );
}

function closeGuide() {
  if (!guideOpen) return; // avoid stealing focus on e.g. the initial switchChannel() call
  guideOpen = false;
  guideNav.reset();
  guidePanel.hidden = true;
  guideToggle.textContent = t("guideToggleOpenLabel");
  guideToggle.setAttribute("aria-expanded", "false");
  guideToggle.focus();
  clearChannelFilter();
}

// Resets the Channel filter back to its empty state — every guide close
// (ticket #261, part of spec #248), and also the "×" button/Escape-while-
// focused clear action, which share the exact same reset.
function clearChannelFilter() {
  channelFilterQuery = "";
  guideFilterInput.value = "";
  guideFilterClear.hidden = true;
  renderGuide();
}

// renderDayViewEntries()'s own args, derived fresh from `channelName` — shared
// by openDayView() and refreshChromeLanguage()'s re-render on a language
// toggle, so the two can't drift apart on how those args are built.
function dayViewRenderArgs(channelName) {
  return {
    videos: videosForChannel(channelName),
    scheduleStartMs: new Date(schedules[channelName].scheduleStart).getTime(),
    nowMs: Date.now(),
  };
}

// Opens the Day view panel for `channelName`'s row, over the guide/player —
// ticket #266, part of spec #264. Builds its entry list fresh every time
// (dayViewEntries()'s cyclic-lineup math is cheap, same reasoning renderGuide()
// already applies to the guide's own rows) rather than caching anything.
function openDayView(row, channelName) {
  dayViewReturnFocusRow = row;
  dayViewChannelNameEl.textContent = channelName;
  const nowEl = renderDayViewEntries(dayViewListEl, dayViewRenderArgs(channelName));
  dayViewOpen = true;
  dayViewPanel.hidden = false;
  if (nowEl) nowEl.scrollIntoView({ block: "center" });
  dayViewCloseButton.focus();
}

// Closes the Day view panel and returns focus to the row it was opened from
// (ticket #266's own acceptance criterion) — the global keydown handler's
// Escape/Backspace case and #day-view-close's click both go through this, so
// neither can drift from the other.
function closeDayView() {
  if (!dayViewOpen) return;
  dayViewOpen = false;
  dayViewPanel.hidden = true;
  const row = dayViewReturnFocusRow;
  dayViewReturnFocusRow = null;
  if (row) row.focus();
}

// True for a row that's the full channel list's own copy — excludes both the
// Favorites section's copy of a favorited channel and Live event rows
// (neither has a plain dataset.channel sitting outside .guide-favorites) —
// ticket #262, part of spec #248. onFavoriteToggled() drew this same
// distinction inline before this ticket; now shared since the filter
// hand-off/recovery below needs it too.
function isChannelListRow(row) {
  return Boolean(row.dataset.channel) && !row.closest(".guide-favorites");
}

function channelListRows() {
  return Array.from(guideRows.querySelectorAll(".guide-row[data-channel]")).filter(isChannelListRow);
}

// Restores keyboard focus after a Channel filter keystroke re-renders the
// guide out from under whatever row guideNav had focused — ticket #262, part
// of spec #248. Re-focuses the same channel if it still matches the new
// query; otherwise lands on the first still-visible matching row, reusing
// the same guideNav.focusWhere(...) pattern onFavoriteToggled() uses after
// its own re-render, so focus never appears to vanish onto a row that's no
// longer there. A no-op unless a Channel list row held focus before this
// keystroke (e.g. focus is still in the filter input itself), or the query
// now matches no channels at all — guideNav.focusWhere(...) falls back to
// the globally-first row (nav.js), which could be a Live event/Favorites
// row outside the Channel list section entirely, so that call is skipped
// rather than risk landing focus there.
function recoverChannelListFocus() {
  const name = focusedChannelListName;
  if (!name) return;
  const rows = channelListRows();
  if (rows.length === 0) return;
  const stillVisible = rows.some((row) => row.dataset.channel === name);
  guideNav.focusWhere((row) =>
    stillVisible ? isChannelListRow(row) && row.dataset.channel === name : isChannelListRow(row)
  );
}

function toggleGuide() {
  if (guideOpen) {
    closeGuide();
  } else {
    openGuide();
  }
}

function switchChannel(name) {
  currentChannel = name;
  currentLiveEvent = null;
  // A Channel switch or re-tune (e.g. "Go to Live") always resets the
  // per-channel watch-qualification tracking toward this tuning (ticket
  // #115, part of #113) — never skipped, even when re-selecting the
  // channel already tuned in.
  retuneWatchTracking(name);
  // Lets cast-sender.js (ticket #39) know which channel is showing locally,
  // without importing it here — app.js stays ignorant of casting entirely.
  window.dispatchEvent(new CustomEvent("neritv:channel", { detail: { channel: name } }));

  const params = new URLSearchParams(window.location.search);
  params.set("channel", slug(name));
  // A Channel is always the explicit choice here, so any stale ?live=
  // Share link param (ticket #285, part of spec #282) from the URL this
  // page loaded with must go too — left in place, a refresh would hand it
  // straight back to tryStartPlayback()'s ?live= resolution above
  // pickInitialChannel()'s ?channel= path, re-triggering the "ended" state
  // (ADR-0035) this very call may have just been the recovery from.
  params.delete("live");
  const newUrl = `${window.location.pathname}?${params.toString()}${window.location.hash}`;
  window.history.replaceState(null, "", newUrl);

  currentVideos = videosForChannel(currentChannel);
  const scheduleStartMs = new Date(schedules[currentChannel].scheduleStart).getTime();
  const { index, offset } = currentPosition(currentVideos, scheduleStartMs);

  closeGuide();

  if (!isChannelAvailable(currentVideos)) {
    showEmptyState();
    return;
  }
  playAt(index, offset);
}

// While tuned to a Live event: a real live-edge jump on the stream itself
// (ticket #86, part of spec #82) — seeking to the end of the currently
// buffered range is the standard way to catch a live YouTube broadcast back
// up to "now", as opposed to switchChannel()'s reload-and-recompute, which
// only makes sense for a Channel's cyclic lineup.
function goLiveOnLiveEvent() {
  player.seekTo(player.getDuration(), true);
  player.playVideo();
}

// Re-tunes the current channel to its live broadcast position and resumes
// playback — identical in effect to reselecting the channel from the guide,
// since it's the same switchChannel() call (ticket #55, part of #46). A
// no-op while the current channel has nothing scheduled — the native
// `disabled` attribute already blocks a mouse/touch click, but the "l" key
// isn't gated by it, so this checks the same isChannelAvailable() source of
// truth updateGoLiveButton() drives the button's `disabled` state from.
function goLive() {
  if (currentLiveEvent) {
    goLiveOnLiveEvent();
    return;
  }
  if (!currentChannel || !isChannelAvailable(currentVideos)) return;
  switchChannel(currentChannel);
}

// Rebuilds the remote view's channel switcher (ticket #40) — one button per
// channel, highlighting whichever is currently tuned. Cheap enough to
// rebuild wholesale on every tune rather than diffing, same approach
// renderGuide() takes for the guide panel.
function renderCastingChannelList() {
  castingChannelList.innerHTML = "";
  channelNames.forEach((name) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = name;
    if (name === currentChannel) button.classList.add("active");
    button.addEventListener("click", () => remoteSwitchChannel(name));
    castingChannelList.appendChild(button);
  });
}

// Channel switching from the remote view, while a Cast session is active:
// sends the TV a "tune" message instead of driving the local player (which
// stays stopped throughout — see enterCastingView()). "neritv:channel" keeps
// cast-sender.js's own notion of the current channel in sync (the same
// event switchChannel() dispatches locally); "neritv:tune-request" is what
// actually tells it to send the tune message right now, since merely
// updating that channel wouldn't otherwise trigger a send mid-session.
function remoteSwitchChannel(name) {
  if (name === currentChannel) return; // already tuned, nothing to send
  currentChannel = name;
  window.dispatchEvent(new CustomEvent("neritv:channel", { detail: { channel: name } }));
  window.dispatchEvent(new CustomEvent("neritv:tune-request"));
  castingChannelNameEl.textContent = currentChannel;
  renderCastingChannelList();
}

// Swaps the local player/guide out for the minimal casting remote (ticket
// #40). Stops the local player outright (not just pauses it) — no point
// decoding video the phone isn't showing anymore.
function enterCastingView(deviceName) {
  casting = true;
  if (player) player.stopVideo();
  closeGuide();
  castingDeviceNameEl.textContent = deviceName || "";
  castingChannelNameEl.textContent = currentChannel || "";
  renderCastingChannelList();
  localView.hidden = true;
  castingView.hidden = false;
}

// Swaps back to the local player/guide once a Cast session ends. Resumes
// playback via the same switchChannel() path a manual channel change uses,
// so the position is computed fresh against the live schedule — never
// wherever the TV happened to be when the session ended.
function exitCastingView() {
  casting = false;
  castingView.hidden = true;
  localView.hidden = false;
  if (currentChannel !== null) {
    switchChannel(currentChannel);
  } else {
    tryStartPlayback();
  }
}

function onPlayerReady() {
  if (playerStallTimeoutId !== null) {
    clearTimeout(playerStallTimeoutId);
    playerStallTimeoutId = null;
  }
  playerReady = true;
  tryStartPlayback();
}

// Ticket #172 (part of spec #169): fires once PLAYER_STALL_TIMEOUT_MS has
// elapsed with onPlayerReady() still not having run — regardless of *why*:
// offline before the IFrame API script even loads, a stale cached shell
// (the specific cause ticket #164 diagnosed), YouTube's own widget
// misbehaving, anything. A blank #player left that way forever is a silent
// failure from the viewer's perspective; this replaces it with a visible,
// actionable affordance instead.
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
  // A full reload, not a retry-in-place — simplest correct fix for a stuck
  // player, and it also happens to pick up any pending Service Worker
  // update along the way, for free (this ticket is independent of, and
  // doesn't rely on, the separate cache-name/shell-asset work in #170/#171).
  window.location.reload();
});

// ADR-0035/ticket #285 (part of spec #282): a stale ?live=<videoId> Share
// link — one whose Live event has already been removed from the guide —
// shows this explicit "ended" state in place of #player, with a path back
// to the channel list, rather than silently falling through to the usual
// default-Channel pick or redirecting off-site to the raw YouTube video.
// Same full-takeover shape as showPlayerStallFallback() above (reuses its
// .player-stall-fallback CSS), since both replace a #player that has
// nothing real to show rather than overlaying a control on one that does.
function renderLiveEventEndedFallback() {
  liveEventEndedMessageEl.textContent = t("liveEventEndedMessage");
  liveEventEndedBackButton.textContent = t("liveEventEndedBackLabel");
}

function showLiveEventEndedState() {
  liveEventEnded = true;
  playerWrap.classList.add("is-unavailable");
  renderLiveEventEndedFallback();
  liveEventEndedFallback.hidden = false;
}

function hideLiveEventEndedState() {
  liveEventEnded = false;
  liveEventEndedFallback.hidden = true;
  playerWrap.classList.remove("is-unavailable");
}

liveEventEndedBackButton.addEventListener("click", () => {
  hideLiveEventEndedState();
  // Same "pick something to play" path tryStartPlayback() takes on a normal
  // startup with no ?live= in the URL — pickInitialChannel() only ever
  // reads ?channel=. The switchChannel() call below is what actually clears
  // the stale ?live= param from the address bar (not just ignores it) —
  // without that, a refresh after tapping this button would hand the same
  // stale id straight back to tryStartPlayback()'s ?live= resolution and
  // re-show this same "ended" state instead of staying on the channel just
  // picked here.
  currentChannel = pickInitialChannel();
  if (currentChannel === null) {
    showEmptyState();
  } else {
    switchChannel(currentChannel);
  }
  openGuide();
});

function onPlayerStateChange(event) {
  // Feeds the per-Channel watch-qualification tracking (ticket #115, part
  // of #113): PLAYING begins/continues the sustained-playback clock for
  // whatever's actually on screen right now. Only PAUSED counts as a real
  // interruption — BUFFERING/CUED/UNSTARTED/ENDED all also fire as part of
  // the player's own loadVideoById() transition into the *next* video of
  // this same Channel's lineup (advanceToNext(), just below), which per
  // spec is natural advancement within one tuning, not a reset: tracking
  // only resets on an explicit Channel switch/re-tune (retuneWatchTracking,
  // called from switchChannel()/tuneLiveEvent()), never on reaching the end
  // of one video in the lineup.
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
  // Same "not a reset" reasoning as ENDED above — a broken video within the
  // lineup is skipped, not a Channel switch.
  advanceToNext();
}

// Re-renders every piece of chrome text this module owns that isn't static
// markup, in the newly-active language — called once at startup (to sync
// #guide-toggle past its static HTML default, which only matches English)
// and again on every language toggle (ticket #31, spec #22). Each piece only
// re-renders if it's actually showing right now, using the same state this
// module already tracks, so toggling the language never changes *what's* on
// screen, just which language it reads in.
function refreshChromeLanguage() {
  guideToggle.textContent = guideOpen ? t("guideToggleCloseLabel") : t("guideToggleOpenLabel");
  goLiveButton.textContent = t("goLiveLabel");
  // Skipped while the Day view is open so its own renderDayViewEntries()
  // re-render below (which needs dayViewReturnFocusRow's row still attached)
  // isn't pulled out from under it by a guide rebuild — see
  // dayViewReturnFocusRow's own comment above.
  if (guideOpen && !dayViewOpen) renderGuide();
  if (dayViewOpen) {
    renderDayViewEntries(dayViewListEl, dayViewRenderArgs(dayViewReturnFocusRow.dataset.channel));
  }
  if (lineupEmpty) showEmptyState();
  if (playerStalled) renderPlayerStallFallback();
  if (liveEventEnded) renderLiveEventEndedFallback();
  renderScheduleMessage();
}

onLanguageChange(refreshChromeLanguage);
refreshChromeLanguage();

guideToggle.addEventListener("click", toggleGuide);
goLiveButton.addEventListener("click", goLive);
dayViewCloseButton.addEventListener("click", closeDayView);

guideFilterInput.addEventListener("input", () => {
  channelFilterQuery = guideFilterInput.value;
  guideFilterClear.hidden = channelFilterQuery.length === 0;
  renderGuide();
  recoverChannelListFocus();
});
guideFilterInput.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    // Clears the filter rather than bubbling to the global Escape handler
    // below, which closes the whole guide — the two are different actions
    // (ticket #261, part of spec #248).
    event.stopPropagation();
    clearChannelFilter();
    return;
  }
  if (event.key === "ArrowDown" || event.key === "Enter") {
    // Hands keyboard focus off to guideNav, landing on the first visible
    // matching row in the Channel list section — ticket #262, part of spec
    // #248. Stopped from bubbling so the global ArrowDown handler further
    // down doesn't also guideNav.move(1) on the very same keypress. A no-op
    // when nothing in the Channel list section currently matches (e.g. "No
    // channels match") — guideNav.focusWhere(...) would otherwise fall back
    // to the globally-first row (nav.js), which could be a Live event or
    // Favorites row outside the Channel list section entirely.
    event.preventDefault();
    event.stopPropagation();
    if (channelListRows().length > 0) {
      guideNav.focusWhere(isChannelListRow);
    }
  }
});
guideFilterClear.addEventListener("click", () => {
  clearChannelFilter();
  guideFilterInput.focus();
});

// Tracks which Channel list row (if any) currently holds keyboard focus —
// ticket #262, part of spec #248 — so a later filter keystroke can recover
// it (see recoverChannelListFocus() above) even though renderGuide() will
// have destroyed the actual focused DOM node by then.
guideRows.addEventListener("focusin", (event) => {
  const row = event.target.closest(".guide-row");
  focusedChannelListName = row && isChannelListRow(row) ? row.dataset.channel : null;
});

// Dispatched by cast-sender.js (ticket #39/#40) on every Cast session
// state change — this is the one place app.js learns casting happened at
// all, keeping it ignorant of the Cast Framework itself.
window.addEventListener("neritv:cast-session", (event) => {
  if (event.detail.active) {
    enterCastingView(event.detail.deviceName);
  } else {
    exitCastingView();
  }
});

stopCastingButton.addEventListener("click", () => {
  window.dispatchEvent(new CustomEvent("neritv:stop-casting"));
});

// Global keyboard shortcuts, independent of what currently has focus.
// Arrow keys move within the guide once it's open; while it's closed they
// (like "G") open it instead, focused on whatever channel is live now — the
// common "press a direction to see what's on" remote-control convention.
const VERTICAL_ARROWS = { ArrowUp: -1, ArrowDown: 1 };
const ANY_ARROW = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

document.addEventListener("keydown", (event) => {
  // These all act on #local-view (the player/guide), which is hidden and
  // superseded by #casting-view while a Cast session is active (ticket
  // #40) — the phone isn't a second player at that point, so none of its
  // local shortcuts should fire.
  if (casting) return;

  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;

  // The Day view panel (ticket #266, part of spec #264) is modal over the
  // guide/player: Escape or Backspace ("Back" on a TV remote) closes it and
  // returns focus to its row; every other shortcut below is suppressed while
  // it's open, same as the `casting` early-return above.
  if (dayViewOpen) {
    if (key === "Escape" || key === "Backspace") {
      event.preventDefault();
      closeDayView();
    }
    return;
  }

  // The Channel row owning the currently-focused Day view control, or null
  // if focus isn't on one — the one thing every branch below needs to check
  // before deciding whether a key belongs to the row-level guideNav or to
  // this per-item micro-region (ticket #266, part of spec #264, ADR-0031).
  const dayViewControlRow = document.activeElement?.classList.contains("day-view-toggle")
    ? document.activeElement.closest(".guide-row")
    : null;

  // "Back" (Escape/Backspace — see the dayViewOpen case above) on a row's Day
  // view control, before it's even opened the panel, returns focus to the
  // row — same outcome as ArrowLeft below, per ticket #266's "ArrowLeft/Back
  // returns to the row" acceptance criterion — rather than falling through
  // to the next check and closing the whole guide.
  if (guideOpen && dayViewControlRow && (key === "Escape" || key === "Backspace")) {
    event.preventDefault();
    dayViewControlRow.focus();
    return;
  }

  if (key === "Escape") {
    closeGuide();
    return;
  }

  if (key === "g") {
    toggleGuide();
    return;
  }

  if (key === "l") {
    goLive();
    return;
  }

  if (ANY_ARROW.has(key) && !guideOpen) {
    event.preventDefault(); // don't also scroll the page
    openGuide();
    return;
  }

  // Up/Down while a Day view control holds focus returns to its row rather
  // than handing the key straight to guideNav.move() — guideNav tracks focus
  // by row index, oblivious to the control sitting beside it, so leaving this
  // unguarded would silently jump focus to a neighboring *row* without ever
  // landing back on the row the control belongs to.
  if (guideOpen && dayViewControlRow && key in VERTICAL_ARROWS) {
    event.preventDefault();
    dayViewControlRow.focus();
    return;
  }

  if (guideOpen && key in VERTICAL_ARROWS) {
    event.preventDefault();
    guideNav.move(VERTICAL_ARROWS[key]);
    return;
  }

  // ArrowRight/ArrowLeft move into and out of a focused Channel row's own
  // per-item horizontal micro-region — currently just its Day view control
  // (ticket #266, part of spec #264, ADR-0031) — composed here as plain
  // .focus() calls rather than a nav.js change (same precedent as ADR-0024's
  // "second navigable region"). This replaces the previous "ArrowLeft/
  // ArrowRight do nothing once the guide is open" behavior for this one new
  // target; the Favorite toggle is deliberately not reachable this way (it
  // stays tap/click-only — see GLOSSARY.md's Favorite entry).
  if (guideOpen && key === "ArrowRight") {
    const focused = document.activeElement;
    const control = focused && focused.classList.contains("guide-row")
      ? focused.querySelector(".day-view-toggle")
      : null;
    if (control) {
      event.preventDefault();
      control.focus();
    }
    return;
  }

  if (guideOpen && key === "ArrowLeft" && dayViewControlRow) {
    event.preventDefault();
    dayViewControlRow.focus();
  }
});

// Creating the player and loading the lineup are independent of each other
// (see tryStartPlayback() above) — this callback only fires once the
// cross-origin YouTube iframe API script has itself loaded, which (unlike
// the same-origin lineup fetch) requires the real network and never fires
// at all when opening the app fully offline.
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

// window.ytIframeApiState (set up synchronously in index.html, before this
// deferred module can run) and this module's own execution race each other
// — whichever finishes second is what should construct the player, exactly
// once (ticket #164: the YouTube API's own readiness can, and often does,
// arrive before this module has even started).
if (window.ytIframeApiState.ready) {
  constructPlayer();
} else {
  window.ytIframeApiState.onReady = constructPlayer;
}

// Armed unconditionally here — not only after constructPlayer() runs — so
// it also covers the case where the IFrame API script itself never arrives
// at all (fully offline, say) and constructPlayer() is never called in the
// first place. onPlayerReady() above is the only thing that clears it.
playerStallTimeoutId = setTimeout(showPlayerStallFallback, PLAYER_STALL_TIMEOUT_MS);

// Safari/WebKit blocks forced playback of the cross-origin YouTube iframe
// above without a real user gesture (ADR-0018) — nothing in playerVars can
// override it, and it isn't a regression: a zero-app-code bare YT.Player
// embed stalls the same way. The unlock only counts when playVideo() runs
// synchronously inside a real, currently-firing gesture's own handler, with
// the player already constructed at that moment — a gesture recorded
// earlier and acted on later from an unrelated callback does not work
// (confirmed by test). So this stays attached across every gesture, not
// just the first one ever, until one lands after the player exists: on
// Chrome/Firefox that's already true by the first gesture (so this is a
// no-op there); on Safari/WebKit it may take one extra gesture if the very
// first one arrives before the player's finished constructing.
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

// Ticket #213 (part of spec #211): reuses the exact same User gesture
// vocabulary as the autoplay-unlock listener just above (see GLOSSARY.md),
// but as its own independent listener that's never removed — the
// autoplay-unlock one disarms itself after its first successful nudge,
// while this one needs to keep firing for the life of the page. Reveals the
// badge unconditionally (a no-op while PAUSED, since it's already visible
// then); only restarts the idle countdown if the player is actually
// PLAYING right now, matching the state-hook rule in #211.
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
// on the browser's "online" event with no manual refresh required (ticket
// #9's original behavior, consolidated into lineup-loader.js by #237).
watchLineup({ onData: onLineupData, onMessage: onLineupMessage });

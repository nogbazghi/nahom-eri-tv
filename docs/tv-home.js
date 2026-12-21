// The Android TV Home screen (ticket #190, part of spec #187): the app's
// real entry point — a 2D grid of Channel tiles, grouped Live events →
// Favorites → full Channel list (the same group order and ordering
// convention app.js's renderGuide() already uses), browsed with the D-pad
// and handed off to the Player screen (ticket #189, docs/tv-player.js) on
// selection. A new module, not a refactor of app.js (spec #187's "new
// modules, not a refactor" decision): it imports the same shared pure
// modules app.js already depends on (lineup-data.js, schedule.js,
// channel-availability.js, favorites.js/favorites-ui.js, i18n-ui.js,
// guide-sections.js) directly, so this screen can never drift out of sync
// with how the guide computes the same things, without touching app.js
// itself.
//
// This screen and tv-player.js deliberately never import each other — see
// tv-player.js's own module comment for the "neritv:open-player"/
// "neritv:close-player" event contract, the same decoupling idiom app.js
// already uses for cast-sender.js.
//
// Live events are shown as their own tile group (visibleLiveEvents(), the
// same visibility window the guide's rows already used) but aren't
// selectable into the Player screen yet — tv-player.js only knows how to
// tune a Channel (ticket #189's own scope), and wiring a Live event's
// single-video playback through the Player screen is deliberately left for
// a later ticket rather than extending that screen's scope here. Their
// tiles still render, still take D-pad/keyboard focus, and still show a
// preview clip — only activation (Enter/click) is a no-op, which falls out
// naturally below from a Live event tile simply having no data-channel for
// onActivate to act on.
import { watchLineup } from "./lineup-loader.js";
import { t, onLanguageChange } from "./i18n-ui.js";
import { channelNowState as channelNowStatePure } from "./schedule.js";
import { isChannelAvailable } from "./channel-availability.js";
import { createGridNav, createListNav } from "./nav.js";
import { getFavorites, pruneFavorites, toggleFavoriteState } from "./favorites-ui.js";
import { isFavorite } from "./favorites.js";
import { buildGuideSections } from "./guide-sections.js";
import { wireVoiceNoteControl, refreshVoiceNoteControlLabel } from "./tv-voice-note-ui.js";
// Ticket #233 (part of spec #231): side-effect-only import — installs
// window.onerror and the native-bridge hook (window.__neritvReportWebViewLoadFailure)
// as soon as this screen's module graph loads, same bootstrap style as
// tv-voice-note-ui.js's own wiring below. Imported here rather than
// tv-player.js since this screen always loads first (see androidtv.html);
// either would do, since the hook only needs to exist once.
import "./tv-health-ui.js";

// Debounced so flicking across several tiles quickly doesn't fire a burst
// of real YouTube embed requests for tiles the viewer never settles on —
// carried over from the /prototype this is modeled on (ADR-0023).
//
// 200ms (the /prototype's original value) was too short to actually achieve
// that: a real viewer's "glance, then move to the next tile" dwell while
// browsing routinely runs 300-500ms per tile, well past a 200ms debounce,
// so nearly every tile focus still bootstraps a full, autoplaying YouTube
// IFrame Player — an inherently heavy embed (network fetch, player JS,
// video decode init). On the Android TV WebView that bootstrap work landed
// on the main thread right as the next D-pad press needed to repaint,
// producing exactly the dropped-frame/long-task stalls a viewer perceives
// as choppy navigation — diagnosed by driving real D-pad input against the
// real embed and measuring longtasks/frame gaps (see
// docs/browser-tests/androidtv-tile-preview-debounce.test.js). 600ms clears
// comfortable continuous-browsing pace while still starting the preview
// quickly once a viewer actually stops to look.
const PREVIEW_DEBOUNCE_MS = 600;

// Ticket #221 (part of spec #220, ADR-0026): how long a tile's Enter/Space/
// mousedown must be held before it's a long-press (favorite-toggle) rather
// than a short press (open the Player screen) — matches Android's own
// native long-press convention (ViewConfiguration.getLongPressTimeout()'s
// default).
const FAVORITE_LONG_PRESS_MS = 600;

let allVideos = [];
let schedules = {};
let channelNames = [];
let liveEvents = [];
let lineupStatus = "success";
let scheduleMessage = null;
// True for the span between onLineupData() and onLineupMessage() within one
// lineup-loader.js fetch cycle — see app.js's own copy of this flag for why
// it's needed to recover a precise success/error lineupStatus the same way
// the old hand-rolled loadLineup() tracked it.
let lineupDataArrivedThisCycle = false;

// The Channel tile most recently focused or activated — used to restore
// grid focus after a re-render (e.g. a language toggle tears down and
// rebuilds every tile) and after returning from the Player screen, the same
// "remember where we were, by name" approach app.js's onFavoriteToggled()
// uses for the guide. null matches no tile, which setFocus()'s own fallback
// resolves to the grid's first tile.
let lastFocusedChannel = null;

const homeScreenEl = document.getElementById("tv-home-screen");
const gridEl = document.getElementById("tv-home-grid");
const homeMessageEl = document.getElementById("tv-home-message");
const langSwitchEl = document.getElementById("lang-toggle");
const voiceNoteControlEl = document.getElementById("tv-voice-note-control");
const voiceNoteControlLabelEl = document.getElementById("tv-voice-note-control-label");
const voiceNoteStatusEl = document.getElementById("tv-voice-note-status");

function channelNowState(channelName) {
  return channelNowStatePure(allVideos, schedules, channelName);
}

function thumbnailUrl(videoId) {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

// lineup-loader.js's onData hook: fires only on a successful fetch, with
// the freshly-fetched lineup (see ticket #237, consolidating what used to
// be this file's own hand-rolled loadLineup()).
function onLineupData(data) {
  allVideos = data.videos;
  schedules = data.schedules;
  channelNames = Object.keys(schedules);
  liveEvents = data.liveEvents;
  pruneFavorites(channelNames);
  lineupDataArrivedThisCycle = true;
}

function renderHomeMessage() {
  homeMessageEl.textContent = scheduleMessage ? t(scheduleMessage) : "";
  homeMessageEl.hidden = !scheduleMessage;
}

// lineup-loader.js's onMessage hook: fires after every fetch cycle, via the
// same pure selectLineupMessage() app.js uses, deciding whether the
// offline/schedule-failure message should replace the tile grid (spec
// #187's user story #16 — this screen, not the Player screen, owns that
// message now that it's the real entry point).
function onLineupMessage(message) {
  lineupStatus = lineupDataArrivedThisCycle ? "success" : "error";
  lineupDataArrivedThisCycle = false;

  scheduleMessage = message;
  renderHomeMessage();

  if (scheduleMessage) return; // nothing to browse until this clears

  renderHome();
}

// Wires a tile's preview-clip behavior: landing on it (D-pad/keyboard focus
// or mouse hover) replaces its thumbnail with a short, always-muted preview
// of `getPreviewTarget()`'s current value — recomputed fresh at the moment
// the clip actually starts, not merely whatever was true when the tile was
// built, so both the video *and* the position within it match "what's
// actually airing right now" even if the tile has sat focused/hovered for a
// while before the debounce fires. The Player screen (tv-player.js's
// playAt()) seeks the same way via loadVideoById's startSeconds — spec
// #187's own decision that "both the preview clip and the Player screen's
// actual playback use channelNowState" means agreeing on *where* in the
// video, not just *which* video, so the embed's start= param carries the
// same offset. Moving off reverts to the thumbnail. Always muted regardless
// of the Player screen's own mute state (ADR-0018) — there's no audio
// expectation on this screen, so this isn't an autoplay-policy concern,
// just a fixed mute=1.
function wirePreview(tile, mediaEl, getPreviewTarget) {
  let timer = null;
  let iframe = null;

  function stopPreview() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (iframe) {
      iframe.remove();
      iframe = null;
    }
  }

  function startPreview() {
    if (iframe) return;
    const target = getPreviewTarget();
    if (!target) return;
    const { videoId, startSeconds } = target;
    iframe = document.createElement("iframe");
    iframe.className = "tv-tile-preview";
    iframe.src =
      `https://www.youtube.com/embed/${videoId}?autoplay=1&mute=1&loop=1&playlist=${videoId}` +
      `&start=${Math.floor(startSeconds)}&controls=0&modestbranding=1&rel=0`;
    iframe.setAttribute("allow", "autoplay");
    iframe.tabIndex = -1;
    mediaEl.appendChild(iframe);
  }

  function schedulePreview() {
    stopPreview();
    timer = setTimeout(startPreview, PREVIEW_DEBOUNCE_MS);
  }

  tile.addEventListener("mouseenter", schedulePreview);
  tile.addEventListener("mouseleave", stopPreview);
  tile.addEventListener("focus", schedulePreview);
  tile.addEventListener("blur", stopPreview);
}

// Every tile's shared activation handling: a short press (keyboard/D-pad
// Enter/Space, or a mouse click) opens the Player screen via
// gridNav.activate(), same as before ticket #221. A long-press (held past
// FAVORITE_LONG_PRESS_MS) instead toggles the tile's own Channel favorited —
// mutually exclusive outcomes of the same single press, not two separate
// controls (ADR-0026): whichever fires first wins, and the other is
// suppressed. Live event tiles have no dataset.channel, so a long-press on
// one is a no-op by construction, the same way gridNav's own onActivate
// already is for them.
//
// The long-press timer callback only applies the toggle and this tile's own
// instant badge update (Q6 of the grilling session this ticket came from:
// no hold-progress indicator, just an instant update) — it deliberately
// does NOT re-render the whole grid yet, even though a toggle changes the
// Favorites section's membership. renderHome() tears down and rebuilds
// every tile (gridEl.innerHTML = ""), and doing that while the key/mouse
// button triggering it is *still physically held down* would destroy this
// very tile out from under its own still-in-progress press — including
// firing its `blur` listener synchronously, which would race the flag this
// function relies on. So the full re-render is deferred to finishLongPress,
// called once the press actually ends (keyup/mouseup) — by then nothing is
// still being held, so rebuilding the grid is safe.
//
// Keyboard and mouse take different short-press paths (keydown/keyup here
// drives gridNav.activate() the same preventDefault-then-activate() pattern
// app.js's own guide rows use; a plain mouse click bypasses gridNav entirely
// and calls openPlayerScreen() directly, since gridNav's own focusedIndex
// only tracks keyboard/D-pad focus, not wherever a mouse happens to click).
// longPressTimer/longPressFired are shared across both paths rather than
// kept separate per modality — a genuinely simultaneous keydown-and-mousedown
// on the same tile (a remote and a pointer both held at once) would have
// them stomp each other, but that's accepted as out of scope here, unlike
// every other race this function does guard against above.
function wireActivation(tile) {
  let longPressTimer = null;
  let longPressFired = false;
  let mouseWasLongPress = false;

  function cancelLongPress() {
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  function startLongPress() {
    longPressFired = false;
    cancelLongPress();
    longPressTimer = setTimeout(() => {
      longPressFired = true;
      longPressTimer = null;
      if (tile.dataset.channel) {
        toggleFavoriteState(tile.dataset.channel);
        applyFavoriteBadge(tile, tile.dataset.channel);
      }
    }, FAVORITE_LONG_PRESS_MS);
  }

  // Called once the press physically ends. Captures whether this was a
  // long press *before* the deferred renderHome() runs (which would
  // otherwise race this same read via the blur it fires on this tile), and
  // returns that captured answer for the caller to act on.
  function finishLongPress() {
    cancelLongPress();
    const wasLongPress = longPressFired;
    if (wasLongPress) renderHome();
    return wasLongPress;
  }

  tile.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (event.repeat) return; // native key-autorepeat while held — already-running timer owns this press
    startLongPress();
  });
  tile.addEventListener("keyup", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (!finishLongPress()) gridNav.activate();
  });

  tile.addEventListener("mousedown", startLongPress);
  tile.addEventListener("mouseup", () => {
    mouseWasLongPress = finishLongPress();
  });
  // The native "click" that follows mouseup regardless of how long the
  // mousedown was held — mouseWasLongPress (captured by the mouseup handler
  // just before it ran) decides whether this short-press path actually
  // opens the Player screen.
  tile.addEventListener("click", () => {
    if (mouseWasLongPress) {
      mouseWasLongPress = false;
      return;
    }
    if (tile.dataset.channel) openPlayerScreen(tile.dataset.channel);
  });

  // A press abandoned mid-hold (focus moves away before keyup/mouseup ever
  // fires) just cancels — no toggle, nothing to finish.
  tile.addEventListener("blur", () => {
    cancelLongPress();
    longPressFired = false;
  });
}

// Shows a Channel tile's current favorited state: a star badge overlaid on
// the thumbnail (docs/favorites-ui.js's own phone/web toggle button uses the
// exact same glyphs, reused here for visual consistency — ADR-0026), and an
// aria-label reflecting it on the tile itself. Unlike phone/web's
// addToFavoritesAriaLabel/removeFromFavoritesAriaLabel (which label a
// *separate* toggle control), this tile is both the activator and the
// favorite-toggle, so its own accessible name just states current state
// rather than naming an action. Re-applied fresh on every render, same as
// every other per-tile value here.
function applyFavoriteBadge(tile, name) {
  const favorited = isFavorite(getFavorites(), name);
  // Idempotent — called again for the instant mid-press update
  // (wireActivation's long-press timer), not just at initial build, so it
  // updates an existing badge in place rather than stacking a second one.
  const badge = tile.querySelector(".tv-tile-favorite-badge") ?? document.createElement("span");
  badge.className = "tv-tile-favorite-badge";
  badge.textContent = favorited ? "★" : "☆";
  badge.setAttribute("aria-hidden", "true");
  if (!badge.isConnected) tile.querySelector(".tv-tile-media").appendChild(badge);
  tile.setAttribute("aria-label", favorited ? `${name}, ${t("favoritedStateAriaLabel")}` : name);
}

function buildTileShell() {
  const tile = document.createElement("button");
  tile.type = "button";
  tile.className = "tv-tile";
  tile.tabIndex = -1; // focus is managed entirely by gridNav, not Tab order

  const media = document.createElement("div");
  media.className = "tv-tile-media";
  const thumb = document.createElement("img");
  thumb.alt = "";
  thumb.loading = "lazy";
  media.appendChild(thumb);
  tile.appendChild(media);

  const meta = document.createElement("div");
  meta.className = "tv-tile-meta";
  const nameEl = document.createElement("span");
  nameEl.className = "tv-tile-name";
  meta.appendChild(nameEl);
  tile.appendChild(meta);

  return { tile, thumb, nameEl, media };
}

// One Channel's tile — the shared shape between its Favorites-section copy
// and its full-list copy (mirroring app.js's buildChannelRow() reuse for
// the same two sections). Disabled (no preview, no selection) when nothing
// is scheduled right now — isChannelAvailable() is the same single source
// of truth the guide's rows and Go to Live already share, so a tile can
// never disagree with the Player screen about whether a Channel has
// anything to show.
function buildChannelTile(name) {
  const { videos, index } = channelNowState(name);
  const available = isChannelAvailable(videos);

  const { tile, thumb, nameEl, media } = buildTileShell();
  tile.dataset.channel = name;
  nameEl.textContent = name;

  if (!available) {
    tile.setAttribute("aria-disabled", "true");
    return tile;
  }

  applyFavoriteBadge(tile, name);
  thumb.src = thumbnailUrl(videos[index].id);
  wirePreview(tile, media, () => {
    const now = channelNowState(name);
    return now.index === -1 ? null : { videoId: now.videos[now.index].id, startSeconds: now.offset };
  });
  wireActivation(tile);

  return tile;
}

// One Live event's tile — see the module comment above for why selecting
// one is currently a no-op (no data-channel for gridNav's onActivate to
// act on, and no click handler below).
function buildLiveEventTile(event) {
  const { tile, thumb, nameEl, media } = buildTileShell();
  nameEl.textContent = `🔴 ${event.displayName}`;
  thumb.src = thumbnailUrl(event.id);
  // No lineup/offset to seek within — same "just that one video, from the
  // start" contract as tv-player.js's own playLiveEvent().
  wirePreview(tile, media, () => ({ videoId: event.id, startSeconds: 0 }));
  return tile;
}

function buildGroup(heading, tiles, { isFavoritesSection = false } = {}) {
  const section = document.createElement("section");
  section.className = isFavoritesSection ? "tv-group tv-group--favorites" : "tv-group";

  const headingEl = document.createElement("h2");
  headingEl.className = "tv-group-heading";
  headingEl.textContent = heading;
  section.appendChild(headingEl);

  const grid = document.createElement("div");
  grid.className = "tv-grid";
  tiles.forEach((tile) => grid.appendChild(tile));
  section.appendChild(grid);

  return section;
}

// Live events → Favorites → full Channel list, matching renderGuide()'s
// exact section order (and, within the full list, channelNames' existing
// Object.keys(schedules) order) — ticket #190's own requirement that
// channels not appear to randomly reshuffle between platforms. The ordering
// decision itself is shared with app.js via guide-sections.js (ticket #243)
// — only the tile-building below is this screen's own.
function renderHome() {
  gridEl.innerHTML = "";
  gridNav.reset();

  const nowMs = Date.now();
  const sections = buildGuideSections(liveEvents, nowMs, getFavorites(), channelNames);

  sections.forEach((section) => {
    if (section.kind === "liveEvents") {
      gridEl.appendChild(buildGroup(t("liveEventsSectionLabel"), section.items.map(buildLiveEventTile)));
    } else if (section.kind === "favorites") {
      gridEl.appendChild(
        buildGroup(t("favoritesSectionLabel"), section.items.map(buildChannelTile), { isFavoritesSection: true }),
      );
    } else if (section.kind === "channels") {
      gridEl.appendChild(buildGroup(t("channelsSectionLabel"), section.items.map(buildChannelTile)));
    }
  });

  // Excludes the Favorites-section copy specifically, never just the first
  // match: every channel always has exactly one full-list copy, the one
  // stable target to land back on, unlike the Favorites-section copy, which
  // can vanish out from under an un-favorite (ticket #221) — the same
  // reasoning app.js's own onFavoriteToggled() already established for the
  // guide's own two copies of a favorited row.
  gridNav.focusWhere(
    (tile) => tile.dataset.channel === lastFocusedChannel && !tile.closest(".tv-group--favorites"),
  );
}

// Column count read from actual rendered layout, not hardcoded — the grid
// is responsive (ticket #190's own requirement). Any tile's own group works
// as the sample: every .tv-grid shares the same grid-template-columns
// (see tv.css), so the column count is the same constant everywhere.
//
// Must account for the grid's own column gap, not just divide the grid's
// width by one tile's: with N equal-width columns of width `tileWidth` and
// (N-1) gaps of `gap` between them, gridWidth = N*tileWidth + (N-1)*gap, so
// N = (gridWidth + gap) / (tileWidth + gap) — ignoring `gap` here
// overcounts columns (treats part of the gap as if it were more tile
// width) once accumulated gap width is large enough, which only shows up
// at wide viewports/enough columns to matter.
function getColumnCount() {
  const tiles = Array.from(gridEl.querySelectorAll(".tv-tile"));
  if (tiles.length === 0) return 1;
  const grid = tiles[0].closest(".tv-grid");
  const tileWidth = tiles[0].getBoundingClientRect().width;
  if (!grid || tileWidth === 0) return 1;
  const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
  const gridWidth = grid.getBoundingClientRect().width;
  return Math.max(1, Math.round((gridWidth + gap) / (tileWidth + gap)));
}

// Flattened across every group's own .tv-grid, the same way nav.js's
// existing getItems() comment notes createListNav already walks every
// .guide-row under #guide-rows regardless of section nesting — excludes
// aria-disabled tiles, same convention as the guide's own unavailable rows.
// Shared with the ArrowUp boundary check below (ADR-0024), not just gridNav
// itself, so both agree on exactly the same flattened list/order.
function getGridItems() {
  return Array.from(gridEl.querySelectorAll(".tv-tile")).filter(
    (tile) => tile.getAttribute("aria-disabled") !== "true",
  );
}

const gridNav = createGridNav({
  getItems: getGridItems,
  getColumnCount,
  onActivate: (tile) => {
    if (tile.dataset.channel) openPlayerScreen(tile.dataset.channel);
  },
});

// ADR-0024's second navigable region: the language switch, as its own
// one-item createListNav instance rather than folding it into gridNav's
// flat list (which would misalign moveVertical's column math). Activation
// (Enter/Space/D-pad Center) needs no onActivate wiring here — it's a real
// <button>, so the keydown's default action already fires the native click
// i18n-ui.js's own listener handles, the same as Tab-focusing it on
// phone/web.
const langNav = createListNav({ getItems: () => [langSwitchEl] });

function isLangSwitchFocused() {
  return document.activeElement === langSwitchEl;
}

// Ticket #228 (part of spec #224): the Voice note control, as its own
// one-item createListNav region too (ADR-0024's same pattern, applied a
// second time) — reached from the language switch's own region via a
// further ArrowUp, rather than directly from the tile grid, so the grid's
// existing ArrowUp boundary check above (langNav vs. the grid) doesn't need
// to decide between two different "region above the top row" targets. Like
// langNav, this control is a real <button> with its own click handler
// (wireVoiceNoteControl, tv-voice-note-ui.js) — no onActivate wiring needed
// here either.
const voiceNoteNav = createListNav({ getItems: () => [voiceNoteControlEl] });

function isVoiceNoteControlFocused() {
  return document.activeElement === voiceNoteControlEl;
}

wireVoiceNoteControl(voiceNoteControlEl, voiceNoteControlLabelEl, voiceNoteStatusEl);

// Hides this screen and hands off to the Player screen (ticket #189) via
// the "neritv:open-player" event — see tv-player.js's own module comment
// for the full event contract. lastFocusedChannel is remembered here (not
// only on focus-change) so returning from the Player screen re-focuses the
// exact tile that opened it, even if the viewer never moved focus with the
// keyboard at all (e.g. selected it with a single click).
function openPlayerScreen(name) {
  lastFocusedChannel = name;
  homeScreenEl.hidden = true;
  document.dispatchEvent(new CustomEvent("neritv:open-player", { detail: { channel: name } }));
}

document.addEventListener("neritv:close-player", () => {
  homeScreenEl.hidden = false;
  gridNav.focusWhere((tile) => tile.dataset.channel === lastFocusedChannel);
});

// Remembers whichever tile keyboard/D-pad focus actually lands on (not only
// the one just activated) — covers simply browsing around without ever
// opening the Player screen, so a later re-render (e.g. a language toggle)
// restores the right spot.
gridEl.addEventListener("focusin", (event) => {
  const tile = event.target.closest(".tv-tile");
  if (tile && tile.dataset.channel) lastFocusedChannel = tile.dataset.channel;
});

// ADR-0024's boundary check between the tile grid and the language switch's
// own one-item region (both nav instances above) — nav.js itself knows
// nothing about this; it's entirely this screen's own policy. Up from the
// grid's top row and Down from the switch cross between the two regions;
// Left/Right while on the switch are no-ops (there's nothing beside it to
// move to, and it's a single item so gridNav/langNav don't need to agree on
// anything there).
//
// Ticket #228 extends this into a third region, chained one level further
// up from the language switch rather than directly off the grid: ArrowUp
// from the switch reaches the Voice note control (previously a no-op, since
// isLangSwitchFocused() short-circuited ArrowUp entirely — nothing was lost
// by giving that case a destination instead), and ArrowDown from the
// Voice note control returns to the switch, which in turn still returns to
// the grid exactly as before. Left/Right on the Voice note control are
// no-ops, the same policy as the switch's own single-item region.
const ARROW_HANDLERS = {
  ArrowUp: () => {
    if (isVoiceNoteControlFocused()) return;
    if (isLangSwitchFocused()) {
      voiceNoteNav.focusWhere(() => true);
      return;
    }
    const items = getGridItems();
    const focusedIndex = items.indexOf(document.activeElement);
    if (focusedIndex !== -1 && focusedIndex < getColumnCount()) {
      langNav.focusWhere(() => true);
    } else {
      gridNav.moveVertical(-1);
    }
  },
  ArrowDown: () => {
    if (isVoiceNoteControlFocused()) {
      langNav.focusWhere(() => true);
    } else if (isLangSwitchFocused()) {
      gridNav.focusWhere((tile) => tile.dataset.channel === lastFocusedChannel);
    } else {
      gridNav.moveVertical(1);
    }
  },
  ArrowLeft: () => {
    if (!isLangSwitchFocused() && !isVoiceNoteControlFocused()) gridNav.moveHorizontal(-1);
  },
  ArrowRight: () => {
    if (!isLangSwitchFocused() && !isVoiceNoteControlFocused()) gridNav.moveHorizontal(1);
  },
};

// This screen's own D-pad/keyboard input — the grid has no open/closed
// state the way the guide panel did, it's simply always live whenever this
// screen is showing.
document.addEventListener("keydown", (event) => {
  if (homeScreenEl.hidden) return; // the Player screen owns input while it's showing

  const handler = ARROW_HANDLERS[event.key];
  if (handler) {
    event.preventDefault(); // don't also scroll the page
    handler();
  }
});

// Re-renders this screen's own chrome text (group headings, the
// offline/error message) in the newly-active language — i18n-ui.js already
// handles #lang-toggle's own aria-checked state and click wiring
// automatically, since it's present in this screen's static markup.
function refreshChromeLanguage() {
  renderHomeMessage();
  refreshVoiceNoteControlLabel(voiceNoteControlEl, voiceNoteControlLabelEl);
  if (lineupStatus === "success" && !scheduleMessage) renderHome();
}

onLanguageChange(refreshChromeLanguage);

// Fetches the lineup, decides the offline/error message, and auto-recovers
// on the browser's "online" event — same as app.js, via lineup-loader.js.
watchLineup({ onData: onLineupData, onMessage: onLineupMessage });

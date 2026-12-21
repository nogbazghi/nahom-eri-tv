// Pure decision logic implementing GLOSSARY.md's "Guide section" term: the
// three fixed, ordered groups — Live events, Favorites, full channel list —
// that both the Guide (app.js's renderGuide()) and the Android TV Home
// screen (tv-home.js's renderHome()) arrange their Channel rows/tiles into,
// in that order. Before this module existed, both files independently
// reimplemented the identical ordering decision, each followed by its own
// different DOM-building (buildChannelRow/renderLiveEventRow in app.js vs.
// buildChannelTile/buildLiveEventTile in tv-home.js) — see ticket #243, part
// of spec #236.
//
// A sibling to live-events.js/favorites.js, whose visibleLiveEvents()/
// visibleFavorites() do the actual per-section filtering this module calls
// into — this module only owns the three-way grouping/ordering/omission
// decision on top of them. No DOM access, no module-level state, so this is
// both <script type="module">-loadable by the browser and import-able
// directly by node --test (guide-sections.test.js).
//
// Returns structured data, never DOM elements: each caller still owns its
// own row/tile-building — only the section list itself (and each section's
// membership) is shared.

import { visibleLiveEvents } from "./live-events.js";
import { visibleFavorites } from "./favorites.js";

// `liveEvents`/`nowMs` and `favorites`/`channelNames` are passed straight
// through to visibleLiveEvents()/visibleFavorites() respectively — see
// those modules for the exact shapes expected.
//
// A Guide section that would otherwise be empty (no visible Live events, no
// visible Favorites yet) is omitted from the returned array entirely,
// matching current behavior — except the full channel list, which is
// always present, matching renderGuide()'s/renderHome()'s own unconditional
// append of it today.
export function buildGuideSections(liveEvents, nowMs, favorites, channelNames) {
  const sections = [];

  const events = visibleLiveEvents(liveEvents, nowMs);
  if (events.length > 0) {
    sections.push({ kind: "liveEvents", items: events });
  }

  const favoriteNames = visibleFavorites(favorites, channelNames);
  if (favoriteNames.length > 0) {
    sections.push({ kind: "favorites", items: favoriteNames });
  }

  sections.push({ kind: "channels", items: channelNames });

  return sections;
}

// Pure Share link/Share message composition logic (ticket #284, part of
// spec #282). No DOM/fetch/localStorage/navigator access — mirrors
// favorites.js/day-view.js — so this is both <script type="module">-loadable
// by the browser (via share-ui.js) and import-able directly by node --test
// (share.test.js). See ADR-0034 for why this composes a direct wa.me link
// rather than using the Web Share API.

// Reuses the existing ?channel=<slug> URL scheme already produced by
// app.js's switchChannel()/pickInitialChannel() — this module doesn't
// change that scheme, just composes a link using it.
export function channelShareLink(slug) {
  return `?channel=${slug}`;
}

export function shareMessage(name, link) {
  return `Watch ${name} live on Nahom Eri TV: ${link}`;
}

export function whatsAppShareUrl(message) {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

// New URL scheme (ticket #285, part of spec #282), keyed on the same video
// id (liveEventVideoId) that already identifies a Live event row internally
// — distinct from channelShareLink()'s ?channel=<slug> scheme since a Live
// event has no slug of its own.
export function liveEventShareLink(videoId) {
  return `?live=${videoId}`;
}

// Resolves a ?live=<videoId> Share link against the guide's *current* Live
// event rows (liveEvents, the same shape app.js's own `liveEvents` module
// state holds) — returns the matching Live event, or null when no current
// row has that video id. A Live event row is removed from the guide a fixed
// window after start by design (ADR-0035), so null isn't an error case: it's
// the signal that the event has aged out, and app.js's bootstrap uses it to
// show an explicit "ended" state rather than falling through to a default
// Channel.
export function resolveLiveEventFromShareLink(videoId, liveEvents) {
  return liveEvents.find((event) => event.id === videoId) ?? null;
}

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

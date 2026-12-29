// Wires the pure Share link/message logic (share.js) up to the DOM: builds
// the per-Channel-row and per-Live-event-row Share control, reads the row's
// own display_name/slug or liveEventVideoId/liveEventDisplayName, composes
// the wa.me URL, and opens it — ticket #284 (Channel row) and #285 (Live
// event row), both part of spec #282. Kept separate from app.js and from
// share.js itself, same pure/-ui.js split as favorites.js/favorites-ui.js
// and day-view.js/day-view-ui.js. Untested glue — verified by running the
// app (same convention as favorites-ui.js; no Playwright test needed here
// per spec #282's Testing Decisions, which reserves the one new browser
// test for #285's "ended" Live-event state, below).
import { channelShareLink, liveEventShareLink, shareMessage, whatsAppShareUrl } from "./share.js";
import { t } from "./i18n-ui.js";

// Shared by createShareControl() and createLiveEventShareControl() below:
// builds the actual <button>, wires its click/keydown, and opens the
// composed wa.me link — the two only differ in which Share link scheme
// (channelShareLink() vs liveEventShareLink()) and which name
// (display_name vs liveEventDisplayName) they pass in.
function buildShareButton(ariaLabelKey, name, relativeLink) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "share-toggle touch-target";
  button.textContent = "📤";
  button.setAttribute("aria-label", t(ariaLabelKey));

  const share = (event) => {
    // Stop the click/keydown from bubbling to the row's own handlers, which
    // would otherwise also tune to this channel/Live event — same reasoning
    // as createFavoriteToggle()'s/createDayViewControl()'s own
    // stopPropagation().
    event.stopPropagation();
    const absoluteLink = `${window.location.origin}${window.location.pathname}${relativeLink}`;
    const message = shareMessage(name, absoluteLink);
    const url = whatsAppShareUrl(message);
    window.open(url, "_blank", "noopener");
  };

  button.addEventListener("click", share);
  // Rows intercept Enter/Space (see app.js's guide-row keydown listener) to
  // drive guideNav instead of letting them bubble to a native click — this
  // button needs its own Enter/Space handling for the same reason, same
  // pattern as createFavoriteToggle()'s/createDayViewControl()'s own
  // keydown listener.
  button.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      share(event);
    }
  });

  return button;
}

// Builds one Channel row's Share control — app.js's buildChannelRow()
// appends this to every *available* row's .guide-chan, after the Favorite
// toggle and the Day view control (spec #282's required control order).
// Returns null (nothing to append) on a disabled row (`available` false).
// TV-platform hiding is structural, not a runtime check: this file only ever
// loads via app.js/index.html, so Android TV (its own androidtv.html +
// tv-home.js renderer) never reaches this code; Tizen/webOS/Fire TV have no
// merged packaging yet, so there's no call site to hide from on this branch.
export function createShareControl(name, channelSlug, available) {
  if (!available) return null;

  return buildShareButton("shareChannelAriaLabel", name, channelShareLink(channelSlug));
}

// Builds one Live event row's Share control (ticket #285, part of spec
// #282) — app.js's renderLiveEventRow() appends this to every row's
// .guide-chan, after its other content (a Live event row has no Favorite
// toggle/Day view control to sit after, unlike a Channel row — spec #282's
// "Share" out of scope note). Unlike createShareControl(), there's no
// `available` gate: a visible Live event row is always selectable (it
// always has its one video to tune to), so its Share control is always
// shown. Uses `displayName` (the event's own human-chosen name), never
// `title` (the underlying video's own title tag) — spec #282's Message
// content decision.
export function createLiveEventShareControl(displayName, videoId) {
  return buildShareButton("shareLiveEventAriaLabel", displayName, liveEventShareLink(videoId));
}

// Wires the pure Share link/message logic (share.js) up to the DOM: builds
// the per-Channel-row Share control, reads the row's own display_name/slug,
// composes the wa.me URL, and opens it — ticket #284, part of spec #282.
// Kept separate from app.js and from share.js itself, same pure/-ui.js split
// as favorites.js/favorites-ui.js and day-view.js/day-view-ui.js. Untested
// glue — verified by running the app (same convention as favorites-ui.js;
// no Playwright test needed here per spec #282's Testing Decisions, which
// reserves the one new browser test for #285's "ended" Live-event state).
import { channelShareLink, shareMessage, whatsAppShareUrl } from "./share.js";
import { t } from "./i18n-ui.js";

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

  const button = document.createElement("button");
  button.type = "button";
  button.className = "share-toggle touch-target";
  button.textContent = "📤";
  button.setAttribute("aria-label", t("shareChannelAriaLabel"));

  const share = (event) => {
    // Stop the click/keydown from bubbling to the row's own handlers, which
    // would otherwise also tune to this channel — same reasoning as
    // createFavoriteToggle()'s/createDayViewControl()'s own
    // stopPropagation().
    event.stopPropagation();
    const relativeLink = channelShareLink(channelSlug);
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

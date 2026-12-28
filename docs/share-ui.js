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

// Feature/UA detection for "is this a TV Platform App" (Tizen/webOS/Fire TV/
// Android TV) — there's no shared boolean flag for this anywhere in the
// codebase yet (unlike viewership-ui.js's setPlatform(), which only
// distinguishes Android TV's own tv-player.js entry point from app.js's
// "web", and says nothing about Tizen/webOS/Fire TV, which load this exact
// same app.js/share-ui.js per ADR-0012). None of these platforms has any
// WhatsApp app or OS share sheet to hand a wa.me link to, the same reasoning
// the Cast button's hiding already relies on for the Cast SDK — so this
// checks the one signal that's actually available on every one of them: the
// user agent string their platform wrapper/WebView reports.
function isTvPlatformApp() {
  const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
  return /tizen|web0s|webos|afts?[a-z]?\d*|android tv|googletv/i.test(ua);
}

// Builds one Channel row's Share control — app.js's buildChannelRow()
// appends this to every *available* row's .guide-chan, after the Favorite
// toggle and the Day view control (spec #282's required control order).
// Returns null (nothing to append) on a disabled row (`available` false) or
// on any TV Platform App — both exclusions decided here, once, rather than
// leaving app.js to duplicate either check itself.
export function createShareControl(name, channelSlug, available) {
  if (!available || isTvPlatformApp()) return null;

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

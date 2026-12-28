// Wires the pure Day view logic (day-view.js) up to the DOM: builds the
// per-Channel-row Day view control button, and renders the Day view panel's
// entry list — ticket #266, part of spec #264. Kept separate from app.js and
// from day-view.js itself, same pure/-ui.js split as favorites.js/
// favorites-ui.js. Untested glue — verified by
// docs/browser-tests/day-view.test.js, which exercises the real rendered
// page (opening/closing is app.js's own job, since only it owns guideRows/
// the Day view panel/focus-return state).
import { dayViewEntries, isNewThisWeek } from "./schedule.js";
import { localDayBounds, nowEntryIndex, formatEntryTime } from "./day-view.js";
import { t } from "./i18n-ui.js";

// Builds one Channel row's Day view control — app.js's buildChannelRow()
// appends this to every Channel row's .guide-chan (available or not; an
// unavailable channel's Day view just renders the same "nothing scheduled"
// state its guide row already shows — see renderDayViewEntries() below),
// alongside the Favorite toggle, same pattern as createFavoriteToggle().
// Never added to a Live event row (ADR-0015 — out of scope per spec #264),
// which renderLiveEventRow() builds independently and never calls this.
// `onOpen` is called with no arguments when activated; the actual open
// behavior (building + showing the panel, remembering which row to return
// focus to) lives in app.js, the only place that owns the Day view panel's
// elements and the guide's own focus state.
export function createDayViewControl(onOpen) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "day-view-toggle touch-target";
  button.textContent = "📅";
  button.setAttribute("aria-label", t("openDayViewAriaLabel"));

  const open = (event) => {
    // Stop the click/keydown from bubbling to the row's own handlers, which
    // would otherwise also tune to this channel — same reasoning as
    // createFavoriteToggle()'s own stopPropagation().
    event.stopPropagation();
    onOpen();
  };

  button.addEventListener("click", open);
  // Rows intercept Enter/Space to drive guideNav instead of letting them
  // bubble to a native click (see app.js's guide-row keydown listener) —
  // this button needs its own handling for the same reason, same pattern as
  // createFavoriteToggle()'s keydown listener.
  button.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      open(event);
    }
  });

  return button;
}

// Renders `channelName`'s Day view into `listEl`: dayViewEntries()'s output
// for the local calendar day containing `nowMs`, or the "nothing scheduled"
// treatment (same copy buildChannelRow() already uses for an empty lineup)
// when there's nothing to show. Returns the rendered element for the "now"
// entry, if any, so app.js can scroll to it without this module needing to
// know how the panel itself scrolls — null for the empty-lineup case, and
// also whenever "now" doesn't fall within any entry (not expected for a
// non-empty lineup, since dayViewEntries' entries are contiguous).
export function renderDayViewEntries(listEl, { videos, scheduleStartMs, nowMs }) {
  listEl.innerHTML = "";
  const { dayStartMs, dayEndMs } = localDayBounds(nowMs);
  const entries = dayViewEntries(videos, scheduleStartMs, dayStartMs, dayEndMs);

  if (entries.length === 0) {
    const empty = document.createElement("div");
    empty.className = "day-view-empty";
    empty.textContent = t("nothingScheduledLabel");
    listEl.appendChild(empty);
    return null;
  }

  const nowIndex = nowEntryIndex(entries, nowMs);
  let nowEl = null;
  entries.forEach((entry, i) => {
    const item = document.createElement("div");
    item.className = i === nowIndex ? "day-view-entry now" : "day-view-entry";
    const start = document.createElement("span");
    start.className = "start mono";
    start.textContent = formatEntryTime(entry.startMs);
    item.appendChild(start);
    item.appendChild(document.createTextNode(entry.video.title));
    // Checked per entry, not deduped by video — ticket #279 wants the badge
    // on every repeat occurrence within the day, not just the video's first.
    if (isNewThisWeek(entry.video, nowMs)) {
      const badge = document.createElement("span");
      badge.className = "day-view-entry-new-badge";
      badge.setAttribute("aria-hidden", "true");
      badge.textContent = t("newThisWeekBadgeLabel");
      item.appendChild(badge);
    }
    listEl.appendChild(item);
    if (i === nowIndex) nowEl = item;
  });

  return nowEl;
}

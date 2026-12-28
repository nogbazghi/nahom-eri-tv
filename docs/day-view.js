// Pure logic for the Day view (ticket #266, part of spec #264): no DOM/
// fetch/localStorage access, so this is both <script type="module">-loadable
// by the browser (via day-view-ui.js) and import-able directly by
// node --test (day-view.test.js) — same split as schedule.js/favorites.js.
// schedule.js's dayViewEntries() does the actual cyclic-lineup walk; this
// module only turns its output (plus "now") into what the Day view panel
// needs to render and auto-scroll.

// Local midnight-to-midnight bounds around `nowMs`, read off the viewer's own
// device clock by the caller (app.js) — this just turns an already-read
// timestamp into the {dayStartMs, dayEndMs} pair dayViewEntries() wants, per
// spec #264: "today" means the local calendar day, not a rolling 24h window
// from whenever the Day view happened to be opened.
export function localDayBounds(nowMs) {
  const start = new Date(nowMs);
  start.setHours(0, 0, 0, 0);
  const dayStartMs = start.getTime();
  return { dayStartMs, dayEndMs: dayStartMs + 24 * 60 * 60 * 1000 };
}

// Index of the dayViewEntries() entry containing `nowMs`, or -1 if none does
// (always true for an empty lineup — the "nothing scheduled" case — and
// otherwise unreachable, since dayViewEntries' entries are contiguous and
// together cover dayStartMs-dayEndMs). Used to auto-scroll the Day view
// panel to what's playing right now.
export function nowEntryIndex(entries, nowMs) {
  return entries.findIndex((entry) => nowMs >= entry.startMs && nowMs < entry.endMs);
}

// HH:MM, local wall-clock time — the Day view's only formatting of a
// dayViewEntries() entry's startMs into display text (ticket #266's "real
// title, start time" acceptance criterion; duration is implicit via the next
// entry's start, same as spec #264 user story #3 describes).
export function formatEntryTime(ms) {
  const date = new Date(ms);
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

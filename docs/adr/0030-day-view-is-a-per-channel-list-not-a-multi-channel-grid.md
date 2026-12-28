---
status: accepted
---

# Day view is a per-channel list, not a multi-channel EPG grid

**Context:** The guide only ever shows a channel's now/+2min/+9min — three rolling slots computed live (spec #249/#264). A viewer who wants to plan around a specific upcoming show, or just see what one channel's whole day looks like, has no way to do that. The traditional TV-guide answer to "what's on" is a multi-channel EPG grid: a shared time axis down the page, every channel as its own row, scrubbable left/right. That shape was considered and rejected in favor of a single-channel list, opened per Channel row/tile.

**Decision:** **Day view** (`GLOSSARY.md`) is a read-only list scoped to one Channel at a time — everything scheduled on it for the current local calendar day, computed by `dayViewEntries()` (`schedule.js`) and opened from that Channel's own Day view control. There is no shared time axis and no cross-channel view; seeing a second channel's day means closing this one and opening the other's.

**Considered Options:**
- *A multi-channel EPG grid, one shared time axis, every channel as a row*: rejected. It would need a wholly new rendering/scrolling model (grid cells positioned by duration against a shared axis, not this app's existing cell-per-slot rows/tiles), a new interaction model for scrubbing time across every channel at once, and a much larger surface to keep correct against the same cyclic lineup math — all to serve a "compare channels side by side" use case spec #249/#264 never asked for. The per-channel list reuses the existing cyclic lineup math with no new data model (`dayViewEntries()` is the only new function), and matches what every in-scope platform's guide/tile already is: a per-channel unit, not a time-axis-first one.

**Consequences:**
- A viewer planning across several channels opens each one's Day view in turn; nothing here lets them compare two channels' schedules in one view. Out of scope per spec #264's "Out of Scope" section — a future ticket if a multi-channel grid is ever wanted, not a gap this ADR tries to leave room for.
- Because it's one Channel's own list, `dayViewEntries()` can stay a narrow, single-channel function (`videoList, scheduleStartMs, dayStartMs, dayEndMs`) with no notion of "every channel" baked into its signature — simpler to test and reuse (Android TV's tile wiring calls the same function, not a channel-aware variant of it) than an EPG grid's data shape would have allowed.

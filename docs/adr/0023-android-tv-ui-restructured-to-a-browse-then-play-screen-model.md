---
status: accepted
---

# Android TV UI restructured to a browse-then-play screen model, not a restyle of the existing guide/player

**Context:** The Android TV redesign (triggered by a reported bug: scrolling the overlay guide with the remote pushed the live video off-screen and never restored it) started from a "restyle, not restructure" default — keep today's video-with-overlay-guide model, just resized/re-laid-out for TV. Three directions (restyle, a persistent side rail, and a Leanback-style home grid of channel tiles plus a separate full-screen player) were built as a real `/prototype` (`docs/prototype-androidtv-ui.html`) against real channel data, and compared directly.

**Decision:** Build the shared TV-platform visual language (Android TV first; webOS/Tizen/Fire TV as later tickets) around a browse-then-play model: a Home screen of Channel tiles (grouped the same way Channel rows already are, by `display_name`) that a viewer browses with the D-pad, landing on a tile auto-plays a short muted Preview clip in place of its thumbnail, and selecting one opens a dedicated full-screen Player screen. This replaces, for this TV redesign only, the existing single-screen "video always playing + overlay guide" model that every other platform (phone/web, Tizen, webOS, Fire TV) still uses.

**Considered Options:**
- *Restyle the existing overlay-guide model at TV scale* (fixed-viewport video, internally-scrolling guide panel): the lower-risk option, and the one directly responsible for fixing the reported bug (video pinned, only the list scrolls) — rejected as the final screen structure, but its fixed-viewport fix is still required behavior regardless of which structure won.
- *A persistent side-rail channel list next to an always-visible video*: no overlay/toggle at all — rejected in favor of the home-grid feel.

**Consequences:**
- Android TV's navigation model now structurally diverges from phone/web's and the other TV wrappers' single-screen model — reusing `app.js`'s existing guide-panel logic as-is is no longer possible for this screen; the Home/Player split needs its own navigation and selection logic, while still reading the same underlying Channel data.
- The fixed-viewport requirement from the original bug report (video never scrolls out of view) still applies, but now to the Player screen specifically, not to an overlay-over-video.
- The Preview-clip behavior is new product surface, not present on any other platform today — worth revisiting whether it joins the shared TV-platform visual language or stays Android-TV-specific once webOS/Tizen/Fire TV tickets come up.

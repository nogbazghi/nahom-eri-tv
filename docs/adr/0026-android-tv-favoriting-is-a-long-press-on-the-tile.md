---
status: accepted
---

# Android TV favoriting is a long-press on the tile, not a second focusable control

**Context:** Ticket #190's Home/Player screen redesign (ADR-0023) carried over Favorites *display* — `tv-home.js` reads `getFavorites()`/`visibleFavorites()` to render the Favorites section — but never built a way to actually *mark* a favorite from the Android TV Home screen's D-pad-driven tile grid. Phone/web's equivalent is a per-row star button (`favorites-ui.js`, ticket #92): a real `<button>`, Tab-focusable, but reached by sequential Tab rather than `guideNav`'s row-to-row arrow navigation — the tile grid's `createGridNav` (ADR-0001) has no equivalent secondary-focus concept at all, and D-pad input has no Tab key to fall back on. This gap was found, not assumed, during a real hand-verification session (`android-tv/device-observations.md`'s 2026-12-16 entry): Favorites marking simply does nothing on Android TV today.

**Decision:** A long-press (~600ms, matching Android's own native long-press convention, `ViewConfiguration.getLongPressTimeout()`'s default) on Center/Enter while a Channel tile is focused toggles that Channel's favorite status — instantly, with no confirmation dialog, the same toggle semantics phone/web's star button already has. A normal short press keeps opening the Player screen, completely unchanged. Every tile (in either the Favorites section or the full Channels list) shows a persistent star badge reflecting current favorited state, reusing phone/web's existing icon for visual consistency rather than a new design, and the tile's accessible name updates to match phone/web's `addToFavoritesAriaLabel`/`removeFromFavoritesAriaLabel` pattern. No in-app onboarding hint ships for this — long-press-to-favorite is treated as a familiar enough convention from other TV apps (Netflix, YouTube, etc.) that this app has no precedent of in-TV-app help UI to extend for anyway.

**Considered Options:**
- *A secondary focusable sub-element per tile* (e.g., a small star control inside each tile): rejected — would require either a second navigable item per tile (breaking `createGridNav`'s flat one-item-per-tile model and its existing Left/Right-moves-between-tiles semantics) or an entirely separate focus layer, more machinery than a binary toggle needs.
- *A dedicated remote button*: rejected — unreliable across the range of generic Android TV hardware/remotes this app targets, unlike a single fixed Google TV remote model.
- *A separate "manage favorites" screen*: rejected — overkill relative to phone/web's inline, no-navigation-required toggle, and breaks platform parity for what's otherwise a simple, instant action.

**Consequences:**
- `tv-home.js`'s `wireActivation()` needs restructuring from "activate on keydown" to "defer until keyup, decide short- vs. long-press by hold duration" — confirmed feasible: `MainActivity.kt` doesn't intercept `KEYCODE_DPAD_CENTER`/`KEYCODE_ENTER` anywhere, they pass through to the WebView untouched.
- This is entirely Android-TV-specific; phone/web's existing star button and keyboard handling are unaffected.
- Any future second TV platform reusing the browse-then-play model (ADR-0023's scope is Android TV only today) would face the same gap and could reuse this same decision rather than re-deriving it.

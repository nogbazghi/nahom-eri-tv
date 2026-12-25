---
status: accepted
---

# The player never controls audio — the unmute pill and `m` shortcut are removed, and ADR-0018's gesture listener becomes the sole way sound ever starts

**Context:** The player previously started every video muted (`playerVars: { mute: 1 }` plus an explicit `player.mute()` in `onPlayerReady()`), with a visible "unmute pill" overlay control as the only way to turn sound on, backed by a keyboard `m` shortcut with no state indicator. There was no persisted mute preference and no other volume/mute mechanism anywhere in the app. [ADR-0018](./0018-silent-universal-gesture-unlock-for-safari-autoplay.md) already established that even *muted* autoplay is blocked on Safari/WebKit without a prior user gesture, and armed a universal first-gesture listener (click/touch/keydown) that calls `player.playVideo()` to unstick it.

**Decision:** Remove the unmute pill (phone/web and Android TV WebView), the `m` keyboard shortcut, the mute-related i18n strings, and the player's muted-start step. Neither `app.js` nor `tv-player.js` call `mute()`, `unMute()`, or `isMuted()` anywhere — the player itself exposes no in-app audio control. ADR-0018's gesture listener needs no code change: gesture-initiated playback is routinely permitted with sound by browser autoplay policies, so the same `playVideo()` call that used to unstick *muted* playback on Safari now starts playback *with sound* on first gesture, on every browser. That listener goes from a mostly-no-op Safari safety net (Chrome/Firefox previously autoplayed muted immediately) to the primary mechanism by which any playback — now always with sound — starts at all.

Two call sites are deliberately out of scope, neither a user-facing in-app control: the Android TV Home screen's Preview clip keeps its separate, hardcoded `mute=1` (a fixed preview behavior); and the Cast receiver's `mute()`/`unMute()` calls (ticket #41) relay the Chromecast remote's own hardware mute button through to the underlying player — a passthrough of a physical device control, not an in-app one, and unaffected by this decision.

**Considered Options:**
- *Auto-unmute on first gesture, keep muted-start*: extend the ADR-0018 listener to also call `unMute()`, preserving instant-but-silent video on load. Rejected — still app-controlled audio state, just invisible; doesn't satisfy "no control of the audio."
- *Restyle or relocate the unmute pill instead of removing it*: rejected outright — the request was removal, not redesign.

**Consequences:** On a fresh visit, most browsers will now show a frozen first frame until the viewer's first click/tap/remote-press — previously only Safari behaved this way, since Chrome/Firefox autoplayed muted immediately. This is an accepted, direct trade-off of having no audio control at all, not a bug to fix. Don't reintroduce `mute()`/`unMute()` calls to make the first frame "autoplay nicer" — that recreates exactly the control this ADR removes.

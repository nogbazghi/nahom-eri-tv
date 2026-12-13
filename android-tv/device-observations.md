# Android TV device/emulator observations

Recorded: 2026-12-12
Package id: `org.atleritrea.nahomeritv.androidtv`
Tested on real hardware: yes — a Chromecast with Google TV (adb device string `sabrina`), connected to a Samsung TV.

## Build

`./gradlew assembleDebug` succeeded on the first real attempt against JDK 17 (Temurin) and Android SDK platform 35 + build-tools 35.0.0 (Gradle 8.9, via the generated wrapper) — `BUILD SUCCESSFUL in 1m 15s`, no compile errors in `MainActivity.kt` or the Gradle config. This had never actually been compiled before this session.

## Feature-parity checklist

- [x] App installs and launches via sideload (`adb install` + `adb shell am start`) — confirmed: `adb shell ps` showed the process alive, and logcat recorded `ActivityTaskManager: Displayed org.atleritrea.nahomeritv.androidtv/.MainActivity`.
- [x] `AndroidManifest.xml`'s `LEANBACK_LAUNCHER` intent-filter resolves correctly at the OS/package-manager level — confirmed via `adb shell cmd package query-activities -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER`, which lists `org.atleritrea.nahomeritv.androidtv/.MainActivity`.
- [ ] **Not confirmed visible in this launcher's own UI**: the app's banner/icon did not appear in this Chromecast with Google TV unit's "Home" or "Apps" screens (both show a curated "Your apps" row and promoted/Play-Store content, not every installed package), nor in its search. This is a Google TV launcher UI behavior, not a manifest defect — the LEANBACK_LAUNCHER category resolves correctly at the OS level regardless (see above). Not yet confirmed whether it's reachable through e.g. Settings > Apps > See all apps; worth a closer look before relying on launcher discoverability for end users.
- [x] D-pad focus/navigation moves between rows and the view scrolls — confirmed: focus moved and the guide scrolled in response to `KEYCODE_DPAD_DOWN`. **Anomaly, not conclusively diagnosed**: two presses moved focus by roughly six rows, not two. Unclear whether this is an adb-synthetic-input artifact (vs. a real remote's discrete IR/Bluetooth HID presses) or a genuine over-repeat issue in how the page handles the keydown. Should be retested with the TV's actual physical remote before treating it as a real bug.
- [x] Back button closes the guide panel first, then exits the app on a second press (#183) — **confirmed working exactly as designed**: the first Back press revealed the underlying video player (guide panel closed) while the app kept running (`adb shell ps` still showed the process); the second Back press exited `MainActivity` (it was no longer the resumed/foreground activity afterward).
- [ ] Favorites marking/unmarking — not retested this session (existing, unmodified `favorites.js`/`favorites-ui.js`; no platform-specific change expected, but not re-confirmed on this device).
- [ ] Live event rows — not retested this session.
- [ ] Language toggle — not retested this session.
- [ ] Go to Live — the control is visible in the player UI (seen in a screenshot after closing the guide panel), but the jump-to-live-position behavior itself was not exercised.
- [x] The YouTube player loads and plays — confirmed: logcat recorded a real embedded YouTube iframe request (`https://www.youtube.com/embed/...&forigin=https%3A%2F%2Fnogbazghi.github.io%2Fnahom-eri-tv%2Fandroidtv.html...`), and a screenshot showed a real video actually playing with visible progress (`1:14 / 15:48`), title, and player controls.

## Notes

- A Chromium console warning appears in logcat on every YouTube embed load: `Access to XMLHttpRequest at 'https://ad.doubleclick.net/...' ... blocked by CORS policy`. This is YouTube's own ad-impression-tracking pixel being blocked inside the embedded iframe context — it's not an error in this app, and the same warning appears in any browser embedding the YouTube IFrame API.
- This record was produced by hand (not by running `android-tv/setup-and-verify.sh`'s Stage 5 directly), after an agent session walked through the equivalent steps interactively with the device owner over `adb`. The wizard script itself is still the right path for a from-scratch run.

## Ticket #191 — Back-button bridge update (Home/Player screens)

Recorded: 2026-12-13
Same device as above (Chromecast with Google TV, `sabrina`, via `adb`), rebuilt and reinstalled with #191's `MainActivity.kt` change (native bridge now checks `#tv-player-screen`'s `hidden` state instead of the old `#guide-panel`).

- [x] Pressing Back while the Player screen is open returns to the Home screen (first press) — confirmed: opened the "Weddings" channel from the Home tile grid (`KEYCODE_DPAD_CENTER`), screenshot showed the Player screen's channel badge/controls, then `adb shell input keyevent KEYCODE_BACK` brought the tile grid back and the app process stayed alive (`adb shell ps` still showed it).
- [x] Pressing Back again while already on the Home screen exits the app (second press) — confirmed: a second Back press from the Home screen made `dumpsys window`'s `mCurrentFocus`/`mFocusedApp` move to the device's own foreground app (`com.google.android.youtube.tvunplugged`), i.e. `MainActivity` was no longer resumed/foreground — same two-press behavior ticket #183 established, now driven by the Player-screen check instead of the old guide panel.
- **Caveat on this round's Home-screen load**: immediately after installing, before clearing app data, the Home screen rendered blank except the language toggle, with `chromium: [INFO:CONSOLE] "Uncaught SyntaxError: The requested module './nav.js' does not provide an export named 'createGridNav'"` in logcat. Confirmed via `curl` that the currently-deployed `nav.js`/`tv-home.js` on the hosted site *do* match (both export/import `createGridNav` correctly) — this was the WebView serving a stale cached copy of `nav.js` from before ticket #190's deploy, not a bug in this ticket's change or in the currently-live site. `adb shell pm clear` (clearing the WebView's cache/service-worker storage) resolved it; recorded here in case it resurfaces for the device owner — it would equally affect any ticket's hand-verification on this device, not just #191's.
- [x] **D-pad anomaly retest (ticket #184) — fixed, no longer reproducible.** An earlier pass in this same session only had `adb shell input keyevent` available and could not conclusively retest this (see below); the device owner then retested directly with the TV's actual physical remote: two Down presses on the Home screen's tile grid now moved focus exactly two rows, matching expected behavior, not the ~six rows originally observed in ticket #184. Also reconfirmed the two Back-button acceptance criteria above with the physical remote (not just `adb`-synthetic input): first press from the Player screen returned to the Home screen, second press from the Home screen exited the app — both as designed. Supersedes the original "not conclusively diagnosed" anomaly note in this file's `Feature-parity checklist` section above; the fixed, non-scrolling viewport this ticket's parent spec (#187) introduced appears to have resolved it.
  - Earlier, inconclusive `adb`-only pass, kept for the record: two `adb`-synthetic `KEYCODE_DPAD_DOWN` presses on the new fixed-viewport Home screen moved focus exactly two rows (Weddings → News → Orthodox) too, consistent with the physical-remote result above — but at the time this wasn't treated as confirmation, since adb-synthetic input was exactly the variable ticket #184 flagged as a possible artifact.

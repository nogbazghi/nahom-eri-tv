# Android TV Platform App — native wrapper skeleton

(Ticket #182, part of spec #180.)

This is a top-level Gradle project, sibling to the `tizen/` project and
`docs/webos-app/`'s packaging shell — native packaging code lives here,
clearly separated from the hosted web app it wraps.

Unlike Tizen's `.wgt` (a packaged bundle of local files) and webOS's local
`index.html` redirect shim, this wrapper has **no local copy of the web app
at all**: the single Activity's `WebView` loads the real, hosted HTTPS entry
page directly —
[`https://nogbazghi.github.io/nahom-eri-tv/androidtv.html`](https://nogbazghi.github.io/nahom-eri-tv/androidtv.html).
That's a deliberate choice, not an oversight: a packaged/`file://`-origin
page is already confirmed (via Tizen/webOS's own prior work) to block the
YouTube IFrame embed from loading at all, and loading it this way means a
fix or feature shipped to the hosted site reaches this app immediately, with
no second copy to keep in sync by hand.

## Layout

```
android-tv/
├── settings.gradle.kts         # declares the one module: :app
├── build.gradle.kts            # root build script (plugin versions only)
├── gradle.properties
├── gradle/wrapper/
│   └── gradle-wrapper.properties
└── app/
    ├── build.gradle.kts        # applicationId, SDK versions, the one AndroidX dep
    └── src/main/
        ├── AndroidManifest.xml # Leanback launcher intent-filter, banner, INTERNET permission
        ├── java/org/atleritrea/nahomeritv/androidtv/
        │   └── MainActivity.kt # the whole app: one Activity, one WebView
        └── res/
            ├── layout/activity_main.xml       # full-screen <WebView>
            ├── values/{strings,colors,themes}.xml
            ├── mipmap-xxxhdpi/ic_launcher*.png  # reused from docs/icons/icon-192.png
            └── drawable-xhdpi/banner.png         # store-ready TV banner — see below
```

`MainActivity` is deliberately the entire app: it configures the `WebView`
(JavaScript, DOM storage, and disabling the autoplay user-gesture
requirement — see the file's own comments for why each setting is there)
and loads the hosted entry page. It extends AndroidX's `ComponentActivity`
rather than plain `android.app.Activity` specifically so that
`OnBackPressedDispatcher` is available to bridge the TV remote's Back
button into the page — see `app/build.gradle.kts`'s comment and
[ADR-0012](../docs/adr/0012-tv-platform-support-scoped-to-tizen-webos-firetv.md)'s
"Android TV" section for the full reasoning.

**Ticket #183** implements that bridge, **updated by ticket #191** for
spec #187's Home/Player screen split
([ADR-0023](../docs/adr/0023-android-tv-ui-restructured-to-a-browse-then-play-screen-model.md)):
an `OnBackPressedCallback` registered on `MainActivity` runs, on every Back
press, a single `WebView.evaluateJavascript` call that checks whether
`docs/androidtv.html`'s Player screen (`#tv-player-screen`) is open and,
only if so, dispatches the same synthetic Escape `keydown` that
`docs/webos-keys-ui.js` already dispatches on webOS's Magic Remote Back
button (`new KeyboardEvent("keydown", { key: "Escape", bubbles: true })`,
confirmed against that file and `docs/tv-player.js`'s listener). When the
Player screen was already closed (i.e. already on the Home screen), the
callback re-drives the dispatcher's default behavior instead, which exits
the app. See `MainActivity.kt`'s kdoc on `playerAwareBackCallback` for the
full reasoning, including the one assumption (an async JS round-trip
standing in for a synchronous "was it open" check) that couldn't be
verified without a device. `docs/special-keys.js` is untouched by either
ticket — it doesn't exist at all on this integration branch (same
situation #181 found), and Android's Back press never reaches JS as a raw
keyCode for it to translate in the first place.

D-pad navigation needs no native code at all: a standard Android `WebView`
already translates D-pad input into the same arrow-key DOM `keydown` events
`nav.js` (unmodified, reused as-is) already handles for keyboard input on
the plain website.

### Store graphics

`app/src/main/res/drawable-xhdpi/banner.png` (320×180px, the standard
Android TV banner size at xhdpi density) and
`../store-graphics/feature-graphic.png` (1024×500px, the Play Console
feature graphic — no equivalent existed before ticket #201) are both
generated programmatically — not hand-drawn — by
[`docs/generate-store-graphics.mjs`](../docs/generate-store-graphics.mjs),
which renders a small HTML+CSS page built from the real brand palette
(`docs/style.css`'s `--surface`/`--accent`/`--accent-ink`/`--fg` tokens) and
the "Nahom Eri TV" wordmark, and screenshots it with Playwright at the exact
target size — the same technique this repo already uses for every other
visual artifact, rather than adding an image-generation dependency. Re-run
that script and commit the resulting PNGs after any palette/wordmark
change. `../store-graphics/` also holds `screenshot-home.png` and
`screenshot-player.png` — real, unaltered captures of the Home and Player
screens (ticket #201), satisfying Google Play's TV-G4 requirement for at
least one real screenshot of each.

The launcher icon (`ic_launcher.png` / `ic_launcher_round.png`) *is* real
source art, reused unmodified from `docs/icons/icon-192.png` — note that
"round" copy is literally the same square PNG, not actually circle-masked,
since there's no separate round source asset either; Android TV's own
launcher never renders the round variant (that's a phone/tablet launcher
concept), so this only matters if the app is ever side-loaded onto a
non-TV device too. `docs/icons/icon-512.png` is reused as-is (unmodified)
for the Play Console hi-res icon.

## Building and installing

This project needs a real Android SDK/JDK toolchain to build — neither is
available in the environment this skeleton was written in (see the note at
the bottom of this file).

**Easiest path:** open the `android-tv/` directory directly in Android
Studio. It will offer to generate the Gradle wrapper (`gradlew` /
`gradlew.bat` / `gradle/wrapper/gradle-wrapper.jar`) automatically — those
three files are intentionally **not** vendored in this repo yet, since
generating the wrapper jar requires actually running Gradle once, which
this environment can't do. From the command line instead, with a `gradle`
install on your `PATH`:

```sh
cd android-tv
gradle wrapper --gradle-version 8.9   # generates gradlew/gradlew.bat + the wrapper jar, once
./gradlew assembleDebug               # -> app/build/outputs/apk/debug/app-debug.apk
```

Then, with the device/emulator visible to `adb` (TV in Developer
Mode + ADB debugging enabled, or an Android TV emulator running):

```sh
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n org.atleritrea.nahomeritv.androidtv/.MainActivity
```

(The app also appears in the Android TV home-screen launcher — under its
banner — once installed, thanks to the `LEANBACK_LAUNCHER` intent filter in
`AndroidManifest.xml`; the `adb shell am start` above is only needed if you
want to launch it without touching the TV remote.)

A real signed release build (vs. the debug APK above) needs a signing
keystore — ticket #184's `setup-and-verify.sh` wizard walks through creating
one, mirroring `tizen/setup-and-verify.sh`'s shape. Ticket #199 wires that
keystore into Gradle: the wizard's Stage 1 also writes a local, gitignored
`android-tv/keystore.properties` (storeFile/storePassword/keyAlias/
keyPassword), which `app/build.gradle.kts`'s release `signingConfigs` block
reads automatically. With that file in place:

```sh
./gradlew bundleRelease   # -> app/build/outputs/bundle/release/app-release.aab
```

produces a real signed Android App Bundle (Google Play requires `.aab`, not
an APK, for TV apps — TV-G1). Without `keystore.properties`, this fails
loudly with an actionable error instead of silently signing with the debug
key or producing an unsigned artifact.

## Hand-verification note

Ticket #184's acceptance criteria call for the app to actually be installed
(via sideload) and run on a real or emulated Android TV device, with each of
the following checked by hand and recorded in `android-tv/device-observations.md`:

- App installs and launches via sideload
- D-pad focus/navigation
- Back-button behavior (panel closes first, then exits on a second press — #183)
- Favorites, Live events, language toggle, and Go to Live all function
- The YouTube player loads and plays
- The launcher banner/icon displays correctly

**Update: most of the above has now actually been observed**, on a real
Chromecast with Google TV unit — see `android-tv/device-observations.md` for
the full, honest record. Summary:

- App build, install, and launch: **confirmed working** — `./gradlew
  assembleDebug` succeeded on the first real attempt, and the APK installed
  and launched via `adb` on real hardware.
- The Back-button bridge (#183, updated by #191 for the Home/Player split):
  **confirmed working exactly as designed** — a first Back press while the
  Player screen is open returns to the Home screen (app stays running); a
  second press from the Home screen exits the app. The one
  previously-flagged unverified assumption (the async `evaluateJavascript`
  round-trip in `playerAwareBackCallback`) is resolved: it works correctly
  in practice.
- The YouTube player: **confirmed loading and playing** a real video.
- The `LEANBACK_LAUNCHER` manifest declaration: **confirmed correct** at the
  OS/package-manager level (`adb shell cmd package query-activities` resolves
  it) — but **not confirmed visible** in this specific Google TV launcher's
  own Home/Apps browsing UI, which appears to only surface Play-Store/
  promoted apps there, not sideloaded ones. Worth a closer look, but this is
  a launcher-UI question, not a manifest defect.
- D-pad navigation: confirmed it moves focus and scrolls. The anomaly
  originally flagged here (two presses moving focus further than expected)
  is **fixed, no longer reproducible** — retested with the TV's actual
  physical remote (not adb-injected key events) under #191's fixed,
  non-scrolling Home-screen viewport; see `device-observations.md`'s #191
  section for the full record.
- Favorites, Live events, language toggle, and Go to Live's actual
  jump-behavior: **not yet retested** on this device — no reason to expect a
  platform-specific regression (all reuse unmodified `app.js`), but not
  re-confirmed, so don't assume.

See `android-tv/device-observations.md` for the full write-up, including
exactly what evidence (logcat, `adb shell` output, screenshots) backs each
claim above.

---

**A note on this ticket's original implementation:** written in an agent
environment with no JVM/Android SDK and no Android TV device or emulator
available, so none of the build/install/launch steps could be run at the
time — see ticket #182's closing report for what wasn't verified *then*.
That gap is now closed per the update above.

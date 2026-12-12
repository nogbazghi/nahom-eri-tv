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
            └── drawable-xhdpi/banner.png         # ⚠ placeholder — see below
```

`MainActivity` is deliberately the entire app: it configures the `WebView`
(JavaScript, DOM storage, and disabling the autoplay user-gesture
requirement — see the file's own comments for why each setting is there)
and loads the hosted entry page. It extends AndroidX's `ComponentActivity`
rather than plain `android.app.Activity` specifically so that
`OnBackPressedDispatcher` is available to bridge the TV remote's Back
button into the guide panel — see `app/build.gradle.kts`'s comment and
[ADR-0012](../docs/adr/0012-tv-platform-support-scoped-to-tizen-webos-firetv.md)'s
"Android TV" section for the full reasoning.

**Ticket #183** implements that bridge: an `OnBackPressedCallback` registered
on `MainActivity` runs, on every Back press, a single `WebView.evaluateJavascript`
call that checks whether `docs/app.js`'s guide panel (`#guide-panel`) is open
and, only if so, dispatches the same synthetic Escape `keydown` that
`docs/webos-keys-ui.js` already dispatches on webOS's Magic Remote Back
button (`new KeyboardEvent("keydown", { key: "Escape", bubbles: true })`,
confirmed against that file and `docs/app.js`'s listener on the
`100-webos-tv-platform-app` branch — not present on this integration
branch). When the panel was already closed (or never opened), the callback
re-drives the dispatcher's default behavior instead, which exits the app.
See `MainActivity.kt`'s kdoc on `guideAwareBackCallback` for the full
reasoning, including the one assumption (an async JS round-trip standing in
for a synchronous "was it open" check) that couldn't be verified without a
device. `docs/special-keys.js` is untouched by this ticket — it doesn't
exist at all on this integration branch (same situation #181 found), and
Android's Back press never reaches JS as a raw keyCode for it to translate
in the first place.

D-pad navigation needs no native code at all: a standard Android `WebView`
already translates D-pad input into the same arrow-key DOM `keydown` events
`nav.js` (unmodified, reused as-is) already handles for keyboard input on
the plain website.

### Placeholder banner art

`app/src/main/res/drawable-xhdpi/banner.png` is a **generated placeholder**
(320×180px, the standard Android TV banner size at xhdpi density — a solid
dark fill in the site's own theme color with a border, just enough to read
as a deliberate tile rather than a blank image) — there was no existing
320×180 source asset to draw from, unlike the app icon below. Replace it
with real design art before this ships anywhere beyond sideloading onto the
owner's own device. The launcher icon (`ic_launcher.png` /
`ic_launcher_round.png`) *is* real source art, reused unmodified from
`docs/icons/icon-192.png` — note that "round" copy is literally the same
square PNG, not actually circle-masked, since there's no separate round
source asset either; Android TV's own launcher never renders the round
variant (that's a phone/tablet launcher concept), so this only matters if
the app is ever side-loaded onto a non-TV device too.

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
one, mirroring `tizen/setup-and-verify.sh`'s shape.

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

**None of the above has actually been observed. This agent session has no
JVM/Android SDK toolchain and no Android TV device or emulator available at
all** — not even enough to build the APK `setup-and-verify.sh` asks a human
to install, let alone run it. `android-tv/setup-and-verify.sh` is written and
ready to walk a human through keystore creation, building, enabling Developer
Mode/ADB debugging on the TV, the first `adb connect`/install/launch, and the
feature-parity checklist above — but nobody has run it yet, so there is no
`android-tv/device-observations.md` file in this repo as of this ticket, and
every item above remains **outstanding, not verified, and not assumed to
work**. In particular:

- The Kotlin source (`MainActivity.kt`) has never been compiled. It reads as
  correct against the Android/WebView APIs it uses, but "reads as correct"
  and "confirmed to compile and run" are different claims, and this file
  doesn't blur them.
- The Back-button bridge's one documented assumption (an async
  `evaluateJavascript` round-trip standing in for a synchronous "was the
  panel open" check — see `MainActivity.kt`'s kdoc on
  `guideAwareBackCallback`) has not been timed or observed on a device, so
  whether the perceived delay is actually imperceptible is unconfirmed.
- The placeholder banner art has never been seen rendered in the real
  Android TV home-screen launcher at its actual on-screen size.

This ticket/spec cannot be considered truly done until someone with a real
Android SDK and an Android TV device (or emulator) runs
`android-tv/setup-and-verify.sh`, replaces this paragraph with what was
actually observed for each checklist item (pass or fail, not "probably
fine"), and commits the `device-observations.md` file the wizard produces.

---

**A note on this ticket's implementation:** written in an agent environment
with no JVM/Android SDK and no Android TV device or emulator available, so
none of the build/install/launch steps above have actually been run here —
see ticket #182's closing report for exactly what is and isn't verified.
Everything above is intended to be buildable by someone with a real Android
SDK, but "intended to be buildable" and "confirmed buildable" are not the
same claim, and this file doesn't pretend otherwise.

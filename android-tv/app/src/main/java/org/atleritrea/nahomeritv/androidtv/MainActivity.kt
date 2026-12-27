package org.atleritrea.nahomeritv.androidtv

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.os.Bundle
import android.view.View
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat

/**
 * Ticket #182 (part of spec #180): the entire Android TV wrapper is this one
 * Activity hosting a plain [WebView] pointed at the real hosted entry page —
 * never a bundled local copy, since a `file://` origin is already confirmed
 * (via Tizen/webOS, see ADR-0012) to block both the YouTube IFrame embed and
 * the guide's same-origin `fetch("data/videos.json")` call.
 *
 * This is deliberately a custom Activity + WebView rather than a Trusted Web
 * Activity (TWA): Android intercepts the TV remote's Back button at the
 * Activity level in either packaging, and only a custom Activity exposes
 * [androidx.activity.OnBackPressedDispatcher] — the hook [playerAwareBackCallback]
 * (ticket #183, updated by #191, given an explicit JS contract by #242) uses
 * to close the Player screen (via [WebView.evaluateJavascript] calling
 * `window.NahomEriTV.closePlayerIfOpen()`) before falling through to the
 * default close-app behavior. See ADR-0012's "Android TV" section for the
 * full reasoning.
 */
class MainActivity : ComponentActivity() {

    private lateinit var webView: WebView

    // Ticket #228 (part of spec #224): the one `PermissionRequest` currently
    // waiting on the RECORD_AUDIO runtime-permission dialog below, if any.
    // Only one is ever meaningfully in flight at a time in this
    // single-WebView app — a second audio permission request arriving before
    // the dialog resolves simply replaces whichever one was pending, the
    // same single-pending-thing simplification docs/tv-home.js's own
    // long-press timer already accepts elsewhere in this project.
    private var pendingAudioPermissionRequest: PermissionRequest? = null

    // Must be registered unconditionally as a field initializer (runs before
    // onCreate, i.e. before this Activity reaches STARTED) — the Activity
    // Result API requires registration before that point, the same reason
    // playerAwareBackCallback below is wired via the lifecycle-aware
    // OnBackPressedDispatcher rather than some later ad hoc hook.
    private val recordAudioPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            val request = pendingAudioPermissionRequest
            pendingAudioPermissionRequest = null
            if (request == null) return@registerForActivityResult
            if (granted) {
                request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
            } else {
                request.deny()
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webview)
        configureWebView(webView)

        // Ticket #183 (updated by #191 for the Home/Player screen split):
        // registered here (rather than as a lazily-added callback) so it's
        // active for the Activity's whole lifecycle — `this` as the
        // LifecycleOwner means it's automatically removed at onDestroy,
        // same as any other lifecycle-aware observer.
        onBackPressedDispatcher.addCallback(this, playerAwareBackCallback)

        if (savedInstanceState != null) {
            // Restore scroll position / in-page JS state across a
            // configuration change (e.g. a TV's rare orientation/UI-mode
            // change) instead of reloading the whole guide/player fresh.
            webView.restoreState(savedInstanceState)
        } else {
            webView.loadUrl(ENTRY_URL)
        }

        // Android TV devices have no touch/pointer input; the WebView must
        // hold D-pad focus itself from launch so arrow-key presses reach
        // the page as DOM keydown events for nav.js (unmodified) to handle
        // — see docs/research/youtube-iframe-tv-platform-support.md and
        // ADR-0012 for why a standard Chromium WebView already does this
        // translation without any extra native wiring.
        webView.requestFocus(View.FOCUS_DOWN)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        // Avoid leaking the WebView's internal state past this Activity —
        // there's only ever one, so no view-pooling/reuse concerns here.
        webView.destroy()
        super.onDestroy()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView(webView: WebView) {
        webView.isFocusable = true
        webView.isFocusableInTouchMode = true

        val settings = webView.settings
        settings.javaScriptEnabled = true
        // The guide/player's offline/update behavior registers a service
        // worker and reads/writes localStorage (favorites, language,
        // last-watched position) — both need DOM storage enabled.
        settings.domStorageEnabled = true
        // Without this, Chromium's default autoplay policy blocks the
        // YouTube IFrame player from starting playback until a user gesture
        // is observed *inside the WebView's own content*, which a D-pad
        // press on the page's own controls should already satisfy — but TV
        // autoplay/gesture behavior is one of ADR-0012's confirmed-open
        // unknowns, so this is a deliberate, documented choice, not a
        // guarantee the player starts unattended.
        settings.mediaPlaybackRequiresUserGesture = false

        // Keep all navigation inside this WebView (same-origin guide/player
        // links, the YouTube iframe's own internal navigation) instead of
        // the default behavior of handing URLs off to an external browser
        // Activity — there is no external browser UX on a TV to hand off to.
        //
        // Ticket #233 (part of spec #231, ADR-0027): the one override this
        // subclass adds is onReceivedError, bridging a WebView load failure
        // into docs/tv-health-ui.js's own dedupe/reporting logic via the
        // same evaluateJavascript mechanism playerAwareBackCallback already
        // uses above — kept deliberately minimal (just invoke the JS hook)
        // so the actual reporting/dedup/network logic lives in exactly one
        // place (JS, shared with the "js_error" failure type) rather than
        // being duplicated natively. Untested, like the rest of this file —
        // no Kotlin test infrastructure exists in this repo (see the
        // ticket's own testing decisions).
        webView.webViewClient = object : WebViewClient() {
            override fun onReceivedError(
                view: WebView,
                errorCode: Int,
                description: String?,
                failingUrl: String?,
            ) {
                super.onReceivedError(view, errorCode, description, failingUrl)
                view.evaluateJavascript(REPORT_WEBVIEW_LOAD_FAILURE_JS, null)
            }
        }
        // Lets Chromium's media-permission prompts (e.g. for the YouTube
        // iframe) resolve automatically instead of silently doing nothing,
        // since there's no on-TV browser chrome to show a permission UI in —
        // the base WebChromeClient.onPermissionRequest() denies every
        // request by default, which is exactly "resolve automatically"
        // rather than leaving the page's own Promise hanging forever.
        //
        // Ticket #228 (part of spec #224) adds the one override this app
        // has ever needed: RESOURCE_AUDIO_CAPTURE (the Home screen's Voice
        // note control's own getUserMedia() call, docs/tv-voice-note-ui.js)
        // now gets a real grant/deny decision instead of that same default
        // deny, via [handleAudioPermissionRequest] below. Every other
        // resource type (there are none others this app currently requests,
        // but the YouTube iframe's own prompts are the ones the comment
        // above already covers) still falls through to the base class's
        // unchanged default behavior via the `super` call — zero regression
        // for anything that isn't this one new audio-capture request.
        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                if (!request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                    super.onPermissionRequest(request)
                    return
                }
                handleAudioPermissionRequest(request)
            }
        }
    }

    /**
     * Ticket #228 (part of spec #224): grants the WebView's own
     * `getUserMedia({ audio: true })` call (docs/tv-voice-note-ui.js's Voice
     * note recording) real microphone access — never a full native
     * `SpeechRecognizer`/`RecognitionListener` integration, since no
     * transcription is attempted (spec #224's own Implementation Decisions);
     * recording and the 60-second cap are both enforced entirely in the
     * page's own JS via `MediaRecorder`, not here.
     *
     * If the RECORD_AUDIO runtime permission is already granted (a later
     * recording attempt, or a device where it was granted some other way),
     * the WebView's request is granted immediately with no dialog. Otherwise
     * this triggers the real Android runtime-permission prompt first
     * ([recordAudioPermissionLauncher] above), and only grants or denies the
     * WebView's own request once that resolves.
     *
     * No separate evaluateJavascript-based bridge (unlike
     * [playerAwareBackCallback] above) is needed to tell the page a denial
     * happened: denying `request` here makes Chromium reject the page's own
     * `getUserMedia()` Promise with `NotAllowedError`, exactly like any other
     * browser — docs/tv-voice-note-ui.js already catches that rejection itself
     * and shows ticket #228's own "feedback needs microphone access" message.
     * That rejection *is* the native-to-JS signal this ticket calls for,
     * just carried over the standard Web Permissions/`getUserMedia` API's
     * own rejection path rather than a second, bespoke round-trip.
     */
    private fun handleAudioPermissionRequest(request: PermissionRequest) {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
            return
        }

        pendingAudioPermissionRequest = request
        recordAudioPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
    }

    /**
     * Ticket #183 (part of spec #180), updated by ticket #191 for spec
     * #187's Home/Player screen split: bridges the TV remote's Back button
     * into closing the Player screen for the same reason Tizen/webOS
     * dispatch a synthetic Escape `keydown` for their own back/return key —
     * webOS's Magic Remote Back button and Tizen's hardware back key reach
     * the page as real DOM events (see `docs/webos-keys-ui.js` on the
     * `100-webos-tv-platform-app` branch and `docs/tizen-bootstrap.js` on
     * `99-tizen-tv-platform-app`, neither present on this integration
     * branch), but Android's Back press never reaches the page as a DOM
     * event at all, so this Activity has to manufacture the equivalent
     * effect from outside the page via [WebView.evaluateJavascript].
     *
     * Historical note: before ticket #242, this callback's JS string
     * queried `#tv-player-screen`'s `hidden` state directly and dispatched
     * `new KeyboardEvent("keydown", { key: "Escape", bubbles: true })`
     * itself (that exact shape copied verbatim from `docs/webos-keys-ui.js`
     * above) to trigger `docs/tv-player.js`'s existing Escape-keydown
     * listener. Ticket #242 replaced that inline DOM-querying/event-
     * dispatching string with a call to a named JS contract instead — see
     * immediately below.
     *
     * Ticket #242 (part of spec #236): this callback no longer embeds a raw
     * JS string that queries `#tv-player-screen`'s `hidden` state and
     * dispatches the synthetic Escape keydown itself — that reached
     * directly into `tv-player.js`'s own markup/internals, a leaky seam a
     * future rename of that element or property could silently break with
     * no compiler or test signal. It now calls the named, explicit JS
     * contract `window.NahomEriTV.closePlayerIfOpen()` (ADR-0012's "Android
     * TV" section; exported by `docs/tv-player.js`, covered by
     * `docs/tv-player.test.js`), which checks whether the Player screen is
     * open, closes it via its own existing `closePlayerScreen()` path if
     * so (the same path the Escape-keydown handler already calls), and
     * returns whether it was open. The native decision logic below is
     * unchanged — only *how* that boolean is obtained changed.
     *
     * --- Determining whether to consume the Back press ---
     * The ticket requires *this* press to return to the Home screen when
     * the Player screen was open, but a Back press while already on the
     * Home screen to exit immediately — not to require a harmless-no-op
     * press followed by a second one. That means the decision of whether
     * to consume this press genuinely depends on the page's state, which
     * isn't observable synchronously from native code (there's no JS
     * bridge in this project beyond `evaluateJavascript`, and adding one —
     * e.g. `addJavascriptInterface` — is out of scope for this ticket).
     *
     * So this callback stays enabled permanently and, on every Back press,
     * runs one `evaluateJavascript` call to `closePlayerIfOpen()`, which
     * both closes the Player screen (when it was open) and reports whether
     * it was, as its JS result. The callback has therefore always already
     * "handled" (consumed) the physical Back press by the time Android
     * would otherwise act on it; when the async result comes back saying
     * the Player screen was *not* open (i.e. already on the Home screen),
     * we correct for that by explicitly re-driving the dispatcher's default
     * behavior (temporarily disabling this callback, which for this
     * single-Activity app means finishing/exiting) instead of silently
     * swallowing a press that should have exited the app. The user sees
     * one JS round-trip's worth of delay (effectively instant) rather than
     * a true pass-through, which isn't observable without a device to time
     * it on — flagged here as the one assumption this implementation makes
     * that couldn't be verified in this environment (this entire change is
     * unverified on a real Android TV device/emulator — no Android test
     * harness exists in this repo, see the ticket's own testing decisions).
     */
    private val playerAwareBackCallback = object : OnBackPressedCallback(/* enabled = */ true) {
        override fun handleOnBackPressed() {
            webView.evaluateJavascript(CLOSE_PLAYER_IF_OPEN_JS) { rawResult ->
                val playerScreenWasOpen = rawResult == "true"
                if (!playerScreenWasOpen) {
                    // Already on the Home screen — behave like there was
                    // no enabled callback at all and let the dispatcher
                    // fall through to the default Back behavior (exit),
                    // then restore this callback so a future re-launch of
                    // the same Activity instance (e.g. after a
                    // configuration change cancels the finish) still has
                    // Back bridged.
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                    isEnabled = true
                }
                // When the Player screen was open, closePlayerIfOpen() above
                // already closed it and returned to the Home screen
                // (tv-player.js's closePlayerScreen() runs synchronously
                // inside that same call) — this Back press stays consumed,
                // nothing further to do.
            }
        }
    }

    private companion object {
        // Ticket #181's real hosted entry page — see docs/androidtv.html.
        // Never point this at a bundled asset (e.g. file:///android_asset/).
        const val ENTRY_URL = "https://nogbazghi.github.io/nahom-eri-tv/androidtv.html"

        // Ticket #242 (part of spec #236): calls docs/tv-player.js's
        // explicit, named JS contract — window.NahomEriTV.closePlayerIfOpen()
        // (ADR-0012's "Android TV" section) — instead of this file
        // previously querying docs/androidtv.html's `#tv-player-screen`
        // element and dispatching a synthetic Escape keydown itself. That
        // function already checks whether the Player screen is open, closes
        // it via its own closePlayerScreen() path if so, and returns
        // whether it was open; this string just invokes it and returns that
        // same (stringified) boolean as the evaluateJavascript result, so
        // the native callback above can decide whether to fall through to
        // the default Back behavior. docs/tv-player.test.js covers the JS
        // side of this contract.
        const val CLOSE_PLAYER_IF_OPEN_JS = """
            (function() {
                return window.NahomEriTV.closePlayerIfOpen();
            })();
        """

        // Ticket #233 (part of spec #231): invokes the global hook
        // docs/tv-health-ui.js installs as window.__neritvReportWebViewLoadFailure
        // — guarded by `typeof` since onReceivedError can in principle fire
        // before that module has finished loading/running (e.g. the very
        // page load that's failing is the one that would have defined it).
        // The two sides (this string, and tv-health-ui.js's own global name)
        // must agree exactly; there's no other bridge to keep them in sync
        // automatically.
        const val REPORT_WEBVIEW_LOAD_FAILURE_JS = """
            (function() {
                if (typeof window.__neritvReportWebViewLoadFailure === 'function') {
                    window.__neritvReportWebViewLoadFailure();
                }
            })();
        """
    }
}

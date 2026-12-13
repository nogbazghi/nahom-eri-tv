package org.atleritrea.nahomeritv.androidtv

import android.annotation.SuppressLint
import android.os.Bundle
import android.view.View
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback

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
 * (ticket #183, updated by #191) uses to bridge Back into a synthetic Escape keydown via
 * [WebView.evaluateJavascript] before falling through to the default
 * close-app behavior. See ADR-0012's "Android TV" section for the full
 * reasoning.
 */
class MainActivity : ComponentActivity() {

    private lateinit var webView: WebView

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
        webView.webViewClient = WebViewClient()
        // Lets Chromium's media-permission prompts (e.g. for the YouTube
        // iframe) resolve automatically instead of silently doing nothing,
        // since there's no on-TV browser chrome to show a permission UI in.
        webView.webChromeClient = WebChromeClient()
    }

    /**
     * Ticket #183 (part of spec #180), updated by ticket #191 for spec
     * #187's Home/Player screen split: bridges the TV remote's Back button
     * into the same synthetic Escape `keydown` that Tizen/webOS already
     * dispatch for the same purpose on their own back/return key.
     *
     * The event shape dispatched below —
     * `new KeyboardEvent("keydown", { key: "Escape", bubbles: true })` —
     * is copied verbatim from `docs/webos-keys-ui.js` on the
     * `100-webos-tv-platform-app` branch (not present on this integration
     * branch; confirmed via `git show 100-webos-tv-platform-app:docs/webos-keys-ui.js`,
     * same situation the #181 implementer found with the Tizen/webOS entry
     * pages). That file is the real precedent for *this* situation
     * specifically: Tizen's own back key reaches the page as a genuine
     * native keydown (see `docs/tizen-bootstrap.js` on
     * `99-tizen-tv-platform-app`, which just registers the hardware key and
     * lets `special-keys.js` translate its raw keyCode inline inside
     * `app.js`), but webOS's Magic Remote Back button — like Android's
     * Back press — never reaches the page as a DOM event at all, so
     * webOS's bridge manufactures one from outside the page, exactly what
     * this Activity has to do via [WebView.evaluateJavascript].
     *
     * Confirmed against `docs/tv-player.js`'s actual listener
     * (`document.addEventListener("keydown", (event) => { if
     * (playerScreenEl.hidden) return; ... if (event.key === "Escape")
     * closePlayerScreen(); })`): it only ever reads `event.key`, so a
     * synthetic `KeyboardEvent` with no `keyCode`/`which` set still matches
     * it exactly — no extra properties are needed beyond the ones webOS's
     * own bridge already sets.
     *
     * --- Determining whether to consume the Back press ---
     * The ticket requires *this* press to return to the Home screen when
     * the Player screen was open, but a Back press while already on the
     * Home screen to exit immediately — not to require a harmless-no-op
     * press followed by a second one. That means the decision of whether
     * to consume this press genuinely depends on the page's state, which
     * isn't observable synchronously from native code (there's no JS
     * bridge in this project beyond `evaluateJavascript`, and adding one —
     * e.g. `addJavascriptInterface` plus wiring `tv-player.js`/`tv-home.js`
     * to call into it on every open/close — is out of scope for this
     * ticket and would touch those files, which the ticket doesn't ask
     * for).
     *
     * So this callback stays enabled permanently and, on every Back press,
     * runs one `evaluateJavascript` call that *both* checks
     * `#tv-player-screen`'s `hidden` state *and* dispatches the Escape
     * keydown when it was open, returning whether it was open as its JS
     * result. The callback has therefore always already "handled"
     * (consumed) the physical Back press by the time Android would
     * otherwise act on it; when the async result comes back saying the
     * Player screen was *not* open (i.e. already on the Home screen), we
     * correct for that by explicitly re-driving the dispatcher's default
     * behavior (temporarily disabling this callback, which for this
     * single-Activity app means finishing/exiting) instead of silently
     * swallowing a press that should have exited the app. The user sees
     * one JS round-trip's worth of delay (effectively instant) rather than
     * a true pass-through, which isn't observable without a device to time
     * it on — flagged here as the one assumption this implementation makes
     * that couldn't be verified in this environment.
     */
    private val playerAwareBackCallback = object : OnBackPressedCallback(/* enabled = */ true) {
        override fun handleOnBackPressed() {
            webView.evaluateJavascript(DISPATCH_ESCAPE_IF_PLAYER_OPEN_JS) { rawResult ->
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
                // When the Player screen was open, the Escape keydown
                // dispatched above already returned to the Home screen
                // (tv-player.js's closePlayerScreen() runs synchronously
                // inside that same dispatchEvent call) — this Back press
                // stays consumed, nothing further to do.
            }
        }
    }

    private companion object {
        // Ticket #181's real hosted entry page — see docs/androidtv.html.
        // Never point this at a bundled asset (e.g. file:///android_asset/).
        const val ENTRY_URL = "https://nogbazghi.github.io/nahom-eri-tv/androidtv.html"

        // Checks docs/androidtv.html's `#tv-player-screen` element
        // (playerScreenEl.hidden is how tv-player.js itself tracks
        // open/closed — see its "neritv:open-player"/"neritv:close-player"
        // listeners) and, only when it was actually open, dispatches the
        // same synthetic Escape keydown docs/webos-keys-ui.js dispatches on
        // webOS (see the kdoc above [playerAwareBackCallback] for exactly
        // where that shape was confirmed). Returns the (stringified)
        // boolean "was it open" as the evaluateJavascript result so the
        // native callback above can decide whether to fall through to the
        // default Back behavior.
        //
        // Dispatching only when `wasOpen` is true (rather than always
        // dispatching, relying on closePlayerScreen()'s own early-return
        // no-op guard for idempotence) is deliberate: it keeps this one
        // evaluateJavascript call able to report "was it open" accurately
        // for the native side to act on, rather than only being
        // fire-and-forget.
        const val DISPATCH_ESCAPE_IF_PLAYER_OPEN_JS = """
            (function() {
                var screen = document.getElementById('tv-player-screen');
                var wasOpen = !!screen && !screen.hidden;
                if (wasOpen) {
                    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                }
                return wasOpen;
            })();
        """
    }
}

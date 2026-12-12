package org.atleritrea.nahomeritv.androidtv

import android.annotation.SuppressLint
import android.os.Bundle
import android.view.View
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity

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
 * [androidx.activity.OnBackPressedDispatcher] — the documented hook ticket
 * #183 uses to bridge Back into a synthetic Escape keydown via
 * [WebView.evaluateJavascript] before falling through to the default
 * close-app behavior. See ADR-0012's "Android TV" section for the full
 * reasoning; this ticket does not implement that bridge (plain default Back
 * behavior — exits the app immediately — is correct for #182 alone).
 */
class MainActivity : ComponentActivity() {

    private lateinit var webView: WebView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webview)
        configureWebView(webView)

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

    private companion object {
        // Ticket #181's real hosted entry page — see docs/androidtv.html.
        // Never point this at a bundled asset (e.g. file:///android_asset/).
        const val ENTRY_URL = "https://nogbazghi.github.io/nahom-eri-tv/androidtv.html"
    }
}

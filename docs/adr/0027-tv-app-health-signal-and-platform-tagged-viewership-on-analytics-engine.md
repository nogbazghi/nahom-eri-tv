---
status: accepted
---

# TV app health signal and platform-tagged viewership, both on Workers Analytics Engine instead of KV

**Context:** The Android TV app (`android-tv/`) is a thin Kotlin `WebView` wrapper with no native dependency beyond `activity-ktx` — no Firebase, no Crashlytics, nothing. If it fails to load or breaks while running, there is currently zero signal of that happening. Separately, Viewership count (ADR-0014) is tallied per Channel but not per platform, even though Android TV (`androidtv.html` → `tv-player.js`) is now a fully distinct surface from the regular web entry. Both wants stay within ADR-0008's "no third party" stance — nothing here phones data anywhere but this project's own Worker — but TV app health is a new *category* of signal (error/crash, not viewership), so it needs its own narrowing of ADR-0008, the same way ADR-0014 did.

While building this, the existing viewership counter's backing store (Workers KV) was reconsidered too: KV's free tier caps writes at 1,000/day, shared across whatever writes to it, and a counter is a read-then-increment operation. Workers Analytics Engine — Cloudflare's purpose-built time-series store for Worker-originated events — is a strictly better fit for all of these signals: a write-once event model (no read-before-write), a free tier of 100,000 writes/day and 10,000 read queries/day, and a native SQL query API, all while remaining exactly as first-party as KV was (the viewer's browser still only ever talks to this project's own Worker; Analytics Engine is a backend swap invisible to the viewer, not a new destination for their data).

**Decision:** Add a TV app health signal — an anonymous, aggregate-only weekly count of WebView load failures (caught natively via `WebViewClient.onReceivedError` in `MainActivity.kt`) and JS errors (`window.onerror` in the loaded page, reusing the existing JS→Worker transport `viewership.js` already uses). No stack trace, device identifier, or session/user identifier of any kind is recorded. Each occurrence is deduped client-side (first occurrence per load, per error type) before it's ever reported, mirroring viewership's sustained-playback noise filter. Native app crashes/ANRs are explicitly out of scope — that needs a new Kotlin uncaught-exception handler, and crash-time network posting is inherently unreliable since the process is dying; a separate future decision if ever wanted.

At the same time, migrate the existing Viewership count off Workers KV onto Workers Analytics Engine, and add a platform dimension (web vs. Android TV) to every write. Both signals land in Analytics Engine as dimensioned event writes (e.g. channel + platform, or failure type), aggregated at query time via SQL rather than read-modify-write counters. Both still produce a weekly git-committed snapshot riding the existing weekly-export cadence: the Viewership snapshot file gains the platform dimension, and a new parallel file, `curation/tv-health/<week>.json`, is added for the health signal — kept out of GitHub issue #70, which is specifically about the curation *pipeline's* own run health, a different domain from the shipped app's health.

**Considered Options:**
- *Keep the existing Viewership counter on KV as-is, add only the new signals to Analytics Engine*: rejected in favor of moving everything — mixing two storage mechanisms for conceptually similar first-party signals adds complexity for no real benefit, and the migration is low-risk since nothing about what's collected or its privacy properties changes.
- *A second KV namespace, to keep the new signals' write volume from competing with viewership's KV quota*: rejected once Analytics Engine's much larger quota made the contention problem moot entirely — there was no longer a problem left to solve this way.
- *Native app crash/ANR reporting*: deferred, not rejected outright — see above.

**Consequences:**
- `curation/export_weekly_snapshot.py` needs to query Analytics Engine's SQL API instead of the KV REST API; the `CF_ACCOUNT_ID`/`CF_KV_NAMESPACE_ID`/`CF_API_TOKEN` secrets change scope accordingly (KV namespace access → Analytics Engine query access).
- Analytics Engine retains data for only 3 months — the weekly committed snapshot is now the only durable long-term history for both signals beyond that window.
- The About page's existing one-line disclosure (added for ADR-0014) needs a line added covering the new TV app health signal.
- This repo is public, so these weekly counts remain visible via git history regardless of which directory they live in — the same risk class already accepted in ADR-0014.

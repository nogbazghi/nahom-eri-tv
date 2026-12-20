---
status: accepted
---

# Viewer feedback is private, platform-asymmetric, and deliberately low-infrastructure

**Context:** Nahom Eri TV has no feedback channel of any kind today — no contact method is surfaced anywhere in the live app or website (confirmed: zero matches for feedback/support/contact/email across `docs/about.html` and `docs/privacy.html`), and the `nahom360@gmail.com` address introduced for the Play Store listing (spec #198) exists only in Play-Console-only metadata, never shown to an actual viewer. A real request arrived: give viewers a way to report feedback, "vocally when using the android app" and "through text when using the website." A grilling session (16 questions across 4 rounds) worked out why those two mechanisms differ and what's actually needed to deliver either.

The two platforms have genuinely different constraints. Phone/web has a real keyboard, so a text box is the obvious, lowest-friction mechanism. Android TV's D-pad-driven remote has no keyboard worth typing on — an on-screen keyboard driven by D-pad presses is exactly the kind of friction ADR-0026 already called out when choosing long-press over any UI requiring precise on-screen interaction. Research during grilling confirmed native speech-to-text's reliability on this project's actual Chromecast-with-Google-TV hardware is unverified (on-device recognition isn't guaranteed across Google TV devices, network-based recognition may be required, and whether a third-party app's own `SpeechRecognizer` call can even reach the mic — as opposed to only the OS-level Google Assistant, which owns the remote's dedicated mic button and can't be intercepted by an app — is untested on real hardware). Committing to transcription now would mean betting the feature's reliability on something nobody has verified.

**Decision:**

- **Platform-asymmetric mechanisms.** Phone/web gets free-form text (an open textarea, no categories/ratings) plus an optional reply-to email. Android TV gets a Voice note: a single raw-audio recording, capped at 60 seconds, toggled by a Home-screen control (press to start, press again to stop and submit immediately — no playback/review step, no contact-info field). Speech-to-text is explicitly deferred, not rejected — a future decision once reliability can be confirmed on real hardware, not a bet taken now.
- **Private delivery, not this repo's own public issue tracker.** The codebase is public (`nogbazghi/nahom-eri-tv`), so GitHub Issues was considered and rejected as the destination — feedback may contain personal remarks not meant for public posting. Instead: a new, narrow Cloudflare Worker receives submissions, a transactional email API (e.g. Resend) notifies the maintainer's own inbox per submission, and a new Cloudflare R2 bucket stores Voice note audio (linked from the email, not attached — avoiding email attachment size limits).
- **Every submission auto-attaches context** (platform, current channel/page) — the viewer never has to describe their own setup.
- **Anonymous by default.** No login, no required identification. Phone/web's optional email field is the only way a viewer can ask for a reply.
- **Simple abuse mitigation, no added friction for genuine use.** A per-IP daily cap on the new Worker (mirroring the existing watch-counter Worker's origin-gating convention), silently rejecting over-cap submissions — no CAPTCHA, no account requirement.
- **Bounded retention.** Stored audio and any contact email are deleted after 90 days, so the privacy policy can make a concrete, bounded promise rather than an open-ended one.
- **No review dashboard.** Email notification alone is the review surface for now — not a new page mirroring the Curation review dashboard. A dashboard remains a plausible future enhancement if submission volume ever justifies the added surface area, not something built speculatively now.
- **Guided account setup.** Creating the Resend account and R2 bucket are human-only, one-time steps — covered by a new wizard script (the same `/wizard`-skill pattern as `setup-and-verify.sh`/`submit-to-play-store.sh`), not left as unguided manual setup.
- **Scoped to Android TV and phone/web only.** Fire TV, Samsung Tizen, and LG webOS are explicitly out of scope — consistent with spec #198's own Android-TV-only scoping for the Play Store work, and reflecting that those three platforms' own TV Platform App work (PRs #102–#104) is still unmerged.
- **Compliance kept in lockstep.** `docs/privacy.html` and `android-tv/play-store-listing.md`'s Data Safety answers are updated as part of the same spec that ships this feature, before any Play Console submission happens — not as a follow-up afterthought, since this is new personal data (voice audio, optional email) the current answers don't disclose.

**Considered Options:**

- *Transcribe Voice notes to text automatically (speech-to-text) now*: rejected for this iteration — reliability on real Google TV hardware is unverified, and committing to native `SpeechRecognizer` integration (a `RECORD_AUDIO` permission, a `RecognitionListener`, a native→JS bridge) before knowing it actually works risks shipping a feature that silently doesn't. Deferred, not abandoned.
- *Post feedback as GitHub Issues*: rejected — this repo is public, and feedback (especially a complaint, or anything personal) isn't something a viewer opted into publishing.
- *A private review dashboard (like the Curation review dashboard)*: rejected for now — meaningfully more infrastructure than a low-volume feedback channel needs on day one; revisit only if email-only review actually becomes unwieldy.
- *A CAPTCHA or other submission friction*: rejected — the whole point is lowering friction (especially on a D-pad remote); a quiet per-IP rate cap achieves the same abuse protection without cost to genuine users.

**Consequences:**

- This introduces the project's first third-party email-sending dependency and first blob-storage dependency (R2) — new to `worker/`'s otherwise single narrow Worker, and new secrets/bindings to manage.
- `android-tv/app/src/main/AndroidManifest.xml` gains its first permission beyond `INTERNET` (`RECORD_AUDIO`), and `MainActivity.kt` gains its first native-to-JS bridge beyond the existing Back-button bridge.
- If Voice notes are ever extended to transcription, or email-only review ever needs to become a dashboard, both are additive to this decision, not a reversal of it.

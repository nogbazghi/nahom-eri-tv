# Google Play Store listing — content record

(Ticket #203, part of spec #198.)

This records every Google Play Console decision made for the Android TV
app's Closed Testing submission, so none of it lives only in the Play
Console dashboard or in a past conversation. It's a pure content record —
no code changes accompany it, and nothing here is itself submitted to Play
Console by this file; a human copies these answers into the Console UI by
hand.

## Store listing

**Title:** Nahom Eri TV

**Short description** (drafted from `docs/about.html`'s
`aboutWhatItIsIntro`):

> A broadcast-style streaming app for Eritrean and Tigrinya diaspora
> content — tune in to a channel already playing, the way a real TV
> channel works.

**Full description** (drafted from `docs/about.html`'s existing prose —
`aboutWhatItIsIntro`, `aboutWhoItsForParagraph`, `aboutNothingDownloaded`,
and `aboutViewershipDisclosure`, via `docs/i18n/strings.en.js`):

> Nahom Eri TV is a broadcast-style streaming service for Eritrean and
> Tigrinya diaspora content. You tune in to a channel already playing —
> the way a real TV channel works — instead of picking a video from a
> list. Every channel runs on its own fixed, continuous schedule, so
> everyone watching at the same moment sees the same thing. The service
> is organized into channels, each curated around its own topic or
> creator, with more added over time.
>
> It's for Eritrean and Tigrinya-speaking diaspora viewers who want to see
> their community's weddings, culture, and everyday life without
> searching for it — someone abroad catching up over coffee, a family
> planning their own wedding looking for ideas, a younger viewer curious
> how traditions look today, or a creator whose work deserves a wider
> audience.
>
> Nothing is downloaded, stored, or rehosted: every video plays directly
> from YouTube's own player, so creators keep their views and control of
> their uploads.
>
> To help decide which channels are worth curating further, the app
> anonymously counts how many times each channel is watched. This is an
> aggregate count only — no cookie, device identifier, or anything else
> that could track an individual viewer is ever collected. See the full
> privacy policy at
> [https://nogbazghi.github.io/nahom-eri-tv/privacy.html](https://nogbazghi.github.io/nahom-eri-tv/privacy.html).

(That privacy-policy page is ticket #200's deliverable. It is merged into
`spec/198-play-store-release` as `docs/privacy.html`; once this branch
merges to `main` and the site redeploys, it will be live at the URL above,
the same GitHub Pages root as every other page in `docs/`.)

**Listing language:** English only. Tigrinya is not a supported Play
Console store-listing language (the in-app language toggle is unaffected
— this is about the Play Store listing page itself, not the app's UI).

## Content rating (IARC questionnaire)

**Target rating: Teen (13+).**

Rationale (one line): the Movies channel's `movies_search` rule
(`curation/channels.yaml`) sources films from arbitrary, unvetted YouTube
search results (queries like `"Eritrean full movie"`), not a single
trusted channel, so content and themes aren't pre-vetted the way a
curated single-source channel's would be; the Comedy channel similarly
sources from open search (`curation/channels.yaml`'s `comedy` rule) and
explicitly includes political satire with no topic-level exclusion. The
questionnaire should reflect that content exposure honestly rather than
defaulting to "Everyone."

When answering IARC's specific category questions, answer based on that
unvetted-sourcing reality (occasional strong language, political satire,
or mature themes possible in search-sourced Movies/Comedy content) rather
than assuming a clean "no mature content" baseline — the questionnaire's
exact wording is filled in live in the Play Console at submission time,
but every answer should be consistent with targeting Teen (13+), not
"Everyone."

## Data Safety section

The app collects no accounts, ads, or payment data, and only one piece of
data that could ever be tied to an individual: feedback a viewer chooses to
send, which is never required to use the app. Specifically:

- **No accounts.** The app has no sign-up, sign-in, or user-identity
  concept of any kind.
- **No ads.** The app contains no ad SDK or ad content.
- **No in-app purchases or payments.** The app is entirely free, with no
  purchase flow of any kind.
- **Device-local storage only, not transmitted:** favorites
  (`eriTvFavorites`) and language preference (`eriTvLanguage`) are stored
  only in the WebView's local storage on the device itself. Neither is
  ever sent anywhere.
- **One anonymous, aggregate analytics signal:** the app sends a
  channel-name-only "watch" beacon to a Cloudflare Worker, which
  increments a weekly aggregate counter per channel. No IP address, user
  agent, device identifier, cookie, or any other field is read or stored
  alongside that channel name — it cannot be tied back to an individual
  viewer or device.
- **Viewer feedback (ticket #226, part of spec #224), sent only if the
  viewer chooses to:** on Android TV, a voice recording (capped at 60
  seconds, never transcribed); the submission always carries platform and
  the current channel/page as context, but no accompanying contact field
  is offered on this platform. No identity is required to send one — this
  is the one data type collected that is genuinely tied to an individual
  submission (the recording itself), but it is never linked to an account,
  a persistent device identifier, or any other app data, and it is
  automatically deleted 90 days after it's sent. (Phone/web's own text
  + optional-email feedback form is a separate, non-Android-TV surface and
  isn't itself part of this app's Data Safety disclosure, but is disclosed
  on the same privacy-policy page below for consistency.)
- **Third-party processing outside this app's control:** every video
  plays through YouTube's own embedded IFrame player, which independently
  processes data under YouTube's/Google's own privacy policies — not
  something this app's Data Safety answers can speak to beyond disclosing
  that the embed is there.

So, answered against Play Console's Data Safety categories: the app
collects audio data (a Voice note) only when the viewer explicitly chooses
to send feedback, not automatically or in the background; this is
functional/app-support purpose only (not shared with third parties, not
used for advertising or analytics); it is deletable by the viewer simply
by not sending feedback, and is deleted server-side automatically after 90
days regardless. Every other data type remains as before: no data beyond
the one anonymous aggregate watch signal is collected automatically;
nothing is shared with third parties; no automatically-collected data is
user-identifiable; and the local favorites/language keys remain erasable
simply by clearing the device's app storage.

Full detail is also disclosed on the hosted privacy-policy page
(`docs/privacy.html`, ticket #200, updated for feedback by ticket #226 —
[https://nogbazghi.github.io/nahom-eri-tv/privacy.html](https://nogbazghi.github.io/nahom-eri-tv/privacy.html)),
which this Data Safety section's answers must stay consistent with.

## Pricing, availability, contact, and audience

- **Pricing:** Free.
- **Availability:** All countries, no restrictions.
- **Support email:** `nahom360@gmail.com`
- **Website:** [https://nogbazghi.github.io/nahom-eri-tv/](https://nogbazghi.github.io/nahom-eri-tv/)
- **Audience declaration:** Not directed at children. The listing opts
  out of "Designed for Families" — this content (weddings, comedy
  including political satire, unvetted open-search movies, news, and
  cultural/religious programming aimed at a general diaspora audience) is
  not children's content and shouldn't be subject to Families Program
  requirements.

## Scope note

This file records listing *content* only — the decisions above. It does
not cover, and isn't meant to cover, the separate human-only Play Console
steps (developer account creation, the signed `.aab` upload, enrolling in
Closed Testing, recruiting testers) — see spec #198 for the full picture
of what's in and out of scope for this release.

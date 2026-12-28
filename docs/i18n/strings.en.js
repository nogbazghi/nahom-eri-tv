// English chrome-text strings for the language toggle (ticket #31, part of
// spec #22). Pure data — a complete, linearly-readable copy deck. Keys here
// must exactly match docs/i18n/strings.ti.js's keys (see the key-parity test
// in docs/i18n.test.js); this file is also translate()'s English fallback
// source when a key is missing from the active language.
//
// Scope: index.html's chrome text (ticket #31), about.html's prose (ticket
// #32), privacy.html's prose (ticket #200), and suggest.html's form copy
// (ticket #258) — each page's entire content, since none of them have
// separate content/data text the way index.html's video titles/channel
// names do. (suggest.html's channel picker is the one exception: its
// options are Content text, sourced from channels.yaml via
// data/active-channels.json, not translated here.)
export const strings = {
  // #guide-toggle (docs/app.js openGuide()/closeGuide()) — also the
  // button's static initial text in index.html.
  guideToggleOpenLabel: "Guide ▾",
  guideToggleCloseLabel: "Close ✕",

  // Guide panel cells (docs/app.js renderGuide()).
  nowLabel: "NOW",
  nothingScheduledLabel: "Nothing scheduled",

  // Channel filter (docs/app.js + docs/guide-filter.js, ticket #261, part of
  // spec #248) — a text input always visible atop the Guide panel, filtering
  // the full Channel list section only (Live events/Favorites untouched).
  searchChannelsLabel: "Search channels",
  searchChannelsPlaceholder: "Search channels",
  clearChannelFilterAriaLabel: "Clear channel search",
  noChannelsMatchLabel: "No channels match",

  // Per-row favorite toggle (docs/favorites-ui.js), ticket #92, part of #89.
  // State-dependent — which one shows depends on whether the channel is
  // already favorited.
  addToFavoritesAriaLabel: "Add to Favorites",
  removeFromFavoritesAriaLabel: "Remove from Favorites",

  // Android TV Home screen's own favorite-toggle (docs/tv-home.js, ticket
  // #221/ADR-0026) — a long-press on the tile itself, not a separate
  // control, so its accessible name states current state rather than
  // naming an action the way the two keys above do.
  favoritedStateAriaLabel: "Favorited",

  // Per-row Day view control (docs/day-view-ui.js) and panel
  // (docs/app.js), ticket #266, part of spec #264.
  openDayViewAriaLabel: "Open Day view",
  closeDayViewAriaLabel: "Close Day view",

  // Per-row Share control (docs/share-ui.js), ticket #284, part of spec
  // #282. Not state-dependent, unlike the Favorite toggle above — Share has
  // no toggled/untoggled state of its own.
  shareChannelAriaLabel: "Share",

  // Live event row's own Share control (docs/share-ui.js), ticket #285,
  // part of spec #282 — same text as shareChannelAriaLabel above, but kept
  // as its own key (rather than reused) so the two rows' Share controls
  // can be given different accessible names later without a shared key
  // standing in the way.
  shareLiveEventAriaLabel: "Share",

  // Favorites section heading (docs/app.js buildFavoritesSection()), ticket
  // #93, part of #89. Reused as the Android TV Home screen's Favorites tile
  // group heading (docs/tv-home.js, ticket #190).
  favoritesSectionLabel: "Favorites",

  // Android TV Home screen's remaining two tile-group headings
  // (docs/tv-home.js, ticket #190, part of spec #187) — Favorites reuses
  // favoritesSectionLabel above; the guide these groups are modeled on never
  // rendered a Live events heading at all (visibleLiveEvents() rows are
  // inserted directly, see docs/app.js renderGuide()), so these two are new.
  liveEventsSectionLabel: "Live events",
  channelsSectionLabel: "Channels",

  // Corner badge empty state (docs/app.js showEmptyState()).
  nothingInLineupLabel: "Nothing in the lineup yet",

  // #go-live (docs/app.js goLive()) — also the button's static initial text
  // in index.html. Text stays the same whether enabled or disabled; only the
  // native `disabled` attribute changes (ticket #55, part of #46).
  goLiveLabel: "🔴 Go to Live",

  // Offline/schedule-failure message (docs/offline-message.js + docs/app.js
  // renderScheduleMessage()).
  lineupFailureMessage: "Couldn't load the schedule. Check your connection and try again.",

  // Player-stall fallback (docs/app.js showPlayerStallFallback()), ticket
  // #172 — shown in place of #player when the YouTube player never reaches
  // onReady within the stall window, regardless of why.
  playerStallMessage: "Couldn't load the video.",
  playerStallRetryLabel: "Tap to retry",

  // Live event "ended" fallback (docs/app.js showLiveEventEndedState()),
  // ticket #285, part of spec #282 — shown in place of #player when a
  // ?live=<videoId> Share link is opened after that Live event row has
  // aged out of the guide (ADR-0035), instead of silently falling through
  // to default Channel selection or redirecting off-site.
  liveEventEndedMessage: "This event has ended.",
  liveEventEndedBackLabel: "Back to channel list",

  // #cast-button (docs/cast-sender.js), ticket #39 — icon-only, so its
  // accessible name comes entirely from this aria-label.
  castButtonAriaLabel: "Cast to TV",

  // #casting-view (docs/app.js), ticket #40 — the phone's remote-control
  // view while a Cast session is active. The device name itself is read
  // from the Cast Framework, not translated, so this is just the label
  // that precedes it (see #casting-device-name in index.html).
  castingToLabel: "Casting to",
  stopCastingLabel: "Stop Casting",

  // iOS install hint (static markup in index.html's #ios-install-hint;
  // ios-install-hint-ui.js only toggles its visibility, never its text).
  // Contains trusted, developer-authored markup (<strong>, an aria-hidden
  // icon span) — rendered via innerHTML by i18n-ui.js, never from visitor
  // input. "Nahom Eri TV" stays untranslated in both languages (brand name).
  installHintHtml:
    'Install Nahom Eri TV: tap <strong>Share</strong> <span aria-hidden="true">⎋</span> then <strong>Add to Home Screen</strong>.',
  installHintDismissAriaLabel: "Dismiss install hint",

  // about.html prose (ticket #32). The page's entire content is in scope —
  // there's no separate content/data text on this page, unlike index.html.
  // "Nahom Eri TV" (the brand name) stays untranslated within these
  // strings in both languages, same exclusion as ticket #31.
  aboutWhatItIsHeading: "What it is",
  aboutWhatItIsIntro:
    "Nahom Eri TV is a broadcast-style streaming service for Eritrean and Tigrinya diaspora content. You tune in to a channel already playing — the way a real TV channel works — instead of picking a video from a list. Every channel runs on its own fixed, continuous schedule, so everyone watching at the same moment sees the same thing. The service is organized into channels, each curated around its own topic or creator, with more added over time.",
  aboutNothingDownloaded:
    "Nothing is downloaded, stored, or rehosted: every video plays directly from YouTube's own player, so creators keep their views and control of their uploads.",
  aboutViewershipDisclosure:
    "To help decide which channels are worth curating further, the app anonymously counts how many times each channel is watched. This is an aggregate count only — no cookie, device identifier, or anything else that could track an individual viewer is ever collected.",
  // ticket #234, part of spec #231 (ADR-0028) — the first genuinely
  // third-party client-side signal in this app; deliberately distinguished
  // from the first-party viewership count just above.
  aboutSiteAnalyticsDisclosure:
    "The app also uses Cloudflare Web Analytics for general site-traffic visibility — page views, referrers, countries, and device/browser mix. Unlike the anonymous viewership count above, this one signal is sent directly to Cloudflare, a third party, rather than to this project's own Worker. It uses no cookie and requires no consent banner, but it is the one place a viewer's data leaves this project's own infrastructure.",

  // Ticket #233 (part of spec #231, ADR-0027): the TV app health signal's
  // own disclosure paragraph, parallel to aboutViewershipDisclosure above
  // but explicitly distinguished from GitHub issue #70's curation-pipeline
  // run health, a different, unrelated signal (see GLOSSARY.md's "TV app
  // health signal" entry).
  aboutTvHealthDisclosure:
    "On the Android TV app, we also anonymously count two things going wrong: the app's content failing to load, and an in-page error. This is an aggregate count only — no stack trace, device identifier, or anything else that could identify your device is ever collected. This is separate from, and unrelated to, the curation pipeline's own internal run health, which isn't about the app you use at all.",

  aboutWhoItsForHeading: "Who it's for",
  aboutWhoItsForParagraph:
    "Eritrean and Tigrinya-speaking diaspora viewers who want to see their community's weddings, culture, and everyday life without searching for it — someone abroad catching up over coffee, a family planning their own wedding looking for ideas, a younger viewer curious how traditions look today, or a creator whose work deserves a wider audience.",

  aboutHowToUseHeading: "How to use it",
  aboutUnmuteInstructionHtml:
    "Just open it — a channel starts playing right away, with sound. If your browser blocks that until you interact with the page, tap anywhere (or press any key) once to start it.",
  aboutGuideInstructionHtml:
    "To see what's on or switch channels, open the guide — tap <strong>Guide</strong> in the toolbar (or press <kbd>G</kbd>), then use the up/down arrows or a vertical swipe to move between channels, and press <kbd>Enter</kbd> (or tap, or swipe right) to tune in. Press <kbd>Esc</kbd> to close the guide.",
  aboutGoLiveInstructionHtml:
    "If you've paused or want to catch up to what's airing right now, tap <strong>🔴 Go to Live</strong> over the player (or press <kbd>L</kbd>) to jump back to the live broadcast.",
  aboutInstallInstruction:
    "On a phone, you can install Nahom Eri TV like an app — add it to your home screen for one-tap access and instant loading, even on a weak connection.",

  // privacy.html prose (ticket #200, part of spec #198). Describes exactly
  // what the app/site collects — no vague or inaccurate claims, since this
  // page is also linked from the Android TV app's eventual Play Store
  // listing (ticket #203).
  privacyLocalDataHeading: "What's stored on your device",
  privacyLocalDataParagraph:
    "Nahom Eri TV stores two small pieces of information in your browser's local storage, on your own device: which channels you've marked as favorites, and which language (English or Tigrinya) you've chosen. Both stay on your device — neither is ever transmitted anywhere, and clearing your browser's site data erases them.",

  privacyWatchBeaconHeading: "Anonymous channel-watch counter",
  privacyWatchBeaconParagraph:
    "To help decide which channels are worth curating further, the app sends a single anonymous signal when you've watched a channel for a sustained stretch: the channel's name, and nothing else. This is sent to a small Cloudflare Worker we run, which checks only that the request came from this site and that the channel is a real one, then increments a weekly counter for that channel. No IP address, device identifier, user-agent, or any other information is read or stored — just an aggregate count of how many times each channel was watched that week.",

  // Ticket #233 (part of spec #231, ADR-0027): the TV app health signal's
  // own disclosure, parallel to privacyWatchBeaconParagraph above.
  privacyTvHealthHeading: "Anonymous Android TV app health signal",
  privacyTvHealthParagraph:
    "The Android TV app anonymously reports two kinds of trouble to the same small Cloudflare Worker above: the app's content failing to load, and an uncaught error in the loaded page. A repeated identical failure during the same app session is only counted once. These counts are kept in their own separate store from the channel-watch counter, with no stack trace, device identifier, or session identifier of any kind — just an aggregate count of how many times each kind of trouble happened that week. This is unrelated to the curation pipeline's own internal run-health tracking, which isn't about the app you use at all.",

  // ticket #234, part of spec #231 (ADR-0028) — Cloudflare Web Analytics is
  // the one genuinely third-party signal on this page; every other section
  // here describes a first-party signal that never leaves this project's
  // own Worker.
  privacySiteAnalyticsHeading: "Site analytics (Cloudflare Web Analytics)",
  privacySiteAnalyticsParagraph:
    "The site and the Android TV app also use Cloudflare Web Analytics, a free, cookie-less analytics product, to see overall traffic shape — page views, referrers, countries, and device/browser mix. Unlike every other signal described on this page, this one is genuinely third-party: it's sent directly from your browser to Cloudflare's own analytics product, not to this project's own Worker. It uses no cookie, no fingerprinting, and requires no consent banner, but it is the one case where data about your visit leaves this project's own infrastructure entirely.",

  privacyYoutubeHeading: "YouTube's embedded player",
  privacyYoutubeParagraph:
    "Every video plays through YouTube's own embedded player, loaded directly from YouTube/Google's servers. That embedded player independently collects and processes data under YouTube's and Google's own privacy policies, separate from anything described above — Nahom Eri TV has no visibility into, or control over, what it collects.",

  // about.html's new "Suggest a video" section (ticket #258, part of #255),
  // linking out to suggest.html. Trusted, developer-authored markup (one
  // <a>), rendered via innerHTML by i18n-ui.js, never from visitor input.
  aboutSuggestHeading: "Suggest a video",
  aboutSuggestParagraphHtml:
    'Know a video that belongs on one of our channels? <a href="suggest.html">Suggest it</a> — no account needed.',

  // suggest.html (ticket #258, part of spec #255). The page's entire
  // content is in scope, same as about.html/privacy.html — except channel
  // names in the picker, which are Content text (sourced from
  // channels.yaml), not translated here.
  suggestPageHeading: "Suggest a video",
  suggestPageIntro:
    "Know a video that belongs on one of our channels? Pick the channel and paste the YouTube link below — someone will take a look. Submissions are anonymous, and never published automatically.",
  suggestChannelLabel: "Channel",
  suggestChannelPlaceholder: "Choose a channel",
  suggestChannelsLoadErrorLabel: "Unable to load channels",
  suggestUrlLabel: "YouTube video URL",
  suggestNoteLabel: "Note (optional)",
  suggestSubmitLabel: "Submit",
  // Shown for a real submission AND for every silently-opaque case a prober
  // shouldn't be able to distinguish from one (bad origin, honeypot,
  // rate-limited, deduped) — spec #255's Q13/Q5.
  suggestSuccessMessage: "Thanks — we'll take a look.",
  suggestInvalidUrlMessage: "That doesn't look like a YouTube link. Please check the URL and try again.",
  suggestErrorMessage: "Something went wrong. Please try again later.",

  // privacy.html prose (ticket #226, part of spec #224) — the Viewer
  // feedback feature's own disclosure, following ADR-0027's settled design.
  privacyFeedbackHeading: "Feedback you choose to send",
  privacyFeedbackParagraph:
    "If you send us feedback — written on the website, or a short voice recording on the Android TV app — it's sent to a small Cloudflare Worker we run, along with which platform and which channel or page you were on. You don't have to identify yourself: on the website you can optionally leave an email address if you'd like a reply; the Android TV app doesn't ask for one at all. Feedback is sent privately to us, never posted publicly, and is automatically deleted — including any voice recording and email address — 90 days after you send it.",

  // feedback.html — the phone/web Feedback form itself (ticket #227, part
  // of spec #224). The "Feedback" nav link label is shared across
  // index.html/about.html/privacy.html/feedback.html's headers (ticket
  // #200's own About/Privacy nav-link pattern).
  feedbackNavLabel: "Feedback",
  feedbackPageHeading: "Feedback",
  feedbackPageIntro:
    "Tell us about a bug, a request, or just say hello — you don't need to leave your name or email.",
  feedbackTextLabel: "Your feedback",
  feedbackEmailLabel: "Email (optional, for a reply)",
  feedbackSubmitLabel: "Send feedback",
  feedbackSubmittingLabel: "Sending…",
  feedbackSuccessMessage: "Thanks for your feedback!",
  feedbackEmptyErrorMessage: "Please write some feedback before sending.",
  // Shown only when fetch() itself throws/rejects (a real network error,
  // the Worker unreachable) — worker/feedback.js always responds 204 on
  // every outcome (accepted, rate-limited, bad origin, malformed), so this
  // app has no way to show a true "your feedback was rejected" state and
  // doesn't try to (see worker/README-feedback.md).
  feedbackErrorMessage:
    "Something went wrong sending your feedback. Check your connection and try again.",

  // Android TV Home screen's Voice note control (docs/tv-home.js +
  // docs/tv-voice-note-ui.js, ticket #228, part of spec #224) — its own
  // one-item navigable region (ADR-0024's pattern), pressed once to start
  // recording and again to stop and immediately submit, capped at 60s, no
  // playback/review step. Prefixed "voiceNote" (rather than reusing
  // "feedback*" like #227's phone/web keys just above) because this is a
  // genuinely different submission shape (audio, not text) with its own
  // distinct success/error copy — a real key collision surfaced merging the
  // two tickets' independent work, resolved by disambiguating the names
  // rather than picking one ticket's copy to silently win.
  // voiceNoteControlIdleLabel also doubles as this control's resting
  // accessible name (its own visible label text, not a separate aria-label
  // — same convention as #lang-toggle's own labels).
  voiceNoteControlIdleLabel: "Send Feedback",
  voiceNoteControlRecordingLabel: "Recording — press to stop and send",
  voiceNoteMicDeniedMessage: "Feedback needs microphone access. Please allow it in your device settings.",
  voiceNoteSuccessMessage: "Thanks — your feedback was sent.",
  voiceNoteErrorMessage: "Couldn't send your feedback. Please try again.",

  // Android TV Home screen's Day view control (docs/tv-home.js, ticket
  // #267, part of spec #264) — a per-tile control reached via ArrowRight,
  // separate from the tile's own long-press-favorite/short-press-play
  // actions. dayViewControlAriaLabel is composed as `${channel}, ${…}`,
  // the same pattern favoritedStateAriaLabel above already uses.
  // nowLabel/nothingScheduledLabel (above) are reused for the entry list's
  // "now" marker and empty state.
  dayViewControlAriaLabel: "day view",
  dayViewCloseAriaLabel: "Close day view",

  // "New this week" badge (ticket #278, part of spec #274) — shown on both
  // the row-based Guide's Day view and Android TV Home's Day view.
  newThisWeekBadgeLabel: "New this week",
};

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

  // Per-row favorite toggle (docs/favorites-ui.js), ticket #92, part of #89.
  // State-dependent — which one shows depends on whether the channel is
  // already favorited.
  addToFavoritesAriaLabel: "Add to Favorites",
  removeFromFavoritesAriaLabel: "Remove from Favorites",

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

  // #unmute (docs/app.js toggleMute()) — also the button's static initial
  // text in index.html (the player starts muted).
  tapToMuteLabel: "🔊 Tap to mute",
  tapToUnmuteLabel: "🔇 Tap to unmute",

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

  aboutWhoItsForHeading: "Who it's for",
  aboutWhoItsForParagraph:
    "Eritrean and Tigrinya-speaking diaspora viewers who want to see their community's weddings, culture, and everyday life without searching for it — someone abroad catching up over coffee, a family planning their own wedding looking for ideas, a younger viewer curious how traditions look today, or a creator whose work deserves a wider audience.",

  aboutHowToUseHeading: "How to use it",
  aboutUnmuteInstructionHtml:
    "Just open it — a channel starts playing right away, muted at first. Tap the unmute button (or press <kbd>M</kbd>) to turn on sound.",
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
};

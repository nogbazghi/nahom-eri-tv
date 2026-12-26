// Tigrinya (Ge'ez script) chrome-text strings for the language toggle
// (ticket #31, part of spec #22). Pure data — a complete, linearly-readable
// copy deck. Keys here must exactly match docs/i18n/strings.en.js's keys
// (see the key-parity test in docs/i18n.test.js).
//
// NOTE for the translation reviewer: this is a best-effort machine-assisted
// draft (per spec #22's "Further Notes" — the implementing agent drafts this
// file, a human reviews the actual copy before merge). Please review for
// accuracy and tone before this ships.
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
  guideToggleOpenLabel: "መደብ ▾",
  guideToggleCloseLabel: "ዕጸው ✕",

  // Guide panel cells (docs/app.js renderGuide()).
  nowLabel: "ሕጂ",
  nothingScheduledLabel: "ዝተመደበ የለን",

  // Per-row favorite toggle (docs/favorites-ui.js), ticket #92, part of #89.
  // Best-effort draft — see the reviewer note at the top of this file.
  addToFavoritesAriaLabel: "ናብ ፍሉያት ወስኽ",
  removeFromFavoritesAriaLabel: "ካብ ፍሉያት ኣልግስ",

  // Favorites section heading (docs/app.js buildFavoritesSection()), ticket
  // #93, part of #89. Best-effort draft — see the reviewer note at the top
  // of this file.
  favoritesSectionLabel: "ፍሉያት",

  // Android TV Home screen's remaining two tile-group headings
  // (docs/tv-home.js, ticket #190). Best-effort draft — see the reviewer
  // note at the top of this file.
  liveEventsSectionLabel: "ቀጥታ ፍጻመታት",
  channelsSectionLabel: "ቻነላት",

  // Corner badge empty state (docs/app.js showEmptyState()).
  nothingInLineupLabel: "ገና ኣብ መስርዕ የለን",

  // #unmute (docs/app.js toggleMute()) — also the button's static initial
  // text in index.html (the player starts muted).
  tapToMuteLabel: "🔊 ድምጺ ንምጥፋእ ጠውቕ",
  tapToUnmuteLabel: "🔇 ድምጺ ንምክፋት ጠውቕ",

  // #go-live (docs/app.js goLive()) — also the button's static initial text
  // in index.html (ticket #55, part of #46).
  goLiveLabel: "🔴 ናብ ቀጥታ ኺድ",

  // Offline/schedule-failure message (docs/offline-message.js + docs/app.js
  // renderScheduleMessage()).
  lineupFailureMessage: "መደብ ምጽዓን ኣይተኻእለን። ግንኙነትካ ረጋግጽ እሞ ደጊምካ ፈትን።",

  // Player-stall fallback (docs/app.js showPlayerStallFallback()), ticket
  // #172. Best-effort draft — see the reviewer note at the top of this file.
  playerStallMessage: "ቪድዮ ምጽዓን ኣይተኻእለን።",
  playerStallRetryLabel: "ዳግም ንምፍታን ጠውቕ",

  // #cast-button (docs/cast-sender.js), ticket #39 — icon-only, so its
  // accessible name comes entirely from this aria-label.
  castButtonAriaLabel: "ናብ ተለቪዥን ልኣኽ",

  // #casting-view (docs/app.js), ticket #40 — the phone's remote-control
  // view while a Cast session is active. Best-effort draft, same reviewer
  // note as the top of this file.
  castingToLabel: "ናብ ዝልኣኽ ዘሎ",
  stopCastingLabel: "ምልኣኽ ኣቋርጽ",

  // iOS install hint (static markup in index.html's #ios-install-hint;
  // ios-install-hint-ui.js only toggles its visibility, never its text).
  // Contains trusted, developer-authored markup (<strong>, an aria-hidden
  // icon span) — rendered via innerHTML by i18n-ui.js, never from visitor
  // input. "Nahom Eri TV" stays untranslated in both languages (brand name).
  installHintHtml:
    'ነቲ Nahom Eri TV ኣፕሊኬሽን ንምትካል፡ <strong>ኣካፍል</strong> ዝብል ጠውቕ <span aria-hidden="true">⎋</span> ድሕሪኡ <strong>ናብ መጀመርታ ገጽ ወስኽ</strong> ዝብል ምረጽ።',
  installHintDismissAriaLabel: "መልእኽቲ ምትካል ዕጸው",

  // about.html prose (ticket #32). Best-effort draft — see the reviewer
  // note at the top of this file; please review before merge.
  aboutWhatItIsHeading: "እንታይነቱ",
  aboutWhatItIsIntro:
    "Nahom Eri TV ንኤርትራውያንን ንተጋሩ ዲያስፖራን ትሕዝቶ ዘቕርብ ናይ ስርጭት-ዓይነት ኣገልግሎት ድዩ። ልክዕ ከም ናይ ሓቂ ናይ ተለቪዥን ቻነል፡ ካብ ዝርዝር ቪድዮ ኣብ ክንዲ ምምራጽ፡ ኣብቲ ድሮ ዝካየድ ዘሎ ቻነል ኢኻ እትጽምበር። ነፍሲ ወከፍ ቻነል ብናይ ገዛእ ርእሱ ቀዋሚ፡ ተኸታታሊ መደብ ይሰርሕ፣ ስለዚ ኣብቲ ሓደ ህሞት ዝከታተሉ ዘለዉ ኩሎም ሓደ ዓይነት ነገር ይርእዩ። እዚ ኣገልግሎት ናብ ቻነላት ተኸፋፊሉ ዘሎ ኮይኑ፡ ነፍሲ ወከፎም ብገዛእ ርእሱ ኣርእስቲ ወይ ፈጣሪ ዝተኣከበ ኮይኑ፡ ብግዜ ገለ ተወሳኺ እናወሰኸ ዝኸይድ እዩ።",
  aboutNothingDownloaded:
    "ዋላ ሓንቲ ኣይወርድን፡ ኣይተዓቅብን፡ ወይ ዳግም ኣይስራዕን፦ ነፍሲ ወከፍ ቪድዮ ብቐጥታ ካብቲ ናይ YouTube ገዛእ ርእሱ ፕሌየር እዩ ዝጻወት፡ ስለዚ ፈጠርቲ ርኢቶታቶምን ቁጽጽር ናይቲ ዝሰቐልዎ ትሕዝቶን ይሕልዉ።",
  aboutViewershipDisclosure:
    "ኣየናይ ቻነል ተወሳኺ ኣቓልቦ ከም ዝግብኦ ንምውሳን፡ እዛ ኣፕሊኬሽን ነፍሲ ወከፍ ቻነል ክንደይ ግዜ ይርአ ከም ዘሎ ብስም ዘይብሉ መገዲ ትቖጽር። እዚ ጠቕላላ ቑጽሪ ጥራይ እዩ፡ ንሓደ ውልቀ ተዓዛባይ ዝልለ ዝገብር ኩኪ፡ መለለዪ መሳርሒ፡ ወይ ካልእ ነገር ከቶ ኣይእከብን።",

  aboutWhoItsForHeading: "ንመን እዩ",
  aboutWhoItsForParagraph:
    "ነቲ ናይ ማሕበረሰቦም መርዓ፡ ባህሊ፡ ከምኡውን ናይ ኩሉ መዓልቲ ህይወት ብዘይ ምድላይ ክርእዩ ዝደልዩ ኤርትራውያንን ተጋሩ ዝዛረቡ ዲያስፖራ ተዓዘብትን — ካብ ወጻኢ ዝርከብ ሰብ ብቡን ዝሰምዕ፡ ስድራቤት ነቲ ናይ ገዛእ ርእሳ መርዓ እናተዳለወት ሓሳብ ትደሊ ዘላ፡ ንእሽቶ ተዓዛቢ ልምድታት ሎሚ ከመይ ከም ዝመስል ዝሓትት፡ ወይ ፈጣሪ ስራሑ ሰፊሕ ተዓዘብቲ ዝግብኦ።",

  aboutHowToUseHeading: "ብኸመይ ትጥቀመሉ",
  aboutUnmuteInstructionHtml:
    "ጥራይ ክፈቶ — ቻነል ብቕጽበት ይጅምር፡ ብመጀመርታ ብዘይ ድምጺ። ነቲ ናይ ድምጺ መኽፈቲ መልጎም ጠውቕ (ወይ <kbd>M</kbd> ጠውቕ) ድምጺ ንምክፋት።",
  aboutGuideInstructionHtml:
    "እንታይ ይካየድ ከምዘሎ ንምርኣይ ወይ ቻነል ንምቕያር፡ ነቲ መደብ ክፈቶ — ኣብቲ ናይ ስራሕ መሳርሒ <strong>መደብ</strong> ጠውቕ (ወይ <kbd>G</kbd> ጠውቕ)፡ ድሕርዚ ናብ ላዕሊ/ታሕቲ ዝቕይር ወይ ቀጥ ዝበለ ምንቅስቓስ ተጠቒምካ ኣብ መንጎ ቻነላት ንቀሳቐስ፡ ከምኡውን <kbd>Enter</kbd> ጠውቕ (ወይ ተንከፍ፡ ወይ ናብ የማን ኣንቀሳቕስ) ንምጽምባር። <kbd>Esc</kbd> ጠውቕ ነቲ መደብ ንምዕጻው።",
  aboutGoLiveInstructionHtml:
    "ደው ኢልካ እንተ ኴንካ ወይ ሕጂ ዝካየድ ዘሎ ክትርእዩ እንተደሊኹም፡ ኣብ ልዕሊ ፕሌየር ዘሎ <strong>🔴 ናብ ቀጥታ ኺድ</strong> ጠውቕ (ወይ <kbd>L</kbd> ጠውቕ) ናብቲ ቀጥታ ስርጭት ንምምላስ።",
  aboutInstallInstruction:
    "ኣብ ተሌፎን፡ ንNahom Eri TV ልክዕ ከም ኣፕሊኬሽን ክትተክሎ ትኽእል ኢኻ — ነቲ ናይ ሓደ-ጠውቓ ምብጻሕን ቅጽበታዊ ምጽዓንን ኣብ መበገሲ ገጽካ ወስኾ፡ ዋላ ኣብ ድኹም ርክብ እውን።",

  // privacy.html prose (ticket #200, part of spec #198). Best-effort draft —
  // see the reviewer note at the top of this file; please review before
  // merge.
  privacyLocalDataHeading: "ኣብ መሳርሕኻ እንታይ ይቕመጥ",
  privacyLocalDataParagraph:
    "Nahom Eri TV ኣብቲ ናይ ድር ኣሳሳዪኻ 'local storage' ዝበሃል ቦታ፡ ኣብ ገዛእ መሳርሕኻ፡ ክልተ ንኣሽቱ ሓበሬታ ይቕምጥ፦ ኣየኖት ቻነላት ከም ፍሉያት ምልክት ከም ዝገበርካን፡ ከምኡውን ኣየናይ ቋንቋ (እንግሊዝኛ ወይ ትግርኛ) ከም ዝመረጽካን። ክልቲኡ ኣብ መሳርሕኻ ጥራይ እዩ ዝነብር — ናብ ካልእ ቦታ ከቶ ኣይልኣኽን፡ ከምኡውን ናይ ድር ኣሳሳዪኻ 'site data' እንተ ደምሲስካ ይጠፍእ።",

  privacyWatchBeaconHeading: "ስም-ኣልቦ ናይ ቻነል ተዓዘብቲ መቑጸሪ",
  privacyWatchBeaconParagraph:
    "ኣየናይ ቻነል ተወሳኺ ኣቓልቦ ከም ዝግብኦ ንምውሳን፡ እዛ ኣፕሊኬሽን ንቐጻሊ ግዜ ቻነል ምስ ረኣኻ ሓደ ስም-ኣልቦ ምልክት ትልእኽ፦ ጥራይ ስም እቲ ቻነል፡ ካልእ ዋላ ሓንቲ የብሉን። እዚ ናብ ሓደ ንእሽቶ Cloudflare Worker ንሕና ንኻየዶ ዝልኣኽ ኮይኑ፡ እቲ ጠለብ ካብዛ ገጽ ከም ዝመጸን እቲ ቻነል ሓቀኛ ምዃኑን ጥራይ ይረጋገጽ፡ ድሕርዚ ነቲ ቻነል ሰሙናዊ መቑጸሪ ይውስኽ። ዋላ ሓንቲ IP ኣድራሻ፡ መለለዪ መሳርሒ፡ user-agent፡ ወይ ካልእ ሓበሬታ ኣይንበብን ወይ ኣይኽዘንን — ጥራይ ጠቕላላ ቑጽሪ ናይቲ ሰሙን ኣየናይ ቻነል ክንደይ ግዜ ከም ዝተራእየ እዩ።",

  privacyYoutubeHeading: "ናይ YouTube ዝተጠቕለለ ፕሌየር",
  privacyYoutubeParagraph:
    "ነፍሲ ወከፍ ቪድዮ ብናይ YouTube ገዛእ ርእሱ ዝተጠቕለለ ፕሌየር እዩ ዝጻወት፡ ብቐጥታ ካብ ሰርቨራት YouTube/Google ዝጽዓን። እቲ ዝተጠቕለለ ፕሌየር፡ ካብቲ ኣብ ላዕሊ ተገሊጹ ዘሎ ፍሉይ ኮይኑ፡ ብገዛእ ርእሱ ብመሰረት ፖሊሲታት ግላዊነት YouTube ከምኡውን Google ሓበሬታ ይእክብን ይሰርሕን — Nahom Eri TV እንታይ ከም ዝእክብ ዝርእዮ ወይ ዝቆጻጸሮ ነገር የብሉን።",

  // about.html's "Suggest a video" section (ticket #258, part of #255).
  // Best-effort draft — see the reviewer note at the top of this file.
  aboutSuggestHeading: "ቪድዮ ሓብር",
  aboutSuggestParagraphHtml:
    'ኣብ ሓደ ካብቶም ቻነላትና ዝግባእ ቪድዮ ትፈልጥ ዲኻ? <a href="suggest.html">ሓብሮ</a> — ሕሳብ ኣየድልን።',

  // suggest.html (ticket #258, part of spec #255). Best-effort draft — see
  // the reviewer note at the top of this file; please review before merge.
  suggestPageHeading: "ቪድዮ ሓብር",
  suggestPageIntro:
    "ኣብ ሓደ ካብቶም ቻነላትና ዝግባእ ቪድዮ ትፈልጥ ዲኻ? ነቲ ቻነል ምረጽ እሞ ነቲ ናይ YouTube መላግቦ ኣብ ታሕቲ ለጥፎ — ሓደ ሰብ ክርእዮ እዩ። ምሕባር ስም-ኣልቦ እዩ፡ ከምኡውን ብኣውቶማቲክ ኣይሕተምን እዩ።",
  suggestChannelLabel: "ቻነል",
  suggestChannelPlaceholder: "ቻነል ምረጽ",
  suggestChannelsLoadErrorLabel: "ቻነላት ምጽዓን ኣይተኻእለን",
  suggestUrlLabel: "ናይ YouTube ቪድዮ መላግቦ",
  suggestNoteLabel: "መብርሂ (ኣማራጺ)",
  suggestSubmitLabel: "ልኣኽ",
  suggestSuccessMessage: "ነመስግን — ክንርእዮ ኢና።",
  suggestInvalidUrlMessage: "እዚ ናይ YouTube መላግቦ ኣይመስልን። ብኽብረትካ መላግቦ ረጋግጽ እሞ ደጊምካ ፈትን።",
  suggestErrorMessage: "ገለ ጌጋ ተፈጢሩ። በጃኻ ደሓር ደጊምካ ፈትን።",
};

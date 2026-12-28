# Nahom Eri TV

A broadcast-style streaming channel for Eritrean/Tigrinya diaspora content, played through the guide/player UI.

## Language

**Channel row**:
The focusable/selectable unit in the guide — one channel's entire now/next lineup, treated as a single target. Selecting it (by any of its cells) tunes to that channel's live broadcast position; the individual now/+2min/+9min cells within it are informational, not independently selectable. A row for a channel with nothing scheduled is disabled rather than selectable, and excluded from keyboard/focus navigation. A Channel's own identifier is its `display_name` — see Curation source for the different identifier its videos are tagged with internally.
_Avoid_: Guide cell, grid cell (as a selectable unit — a cell is just a visual slot inside a row, not a thing you can select on its own)

**Curation source**:
One `channels.yaml` entry (its key, e.g. `fenkil_diaspora`) — the unit the curation pipeline discovers and validates against. Several sources can feed one Channel row: `fenkil` and `fenkil_diaspora` are two sources that both display as the single "Fenkil" Channel. Every stored video carries both its Channel(s) (`channels`, by `display_name`) and the one source that found it (`source`, the `channels.yaml` key) — code that needs to identify a *Channel* (grouping videos the way a viewer sees them, e.g. the Worker's known-channel list, the Viewership snapshot) must group by `display_name`, not by source, or a Channel fed by more than one source gets fragmented across its sources instead of counted as one.
_Avoid_: Channel key, source channel (easily misread as naming a Channel row rather than one of its possibly-several feeders)

**Active channel**:
A Channel (by `display_name`) with at least one Curation source whose `active` field isn't `false` — the set `pipeline.load_active_channels()` returns for the suggest-a-video form's channel picker (ticket #256). A Channel fed by more than one source stays active if any one source is, same aggregation as Curation source's own Channel-vs-source grouping. Scoped only to that picker: unrelated to whatever mechanism actually keeps a channel from running in the curation pipeline itself (see PLAN.md's "configured-but-dormant" channels, e.g. Music · Post-Independence Classics) — nothing currently ties the two together, so a Channel can be pipeline-dormant and still count as active here, or vice versa.
_Avoid_: Enabled channel, Live channel (ambiguous with Live event)

**Focus**:
The single Channel/Live event row a keyboard or TV-stick-remote user is currently on, tracked and moved by `guideNav` (`nav.js`, see [ADR-0001](./docs/adr/0001-generic-directional-navigation-module.md)) one row at a time via directional input. Focus is a keyboard/remote-only concept — touch has no equivalent "currently focused" row and never feeds `guideNav`; a touch viewer selects a row by tapping it directly, the same way a mouse click does (see [ADR-0017](./docs/adr/0017-touch-scrolls-and-taps-the-guide-directly.md)).
_Avoid_: Selection (ambiguous with the tap/click/Enter action that activates a row, as opposed to merely landing on it), Highlight (names the visual affordance, not the navigation concept)

**Live broadcast position**:
The point in a channel's cyclic lineup that corresponds to right now, computed from wall-clock time against the channel's fixed schedule start. Not a stream buffer edge — channels aren't true live streams, so there's nothing to fall behind except this computed position.
_Avoid_: Live edge (implies a real-time stream buffer, which doesn't exist here), live position

**Go to Live**:
A player control that jumps back to "what's happening right now" and resumes playback, offered as a one-tap shortcut from the player itself. For a channel, that means re-tuning to its computed live broadcast position (the same outcome as reselecting the channel's row in the guide). For a Live event, it means an actual live-edge jump on the real stream, since there a viewer genuinely can fall behind. Same control and label in both contexts; the mechanism underneath differs by what's playing.
_Avoid_: Live button (ambiguous with a stream's live edge)

**Corner badge**:
The channel-identity block pinned to the player's top-left corner — channel number, channel name, and the current video's title — layered on top of the video itself. On phone/web and TV platforms (not the Cast receiver, which has none), it auto-hides after a few seconds of uninterrupted playback and reappears on a User gesture, on pause (staying visible for the whole paused duration), on resume, or when a new video/channel is tuned.
_Avoid_: Channel badge (ambiguous — doesn't convey its fixed corner position over the video)

**User gesture**:
The shared `click`/`touchstart`/`keydown` event vocabulary treated as "the viewer did something" — document-wide, not scoped to any one element. Originally defined for the silent autoplay-unlock listener (ADR-0018), and reused as-is by the Corner badge's auto-hide/reveal behavior, so there's one interaction concept in the codebase rather than two overlapping ones. `keydown` alone already covers TV remote D-pad presses, since those dispatch as synthetic `keydown` events.
_Avoid_: User interaction (too broad — includes things like mouse movement, which deliberately does NOT count)

**Overlay control**:
Collective term for the tappable pill buttons drawn on top of the player — currently just the Go to Live control, after the unmute pill was removed (the player no longer exposes any audio control at all; see [ADR-0025](./docs/adr/0025-no-audio-control-gesture-unlock-becomes-universal.md)). Distinguished from the Corner badge, which is informational rather than tappable.
_Avoid_: Player button, overlay button

**Player overlay**:
Umbrella term for anything drawn on top of the embedded video frame itself — the Corner badge plus every Overlay control — as distinct from the toolbar/guide rendered below the player, which sits outside the video frame entirely.
_Avoid_: Player chrome (implies native player controls, not this app's own additions), HUD

**Language toggle**:
A two-state control that switches the app's chrome text between English and Tigrinya; the choice persists across visits and defaults to English. Rendered as a two-position switch — both language names shown at once, with the current one indicated — rather than a single button; exact placement and markup vary by platform (phone/web's nav bar, Android TV's own header region).
_Avoid_: Language switcher, translation button

**Chrome text**:
Static UI text owned by the app shell — labels, buttons, status messages — as opposed to content text sourced from channel/video data. Only chrome text is translated by the language toggle.
_Avoid_: UI text, labels (when the static/dynamic distinction matters)

**Content text**:
Text sourced from channel or video data (titles, channel names) rather than written by the app itself. Not translated by the language toggle — it already carries whatever language its source used.
_Avoid_: Dynamic text, data text

**Live event**:
A single scheduled occasion (e.g. a wedding or festival) whose organizer is live-streaming it on their own YouTube channel, which Nahom Eri TV features for the occasion by adding a temporary row to the guide pointing at that live video.
_Avoid_: Live channel (a Live event has no `channels.yaml` entry and no cyclic lineup — it's a different mechanism from a Channel row, not a special case of one)

**Live event row**:
The temporary guide entry for a Live event — added by a reviewed PR naming a source video and scheduled start time, visible some lead time before that start, and removed automatically a fixed window afterward. Unlike a Channel row, it points directly at one real live stream rather than computing a position in a cyclic lineup.
_Avoid_: Channel row (when specifically distinguishing the two)

**Day view**:
A read-only listing of everything scheduled on one Channel for the current local calendar day (midnight to midnight), opened from that Channel row's Day view control. Computed by `dayViewEntries()` (`schedule.js`) — the same cyclic lineup math `currentPosition`/`channelNowState` use, just walked forward from local midnight instead of from "now" — so a short lineup's repeats appear at their real times, and the first/last entries carry their true, unclipped start/end even when they cross the day boundary. Not offered for a Live event row (spec #264) — a Live event has a single scheduled start, not a cyclic lineup to walk a day across. See [ADR-0030](./docs/adr/0030-day-view-is-a-per-channel-list-not-a-multi-channel-grid.md).
_Avoid_: EPG, schedule grid (this app deliberately isn't a multi-channel time-axis grid — see ADR-0030)

**Day view control**:
The per-Channel-row control that opens that channel's Day view — a tappable button distinct from the row's own tune-to-live click/Enter/Space handling, reachable by keyboard/D-pad as a per-item horizontal micro-region (ArrowRight from the focused row moves in; ArrowLeft/Back moves back out). The Favorite toggle is deliberately not retrofitted into this same mechanism — it stays tap/click-only. See [ADR-0031](./docs/adr/0031-day-view-control-is-reached-via-a-per-item-horizontal-micro-region.md).
_Avoid_: Favorite toggle (a different per-row control, with different reachability — see above)

**Cast**:
A viewer sending the channel to a Chromecast or Android TV device running Nahom Eri TV's own registered receiver app, after which the TV's remote drives channel switching directly. Only available where the Cast SDK exists (Chrome/Android); the Cast button stays hidden everywhere else, including Safari.
_Avoid_: Casting (ambiguous with AirPlay), Chromecast (names one brand of receiving device, not the viewer action)

**AirPlay**:
A viewer's own device/browser feature for sending the player's video and audio to an AirPlay-capable receiver (an Apple TV, or a smart TV/soundbar with AirPlay 2 built in) — offered entirely by the browser's native video controls. Nahom Eri TV has no sender code or receiver app of its own for it, unlike Cast, and it cannot reach a Chromecast or Android TV device (they don't speak AirPlay).
_Avoid_: Casting (ambiguous with Cast), Airplay-casting

**TV Platform App**:
A dedicated, store-distributed packaging of the existing web guide/player for a smart-TV platform whose own web engine can host it (Samsung Tizen, LG webOS, Fire TV, Android TV/Google TV) — the viewer installs and launches it directly on the TV, remote-driven, rather than reaching Nahom Eri TV via Cast or AirPlay from another device. Distribution starts as a sideloaded/dev-mode install on every one of these platforms today, with a real store listing (Samsung Smart Hub, LG Content Store, Amazon Appstore, Google Play) the shared, not-yet-done end goal — "store-distributed" describes the intent, not yet the current state, for any of them. See [ADR-0012](./docs/adr/0012-tv-platform-support-scoped-to-tizen-webos-firetv.md) for which platforms qualify and why Apple TV and Roku don't.
_Avoid_: Native app (implies a rebuild; these reuse the existing web codebase as-is), Smart TV app (ambiguous with a TV's own built-in apps)

**Favorite**:
A viewer's own marking of a Channel for quick return, kept only in that browser/device's storage (nothing is synced or shared). Favoriting doesn't reorganize the guide — it only pins the channel into its own section for faster access. Applies to Channel rows only; a Live event row is too short-lived to be worth favoriting. How a viewer marks one varies by platform: phone/web's per-row star button vs. Android TV's long-press gesture — see Favorite toggle (TV).
_Avoid_: Bookmark (superseded by **Share link** as the name for the channel-in-URL shareability mechanism), Pin, Star (these name the UI affordance, not the concept)

**Share link**:
A URL that addresses one Channel or Live event directly — `?channel=<slug>` for a Channel row (already kept in sync with whatever's tuned), `?live=<video-id>` for a Live event row, keyed on the same video ID that identifies the row itself. Opening one tunes straight to its target; a `?live=` link opened after that Live event row has been removed from the guide shows an explicit "this event has ended" state rather than silently falling through to default channel selection. Phone/web only — no equivalent exists on any TV Platform App.
_Avoid_: Bookmark (the older, informal name for this same mechanism), Deep link (fine as a casual synonym, but "Share link" ties it to the feature it exists for)

**Share action**:
The per-row control (Channel row or Live event row, phone/web only — hidden on a disabled Channel row and on every TV Platform App, the same way the Cast button hides where the Cast SDK doesn't exist) that composes a WhatsApp message — "Watch {name} live on Nahom Eri TV: {link}", using the Channel's `display_name` or the Live event's `liveEventDisplayName` — around that row's **Share link**, and opens it via a direct `wa.me` link. Sits after the existing Favorite/Day view control cluster in each row's affordance order. See [ADR-0034](./docs/adr/0034-share-action-uses-a-direct-wame-link-not-the-web-share-api.md), [ADR-0035](./docs/adr/0035-expired-live-event-share-links-show-an-ended-state.md).
_Avoid_: Share button (names the UI affordance, not the concept), Bookmark

**Guide section**:
One of the three fixed, ordered groups — Live events, Favorites, full channel list — that both the Guide and the Home screen (TV) arrange their Channel rows/tiles into, in that order. A Guide section that would otherwise be empty (no Live events, no Favorites yet) is omitted rather than shown with nothing in it.
_Avoid_: Guide group, list section (doesn't convey the fixed three-part ordering, or that it's shared between two different screens)

**Favorites section**:
The middle **Guide section** — positioned below Live event rows but above the full channel list — listing a viewer's Favorites. Hidden entirely until the viewer has favorited at least one channel; a favorited channel still appears in its normal place in the full list as well.
_Avoid_: Favorites row (it's a section that can hold several rows, not a single row)

**Movie**:
A standalone, feature-length scripted/fictional work, enforced by a duration floor well above every other channel's spam-filter floor (see [ADR-0016](./docs/adr/0016-movies-channel-scoped-to-standalone-films.md)) rather than any label, since uploaders don't tag the distinction themselves. Not a documentary (History's territory) and not a serialized drama/series released in numbered parts ("Part N") — that content is explicitly out of scope for the Movies channel, not folded in.
_Avoid_: Film (fine as a casual synonym, but the channel's `display_name` is "Movies"), Drama (ambiguous — covers both standalone films and the excluded serialized dramas)

**Viewer feedback**:
A free-form report a viewer sends directly to the app's maintainer — anonymous by default, with an optional reply-to email on phone/web only. Delivered privately (a notification email plus, for a Voice note, a stored audio link) rather than posted anywhere public; this repo's own GitHub issue tracker is deliberately not the destination, since the codebase is public but feedback shouldn't be. Submitted as free text on phone/web, or as a Voice note on Android TV — see [ADR-0027](./docs/adr/0027-viewer-feedback-is-private-and-platform-asymmetric.md). Every submission automatically carries its platform and the channel/page the viewer was on, so the maintainer doesn't have to ask.
_Avoid_: Review (ambiguous with the Curation review dashboard's own Review decision, an unrelated internal curation concept), Report (implies reporting another user or piece of content for moderation, which this isn't), Support ticket (implies a formal ticketing system with replies/IDs/SLAs — there's no dashboard, just an email notification)

### Android TV redesign (Home/Player screens)

**Channel tile**:
The focusable/selectable unit on the Android TV Home screen — one Channel, represented as a thumbnail-and-name tile in a browsable grid. Distinct from a Channel row, the guide-list unit phone/web and the other TV platforms still use. Landing on it (D-pad focus or mouse hover) replaces its thumbnail with a Preview clip; selecting it opens the Player screen. See [ADR-0023](./docs/adr/0023-android-tv-ui-restructured-to-a-browse-then-play-screen-model.md).
_Avoid_: Channel row (names the guide-list unit on every other platform, not this one), Card, Thumbnail (names the visual element, not the selectable concept)

**Home screen (TV)**:
The Android TV redesign's entry screen: a grid of Channel tiles the viewer browses with the D-pad before playback starts. Replaces the "video always playing, guide as an overlay" model every other platform (including Android TV before this redesign) uses.
_Avoid_: Browse screen, Guide (the Home screen replaces the guide panel's role on this platform; "Guide" stays the term for the overlay-panel platforms still use)

**Player screen (TV)**:
The Android TV redesign's dedicated full-screen playback screen, entered by selecting a Channel tile from the Home screen and exited back to it. Distinct from every other platform's player, which is always on-screen with the guide toggled on top of it rather than navigated to.
_Avoid_: Player (ambiguous with the embedded video player element itself, present on every platform)

**Preview clip**:
A muted, looping autoplay of a Channel's current video, shown in place of a Channel tile's thumbnail the moment a viewer lands on it (D-pad focus or mouse hover) on the Android TV Home screen. Stops and reverts to the thumbnail the moment focus/hover moves off.
_Avoid_: Hover preview (TV has no hover — D-pad focus is the real trigger; the name shouldn't imply a mouse-only feature)

**Favorite toggle (TV)**:
A long-press (~600ms, matching Android's own native long-press convention) on Center/Enter while a Channel tile is focused — the Android TV Home screen's equivalent of phone/web's per-row star button, which has no tile-grid analogue of its own. A normal short press still opens the Player screen, unchanged. Instant and silent, same as phone/web's toggle (no confirmation dialog); every tile shows a persistent star badge reflecting current favorited state (reusing phone/web's existing icon), and the tile's accessible name updates the same way phone/web's `addToFavoritesAriaLabel`/`removeFromFavoritesAriaLabel` does. No onboarding hint ships for it — long-press-to-favorite is treated as a familiar enough convention from other TV apps already. See [ADR-0026](./docs/adr/0026-android-tv-favoriting-is-a-long-press-on-the-tile.md).
_Avoid_: Long-press (names the gesture only, not the feature it triggers), Star button (phone/web's term for an actual separate control — this is a gesture on the tile itself, not a second focusable element)

**Voice note**:
Android TV's own shape of Viewer feedback — a single raw audio recording, capped at 60 seconds, never transcribed. Captured via a toggle control on the Home screen (not the Player screen, since it isn't tied to any one video): press once to start recording, press again to stop and submit immediately, with no playback/review step and no accompanying text or contact-info field (typing either via an on-screen keyboard with a D-pad is exactly the friction this mechanism exists to avoid). Speech-to-text remains a deliberately deferred, separate decision — see [ADR-0027](./docs/adr/0027-viewer-feedback-is-private-and-platform-asymmetric.md)'s Considered Options.
_Avoid_: Voice feedback (ambiguous with Viewer feedback generally, which also covers phone/web's text form), Recording (too generic — doesn't convey that it's specifically this one-shot, unreviewed submission mechanism)

### Viewership

**Viewership count**:
A Channel's weekly tally of real watches, counted anonymously with no per-viewer or per-session identifier — one per sustained playback of that channel, not per row selection. Tracked separately per platform (web vs. Android TV), not merged into one cross-platform figure. Used only to prioritize curation effort; never shown to viewers. See [ADR-0014](./docs/adr/0014-first-party-anonymous-viewership-counting-for-curation.md), [ADR-0027](./docs/adr/0027-tv-app-health-signal-and-platform-tagged-viewership-on-analytics-engine.md).
_Avoid_: View count (ambiguous with YouTube's own per-video metric, which counts plays anywhere a video is embedded, not just inside this app), Analytics (implies broader tracking than this narrow signal — see Site analytics for the one place that term does apply)

**Viewership snapshot**:
The weekly git-committed file recording each Channel's Viewership count (per platform) for that week, written alongside the existing curation run rather than served as part of the live site or shown on any dashboard.
_Avoid_: Analytics dashboard (there isn't one — the committed file is read directly)

### Observability

**TV app health signal**:
An anonymous, aggregate-only weekly count of two things going wrong on the Android TV app: a WebView load failure (the hosted page fails to load) and a JS error (an uncaught script error in the loaded page). No stack trace, device identifier, or session/user identifier of any kind is recorded — only that one of these two things happened, and how many times. Each occurrence is deduped client-side (first occurrence per app load, per error type) before it's ever reported, the same noise-filtering spirit as Viewership count's sustained-playback threshold. See [ADR-0027](./docs/adr/0027-tv-app-health-signal-and-platform-tagged-viewership-on-analytics-engine.md).
_Avoid_: Crash report (overstates what's captured — there's no native crash/ANR handling, only WebView load failures and in-page JS errors), Error tracking (implies the per-incident identifying detail — stack traces, device info — this signal explicitly excludes)

**TV app health snapshot**:
The weekly git-committed file recording the TV app health signal's counts for that week, parallel to the Viewership snapshot and kept separate from the curation pipeline's own operational health (tracked in GitHub issue #70) — a different domain.
_Avoid_: Pipeline health (names the curation pipeline's own run health, not the shipped app's health)

**Site analytics**:
General site-traffic visibility — page views, referrers, countries, device/browser mix — across both web and Android TV, via Cloudflare Web Analytics. Unlike every other signal in this project, this one is genuinely third-party: it reaches Cloudflare's own analytics product directly from the viewer's browser, not this project's own Worker. See [ADR-0028](./docs/adr/0028-cloudflare-web-analytics-for-site-traffic-visibility.md).
_Avoid_: Analytics (too generic — this project also has Viewership count and TV app health signal, both deliberately narrower and first-party; use the full term to keep them distinct)

## Curation review

**Addition**:
A newly discovered video that passed a channel rule's validation and was proposed to join that channel's lineup — `curation/ARCHITECTURE.md`'s pipeline-level term for the record. An Addition's data is the same video record that lands in `docs/data/videos.json`; the Curation review dashboard identifies the current run's Additions by diffing the standing branch's `videos.json` against `main`'s, keyed by `(id, source)` — not by reading `curation/.pending/<channel>.json`, which is transient, gitignored, and never committed to any branch. Once an Addition is in the Curation review dashboard being individually decided on, call it a Curation candidate instead.
_Avoid_: New video, discovered video

**Suggestion**:
A publicly-submitted proposal — a YouTube video URL, a target existing Channel, and an optional free-text note — captured anonymously via the in-app suggestion form and landed as a GitHub issue (`needs-triage` + `public-submission`), not yet validated against anything. Distinct from an Addition: a Suggestion only becomes a candidate for one once a maintainer manually promotes it by running the same `validate_record()` check the automated pipeline uses, against its named target Channel's rules — never automatically. New-Channel ideas aren't modeled as Suggestions at all (no ad-hoc-channel concept exists in `channels.yaml`); they're just a free-text note for a maintainer to act on by hand.
_Avoid_: Addition (an Addition has already passed validation; a Suggestion hasn't), Submission (fine as a casual synonym, but "Suggestion" is the canonical term to pair against Addition/Curation candidate)

**Curation run**:
The additions and removals bundled into the standing branch's currently open review Pull Request, produced by one execution of the scheduled curation pipeline. The dashboard only ever has one Curation run to show at a time — a pipeline execution that finds a review already in progress skips updating the branch rather than queuing a second one.
_Avoid_: Job run (`curation/ARCHITECTURE.md`'s term for the underlying scheduled pipeline execution itself — a run only becomes a Curation run if it actually opens or updates the PR)

**Curation candidate**:
An Addition while it belongs to the currently open Curation run, awaiting (or already carrying) a Review decision. Use this term, not Addition, whenever the review flow is the context.
_Avoid_: Addition (within the review flow — see Addition)

**Review decision**:
The reviewer's recorded disposition for one Curation candidate: Approved; Rejected with a required reason, which blocklists the video's id globally (see `blocklist.yaml`); or Duplicate, which drops just this one candidate from the Curation run without a reason and without touching the blocklist, for when the same video was independently found by two rules sharing a display channel (identified by the `(id, source)` key — see Addition) and only one copy should be kept. A candidate with no Review decision yet is undecided; a decision can be undone, reverting the candidate to undecided, any time before its Curation run is finished. Finishing a Curation run doesn't require every candidate to have a Review decision — any candidate still undecided when the owner finishes is left out of that run (not approved, not blocklisted), the same `(id, source)`-scoped removal Duplicate uses, and resurfaces as a fresh candidate on a future Curation run. It's still just "undecided," both before and after finishing — there's no separate status for this.
_Avoid_: Verdict, judgment

**Curation review dashboard**:
The page on the existing GitHub Pages site where the owner reviews one Curation run, recording a Review decision on Curation candidates before finishing — which merges the PR and is the only action that publishes approved additions to `main`. Finishing no longer requires a decision on every candidate; finishing with some still undecided shows a confirmation naming how many will be left out of the run this way.
_Avoid_: Review tool, admin panel

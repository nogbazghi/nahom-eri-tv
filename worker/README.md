# Nahom Eri TV Worker

One Cloudflare Worker, routed by pathname (`index.js`), serving two
unrelated public endpoints:

- **Watch counter** (root path) — receives an anonymous per-channel,
  per-platform "watch" beacon from the app and writes it as an event to a
  Workers Analytics Engine dataset. Validates the request's Origin, the
  channel identifier against the known channel list, and the platform
  against a fixed allow-list (`web`/`tv`); anything invalid is dropped
  silently with no error detail, since the only legitimate caller is the
  app itself (ticket #114/#115, part of #113; migrated off Workers KV and
  given a platform dimension by ADR-0027, ticket #232). Also accepts a
  second payload shape (`{event: "tv_health", failureType}`), the Android
  TV app health signal (ticket #233, part of spec #231, ADR-0027): an
  anonymous, aggregate-only count of WebView load failures and in-page JS
  errors, validated against its own small fixed allow-list
  (`KNOWN_FAILURE_TYPES`) and written to its own Analytics Engine dataset —
  isolated from viewership's own storage so a spike in error volume can
  never compete with or suppress viewership writes. Routed by the presence
  of `event: "tv_health"` in the POST body. See
  [`analytics-engine-notes.md`](./analytics-engine-notes.md) for the
  Analytics Engine write/query API reference this endpoint and the export
  scripts below are built on.
- **Suggestion endpoint** (`/suggest`) — lets an anonymous visitor suggest a
  YouTube video for an existing channel; see below.

## Deploy

1. `npx wrangler kv namespace create SUGGESTIONS`, putting the returned id
   into `wrangler.toml`. The `analytics_engine_datasets` bindings
   (`VIEWERSHIP_ANALYTICS`/`TV_HEALTH`) need no separate provisioning step —
   each dataset is created implicitly the first time a data point is
   written to it.
2. Set `vars.ALLOWED_ORIGIN` in `wrangler.toml` to the app's real origin.
3. `npx wrangler secret put GITHUB_TOKEN` — a GitHub personal access token
   scoped only to Issues: Read and write on this repo (the narrowest scope
   GitHub permits), used by the suggestion endpoint to open/comment on
   issues on an anonymous visitor's behalf. Never put this in `wrangler.toml`
   or any committed file — see [ADR-0029](../docs/adr/0029-suggestions-land-as-github-issues-via-server-held-worker-token.md)
   for why this Worker holds it server-side instead of following the
   Curation review dashboard's client-side-PAT pattern.
4. `npx wrangler deploy` from this directory.

## Suggestion endpoint (`/suggest`)

Accepts `POST { channelKey, videoUrl, note, honeypot }`. Enforces the same
Origin check as the watch counter, rejects a filled honeypot field, applies
a per-IP rate limit and a 30-day dedup window on the extracted video id
(both via the `SUGGESTIONS` KV namespace), then opens a GitHub issue
labeled `needs-triage` + `public-submission`. See `GLOSSARY.md`'s
**Suggestion** entry and ticket #257/spec #255 for the full design — in
particular, every outcome except a malformed (non-YouTube) URL or a
genuine backend failure returns the identical generic success response, so
a prober can't distinguish a rejected request from a real submission.

A genuine GitHub API failure reports to the standing "Suggestion endpoint
health" issue (same pattern as `curation/health_issue.py`, reimplemented
here in JS since the Worker can't shell out to `gh`).

## Regenerating the known-channel list

`channels.generated.js` is baked in at deploy time rather than fetched live.
It lists distinct Channels (`display_name`), not `channels.yaml`'s keys —
several keys can share one Channel (e.g. `fenkil`/`fenkil_diaspora` both
display as "Fenkil"), and counting by key would fragment a single Channel's
watches across keys nothing downstream reaggregates. After any change to
`curation/channels.yaml`, run:

    python3 worker/generate_channels.py

and commit the result.

## Tests

    node --test worker/*.test.js

No local test mocks the real GitHub REST API network call — every test
passing a `fetchImpl` (directly, or via `env.fetchImpl`) to avoid any real
network access; the Worker's default export falls back to the global
`fetch` only when `env.fetchImpl` is absent (i.e. in production).

## Weekly export's Cloudflare API access

`curation/export_weekly_snapshot.py` (ticket #116, migrated to Analytics
Engine by ticket #232) reads this dataset's counts via Analytics Engine's
SQL API (`POST
https://api.cloudflare.com/client/v4/accounts/{account_id}/analytics_engine/sql`),
not through the Worker. The weekly export workflow needs two repo secrets,
sourced from the same account as the deploy steps above:

- `CF_ACCOUNT_ID` — the account ID shown in the Cloudflare dashboard (same
  value as before; reused, not replaced).
- `CF_ANALYTICS_API_TOKEN` — an API token scoped to Account → Account
  Analytics → Read for this account. Replaces the old `CF_API_TOKEN`
  (Workers KV Storage: Read) and `CF_KV_NAMESPACE_ID`, neither of which is
  used anymore now that this Worker no longer binds Workers KV.

## Weekly export's Cloudflare API access (TV app health signal)

`curation/export_tv_health_snapshot.py` (ticket #233, part of spec #231)
reads the `TV_HEALTH` dataset above via Analytics Engine's SQL API, not
through the Worker. It reuses `CF_ACCOUNT_ID` (same account as above) plus
two of its own:

- `CF_ANALYTICS_API_TOKEN` — the same token used above (Analytics Engine's
  SQL API doesn't expose a narrower, per-dataset scope — see the Cloudflare
  docs), so one token covers both datasets.
- The dataset name queried is `nahom_eri_tv_tv_health`, matching
  `wrangler.toml`'s `analytics_engine_datasets.dataset` above — hardcoded in
  `export_tv_health_snapshot.py` rather than a secret, since it's not
  sensitive (just a string naming which table to query).

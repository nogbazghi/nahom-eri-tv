# Watch counter Worker

Receives an anonymous per-channel "watch" beacon from the app and increments
a Workers KV counter keyed by (channel identifier, ISO week). Validates the
request's Origin and the channel identifier against the known channel list;
anything invalid is dropped silently with no error detail, since the only
legitimate caller is the app itself (ticket #114, part of #113).

Also accepts a second payload shape (`{event: "tv_health", failureType}`),
the Android TV app health signal (ticket #233, part of spec #231, ADR-0027):
an anonymous, aggregate-only count of WebView load failures and in-page JS
errors, validated against its own small fixed allow-list
(`KNOWN_FAILURE_TYPES`) and written to its own Analytics Engine dataset —
isolated from viewership's own storage so a spike in error volume can never
compete with or suppress viewership writes. Same Worker, same deployment,
routed by the presence of `event: "tv_health"` in the POST body.

## Deploy

1. `npx wrangler kv namespace create WATCH_COUNTS` and put the returned id
   into `wrangler.toml`.
2. Set `vars.ALLOWED_ORIGIN` in `wrangler.toml` to the app's real origin.
3. The TV app health signal's Analytics Engine dataset (`[[analytics_engine_datasets]]`,
   binding `TV_HEALTH`) needs no separate provisioning step — it's created
   implicitly on first write. No id to fill in, unlike the KV namespace above.
4. `npx wrangler deploy` from this directory.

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

## Weekly export's Cloudflare API access

`curation/export_weekly_snapshot.py` (ticket #116) reads this namespace's
counts via the Cloudflare REST API, not through the Worker. The weekly
export workflow needs three repo secrets, sourced from the same account
as the deploy steps above:

- `CF_ACCOUNT_ID` — the account ID shown in the Cloudflare dashboard.
- `CF_KV_NAMESPACE_ID` — the same namespace id used in `wrangler.toml`.
- `CF_API_TOKEN` — an API token scoped to Workers KV Storage: Read for
  this namespace only.

## Weekly export's Cloudflare API access (TV app health signal)

`curation/export_tv_health_snapshot.py` (ticket #233, part of spec #231)
reads the `TV_HEALTH` dataset above via Analytics Engine's SQL API, not
through the Worker. It reuses `CF_ACCOUNT_ID` (same account as above) plus
two of its own:

- `CF_ANALYTICS_API_TOKEN` — an API token scoped to Account Analytics: Read
  (Analytics Engine's SQL API doesn't expose a narrower, AE-only scope — see
  the Cloudflare docs). Kept separate from `CF_API_TOKEN` above since that
  one is scoped to Workers KV Storage, a different permission entirely.
- The dataset name queried is `nahom_eri_tv_tv_health`, matching
  `wrangler.toml`'s `analytics_engine_datasets.dataset` above — hardcoded in
  `export_tv_health_snapshot.py` rather than a secret, since it's not
  sensitive (just a string naming which table to query).

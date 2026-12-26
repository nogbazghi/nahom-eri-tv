# Nahom Eri TV Worker

One Cloudflare Worker, routed by pathname (`index.js`), serving two
unrelated public endpoints:

- **Watch counter** (root path) — receives an anonymous per-channel "watch"
  beacon from the app and increments a Workers KV counter keyed by (channel
  identifier, ISO week). Validates the request's Origin and the channel
  identifier against the known channel list; anything invalid is dropped
  silently with no error detail, since the only legitimate caller is the
  app itself (ticket #114, part of #113).
- **Suggestion endpoint** (`/suggest`) — lets an anonymous visitor suggest a
  YouTube video for an existing channel; see below.

## Deploy

1. `npx wrangler kv namespace create WATCH_COUNTS` and
   `npx wrangler kv namespace create SUGGESTIONS`, putting each returned id
   into `wrangler.toml`.
2. Set `vars.ALLOWED_ORIGIN` in `wrangler.toml` to the app's real origin.
3. `npx wrangler secret put GITHUB_TOKEN` — a GitHub personal access token
   scoped only to Issues: Read and write on this repo (the narrowest scope
   GitHub permits), used by the suggestion endpoint to open/comment on
   issues on an anonymous visitor's behalf. Never put this in `wrangler.toml`
   or any committed file — see [ADR-0027](../docs/adr/0027-suggestions-land-as-github-issues-via-server-held-worker-token.md)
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

`curation/export_weekly_snapshot.py` (ticket #116) reads this namespace's
counts via the Cloudflare REST API, not through the Worker. The weekly
export workflow needs three repo secrets, sourced from the same account
as the deploy steps above:

- `CF_ACCOUNT_ID` — the account ID shown in the Cloudflare dashboard.
- `CF_KV_NAMESPACE_ID` — the same namespace id used in `wrangler.toml`.
- `CF_API_TOKEN` — an API token scoped to Workers KV Storage: Read for
  this namespace only.

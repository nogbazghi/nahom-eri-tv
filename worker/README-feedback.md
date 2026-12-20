# Feedback Worker

Receives viewer feedback from both clients — phone/web free-form text and
Android TV Voice note audio — validates it, enforces a per-IP daily rate cap,
stores any Voice note audio in R2, and emails the maintainer one notification
per accepted submission. A sibling to `watch-counter.js` (its own
`feedback-wrangler.toml`, not a modification of that Worker's narrow scope)
— ticket #225, part of spec #224.

Every outcome (accepted, over the rate cap, wrong origin, malformed payload)
returns the same empty `204` response with no error detail — mirroring
`watch-counter.js`'s own rationale: the only legitimate callers are the app's
Feedback form and Voice note control, never a human probing the endpoint, so
a prober can't distinguish one rejection reason from another. **This means
clients cannot tell "silently rate-limited" apart from "accepted"** — that's
intentional (ticket #225's "no detailed rejection reason" requirement). A
client's own failure-state handling (ticket #227/#228) should be driven by
the `fetch()` call itself throwing/rejecting (network error, Worker
unreachable), not by inspecting this response.

## Request contract

### Text feedback (phone/web) — `POST /feedback`

```
Content-Type: application/json
Origin: <the configured ALLOWED_ORIGIN>

{
  "text": "string, required, 1-5000 chars",
  "contactEmail": "string, optional — a plausible-looking email or omit entirely",
  "platform": "string, required, 1-200 chars, e.g. \"phone-web\"",
  "context": "string, required, 1-200 chars, e.g. the channel/page the viewer was looking at"
}
```

### Voice note audio (Android TV) — `POST /feedback/audio`

```
Content-Type: <the real audio MIME type, e.g. audio/webm> (must start with "audio/")
Origin: <the configured ALLOWED_ORIGIN>

Query params (not the JSON body — this endpoint's body is the raw audio):
  ?platform=<string, required, 1-200 chars, e.g. "android-tv>
  &context=<string, required, 1-200 chars>

Body: the raw recorded audio bytes (e.g. a MediaRecorder Blob — no multipart
wrapper, no base64 encoding).
```

Example client call (what ticket #228's Android TV client should do):

```js
await fetch(`${WORKER_URL}/feedback/audio?platform=android-tv&context=home`, {
  method: "POST",
  headers: { "Content-Type": recordedBlob.type }, // e.g. "audio/webm"
  body: recordedBlob,
});
```

### Response (both endpoints)

Always `204 No Content`, with CORS headers (`Access-Control-Allow-Origin` set
to the configured origin). An `OPTIONS` preflight gets the same CORS headers.
No response body, ever — success and silent rejection are indistinguishable
on the wire by design.

## Validation and rate limiting

- **Origin**: must exactly match `env.ALLOWED_ORIGIN` (same `isAllowedOrigin`
  convention as `watch-counter.js`).
- **Payload shape**: `text`/`platform`/`context` must be non-empty strings
  under their length caps; `contactEmail`, if present, must look like an
  email (a light shape check, not full RFC validation — this is not content
  moderation, which is explicitly out of scope per spec #224).
- **Rate limit**: 5 submissions per calendar day (UTC), per client IP (read
  from Cloudflare's `CF-Connecting-IP` header), tracked in the `RATE_LIMITS`
  KV namespace under `<ip>:<YYYY-MM-DD>`. The 6th+ submission in one UTC day
  from the same IP is silently dropped — no CAPTCHA, no account requirement.

## Storage and retention

- **`FEEDBACK_RECORDS`** (new Workers KV namespace, distinct from both
  `WATCH_COUNTS` and `RATE_LIMITS`): one JSON record per accepted submission,
  keyed by a random UUID — `{ id, createdAt, platform, context, text?,
  contactEmail?, r2Key? }`. This is what the retention sweep reads to decide
  what's expired, and it's the only place a submitted `contactEmail` is
  persisted (the email notification itself is also sent, but deleting the
  maintainer's own inbox copy is outside this Worker's control — see
  "What retention does and doesn't cover" below).
- **`FEEDBACK_AUDIO`** (new R2 bucket): stores each Voice note's raw audio,
  keyed `<sanitized-platform>/<submission-id>.<ext>` (extension from the
  request's `Content-Type`, defaulting to `.bin` for an unrecognized type).
- **Retention**: a daily Cron Trigger (`scheduled()`, schedule
  `0 4 * * *` in `feedback-wrangler.toml`) sweeps every `FEEDBACK_RECORDS`
  entry; any older than 90 days has its R2 audio object (if any) deleted,
  then its own KV entry deleted — removing the stored `contactEmail` and the
  audio together. Implemented as a Worker Cron Trigger rather than an R2
  lifecycle rule so the retention policy is committed code (`sweepExpiredSubmissions`
  in `feedback.js`, with the age check itself as the pure, independently
  tested `isExpired()`), not configuration that only exists in the
  Cloudflare dashboard.
- **What retention does and doesn't cover**: this sweep deletes NahomEriTV's
  own copies (KV record, R2 object). It does not and cannot delete the
  notification email already delivered to the maintainer's inbox via Resend
  — that's a property of email, not something this Worker can control after
  the fact.

## Email notification

One email per accepted submission, sent via Resend's HTTP API
(`POST https://api.resend.com/emails`, `Authorization: Bearer <RESEND_API_KEY>`,
JSON body `{ from, to, subject, text }`). Contains:

- The submitted `platform` and `context`.
- The optional `contactEmail`, if given.
- For text feedback: the submitted `text`.
- For a Voice note: a link to the stored R2 object (`AUDIO_PUBLIC_BASE_URL`
  joined with the object's key) — **the audio itself is never attached**,
  avoiding email attachment size limits.

## Required bindings and secrets

Set in `feedback-wrangler.toml` (vars/bindings) or via `wrangler secret put`:

| Name | Kind | Set via |
| --- | --- | --- |
| `RATE_LIMITS` | KV namespace binding | `npx wrangler kv namespace create RATE_LIMITS`, put the id in `kv_namespaces` |
| `FEEDBACK_RECORDS` | KV namespace binding | `npx wrangler kv namespace create FEEDBACK_RECORDS`, put the id in `kv_namespaces` |
| `FEEDBACK_AUDIO` | R2 bucket binding | `npx wrangler r2 bucket create nahom-eri-tv-feedback-audio`, bind it in `r2_buckets` |
| `ALLOWED_ORIGIN` | var | the app's real origin, e.g. `https://nogbazghi.github.io` |
| `MAINTAINER_EMAIL` | var | where notifications are sent (currently `nahom360@gmail.com`, the same address from spec #198's Play Store listing) |
| `FEEDBACK_FROM_EMAIL` | var | the Resend-verified "from" address |
| `AUDIO_PUBLIC_BASE_URL` | var | the R2 bucket's public base URL (its "Public Development URL", or a mapped custom domain) — enable this in the Cloudflare dashboard's R2 bucket settings first |
| `RESEND_API_KEY` | **secret** | `npx wrangler secret put RESEND_API_KEY` (from a Resend account — never hardcoded, never committed) |

## Deploy

Ticket #229's `worker/setup-feedback-infra.sh` wizard walks through every step
below interactively — creating the Resend account/API key, running the
`wrangler kv`/`wrangler r2` commands itself, writing the resulting ids/URL
into `feedback-wrangler.toml`, and setting the secret and deploying — rather
than hand-editing TOML and retyping these commands yourself. Run it with
`./worker/setup-feedback-infra.sh` from the repo root. The steps it automates:

1. `npx wrangler kv namespace create RATE_LIMITS` and
   `npx wrangler kv namespace create FEEDBACK_RECORDS` — put both returned
   ids into `feedback-wrangler.toml`'s `kv_namespaces`.
2. `npx wrangler r2 bucket create nahom-eri-tv-feedback-audio` (or reuse an
   existing bucket name) and confirm `r2_buckets` in `feedback-wrangler.toml`
   matches it.
3. Enable public access on that R2 bucket (Cloudflare dashboard → the
   bucket → Settings → Public access) and set `AUDIO_PUBLIC_BASE_URL` to the
   resulting base URL.
4. Set `vars.ALLOWED_ORIGIN`/`MAINTAINER_EMAIL`/`FEEDBACK_FROM_EMAIL` in
   `feedback-wrangler.toml` to their real values.
5. `cd worker && npx wrangler secret put RESEND_API_KEY --config feedback-wrangler.toml`
   (from a Resend account's API key).
6. `cd worker && npx wrangler deploy --config feedback-wrangler.toml`.

## Tests

    node --test worker/*.test.js

Pure functions (`isAllowedOrigin`, `isoDateKey`, `rateLimitKey`,
`isUnderRateLimit`, `isPlausibleEmail`, `isValidTextPayload`,
`isValidAudioMeta`, `isAllowedAudioContentType`, `shouldAcceptTextSubmission`,
`shouldAcceptAudioSubmission`, `sanitizeKeySegment`,
`contentTypeToExtension`, `buildAudioObjectKey`, `buildAudioUrl`,
`buildSubmissionRecord`, `buildEmailNotification`, `isExpired`) are tested
directly. KV/R2-touching functions (`getSubmissionCount`,
`incrementSubmissionCount`, `sweepExpiredSubmissions`) are tested against a
`fakeKv`/`fakeR2` helper, the same way `watch-counter.test.js` tests
`recordWatch`. The full `worker.fetch`/`worker.scheduled` wrapper is tested
end-to-end against a fake `env` (fake KV, fake R2, and a `fetchImpl` testing
seam standing in for the real Resend HTTP call) — the only genuinely
untested code is that seam's default branch (the real `fetch()` to
`api.resend.com`), which cannot be verified without a live Resend account.

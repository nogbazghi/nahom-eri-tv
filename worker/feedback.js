// Cloudflare Worker that receives viewer feedback — phone/web free-form text
// and Android TV Voice note audio — validates it, enforces a per-IP daily
// rate cap, stores any audio in R2, and emails the maintainer a notification
// per accepted submission. A sibling to worker/watch-counter.js, not a
// modification of its narrow scope — ticket #225, part of spec #224.
//
// Every outcome (accepted, rate-limited, malformed, wrong origin) returns the
// same empty response, mirroring watch-counter.js's own rationale: the only
// legitimate callers are the app's own Feedback form and Voice note control,
// never a human probing the endpoint, so nothing in the response should let
// a prober distinguish one rejection reason from another.

export function isAllowedOrigin(origin, allowedOrigin) {
  return origin === allowedOrigin;
}

// A UTC calendar day, used (unlike watch-counter's ISO week) because the
// rate cap is explicitly a *daily* cap, not weekly.
export function isoDateKey(date) {
  return date.toISOString().slice(0, 10);
}

export function rateLimitKey(ip, date) {
  return `${ip}:${isoDateKey(date)}`;
}

export function isUnderRateLimit(submissionCountToday, maxPerDay) {
  return submissionCountToday < maxPerDay;
}

// Payload-shape limits, not content moderation (explicitly out of scope per
// spec #224) — just enough to keep KV/email payloads bounded.
const MAX_TEXT_LENGTH = 5000;
const MAX_FIELD_LENGTH = 200;

// A light shape check, not full RFC 5322 validation — the maintainer reads
// whatever arrives, so this only needs to catch "clearly not an email" typos
// before it's used as a reply-to address, not police every valid address.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isPlausibleEmail(email) {
  return typeof email === "string" && EMAIL_PATTERN.test(email);
}

function isNonEmptyBoundedString(value, maxLength) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

export function isValidTextPayload({ text, contactEmail, platform, context } = {}) {
  if (!isNonEmptyBoundedString(text, MAX_TEXT_LENGTH)) return false;
  if (!isNonEmptyBoundedString(platform, MAX_FIELD_LENGTH)) return false;
  if (!isNonEmptyBoundedString(context, MAX_FIELD_LENGTH)) return false;
  if (contactEmail !== undefined && !isPlausibleEmail(contactEmail)) return false;
  return true;
}

export function isValidAudioMeta({ platform, context } = {}) {
  return isNonEmptyBoundedString(platform, MAX_FIELD_LENGTH) && isNonEmptyBoundedString(context, MAX_FIELD_LENGTH);
}

export function isAllowedAudioContentType(contentType) {
  return typeof contentType === "string" && contentType.toLowerCase().startsWith("audio/");
}

export function shouldAcceptTextSubmission({ origin, allowedOrigin, payload, submissionCountToday, maxPerDay }) {
  return (
    isAllowedOrigin(origin, allowedOrigin) &&
    isValidTextPayload(payload) &&
    isUnderRateLimit(submissionCountToday, maxPerDay)
  );
}

export function shouldAcceptAudioSubmission({
  origin,
  allowedOrigin,
  meta,
  contentType,
  submissionCountToday,
  maxPerDay,
}) {
  return (
    isAllowedOrigin(origin, allowedOrigin) &&
    isValidAudioMeta(meta) &&
    isAllowedAudioContentType(contentType) &&
    isUnderRateLimit(submissionCountToday, maxPerDay)
  );
}

// Used only to build the R2 storage key from client-controlled `platform`
// (sent as a query param, so it rides in directly, unlike `text`/`context`
// which only ever reach a KV JSON value or an email body) — never trust it
// as a path segment unsanitized.
export function sanitizeKeySegment(value) {
  if (typeof value !== "string") return "unknown";
  const sanitized = value
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
  return sanitized || "unknown";
}

const AUDIO_EXTENSIONS = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
};

export function contentTypeToExtension(contentType) {
  if (typeof contentType !== "string") return "bin";
  // A real Content-Type header carries codec parameters the browser's own
  // MediaRecorder sets by default (e.g. "audio/webm;codecs=opus") — bug
  // caught by code review: matching the full string verbatim meant every
  // real Android TV submission (the one actual caller) missed every entry
  // below and silently fell back to a meaningless ".bin" extension, even
  // though the audio itself still stored/played fine via the preserved
  // httpMetadata.contentType. Strip any ";params" before matching.
  const mimeType = contentType.split(";")[0].trim().toLowerCase();
  return AUDIO_EXTENSIONS[mimeType] ?? "bin";
}

export function buildAudioObjectKey({ platform, id, contentType }) {
  return `${sanitizeKeySegment(platform)}/${id}.${contentTypeToExtension(contentType)}`;
}

export function buildAudioUrl(baseUrl, r2Key) {
  return `${baseUrl.replace(/\/+$/, "")}/${r2Key}`;
}

// Builds the exact record persisted in FEEDBACK_RECORDS and later read back
// by the retention sweep — only ever carries the fields actually given it
// (JSON.stringify drops `undefined` values on its own, but omitting them
// here too keeps a plain assert.deepEqual on the object meaningful in tests).
export function buildSubmissionRecord({ id, createdAt, platform, context, text, contactEmail, r2Key }) {
  const record = { id, createdAt, platform, context };
  if (text !== undefined) record.text = text;
  if (contactEmail !== undefined) record.contactEmail = contactEmail;
  if (r2Key !== undefined) record.r2Key = r2Key;
  return record;
}

export function buildEmailNotification({ from, to, record, audioUrl }) {
  const subject = `New viewer feedback (${record.platform})`;
  const lines = [`Platform: ${record.platform}`, `Context: ${record.context}`];
  if (record.contactEmail) lines.push(`Reply-to: ${record.contactEmail}`);
  lines.push("");
  if (record.r2Key) {
    lines.push(`Voice note: ${audioUrl}`);
  } else {
    lines.push("Message:", record.text);
  }
  return { from, to, subject, text: lines.join("\n") };
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function isExpired(createdAtIso, now, retentionDays) {
  const ageMs = now.getTime() - new Date(createdAtIso).getTime();
  return ageMs > retentionDays * MS_PER_DAY;
}

export async function getSubmissionCount(kv, key) {
  const current = await kv.get(key);
  return current === null ? 0 : parseInt(current, 10);
}

export async function incrementSubmissionCount(kv, key) {
  const count = await getSubmissionCount(kv, key);
  await kv.put(key, String(count + 1));
}

const RETENTION_DAYS = 90;

// Sweeps every record in FEEDBACK_RECORDS, deleting any older than the
// retention window — along with its R2 audio object, if it has one — so a
// Voice note's audio and a text submission's optional contactEmail both age
// out together. Run from the Worker's own Cron Trigger (see wrangler config),
// not an R2 lifecycle rule, so the retention policy itself is committed code
// rather than dashboard-only configuration.
export async function sweepExpiredSubmissions(recordsKv, audioR2, now, retentionDays = RETENTION_DAYS) {
  let cursor;
  do {
    const page = await recordsKv.list(cursor ? { cursor } : {});
    for (const { name } of page.keys) {
      const raw = await recordsKv.get(name);
      if (raw === null) continue;

      const record = JSON.parse(raw);
      if (!isExpired(record.createdAt, now, retentionDays)) continue;

      if (record.r2Key) await audioR2.delete(record.r2Key);
      await recordsKv.delete(name);
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
}

const MAX_SUBMISSIONS_PER_DAY = 5;

function getClientIp(request) {
  // Cloudflare's edge always sets this on real traffic; the fallback only
  // matters for a request that somehow reaches `fetch()` without it (never
  // true in production, occasionally true in a hand-built test request).
  return request.headers.get("CF-Connecting-IP") || "unknown";
}

// A JSON POST isn't a CORS "simple request" (nor is a POST with a custom
// Content-Type for the audio upload), so the browser sends an OPTIONS
// preflight first — mirrors watch-counter.js's exact corsHeaders/emptyResponse
// pair, including returning the identical empty response on every outcome.
function corsHeaders(allowedOrigin) {
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "POST",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function emptyResponse(allowedOrigin) {
  return new Response(null, { status: 204, headers: corsHeaders(allowedOrigin) });
}

// The only non-pure, untested glue in this file — same convention as
// watch-counter.js's own fetch-handling wrapper. `env.fetchImpl` is a pure
// testing seam (defaults to the real global `fetch`); production always
// takes the default branch and genuinely calls the Resend HTTP API.
async function sendFeedbackEmail(env, email) {
  const fetchImpl = env.fetchImpl || fetch;
  await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(email),
  });
}

async function handleTextSubmission(request, env) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return;
  }

  const rlKey = rateLimitKey(getClientIp(request), new Date());
  const submissionCountToday = await getSubmissionCount(env.RATE_LIMITS, rlKey);

  const accepted = shouldAcceptTextSubmission({
    origin: request.headers.get("Origin"),
    allowedOrigin: env.ALLOWED_ORIGIN,
    payload,
    submissionCountToday,
    maxPerDay: MAX_SUBMISSIONS_PER_DAY,
  });
  if (!accepted) return;

  await incrementSubmissionCount(env.RATE_LIMITS, rlKey);

  const record = buildSubmissionRecord({
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    platform: payload.platform,
    context: payload.context,
    text: payload.text,
    contactEmail: payload.contactEmail,
  });
  await env.FEEDBACK_RECORDS.put(record.id, JSON.stringify(record));

  await sendFeedbackEmail(
    env,
    buildEmailNotification({ from: env.FEEDBACK_FROM_EMAIL, to: env.MAINTAINER_EMAIL, record }),
  );
}

async function handleAudioSubmission(request, env, url) {
  const platform = url.searchParams.get("platform");
  const context = url.searchParams.get("context");
  const contentType = request.headers.get("Content-Type");

  const rlKey = rateLimitKey(getClientIp(request), new Date());
  const submissionCountToday = await getSubmissionCount(env.RATE_LIMITS, rlKey);

  const accepted = shouldAcceptAudioSubmission({
    origin: request.headers.get("Origin"),
    allowedOrigin: env.ALLOWED_ORIGIN,
    meta: { platform, context },
    contentType,
    submissionCountToday,
    maxPerDay: MAX_SUBMISSIONS_PER_DAY,
  });
  if (!accepted) return;

  await incrementSubmissionCount(env.RATE_LIMITS, rlKey);

  const id = crypto.randomUUID();
  const r2Key = buildAudioObjectKey({ platform, id, contentType });
  const audioBytes = await request.arrayBuffer();
  await env.FEEDBACK_AUDIO.put(r2Key, audioBytes, { httpMetadata: { contentType } });

  const record = buildSubmissionRecord({ id, createdAt: new Date().toISOString(), platform, context, r2Key });
  await env.FEEDBACK_RECORDS.put(record.id, JSON.stringify(record));

  const audioUrl = buildAudioUrl(env.AUDIO_PUBLIC_BASE_URL, r2Key);
  await sendFeedbackEmail(
    env,
    buildEmailNotification({ from: env.FEEDBACK_FROM_EMAIL, to: env.MAINTAINER_EMAIL, record, audioUrl }),
  );
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS" || request.method !== "POST") {
      return emptyResponse(env.ALLOWED_ORIGIN);
    }

    const url = new URL(request.url);
    try {
      if (url.pathname === "/feedback/audio") {
        await handleAudioSubmission(request, env, url);
      } else if (url.pathname === "/feedback") {
        await handleTextSubmission(request, env);
      }
    } catch {
      // Falls through to the same empty response as every other outcome —
      // no error detail that would help a prober distinguish failure modes.
    }

    return emptyResponse(env.ALLOWED_ORIGIN);
  },

  async scheduled(event, env) {
    await sweepExpiredSubmissions(env.FEEDBACK_RECORDS, env.FEEDBACK_AUDIO, new Date());
  },
};

// Cloudflare Worker that receives an anonymous per-channel, per-platform
// "watch" beacon from the app and writes it as an event to a Workers
// Analytics Engine dataset — ticket #114/#115, part of #113, migrated off
// Workers KV onto Analytics Engine and given a platform dimension by
// ADR-0027/ticket #232. The only legitimate caller is the app itself, never
// a human, so every outcome (accepted or rejected) returns the same empty
// response: a prober hitting this endpoint directly can't tell a bad Origin
// from an unknown channel/platform from success.
//
// No more read-before-write: Analytics Engine timestamps every
// writeDataPoint() call itself, so there's no week key to derive here
// anymore — curation/export_weekly_snapshot.py queries by timestamp range
// instead, labeling its own output by the same ISO-8601 week convention the
// old KV-era snapshots used, for continuity.
import { KNOWN_CHANNELS } from "./channels.generated.js";

// A fixed allow-list, mirroring isKnownChannel's shape — "web" (the regular
// site) or "tv" (the Android TV app, docs/androidtv.html -> tv-player.js).
export const KNOWN_PLATFORMS = ["web", "tv"];

export function isAllowedOrigin(origin, allowedOrigin) {
  return origin === allowedOrigin;
}

export function isKnownChannel(channelId, knownChannels) {
  return knownChannels.includes(channelId);
}

export function isKnownPlatform(platform, knownPlatforms) {
  return knownPlatforms.includes(platform);
}

// Ticket #233 (part of spec #231, ADR-0027): the TV app health signal's own
// small fixed allow-list, mirroring isKnownChannel's shape. Kept in this
// module (not channels.generated.js) since it isn't derived from
// channels.yaml — it's a fixed, closed set of two failure types defined by
// docs/tv-health.js, never regenerated.
export const KNOWN_FAILURE_TYPES = ["webview_load", "js_error"];

export function isKnownFailureType(failureType) {
  return KNOWN_FAILURE_TYPES.includes(failureType);
}

// The Analytics Engine data point for one watch: the channel doubles as the
// sampling index (so, under load, Analytics Engine's sampling distributes
// across channels rather than favoring whichever channel happens to come
// first) and is repeated as a blob alongside platform so both are queryable
// dimensions (blob1 = channel, blob2 = platform). doubles carries a bare `1`
// per event so the export script can weight by `_sample_interval` the same
// way any other Analytics Engine count aggregates under sampling.
export function watchDataPoint(channelId, platform) {
  return { indexes: [channelId], blobs: [channelId, platform], doubles: [1] };
}

// The Analytics Engine data point for one TV app health event: failureType
// doubles as the sampling index, same reasoning as watchDataPoint's channel
// index, and is repeated as the sole blob — no stack trace, device
// identifier, or session/user identifier of any kind, per ADR-0027/
// GLOSSARY.md's "TV app health signal" entry.
export function healthDataPoint(failureType) {
  return { indexes: [failureType], blobs: [failureType] };
}

export function shouldAcceptWatch({ origin, channelId, platform, allowedOrigin, knownChannels, knownPlatforms }) {
  return (
    isAllowedOrigin(origin, allowedOrigin) &&
    isKnownChannel(channelId, knownChannels) &&
    isKnownPlatform(platform, knownPlatforms)
  );
}

// Ticket #233's own acceptance check, mirroring shouldAcceptWatch's shape —
// a separate function (not a shared one with knownChannels swapped in) since
// the two payload shapes are validated against conceptually distinct
// allow-lists that happen to look similar, not the same list reused.
export function shouldAcceptHealth({ origin, failureType, allowedOrigin }) {
  return isAllowedOrigin(origin, allowedOrigin) && isKnownFailureType(failureType);
}

// Fire-and-forget, deliberately not awaited: Analytics Engine's
// writeDataPoint() "returns immediately" and the Workers runtime keeps the
// write alive in the background on its own, unlike the old KV
// read-modify-write this replaces.
export function recordWatch(analytics, channelId, platform) {
  analytics.writeDataPoint(watchDataPoint(channelId, platform));
}

// Ticket #233 (part of spec #231, ADR-0027): writes one TV app health event
// to its own Analytics Engine dataset — isolated from viewership's own
// Analytics Engine dataset (ticket #232) so a spike in error volume can
// never compete with or suppress viewership writes. No read-before-write,
// unlike recordWatch: Analytics Engine aggregates at query time, not write
// time (see curation/export_tv_health_snapshot.py).
export function recordHealthEvent(analyticsEngine, failureType) {
  analyticsEngine.writeDataPoint(healthDataPoint(failureType));
}

// A JSON POST isn't a CORS "simple request", so the browser sends an OPTIONS
// preflight first; without a matching Access-Control-Allow-Origin here, the
// browser blocks the real POST before it ever reaches the checks below.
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

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS" || request.method !== "POST") {
      return emptyResponse(env.ALLOWED_ORIGIN);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return emptyResponse(env.ALLOWED_ORIGIN);
    }

    const origin = request.headers.get("Origin");

    // Two accepted payload shapes, same Worker/deployment, routed by the
    // presence of `event: "tv_health"` (ticket #233, part of #231) — the
    // original viewership payload (`{channel, platform}`) has no `event`
    // field at all, so an absent/mismatched `event` always falls through to
    // the pre-existing viewership path below rather than needing its own
    // explicit tag.
    if (body?.event === "tv_health") {
      const accepted = shouldAcceptHealth({
        origin,
        failureType: body.failureType,
        allowedOrigin: env.ALLOWED_ORIGIN,
      });

      if (accepted) {
        recordHealthEvent(env.TV_HEALTH, body.failureType);
      }

      return emptyResponse(env.ALLOWED_ORIGIN);
    }

    const { channel, platform } = body ?? {};
    const accepted = shouldAcceptWatch({
      origin,
      channelId: channel,
      platform,
      allowedOrigin: env.ALLOWED_ORIGIN,
      knownChannels: KNOWN_CHANNELS,
      knownPlatforms: KNOWN_PLATFORMS,
    });

    if (accepted) {
      recordWatch(env.VIEWERSHIP_ANALYTICS, channel, platform);
    }

    return emptyResponse(env.ALLOWED_ORIGIN);
  },
};

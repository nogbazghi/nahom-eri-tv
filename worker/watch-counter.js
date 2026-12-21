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

export function shouldAcceptWatch({ origin, channelId, platform, allowedOrigin, knownChannels, knownPlatforms }) {
  return (
    isAllowedOrigin(origin, allowedOrigin) &&
    isKnownChannel(channelId, knownChannels) &&
    isKnownPlatform(platform, knownPlatforms)
  );
}

// Fire-and-forget, deliberately not awaited: Analytics Engine's
// writeDataPoint() "returns immediately" and the Workers runtime keeps the
// write alive in the background on its own, unlike the old KV
// read-modify-write this replaces.
export function recordWatch(analytics, channelId, platform) {
  analytics.writeDataPoint(watchDataPoint(channelId, platform));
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

    let channel, platform;
    try {
      ({ channel, platform } = await request.json());
    } catch {
      return emptyResponse(env.ALLOWED_ORIGIN);
    }

    const accepted = shouldAcceptWatch({
      origin: request.headers.get("Origin"),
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

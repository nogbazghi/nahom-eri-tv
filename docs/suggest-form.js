// Pure logic for the suggest-a-video form (ticket #258, part of #255): a
// client-side "does this look like a YouTube link" shape check (so a
// malformed URL never even reaches the Worker — see suggest-channel.js's
// matching server-side extractYouTubeVideoId, duplicated here deliberately
// rather than shared, since this runs in the browser and that runs in the
// Worker, two separate deployables), mapping the Worker's response status
// to one of its three documented outcomes, and shaping the request payload.
// No DOM/fetch access — mirrors ios-install-hint.js/viewership.js — so this
// is both <script type="module">-loadable by the browser (via
// suggest-form-ui.js) and import-able directly by node --test.

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function looksLikeYouTubeUrl(url) {
  if (typeof url !== "string" || url === "") return false;

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  const host = parsed.hostname.replace(/^www\.|^m\./, "");

  if (host === "youtu.be") {
    return VIDEO_ID_RE.test(parsed.pathname.slice(1));
  }

  if (host === "youtube.com") {
    if (parsed.pathname === "/watch") {
      const id = parsed.searchParams.get("v");
      return Boolean(id) && VIDEO_ID_RE.test(id);
    }
    return /^\/shorts\/[A-Za-z0-9_-]{11}$/.test(parsed.pathname);
  }

  return false;
}

// Matches worker/suggest-channel.js's three documented response shapes
// (spec #255): 200 success (covers a real submission plus every silently-
// opaque case — honeypot, bad origin, rate-limited, deduped), 400 the
// distinct malformed-URL validation error, anything else a genuine backend
// failure.
export function decideSuggestionOutcome(status) {
  if (status === 200) return "success";
  if (status === 400) return "invalid_url";
  return "error";
}

export function buildSuggestionPayload({ channelKey, videoUrl, note, honeypot }) {
  return {
    channelKey,
    videoUrl: videoUrl.trim(),
    note: (note || "").trim(),
    honeypot,
  };
}

// Cloudflare Worker route that lets an anonymous visitor suggest a YouTube
// video for an existing Channel (ticket #257, part of #255). Creates a
// GitHub Issue via a repo-scoped token held server-side (ADR-0027) — never
// validated or merged automatically.

import { isAllowedOrigin } from "./watch-counter.js";

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function extractYouTubeVideoId(url) {
  if (typeof url !== "string" || url === "") return null;

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  const host = parsed.hostname.replace(/^www\.|^m\./, "");

  if (host === "youtu.be") {
    const id = parsed.pathname.slice(1);
    return VIDEO_ID_RE.test(id) ? id : null;
  }

  if (host === "youtube.com") {
    if (parsed.pathname === "/watch") {
      const id = parsed.searchParams.get("v");
      return id && VIDEO_ID_RE.test(id) ? id : null;
    }
    const shortsMatch = parsed.pathname.match(/^\/shorts\/([A-Za-z0-9_-]{11})$/);
    if (shortsMatch) return shortsMatch[1];
  }

  return null;
}

export function isHoneypotFilled(honeypot) {
  return typeof honeypot === "string" && honeypot.length > 0;
}

export const RATE_LIMIT_MAX_PER_HOUR = 5;
const RATE_LIMIT_TTL_SECONDS = 2 * 60 * 60;

export function rateLimitKvKey(ip, date) {
  return `ratelimit:${ip}:${date.toISOString().slice(0, 13)}`;
}

export async function recordAndCheckRateLimit(kv, ip, date, max = RATE_LIMIT_MAX_PER_HOUR) {
  const key = rateLimitKvKey(ip, date);
  const current = await kv.get(key);
  const count = current === null ? 0 : parseInt(current, 10);
  if (count >= max) return true;
  await kv.put(key, String(count + 1), { expirationTtl: RATE_LIMIT_TTL_SECONDS });
  return false;
}

export const DEDUP_TTL_SECONDS = 30 * 24 * 60 * 60;

export function dedupKvKey(videoId) {
  return `suggested:${videoId}`;
}

export async function recordAndCheckDuplicate(kv, videoId) {
  const key = dedupKvKey(videoId);
  const existing = await kv.get(key);
  if (existing !== null) return true;
  await kv.put(key, "1", { expirationTtl: DEDUP_TTL_SECONDS });
  return false;
}

export function buildIssueTitle({ channelKey, videoId }) {
  return `Suggestion: ${channelKey} — ${videoId}`;
}

export function buildIssueBody({ channelKey, videoUrl, note }) {
  return [
    "## Suggested video",
    "",
    `- Channel: \`${channelKey}\``,
    `- Video: ${videoUrl}`,
    `- Note: ${note ? note : "_none_"}`,
    "",
    "Raw public submission — not yet validated. See [ADR-0027](../docs/adr/0027-suggestions-land-as-github-issues-via-server-held-worker-token.md) and `GLOSSARY.md`'s **Suggestion** entry.",
  ].join("\n");
}

const GITHUB_API = "https://api.github.com";

async function githubRequest(fetchImpl, token, method, path, body) {
  const response = await fetchImpl(`${GITHUB_API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "nahom-eri-tv-suggestion-worker",
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  return { ok: response.ok, status: response.status, data };
}

export async function createGitHubIssue({ fetchImpl, repo, token, title, body, labels }) {
  const result = await githubRequest(fetchImpl, token, "POST", `/repos/${repo}/issues`, { title, body, labels });
  if (!result.ok) {
    return { ok: false, error: `GitHub API returned ${result.status}: ${JSON.stringify(result.data)}` };
  }
  return { ok: true, issueNumber: result.data.number };
}

const HEALTH_ISSUE_TITLE = "Suggestion endpoint health";
const NEEDS_TRIAGE_LABEL = "needs-triage";

export function findMatchingIssue(issues, title) {
  return issues.find((issue) => issue.title === title) ?? null;
}

export function decideFailureReport({ alreadyLabeledNeedsTriage, detail }) {
  return {
    shouldAddLabel: !alreadyLabeledNeedsTriage,
    commentBody: `❌ Suggestion endpoint failed to create an issue.\n\n${detail}`,
  };
}

async function findOrCreateHealthIssue(fetchImpl, repo, token) {
  const query = `repo:${repo} type:issue in:title "${HEALTH_ISSUE_TITLE}"`;
  const search = await githubRequest(fetchImpl, token, "GET", `/search/issues?q=${encodeURIComponent(query)}`);
  const existing = findMatchingIssue(search.data?.items ?? [], HEALTH_ISSUE_TITLE);
  if (existing) {
    return { number: existing.number, labels: (existing.labels ?? []).map((label) => label.name) };
  }

  const created = await githubRequest(fetchImpl, token, "POST", `/repos/${repo}/issues`, {
    title: HEALTH_ISSUE_TITLE,
    body: "Standing issue for automated run reports. One comment per failure; never closed by automation.",
  });
  return { number: created.data.number, labels: [] };
}

export async function reportEndpointFailure({ fetchImpl, repo, token, detail }) {
  const issue = await findOrCreateHealthIssue(fetchImpl, repo, token);
  const decision = decideFailureReport({
    alreadyLabeledNeedsTriage: issue.labels.includes(NEEDS_TRIAGE_LABEL),
    detail,
  });
  await githubRequest(fetchImpl, token, "POST", `/repos/${repo}/issues/${issue.number}/comments`, {
    body: decision.commentBody,
  });
  if (decision.shouldAddLabel) {
    await githubRequest(fetchImpl, token, "POST", `/repos/${repo}/issues/${issue.number}/labels`, {
      labels: [NEEDS_TRIAGE_LABEL],
    });
  }
}

function corsHeaders(allowedOrigin) {
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "POST",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function jsonResponse(status, body, allowedOrigin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(allowedOrigin) },
  });
}

function genericSuccessResponse(allowedOrigin) {
  return jsonResponse(200, { status: "received" }, allowedOrigin);
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(env.ALLOWED_ORIGIN) });
    }
    if (request.method !== "POST") {
      return genericSuccessResponse(env.ALLOWED_ORIGIN);
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      return genericSuccessResponse(env.ALLOWED_ORIGIN);
    }

    if (!isAllowedOrigin(request.headers.get("Origin"), env.ALLOWED_ORIGIN)) {
      return genericSuccessResponse(env.ALLOWED_ORIGIN);
    }
    if (isHoneypotFilled(payload.honeypot)) {
      return genericSuccessResponse(env.ALLOWED_ORIGIN);
    }
    if (typeof payload.channelKey !== "string" || payload.channelKey === "") {
      return genericSuccessResponse(env.ALLOWED_ORIGIN);
    }

    const videoId = extractYouTubeVideoId(payload.videoUrl);
    if (!videoId) {
      return jsonResponse(400, { status: "invalid_url" }, env.ALLOWED_ORIGIN);
    }

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (await recordAndCheckRateLimit(env.SUGGESTIONS, ip, new Date())) {
      return genericSuccessResponse(env.ALLOWED_ORIGIN);
    }
    if (await recordAndCheckDuplicate(env.SUGGESTIONS, videoId)) {
      return genericSuccessResponse(env.ALLOWED_ORIGIN);
    }

    const fetchImpl = env.fetchImpl || fetch;
    const result = await createGitHubIssue({
      fetchImpl,
      repo: env.GITHUB_REPO,
      token: env.GITHUB_TOKEN,
      title: buildIssueTitle({ channelKey: payload.channelKey, videoId }),
      body: buildIssueBody({ channelKey: payload.channelKey, videoUrl: payload.videoUrl, note: payload.note }),
      labels: ["needs-triage", "public-submission"],
    });

    if (!result.ok) {
      await reportEndpointFailure({
        fetchImpl,
        repo: env.GITHUB_REPO,
        token: env.GITHUB_TOKEN,
        detail: `Failed to create a Suggestion issue: ${result.error}`,
      });
      return jsonResponse(502, { status: "error" }, env.ALLOWED_ORIGIN);
    }

    return genericSuccessResponse(env.ALLOWED_ORIGIN);
  },
};

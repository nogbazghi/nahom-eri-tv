"""Promotes a public Suggestion (tickets #257/#258, part of spec #255) into
the normal curation review flow.

Run manually by a maintainer against one Suggestion issue — never
automated (spec #255's Further Notes: promotion stays a manual local
script run, deliberately, since it's rare and judgment-heavy unlike the
scheduled discovery run). Checks the suggested video against
blocklist.yaml and the target channel's already-stored videos before
running it through the exact same validate_record() every automated
candidate is held to. On pass, merges the new video into
docs/data/videos.json locally (the same way discover.py/kebire_channel.py
do for a full channel run — see compute_videos_json_update's docstring
for why this, not curation/.pending/, is what actually makes a promotion
visible to anything) and records it in curation/.pending/<channel_key>.json
as an audit trail. Committing, pushing, and opening/updating a PR for
that change stays a manual step the maintainer does afterward — the same
human-reviewed-PR gate every other Addition already goes through
(ARCHITECTURE.md). Never auto-closes the issue; never auto-merges.

`channel_key` (a channels.yaml key, e.g. "history_aes") is a required
argument the maintainer supplies by hand: a Suggestion issue only names a
Channel's display_name (e.g. "History"), since GLOSSARY.md's "Active
channel"/spec #255's Q7 deliberately scope the suggestion form's picker to
display_names, not raw channels.yaml keys — a display_name fed by more
than one source has no single "right" key the script could infer, so a
human decides which source the suggestion actually belongs to.

Usage:
    export YOUTUBE_API_KEY=...
    python promote_suggestion.py <issue-number> <channel_key>
"""

import datetime
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))

import pipeline  # noqa: E402

BLOCKLIST_FILE = Path(__file__).resolve().parent / "blocklist.yaml"

VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
VIDEO_LINE_RE = re.compile(r"^- Video: (.+)$", re.MULTILINE)
NOTE_LINE_RE = re.compile(r"^- Note: (.+)$", re.MULTILINE)


def extract_youtube_video_id(url):
    """Pure. Same shape-check worker/suggest-channel.js's
    extractYouTubeVideoId and docs/suggest-form.js's looksLikeYouTubeUrl
    perform, ported to Python — duplicated deliberately rather than
    shared, since this runs in a third, separate deployable (a
    maintainer's local machine, not the Worker or the browser)."""
    if not url:
        return None
    parsed = urlparse(url)
    host = re.sub(r"^www\.|^m\.", "", parsed.netloc)

    if host == "youtu.be":
        candidate = parsed.path.lstrip("/")
        return candidate if VIDEO_ID_RE.match(candidate) else None

    if host == "youtube.com":
        if parsed.path == "/watch":
            candidate = parse_qs(parsed.query).get("v", [None])[0]
            return candidate if candidate and VIDEO_ID_RE.match(candidate) else None
        shorts_match = re.match(r"^/shorts/([A-Za-z0-9_-]{11})$", parsed.path)
        if shorts_match:
            return shorts_match.group(1)

    return None


def parse_suggestion_issue_body(body):
    """Pure. Extracts {"video_url": str, "note": str} from a Suggestion
    issue's body, in the exact markdown shape worker/suggest-channel.js's
    buildIssueBody() writes (see GLOSSARY.md's Suggestion entry). `note`
    is "" when the issue shows the "_none_" placeholder (no note given)."""
    video_match = VIDEO_LINE_RE.search(body)
    if not video_match:
        raise ValueError("Could not find a '- Video: <url>' line in the issue body")

    note_match = NOTE_LINE_RE.search(body)
    note = note_match.group(1).strip() if note_match else ""
    if note == "_none_":
        note = ""
    return {"video_url": video_match.group(1).strip(), "note": note}


def build_addition_from_suggestion(video_id, record, *, display_name, channel_key, note, now):
    """Pure. Same Addition shape pipeline.compute_run() builds for an
    automated candidate (see GLOSSARY.md's Addition entry), so a promoted
    Suggestion is indistinguishable from one once it's written."""
    return {
        "id": video_id,
        "title": record["title"],
        "channel": record["channel"],
        "language": "",
        "city": "",
        "tags": [],
        "published": record["published"],
        "duration": record["duration"],
        "channels": [display_name],
        "source": channel_key,
        "notes": note,
        "lastValidated": now,
    }


def compute_promotion(
    video_id,
    *,
    channel_key,
    display_name,
    rules,
    blocked_ids,
    present_ids,
    note,
    api_key,
    now,
    fetch_fn=pipeline.fetch_video_metadata,
):
    """Mostly-pure core: the only I/O is fetch_fn's single videos.list
    call, injectable for testing and skipped entirely for a blocklisted or
    already-present video (mirroring pipeline.compute_run's own
    skip-the-fetch-when-blocklisted optimization — no API cost for a video
    that was never going to be fetched for real).

    Returns {"outcome", "detail", "addition"}: outcome is one of
    "blocklisted", "already_present", "invalid", "valid"; detail is
    validate_record's reason string for "invalid", else None; addition is
    the Addition-shaped record when outcome == "valid", else None.
    """
    if video_id in blocked_ids:
        return {"outcome": "blocklisted", "detail": None, "addition": None}
    if video_id in present_ids:
        return {"outcome": "already_present", "detail": None, "addition": None}

    metadata = fetch_fn([video_id], api_key)
    record = metadata.get(video_id, {"missing": True})
    ok, reason = pipeline.validate_record(record, rules)
    if not ok:
        return {"outcome": "invalid", "detail": reason, "addition": None}

    addition = build_addition_from_suggestion(
        video_id, record, display_name=display_name, channel_key=channel_key, note=note, now=now
    )
    return {"outcome": "valid", "detail": None, "addition": addition}


def comment_for_outcome(outcome, *, detail, channel_key):
    """Pure. The comment posted back to the Suggestion issue for each
    outcome — ticket #259's "comments the reason"/"comments the specific
    reason" requirement. Never includes language about closing the issue:
    this script never closes one itself (spec #255's Further Notes)."""
    if outcome == "blocklisted":
        return (
            "⛔ This video is on the blocklist — not promoted. "
            "If that was a mistake, remove its entry from `blocklist.yaml` and re-run."
        )
    if outcome == "already_present":
        return f"ℹ️ This video is already present in `{channel_key}`'s lineup — not promoted (no duplicate created)."
    if outcome == "invalid":
        return (
            f"❌ Failed validation: {detail}. Not promoted — "
            "a maintainer can still add it by hand if this reason doesn't actually apply."
        )
    return (
        f"✅ Validated and merged into `docs/data/videos.json` locally (and recorded in "
        f"`curation/.pending/{channel_key}.json` as an audit trail) — not yet on any branch. "
        "Commit this change, push it (a new branch, or the existing review branch if one is "
        "already open), and open/update a PR the same way the automated pipeline does, so it "
        "surfaces in the Curation review dashboard. This issue is not closed automatically."
    )


def compute_videos_json_update(existing_data, addition, *, display_name, channel_key, is_default):
    """Pure — no I/O. Merges `addition` into channel_key's slice of
    docs/data/videos.json, via pipeline.write_channel_result — the same
    mechanism discover.py/kebire_channel.py use for a full channel run.
    This promotion only ever adds one video, so the rest of that slice is
    exactly whatever videos_for_channel already returns, untouched.

    Getting the new video into docs/data/videos.json is what actually
    makes it visible: GLOSSARY.md's "Addition" entry and
    docs/curation-review-data.js's computeAdditions() both confirm the
    Curation review dashboard diffs this file (standing branch vs. main)
    — it never reads curation/.pending/<channel>.json, which is gitignored
    and only ever consumed within the same CI run that writes it (see
    curation/ARCHITECTURE.md's "End-to-end data flow"). Writing only to
    .pending/ here would be a dead-end write: correct shape, no path to
    ever being read back by anything.
    """
    current = pipeline.videos_for_channel(existing_data, display_name=display_name, source=channel_key)
    final_videos = current + [addition]
    return pipeline.write_channel_result(
        existing_data,
        display_name=display_name,
        source=channel_key,
        final_videos=final_videos,
        is_default=is_default,
    )


def merge_addition_into_pending(channel_key, addition, pending_dir=None):
    """I/O. An audit-trail record only — see compute_videos_json_update's
    docstring for why this alone doesn't make a promotion visible
    anywhere. Merges `addition` into channel_key's existing
    curation/.pending/<channel_key>.json (if any) — same shape/location
    pipeline.write_run_summary() produces for the automated pipeline —
    rather than overwriting other additions/removals an in-progress
    automated run may already have staged there. Dedups by id:
    re-promoting the same video replaces its existing pending entry
    rather than duplicating it. `pending_dir` is injectable for testing
    (defaults to pipeline.PENDING_DIR)."""
    target_dir = Path(pending_dir) if pending_dir is not None else pipeline.PENDING_DIR
    target_dir.mkdir(parents=True, exist_ok=True)
    path = target_dir / f"{channel_key}.json"

    if path.exists():
        with path.open() as f:
            summary = json.load(f)
    else:
        summary = {"channel": channel_key, "additions": [], "removals": []}

    additions = [a for a in summary.get("additions", []) if a["id"] != addition["id"]]
    additions.append(addition)
    summary["additions"] = additions

    with path.open("w") as f:
        json.dump(summary, f, indent=2)
        f.write("\n")


def _run_gh(args):
    result = subprocess.run(["gh", *args], capture_output=True, text=True, check=True)
    return result.stdout


def promote_suggestion(issue_number, channel_key, *, api_key):
    """I/O. The full flow: read the issue, check
    blocklist/already-present/validate_record, merge into docs/data/videos.json
    and curation/.pending/<channel_key>.json on pass, comment the outcome
    either way. Untested glue, same role as discover.py/kebire_channel.py's
    main() — compute_promotion/compute_videos_json_update above are where
    the actual logic is covered."""
    body = json.loads(_run_gh(["issue", "view", str(issue_number), "--json", "body"]))["body"]
    parsed = parse_suggestion_issue_body(body)

    video_id = extract_youtube_video_id(parsed["video_url"])
    if not video_id:
        _run_gh(
            [
                "issue",
                "comment",
                str(issue_number),
                "--body",
                f"⚠️ Could not extract a YouTube video id from `{parsed['video_url']}` — not promoted.",
            ]
        )
        return

    channels_config = pipeline.load_channels_config()
    if channel_key not in channels_config:
        _run_gh(
            [
                "issue",
                "comment",
                str(issue_number),
                "--body",
                f"⚠️ `{channel_key}` is not a known channels.yaml key — not promoted.",
            ]
        )
        return

    cfg = channels_config[channel_key]
    display_name = cfg["display_name"]
    rules = pipeline.rules_from_config(cfg)

    blocked_ids = {entry["id"] for entry in pipeline.load_yaml_list(BLOCKLIST_FILE)}
    existing = pipeline.load_existing()
    present_ids = {
        v["id"] for v in pipeline.videos_for_channel(existing, display_name=display_name, source=channel_key)
    }
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()

    result = compute_promotion(
        video_id,
        channel_key=channel_key,
        display_name=display_name,
        rules=rules,
        blocked_ids=blocked_ids,
        present_ids=present_ids,
        note=parsed["note"],
        api_key=api_key,
        now=now,
    )

    if result["outcome"] == "valid":
        merge_addition_into_pending(channel_key, result["addition"])
        updated = compute_videos_json_update(
            existing,
            result["addition"],
            display_name=display_name,
            channel_key=channel_key,
            is_default=cfg.get("is_default", False),
        )
        pipeline.write_output(updated)
        print(
            "docs/data/videos.json updated locally — commit, push, and open/update a PR "
            "for it to surface in the Curation review dashboard (this script doesn't do that part)."
        )

    comment = comment_for_outcome(result["outcome"], detail=result["detail"], channel_key=channel_key)
    _run_gh(["issue", "comment", str(issue_number), "--body", comment])
    print(f"Issue #{issue_number}: {result['outcome']}" + (f" ({result['detail']})" if result["detail"] else ""))


def main():
    if len(sys.argv) != 3:
        sys.exit("Usage: python promote_suggestion.py <issue-number> <channel_key>")

    api_key = os.environ.get("YOUTUBE_API_KEY")
    if not api_key:
        sys.exit("Set YOUTUBE_API_KEY before running this script.")

    promote_suggestion(int(sys.argv[1]), sys.argv[2], api_key=api_key)


if __name__ == "__main__":
    main()

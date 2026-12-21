"""Fetch metadata for the pilot's hand-picked wedding videos.

Reads seed_videos.yaml (hand-picked video IDs plus hand-entered
language/city/channels) and blocklist.yaml (excluded IDs), calls the
YouTube Data API for title/duration/embeddable status, and merges the
result into the "Weddings" channel of ../docs/data/videos.json.

../docs/data/videos.json holds a flat pool of videos (each tagged with
a `channels` array) plus a `schedules` map of one entry per channel
(`scheduleStart`, and `default: true` on exactly one channel). Each
channel's `scheduleStart` is set once, the first time that channel is
generated, and preserved on every later run — this script only ever
replaces the "Weddings"-tagged videos, leaving every other channel's
entries and schedule untouched.

The shared search/validate/merge helpers (parse_duration, YAML loading,
reading/writing docs/data/videos.json, merging one channel's result into
it) live in pipeline.py — discover.py and kebire_channel.py are peers of
this script, not consumers of it.

Usage:
    export YOUTUBE_API_KEY=...
    python fetch_metadata.py
"""

import os
import sys
from pathlib import Path

from pipeline import (
    fetch_video_metadata,
    load_channels_config,
    load_existing,
    load_yaml_list,
    rules_from_config,
    validate_record,
    write_channel_result,
    write_output,
)

ROOT = Path(__file__).resolve().parent.parent
SEED_FILE = ROOT / "curation" / "seed_videos.yaml"
BLOCKLIST_FILE = ROOT / "curation" / "blocklist.yaml"
OUTPUT_FILE = ROOT / "docs" / "data" / "videos.json"

CHANNEL_NAME = "Weddings"
CHANNEL_KEY = "weddings"  # the channels.yaml key this hand-picked seed data maps to
IS_DEFAULT_CHANNEL = True


def select_valid_seeds(seeds, *, blocked_ids, api_data, rules):
    """Pure — no API calls, no I/O.

    Decide which of `seeds` (parsed seed_videos.yaml entries, each a dict
    with at least an "id") pass validation, given already-fetched
    `api_data` (fetch_video_metadata()'s result) and `rules`
    (pipeline.rules_from_config applied to channels.yaml's "weddings"
    entry).

    A blocklisted seed is rejected with reason "blocklisted" before any
    api_data lookup — mirrors pipeline.compute_run's own blocklist
    short-circuit. Every other seed is looked up in api_data (a missing
    key becomes the {"missing": True} sentinel, same as compute_run) and
    run through pipeline.validate_record(record, rules) — the same
    public/embeddable/duration/view_count gate discover.py and
    kebire_channel.py already enforce, replacing this script's old
    hand-rolled found/embeddable-only checks.

    Returns (kept, skipped): kept is a list of (seed, record) pairs that
    passed; skipped is a list of (video_id, reason) pairs that didn't.
    """
    kept = []
    skipped = []
    for seed in seeds:
        video_id = seed["id"]
        if video_id in blocked_ids:
            skipped.append((video_id, "blocklisted"))
            continue
        record = api_data.get(video_id, {"missing": True})
        ok, reason = validate_record(record, rules)
        if ok:
            kept.append((seed, record))
        else:
            skipped.append((video_id, reason))
    return kept, skipped


def main():
    api_key = os.environ.get("YOUTUBE_API_KEY")
    if not api_key:
        sys.exit("Set YOUTUBE_API_KEY before running this script.")

    seeds = load_yaml_list(SEED_FILE)
    if not seeds:
        sys.exit(f"No entries found in {SEED_FILE}. Add a few video IDs first.")

    blocked_ids = {entry["id"] for entry in load_yaml_list(BLOCKLIST_FILE)}

    video_ids = [seed["id"] for seed in seeds if seed["id"] not in blocked_ids]
    api_data = fetch_video_metadata(video_ids, api_key)

    rules = rules_from_config(load_channels_config()[CHANNEL_KEY])
    kept, skipped = select_valid_seeds(
        seeds, blocked_ids=blocked_ids, api_data=api_data, rules=rules
    )

    for video_id, reason in skipped:
        print(f"Warning: {video_id} skipped ({reason}).", file=sys.stderr)

    videos = []
    for seed, record in kept:
        video_id = seed["id"]
        videos.append(
            {
                "id": video_id,
                "title": record["title"],
                "channel": record["channel"],
                "language": seed.get("language", ""),
                "city": seed.get("city", ""),
                "tags": seed.get("tags", []),
                "published": record["published"],
                "duration": record["duration"],
                "channels": seed.get("channels", []),
                "source": CHANNEL_KEY,
                "notes": seed.get("notes", ""),
            }
        )

    existing = load_existing()
    merged = write_channel_result(
        existing,
        display_name=CHANNEL_NAME,
        source=CHANNEL_KEY,
        final_videos=videos,
        is_default=IS_DEFAULT_CHANNEL,
    )
    write_output(merged)

    print(f"Wrote {len(videos)} videos to the '{CHANNEL_NAME}' channel in {OUTPUT_FILE}")


if __name__ == "__main__":
    main()

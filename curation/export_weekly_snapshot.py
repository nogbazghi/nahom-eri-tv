"""Weekly export: reads this week's per-channel, per-platform watch counts
from the Worker's Analytics Engine dataset (ticket #114/#115) and writes a
committed JSON snapshot under curation/viewership/ — never under docs/, so
it's never served as part of the live GitHub Pages site (ticket #116, part
of #113; migrated off the Workers KV REST API onto the Analytics Engine SQL
API, and given a platform dimension, by ADR-0027/ticket #232).

Usage:
    export CF_ACCOUNT_ID=...
    export CF_ANALYTICS_API_TOKEN=...
    python export_weekly_snapshot.py            # from curation/
    python curation/export_weekly_snapshot.py   # from the repo root
"""

import datetime
import json
import os
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import pipeline  # noqa: E402

OUTPUT_DIR = Path(__file__).resolve().parent / "viewership"

ANALYTICS_SQL_URL = "https://api.cloudflare.com/client/v4/accounts/{account_id}/analytics_engine/sql"

# worker/wrangler.toml's analytics_engine_datasets `dataset` name for the
# viewership signal (a distinct dataset from the separate TV app health
# signal's — see ADR-0027's "keep volume fully isolated").
VIEWERSHIP_DATASET = "nahom_eri_tv_viewership"

# The fixed platform allow-list, matching worker/watch-counter.js's
# KNOWN_PLATFORMS — every known channel's snapshot entry always has both
# keys, a platform with zero watches defaulting to 0 (same zero-watch
# behavior the old bare-integer shape had).
PLATFORMS = ("web", "tv")


def iso_week_key(date):
    """The same ISO 8601 (year, week) label the old KV-era snapshots used —
    Python's date.isocalendar() implements the ISO 8601 week-numbering rule
    directly, so this just formats it to "<year>-W<week>" for the output
    filename/`week` field, for continuity with prior weeks' snapshots even
    though the storage backend underneath has changed."""
    year, week, _ = date.isocalendar()
    return f"{year}-W{week:02d}"


def week_start_utc(now):
    """The UTC midnight of the Monday that starts `now`'s ISO week. Workers
    Analytics Engine has no week-keyed row to read the way Workers KV did —
    every data point is just timestamped — so this is the lower bound the
    SQL query filters on instead, scoping the result to "this ISO week"
    exactly the way the old per-week KV key did. `now` must be UTC-aware."""
    monday = now.date() - datetime.timedelta(days=now.isoweekday() - 1)
    return datetime.datetime.combine(monday, datetime.time.min, tzinfo=datetime.timezone.utc)


def build_viewership_sql(week_start):
    """Pure — the Analytics Engine SQL query text grouping this week's watch
    data points by channel and platform. `_sample_interval`-weights the sum
    per Analytics Engine's own documented convention for aggregating a
    sampled dataset (worker/watch-counter.js's watchDataPoint() writes a
    bare `1` as double1 per watch)."""
    timestamp = week_start.strftime("%Y-%m-%d %H:%M:%S")
    return (
        "SELECT blob1 AS channel, blob2 AS platform, "
        "SUM(_sample_interval * double1) AS watches "
        f"FROM {VIEWERSHIP_DATASET} "
        f"WHERE timestamp >= toDateTime('{timestamp}') "
        "GROUP BY channel, platform"
    )


def rows_to_counts(rows):
    """Pure — {(channel, platform): count} from the Analytics Engine SQL
    API's `data` rows (each a dict keyed by the SQL's own column aliases)."""
    return {(row["channel"], row["platform"]): int(row["watches"]) for row in rows}


def build_snapshot(raw_counts, known_channels, week, generated_at, platforms=PLATFORMS):
    """Pure — no API calls, no I/O. Given raw per-(channel, platform) counts
    (as read from Analytics Engine; a channel/platform combo with zero
    watches this week never produced a GROUP BY row at all, so it's simply
    absent from raw_counts) and the full known-channel list (from
    channels.yaml), produces the snapshot JSON content: every known channel
    present with both platforms, defaulting an absent one to 0, sorted for a
    stable diff."""
    channels = {
        channel_id: {platform: raw_counts.get((channel_id, platform), 0) for platform in platforms}
        for channel_id in sorted(known_channels)
    }
    return {"week": week, "generated_at": generated_at, "channels": channels}


def fetch_viewership_counts(week_start, *, account_id, api_token, query_fn):
    """Reads this week's channel/platform counts via query_fn (the real,
    untested query_analytics_engine in production; injectable for testing).
    Returns the {(channel, platform): count} dict build_snapshot expects —
    a channel/platform combo with zero watches is simply absent, same as
    the old per-channel fetch_channel_count's None-when-absent behavior."""
    sql = build_viewership_sql(week_start)
    response = query_fn(sql, account_id=account_id, api_token=api_token)
    return rows_to_counts(response.get("data", []))


def query_analytics_engine(sql, *, account_id, api_token):
    """Thin IO glue, deliberately untested — the real Cloudflare Analytics
    Engine SQL API call itself (same philosophy as pipeline.fetch_video_metadata
    and discover.py's search_videos). The SQL API takes the raw query text as
    the POST body, not a JSON-wrapped payload."""
    url = ANALYTICS_SQL_URL.format(account_id=account_id)
    request = urllib.request.Request(
        url,
        data=sql.encode("utf-8"),
        headers={"Authorization": f"Bearer {api_token}"},
        method="POST",
    )
    with urllib.request.urlopen(request) as response:
        return json.loads(response.read().decode())


def write_snapshot(snapshot, out_dir=OUTPUT_DIR):
    """Writes {out_dir}/{week}.json — never under docs/, so it's never
    served as part of the live GitHub Pages site."""
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"{snapshot['week']}.json"
    with path.open("w") as f:
        json.dump(snapshot, f, indent=2)
        f.write("\n")
    return path


def main():
    account_id = os.environ.get("CF_ACCOUNT_ID")
    api_token = os.environ.get("CF_ANALYTICS_API_TOKEN")
    if not (account_id and api_token):
        sys.exit("Set CF_ACCOUNT_ID and CF_ANALYTICS_API_TOKEN before running this script.")

    # Group by Channel (display_name), matching what the Worker validates
    # and keys by — not by curation source key, which would fragment a
    # single Channel's watches across every source that feeds its lineup
    # (e.g. fenkil/fenkil_diaspora both display as "Fenkil").
    known_channels = pipeline.load_channel_display_names()
    now = datetime.datetime.now(datetime.timezone.utc)
    week = iso_week_key(now)

    raw_counts = fetch_viewership_counts(
        week_start_utc(now),
        account_id=account_id,
        api_token=api_token,
        query_fn=query_analytics_engine,
    )
    snapshot = build_snapshot(raw_counts, known_channels, week, now.isoformat())
    path = write_snapshot(snapshot)
    total = sum(sum(platform_counts.values()) for platform_counts in snapshot["channels"].values())
    print(f"Wrote {path} ({total} total watch(es) across {len(known_channels)} channel(s))")


if __name__ == "__main__":
    main()

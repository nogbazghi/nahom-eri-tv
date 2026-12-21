"""Weekly export: reads this week's TV app health counts (ticket #233, part
of spec #231, ADR-0027) from the Worker's own Analytics Engine dataset and
writes a committed JSON snapshot under curation/tv-health/ — a new, separate
file from curation/viewership/'s own snapshot, and never folded into GitHub
issue #70's curation-pipeline-health reporting (a different domain; see
GLOSSARY.md's "TV app health snapshot" entry).

Mirrors export_weekly_snapshot.py's pure-core/untested-IO-glue split: only
query_tv_health_counts (the real Analytics Engine SQL API call) is
untested IO glue, same philosophy as that script's fetch_channel_count.

Usage:
    export CF_ACCOUNT_ID=...
    export CF_ANALYTICS_API_TOKEN=...
    python export_tv_health_snapshot.py            # from curation/
    python curation/export_tv_health_snapshot.py   # from the repo root
"""

import datetime
import json
import os
import sys
import urllib.request
from pathlib import Path

OUTPUT_DIR = Path(__file__).resolve().parent / "tv-health"

SQL_URL = "https://api.cloudflare.com/client/v4/accounts/{account_id}/analytics_engine/sql"

# Matches wrangler.toml's analytics_engine_datasets.dataset for the TV_HEALTH
# binding (worker/wrangler.toml) — not a secret, just the table name to
# query, so hardcoded rather than read from an env var.
DATASET = "nahom_eri_tv_tv_health"

# The same fixed two-entry allow-list worker/watch-counter.js's
# KNOWN_FAILURE_TYPES validates incoming events against, and docs/tv-health.js
# reports — duplicated here (not shared across the JS/Python boundary)
# since this is a closed, rarely-changing set, same tradeoff this project
# already accepts for watch_count_key mirroring watchCountKey in the sibling
# script.
KNOWN_FAILURE_TYPES = ["webview_load", "js_error"]


def iso_week_key(date):
    """The same ISO 8601 (year, week) key worker/watch-counter.js's
    isoWeekKey() computes — see export_weekly_snapshot.py's identical
    helper for the full reasoning. `date` must be UTC-aware."""
    year, week, _ = date.isocalendar()
    return f"{year}-W{week:02d}"


def week_date_range(week):
    """The [start, end) UTC datetime range covering the ISO week named by
    `week` (e.g. "2026-W47") — Monday 00:00:00 through the following
    Monday 00:00:00, exclusive, matching ISO 8601's own week-start
    convention (the same one isoWeekKey/iso_week_key compute against)."""
    start = datetime.datetime.strptime(f"{week}-1", "%G-W%V-%u").replace(tzinfo=datetime.timezone.utc)
    end = start + datetime.timedelta(days=7)
    return start, end


def build_snapshot(raw_counts, known_failure_types, week, generated_at):
    """Pure — no API calls, no I/O. Given raw per-failure-type counts (as
    read from Analytics Engine; a failure type with zero occurrences this
    week never got a data point written at all, so it's simply absent from
    raw_counts) and the full known-failure-type list, produces the snapshot
    JSON content: every known failure type present, defaulting an absent one
    to 0. Iterates known_failure_types in the order given (not
    alphabetized) — unlike export_weekly_snapshot.py's channel list, this is
    a small fixed two-entry list, not one that grows, so there's no stable-
    diff reason to sort it; the given order (webview_load, js_error) matches
    ADR-0027/the spec's own stated shape."""
    failures = {
        failure_type: raw_counts.get(failure_type, 0) for failure_type in known_failure_types
    }
    return {"week": week, "generated_at": generated_at, "failures": failures}


def fetch_failure_counts(known_failure_types, week, *, account_id, api_token, query_fn):
    """Reads this week's count for every known failure type via query_fn
    (the real, untested query_tv_health_counts in production; injectable
    for testing) in a single grouped call, then narrows the result down to
    known_failure_types only — a failure type query_fn returns that isn't
    in known_failure_types (there currently are none, but mirrors
    export_weekly_snapshot.py's own "drop anything not in the known set"
    guard) is dropped rather than leaking into the snapshot."""
    counts = query_fn(week, account_id=account_id, api_token=api_token)
    return {
        failure_type: count
        for failure_type, count in counts.items()
        if failure_type in known_failure_types
    }


def query_tv_health_counts(week, *, account_id, api_token):
    """Thin IO glue, deliberately untested — the real Analytics Engine SQL
    API call itself (same philosophy as export_weekly_snapshot.py's own
    fetch_channel_count). Returns a dict of {failure_type: count} for
    whichever failure types actually had at least one event this week — a
    failure type with zero occurrences never got a data point written at
    all, so it's simply absent from the result (build_snapshot fills that
    in as 0).

    _sample_interval-weighted SUM is Analytics Engine's own documented
    convention for a statistically-correct count under sampling, not
    something specific to this query."""
    start, end = week_date_range(week)
    sql = (
        f"SELECT blob1 AS failure_type, SUM(_sample_interval) AS count "
        f"FROM {DATASET} "
        f"WHERE timestamp >= toDateTime('{start.strftime('%Y-%m-%d %H:%M:%S')}') "
        f"AND timestamp < toDateTime('{end.strftime('%Y-%m-%d %H:%M:%S')}') "
        f"GROUP BY failure_type"
    )
    url = SQL_URL.format(account_id=account_id)
    request = urllib.request.Request(
        url,
        data=sql.encode("utf-8"),
        headers={"Authorization": f"Bearer {api_token}"},
        method="POST",
    )
    with urllib.request.urlopen(request) as response:
        result = json.loads(response.read().decode())
    return {row["failure_type"]: int(row["count"]) for row in result["data"]}


def write_snapshot(snapshot, out_dir=OUTPUT_DIR):
    """Writes {out_dir}/{week}.json — never under docs/, so it's never
    served as part of the live GitHub Pages site, and never under
    curation/viewership/, so it stays a fully separate file/signal from
    that snapshot (and from GitHub issue #70's curation-pipeline-health
    reporting, a different domain entirely)."""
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

    now = datetime.datetime.now(datetime.timezone.utc)
    week = iso_week_key(now)

    raw_counts = fetch_failure_counts(
        KNOWN_FAILURE_TYPES,
        week,
        account_id=account_id,
        api_token=api_token,
        query_fn=query_tv_health_counts,
    )
    snapshot = build_snapshot(raw_counts, KNOWN_FAILURE_TYPES, week, now.isoformat())
    path = write_snapshot(snapshot)
    total = sum(snapshot["failures"].values())
    print(f"Wrote {path} ({total} total TV app health event(s) across {len(KNOWN_FAILURE_TYPES)} failure type(s))")


if __name__ == "__main__":
    main()

"""Unit tests for export_weekly_snapshot.py's pure snapshot-building logic
(iso_week_key, week_start_utc, rows_to_counts, build_snapshot) and
fetch_viewership_counts against a fake query_fn — no real Cloudflare
Analytics Engine SQL API call, matching the Worker's own test philosophy
(worker/watch-counter.test.js) and this project's existing pipeline.py
pattern (ticket #116, part of #113; migrated to Analytics Engine and given a
platform dimension by ADR-0027, ticket #232).
"""

import datetime
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import export_weekly_snapshot as export  # noqa: E402


def test_iso_week_key_computes_the_iso_8601_week_for_a_date():
    assert export.iso_week_key(datetime.datetime(2026, 11, 18, tzinfo=datetime.timezone.utc)) == "2026-W47"
    assert export.iso_week_key(datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc)) == "2026-W01"


def test_iso_week_key_a_late_december_date_can_belong_to_the_next_years_week_one():
    assert export.iso_week_key(datetime.datetime(2025, 12, 29, tzinfo=datetime.timezone.utc)) == "2026-W01"
    assert export.iso_week_key(datetime.datetime(2018, 12, 31, tzinfo=datetime.timezone.utc)) == "2019-W01"


def test_week_start_utc_returns_the_monday_that_starts_the_given_dates_iso_week():
    # Nov 18 2026 is a Wednesday in ISO week 2026-W47, which started Monday
    # Nov 16 — this is the lower bound the Analytics Engine SQL query uses
    # in place of the old KV key, so a watch recorded any time this week is
    # included regardless of what moment within the week the export runs.
    assert export.week_start_utc(datetime.datetime(2026, 11, 18, 9, 30, tzinfo=datetime.timezone.utc)) == datetime.datetime(
        2026, 11, 16, tzinfo=datetime.timezone.utc
    )


def test_week_start_utc_a_monday_itself_starts_its_own_week():
    assert export.week_start_utc(datetime.datetime(2026, 11, 16, 13, 0, tzinfo=datetime.timezone.utc)) == datetime.datetime(
        2026, 11, 16, tzinfo=datetime.timezone.utc
    )


def test_rows_to_counts_builds_a_channel_and_platform_keyed_dict_from_sql_rows():
    rows = [
        {"channel": "Weddings", "platform": "web", "watches": 5},
        {"channel": "Weddings", "platform": "tv", "watches": 2},
        {"channel": "Comedy", "platform": "web", "watches": 1},
    ]
    assert export.rows_to_counts(rows) == {
        ("Weddings", "web"): 5,
        ("Weddings", "tv"): 2,
        ("Comedy", "web"): 1,
    }


KNOWN_CHANNELS = ["Weddings", "Comedy", "Kebire"]


def test_build_snapshot_records_each_known_channels_count_split_by_platform():
    snapshot = export.build_snapshot(
        {("Weddings", "web"): 5, ("Weddings", "tv"): 1, ("Comedy", "web"): 2},
        KNOWN_CHANNELS,
        "2026-W47",
        "2026-11-18T13:00:00+00:00",
    )
    assert snapshot == {
        "week": "2026-W47",
        "generated_at": "2026-11-18T13:00:00+00:00",
        "channels": {
            "Comedy": {"web": 2, "tv": 0},
            "Kebire": {"web": 0, "tv": 0},
            "Weddings": {"web": 5, "tv": 1},
        },
    }


def test_build_snapshot_defaults_a_platform_absent_from_raw_counts_to_zero():
    # A channel/platform combo with zero watches this week never produced an
    # Analytics Engine row at all (there's nothing to GROUP BY) — it won't
    # appear in raw_counts, but it must still appear in the snapshot as 0.
    snapshot = export.build_snapshot({("Weddings", "web"): 5}, KNOWN_CHANNELS, "2026-W47", "now")
    assert snapshot["channels"]["Weddings"] == {"web": 5, "tv": 0}
    assert snapshot["channels"]["Comedy"] == {"web": 0, "tv": 0}


def test_build_snapshot_drops_a_channel_no_longer_in_known_channels():
    # A channel in raw_counts that isn't in known_channels (e.g. one
    # removed from channels.yaml since) must not leak into the snapshot —
    # it always reflects the current channel set.
    snapshot = export.build_snapshot(
        {("Weddings", "web"): 5, ("RetiredChannel", "web"): 99}, KNOWN_CHANNELS, "2026-W47", "now"
    )
    assert "RetiredChannel" not in snapshot["channels"]


def test_build_snapshot_orders_channels_alphabetically_for_a_stable_diff():
    snapshot = export.build_snapshot({}, ["Kebire", "Comedy", "Weddings"], "2026-W47", "now")
    assert list(snapshot["channels"].keys()) == ["Comedy", "Kebire", "Weddings"]


def fake_query_fn(rows):
    """A fake query_fn stub — plays the role of the real, untested
    query_analytics_engine, so fetch_viewership_counts's orchestration is
    testable without a real Analytics Engine SQL API call. Mirrors the
    AE SQL API's own response shape (a `data` array of row objects)."""

    def query_fn(sql, *, account_id, api_token):
        return {"meta": [], "data": rows, "rows": len(rows)}

    return query_fn


def test_fetch_viewership_counts_reads_rows_via_the_injected_query_function():
    query_fn = fake_query_fn(
        [
            {"channel": "Weddings", "platform": "web", "watches": 5},
            {"channel": "Comedy", "platform": "tv", "watches": 2},
        ]
    )
    counts = export.fetch_viewership_counts(
        datetime.datetime(2026, 11, 16, tzinfo=datetime.timezone.utc),
        account_id="acct",
        api_token="tok",
        query_fn=query_fn,
    )
    assert counts == {("Weddings", "web"): 5, ("Comedy", "tv"): 2}


def test_fetch_viewership_counts_an_empty_result_set_produces_an_empty_dict():
    query_fn = fake_query_fn([])
    counts = export.fetch_viewership_counts(
        datetime.datetime(2026, 11, 16, tzinfo=datetime.timezone.utc),
        account_id="acct",
        api_token="tok",
        query_fn=query_fn,
    )
    assert counts == {}


def test_seeded_counts_produce_a_snapshot_file_with_each_channels_platform_split(tmp_path):
    # End-to-end against a fake Analytics Engine query_fn stub — exercises
    # ticket #232's acceptance criterion without a real Cloudflare API call.
    query_fn = fake_query_fn(
        [
            {"channel": "Weddings", "platform": "web", "watches": 12},
            {"channel": "Weddings", "platform": "tv", "watches": 4},
            {"channel": "Comedy", "platform": "web", "watches": 3},
        ]
    )
    raw_counts = export.fetch_viewership_counts(
        datetime.datetime(2026, 11, 16, tzinfo=datetime.timezone.utc),
        account_id="acct",
        api_token="tok",
        query_fn=query_fn,
    )
    snapshot = export.build_snapshot(raw_counts, KNOWN_CHANNELS, "2026-W47", "2026-11-18T13:00:00+00:00")
    path = export.write_snapshot(snapshot, out_dir=tmp_path)

    assert path == tmp_path / "2026-W47.json"
    written = json.loads(path.read_text())
    assert written == {
        "week": "2026-W47",
        "generated_at": "2026-11-18T13:00:00+00:00",
        "channels": {
            "Comedy": {"web": 3, "tv": 0},
            "Kebire": {"web": 0, "tv": 0},
            "Weddings": {"web": 12, "tv": 4},
        },
    }

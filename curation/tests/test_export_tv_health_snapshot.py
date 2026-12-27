"""Unit tests for export_tv_health_snapshot.py's pure snapshot-building logic
(iso_week_key, week_date_range, build_snapshot) and fetch_failure_counts
against a fake query_fn — no real Cloudflare Analytics Engine API call,
matching worker/watch-counter.test.js's own test philosophy and this
project's existing export_weekly_snapshot.py/test_export_weekly_snapshot.py
pattern (ticket #233, part of spec #231).
"""

import datetime
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import export_tv_health_snapshot as export  # noqa: E402


def test_iso_week_key_computes_the_iso_8601_week_for_a_date():
    assert export.iso_week_key(datetime.datetime(2026, 11, 18, tzinfo=datetime.timezone.utc)) == "2026-W47"
    assert export.iso_week_key(datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc)) == "2026-W01"


def test_week_date_range_spans_monday_to_the_following_monday_utc():
    start, end = export.week_date_range("2026-W47")
    assert start == datetime.datetime(2026, 11, 16, tzinfo=datetime.timezone.utc)
    assert end == datetime.datetime(2026, 11, 23, tzinfo=datetime.timezone.utc)


KNOWN_FAILURE_TYPES = ["webview_load", "js_error"]


def test_build_snapshot_records_each_known_failure_types_count():
    snapshot = export.build_snapshot(
        {"webview_load": 5, "js_error": 2},
        KNOWN_FAILURE_TYPES,
        "2026-W47",
        "2026-11-18T13:00:00+00:00",
    )
    assert snapshot == {
        "week": "2026-W47",
        "generated_at": "2026-11-18T13:00:00+00:00",
        "failures": {"webview_load": 5, "js_error": 2},
    }


def test_build_snapshot_defaults_a_failure_type_absent_from_raw_counts_to_zero():
    # A failure type with zero occurrences this week never got a data point
    # written at all (see worker/watch-counter.js's recordHealthEvent) — it
    # won't appear in raw_counts, but it must still appear in the snapshot
    # as 0.
    snapshot = export.build_snapshot({"webview_load": 3}, KNOWN_FAILURE_TYPES, "2026-W47", "now")
    assert snapshot["failures"] == {"webview_load": 3, "js_error": 0}


def test_build_snapshot_preserves_known_failure_types_given_order():
    snapshot = export.build_snapshot({}, KNOWN_FAILURE_TYPES, "2026-W47", "now")
    assert list(snapshot["failures"].keys()) == ["webview_load", "js_error"]


def fake_query_fn(seeded):
    """A fake query_fn stub — plays the role of the real, untested
    Analytics-Engine-backed query_tv_health_counts, so fetch_failure_counts'
    orchestration is testable without a real Cloudflare API call."""

    def query_fn(week, *, account_id, api_token):
        return seeded.get(week, {})

    return query_fn


def test_fetch_failure_counts_reads_every_known_failure_types_count_for_the_given_week():
    query_fn = fake_query_fn({"2026-W47": {"webview_load": 5, "js_error": 2}})
    counts = export.fetch_failure_counts(
        KNOWN_FAILURE_TYPES, "2026-W47", account_id="acct", api_token="tok", query_fn=query_fn
    )
    assert counts == {"webview_load": 5, "js_error": 2}


def test_fetch_failure_counts_drops_a_failure_type_not_in_the_known_set():
    # A row for something outside the known allow-list (e.g. a future
    # failure type the Worker accepts before this script's own list is
    # updated) must not leak into the snapshot.
    query_fn = fake_query_fn({"2026-W47": {"webview_load": 5, "native_crash": 99}})
    counts = export.fetch_failure_counts(
        KNOWN_FAILURE_TYPES, "2026-W47", account_id="acct", api_token="tok", query_fn=query_fn
    )
    assert counts == {"webview_load": 5}


def test_fetch_failure_counts_scopes_to_the_requested_week_only():
    query_fn = fake_query_fn(
        {"2026-W46": {"webview_load": 99}, "2026-W47": {"webview_load": 5}}
    )
    counts = export.fetch_failure_counts(
        KNOWN_FAILURE_TYPES, "2026-W47", account_id="acct", api_token="tok", query_fn=query_fn
    )
    assert counts == {"webview_load": 5}


def test_seeded_analytics_engine_counts_produce_a_snapshot_file_with_each_failure_types_correct_count(
    tmp_path,
):
    # End-to-end against a fake Analytics Engine stub (fetch_failure_counts'
    # query_fn) — exercises ticket #233's own acceptance criterion without a
    # real Cloudflare API call.
    query_fn = fake_query_fn({"2026-W47": {"webview_load": 12, "js_error": 3}})
    raw_counts = export.fetch_failure_counts(
        KNOWN_FAILURE_TYPES, "2026-W47", account_id="acct", api_token="tok", query_fn=query_fn
    )
    snapshot = export.build_snapshot(raw_counts, KNOWN_FAILURE_TYPES, "2026-W47", "2026-11-18T13:00:00+00:00")
    path = export.write_snapshot(snapshot, out_dir=tmp_path)

    assert path == tmp_path / "2026-W47.json"
    written = json.loads(path.read_text())
    assert written == {
        "week": "2026-W47",
        "generated_at": "2026-11-18T13:00:00+00:00",
        "failures": {"webview_load": 12, "js_error": 3},
    }

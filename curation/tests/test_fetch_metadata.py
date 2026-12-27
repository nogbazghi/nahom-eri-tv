"""Unit tests for fetch_metadata.py's pure seed-validation function.

select_valid_seeds is the pure "decide which seeds to keep" logic that
main() used to hand-roll (found/embeddable only). It now routes every
seed through pipeline.validate_record with pipeline.rules_from_config's
rules, so the full "public"/duration/view_count gate discover.py and
kebire_channel.py already enforce also applies here. No network calls,
no file I/O; fetch_video_metadata()/main() aren't exercised here — see
test_pipeline.py for validate_record's own coverage.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import fetch_metadata  # noqa: E402

RULES = {"view_count_min": 1000, "duration_min_sec": 120}


def passing_record(**overrides):
    record = {
        "title": "A Tigrinya Wedding",
        "channel": "Some Channel",
        "description": "",
        "published": "2026-01-01",
        "duration": 600,
        "public": True,
        "embeddable": True,
        "view_count": 5000,
    }
    record.update(overrides)
    return record


def test_seed_missing_from_api_data_is_rejected():
    seeds = [{"id": "vid1"}]
    kept, skipped = fetch_metadata.select_valid_seeds(
        seeds, blocked_ids=set(), api_data={}, rules=RULES
    )
    assert kept == []
    assert skipped == [("vid1", "removed")]


def test_blocklisted_seed_is_rejected_without_an_api_data_entry():
    seeds = [{"id": "vid1"}]
    # api_data deliberately omitted for vid1 — blocklisting must short-circuit
    # before any api_data lookup, mirroring compute_run's own blocklist check.
    kept, skipped = fetch_metadata.select_valid_seeds(
        seeds, blocked_ids={"vid1"}, api_data={}, rules=RULES
    )
    assert kept == []
    assert skipped == [("vid1", "blocklisted")]


def test_non_public_seed_is_rejected():
    seeds = [{"id": "vid1"}]
    api_data = {"vid1": passing_record(public=False)}
    kept, skipped = fetch_metadata.select_valid_seeds(
        seeds, blocked_ids=set(), api_data=api_data, rules=RULES
    )
    assert kept == []
    assert skipped == [("vid1", "private")]


def test_non_embeddable_seed_is_rejected():
    seeds = [{"id": "vid1"}]
    api_data = {"vid1": passing_record(embeddable=False)}
    kept, skipped = fetch_metadata.select_valid_seeds(
        seeds, blocked_ids=set(), api_data=api_data, rules=RULES
    )
    assert kept == []
    assert skipped == [("vid1", "not embeddable")]


def test_too_short_seed_is_rejected():
    seeds = [{"id": "vid1"}]
    api_data = {"vid1": passing_record(duration=60)}
    kept, skipped = fetch_metadata.select_valid_seeds(
        seeds, blocked_ids=set(), api_data=api_data, rules=RULES
    )
    assert kept == []
    assert skipped == [("vid1", "too short")]


def test_too_few_views_seed_is_rejected():
    seeds = [{"id": "vid1"}]
    api_data = {"vid1": passing_record(view_count=10)}
    kept, skipped = fetch_metadata.select_valid_seeds(
        seeds, blocked_ids=set(), api_data=api_data, rules=RULES
    )
    assert kept == []
    assert skipped == [("vid1", "too few views")]


def test_seed_passing_every_check_is_kept():
    seed = {"id": "vid1", "language": "Tigrinya"}
    record = passing_record()
    api_data = {"vid1": record}
    kept, skipped = fetch_metadata.select_valid_seeds(
        [seed], blocked_ids=set(), api_data=api_data, rules=RULES
    )
    assert skipped == []
    assert kept == [(seed, record)]

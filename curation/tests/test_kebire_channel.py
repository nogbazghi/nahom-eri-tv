import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import kebire_channel  # noqa: E402
from kebire_channel import (
    channels_list_call_count,
    dedup_preserve_order,
    resolve_playlist_id,
    tag_for,
)

# candidate_matches/matches_text_filter/matches_text_filter_title_only moved
# to pipeline.py (now shared with discover.py) — see test_pipeline.py for
# their coverage.


def test_tag_for_strips_hash_and_lowercases():
    assert tag_for("#Eritrea") == "eritrea"


def test_tag_for_no_hash():
    assert tag_for("eritrea") == "eritrea"


def test_tag_for_empty():
    assert tag_for("") == ""


def test_resolve_playlist_id_uses_explicit_playlist_id_without_deriving_uploads():
    entry = {"channel_id": "UCz9a7XA9oMmk3CpFnE456bQ", "playlist_id": "PLnotarealplaylist"}

    def fail_if_called(channel_id, api_key):
        raise AssertionError("should not derive the uploads playlist when playlist_id is set")

    assert resolve_playlist_id(entry, "key", get_uploads_playlist_id=fail_if_called) == "PLnotarealplaylist"


def test_resolve_playlist_id_falls_back_to_uploads_playlist_when_unset():
    entry = {"channel_id": "UCz9a7XA9oMmk3CpFnE456bQ"}
    calls = []

    def fake_get_uploads_playlist_id(channel_id, api_key):
        calls.append((channel_id, api_key))
        return "UUz9a7XA9oMmk3CpFnE456bQ"

    result = resolve_playlist_id(entry, "key", get_uploads_playlist_id=fake_get_uploads_playlist_id)

    assert result == "UUz9a7XA9oMmk3CpFnE456bQ"
    assert calls == [("UCz9a7XA9oMmk3CpFnE456bQ", "key")]


def test_dedup_preserve_order_drops_repeats_but_keeps_first_occurrence_order():
    # A playlist can list the same video more than once (confirmed live for
    # both Fenkil's big merged playlist — 206 playlistItems, 181 unique
    # video IDs — and Eri-TV's "Independence Day" playlist — itemCount 293,
    # 279 unique video IDs) — without this, a repeated entry would flow
    # through as two separate "fresh" candidates and get added to
    # videos.json twice.
    assert dedup_preserve_order(["a", "b", "a", "c", "b"]) == ["a", "b", "c"]


def test_dedup_preserve_order_empty_list():
    assert dedup_preserve_order([]) == []


def test_channels_list_call_count_zero_when_playlist_id_is_explicit():
    entry = {"channel_id": "UCz9a7XA9oMmk3CpFnE456bQ", "playlist_id": "PLnotarealplaylist"}
    assert channels_list_call_count(entry) == 0


def test_channels_list_call_count_one_when_deriving_uploads_playlist():
    entry = {"channel_id": "UCz9a7XA9oMmk3CpFnE456bQ"}
    assert channels_list_call_count(entry) == 1


# run_channel's contract (ticket #240): it must return plain result data —
# the same {final_videos, additions, removals, api_calls} shape
# pipeline.compute_run returns, with api_calls merged to include this rule
# type's own channels.list/playlistItems.list/videos.list counts — and must
# NOT perform any I/O (write_channel_result/write_run_summary/printing)
# itself; that's main()'s job now, matching discover.py's run_channel. The
# network-calling helpers (get_all_video_ids, pipeline.compute_run,
# pipeline.filter_candidates_by_text_filter) are stubbed via monkeypatch so
# this stays a no-network unit test, consistent with how compute_run itself
# is tested via an injected fetch_fn in test_pipeline.py.


def _fake_compute_run(**kwargs):
    return {
        "final_videos": [{"id": "v1", "title": "Video 1"}],
        "additions": [{"id": "v1", "title": "Video 1", "tags": []}],
        "removals": [],
        "api_calls": {"videos.list": 1},
    }


def test_run_channel_returns_plain_result_data_and_performs_no_io(monkeypatch):
    entry = {
        "display_name": "Kebire",
        "channel_id": "UCz9a7XA9oMmk3CpFnE456bQ",
        "playlist_id": "PLnotarealplaylist",  # skip channels.list entirely
    }
    existing_data = {"videos": [], "schedules": {}}

    monkeypatch.setattr(
        kebire_channel, "get_all_video_ids", lambda playlist_id, api_key: (["v1"], 1)
    )
    monkeypatch.setattr(kebire_channel.pipeline, "compute_run", _fake_compute_run)
    monkeypatch.setattr(
        kebire_channel.pipeline,
        "filter_candidates_by_text_filter",
        lambda candidate_ids, entry, api_key: candidate_ids,
    )

    def fail_if_called(*args, **kwargs):
        raise AssertionError("run_channel must not perform I/O itself — that's main()'s job now")

    monkeypatch.setattr(kebire_channel.pipeline, "write_channel_result", fail_if_called)
    monkeypatch.setattr(kebire_channel.pipeline, "write_run_summary", fail_if_called)

    result = kebire_channel.run_channel("kebire", entry, "key", set(), existing_data)

    assert result == {
        "final_videos": [{"id": "v1", "title": "Video 1"}],
        "additions": [{"id": "v1", "title": "Video 1", "tags": []}],
        "removals": [],
        "api_calls": {"videos.list": 1, "channels.list": 0, "playlistItems.list": 1},
    }
    # existing_data itself must be untouched — write_channel_result (stubbed
    # above to fail if called) is what used to fold the result into it.
    assert existing_data == {"videos": [], "schedules": {}}


def test_run_channel_merges_in_a_channels_list_call_when_deriving_uploads_playlist(monkeypatch):
    entry = {"display_name": "Kebire", "channel_id": "UCz9a7XA9oMmk3CpFnE456bQ"}
    existing_data = {"videos": [], "schedules": {}}

    monkeypatch.setattr(
        kebire_channel, "resolve_playlist_id", lambda entry, api_key: "UUderived"
    )
    monkeypatch.setattr(
        kebire_channel, "get_all_video_ids", lambda playlist_id, api_key: (["v1"], 2)
    )
    monkeypatch.setattr(kebire_channel.pipeline, "compute_run", _fake_compute_run)
    monkeypatch.setattr(
        kebire_channel.pipeline,
        "filter_candidates_by_text_filter",
        lambda candidate_ids, entry, api_key: candidate_ids,
    )

    result = kebire_channel.run_channel("kebire", entry, "key", set(), existing_data)

    assert result["api_calls"] == {"videos.list": 1, "channels.list": 1, "playlistItems.list": 2}

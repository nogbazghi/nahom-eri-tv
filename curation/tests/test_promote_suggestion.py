"""Unit tests for promote_suggestion.py (tickets #257/#258/#259, part of
spec #255). Covers extract_youtube_video_id, parse_suggestion_issue_body,
compute_promotion (the blocklist/already-present/validate_record decision,
exercised with a fake fetch_fn), comment_for_outcome, and
merge_addition_into_pending (real file I/O via tmp_path). No `gh` calls —
promote_suggestion()/main() aren't exercised here, same as
discover.py/kebire_channel.py's own main() being left untested.
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import promote_suggestion  # noqa: E402

RULES = {"view_count_min": 100, "duration_min_sec": 60}


def make_record(**overrides):
    record = {
        "title": "A Video",
        "channel": "A Creator",
        "description": "",
        "published": "2026-01-01",
        "duration": 120,
        "public": True,
        "embeddable": True,
        "view_count": 1000,
    }
    record.update(overrides)
    return record


# --- extract_youtube_video_id -----------------------------------------------


def test_extract_youtube_video_id_standard_watch_url():
    assert promote_suggestion.extract_youtube_video_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ") == "dQw4w9WgXcQ"


def test_extract_youtube_video_id_youtu_be_short_link():
    assert promote_suggestion.extract_youtube_video_id("https://youtu.be/dQw4w9WgXcQ") == "dQw4w9WgXcQ"


def test_extract_youtube_video_id_shorts_link():
    assert promote_suggestion.extract_youtube_video_id("https://www.youtube.com/shorts/dQw4w9WgXcQ") == "dQw4w9WgXcQ"


def test_extract_youtube_video_id_non_youtube_url_is_none():
    assert promote_suggestion.extract_youtube_video_id("https://example.com/watch?v=dQw4w9WgXcQ") is None


def test_extract_youtube_video_id_no_recognizable_id_is_none():
    assert promote_suggestion.extract_youtube_video_id("https://www.youtube.com/") is None


def test_extract_youtube_video_id_not_a_url_is_none():
    assert promote_suggestion.extract_youtube_video_id("not a url") is None
    assert promote_suggestion.extract_youtube_video_id("") is None
    assert promote_suggestion.extract_youtube_video_id(None) is None


# --- parse_suggestion_issue_body --------------------------------------------


def test_parse_suggestion_issue_body_extracts_video_url_and_note():
    body = (
        "## Suggested video\n\n"
        "- Channel: `History`\n"
        "- Video: https://www.youtube.com/watch?v=dQw4w9WgXcQ\n"
        "- Note: great documentary\n\n"
        "Raw public submission — not yet validated."
    )
    assert promote_suggestion.parse_suggestion_issue_body(body) == {
        "video_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "note": "great documentary",
    }


def test_parse_suggestion_issue_body_none_placeholder_becomes_empty_note():
    body = "- Channel: `History`\n- Video: https://youtu.be/dQw4w9WgXcQ\n- Note: _none_\n"
    assert promote_suggestion.parse_suggestion_issue_body(body)["note"] == ""


def test_parse_suggestion_issue_body_missing_video_line_raises():
    try:
        promote_suggestion.parse_suggestion_issue_body("no video line here")
        assert False, "expected ValueError"
    except ValueError:
        pass


# --- compute_promotion -------------------------------------------------------


def test_compute_promotion_blocklisted_video_short_circuits_without_fetching():
    def fetch_fn(ids, api_key):
        raise AssertionError("fetch_fn should not be called for a blocklisted video")

    result = promote_suggestion.compute_promotion(
        "blocked1",
        channel_key="history_aes",
        display_name="History",
        rules=RULES,
        blocked_ids={"blocked1"},
        present_ids=set(),
        note="",
        api_key="key",
        now="2026-01-01T00:00:00+00:00",
        fetch_fn=fetch_fn,
    )

    assert result == {"outcome": "blocklisted", "detail": None, "addition": None}


def test_compute_promotion_already_present_video_short_circuits_without_fetching():
    def fetch_fn(ids, api_key):
        raise AssertionError("fetch_fn should not be called for an already-present video")

    result = promote_suggestion.compute_promotion(
        "present1",
        channel_key="history_aes",
        display_name="History",
        rules=RULES,
        blocked_ids=set(),
        present_ids={"present1"},
        note="",
        api_key="key",
        now="2026-01-01T00:00:00+00:00",
        fetch_fn=fetch_fn,
    )

    assert result == {"outcome": "already_present", "detail": None, "addition": None}


def test_compute_promotion_failing_validate_record_reports_the_reason_and_writes_nothing():
    def fetch_fn(ids, api_key):
        return {vid: make_record(view_count=1) for vid in ids}  # below RULES' view_count_min

    result = promote_suggestion.compute_promotion(
        "v1",
        channel_key="history_aes",
        display_name="History",
        rules=RULES,
        blocked_ids=set(),
        present_ids=set(),
        note="",
        api_key="key",
        now="2026-01-01T00:00:00+00:00",
        fetch_fn=fetch_fn,
    )

    assert result == {"outcome": "invalid", "detail": "too few views", "addition": None}


def test_compute_promotion_passing_validate_record_builds_the_addition():
    def fetch_fn(ids, api_key):
        return {vid: make_record() for vid in ids}

    result = promote_suggestion.compute_promotion(
        "v1",
        channel_key="history_aes",
        display_name="History",
        rules=RULES,
        blocked_ids=set(),
        present_ids=set(),
        note="great documentary",
        api_key="key",
        now="2026-01-01T00:00:00+00:00",
        fetch_fn=fetch_fn,
    )

    assert result == {
        "outcome": "valid",
        "detail": None,
        "addition": {
            "id": "v1",
            "title": "A Video",
            "channel": "A Creator",
            "language": "",
            "city": "",
            "tags": [],
            "published": "2026-01-01",
            "duration": 120,
            "channels": ["History"],
            "source": "history_aes",
            "notes": "great documentary",
            "lastValidated": "2026-01-01T00:00:00+00:00",
        },
    }


def test_compute_promotion_video_missing_from_api_response_is_invalid():
    def fetch_fn(ids, api_key):
        return {}

    result = promote_suggestion.compute_promotion(
        "gone1",
        channel_key="history_aes",
        display_name="History",
        rules=RULES,
        blocked_ids=set(),
        present_ids=set(),
        note="",
        api_key="key",
        now="2026-01-01T00:00:00+00:00",
        fetch_fn=fetch_fn,
    )

    assert result["outcome"] == "invalid"
    assert result["detail"] == "removed"


# --- comment_for_outcome -----------------------------------------------------


def test_comment_for_outcome_blocklisted():
    comment = promote_suggestion.comment_for_outcome("blocklisted", detail=None, channel_key="history_aes")
    assert "blocklist" in comment.lower()


def test_comment_for_outcome_already_present_names_the_channel():
    comment = promote_suggestion.comment_for_outcome("already_present", detail=None, channel_key="history_aes")
    assert "history_aes" in comment


def test_comment_for_outcome_invalid_includes_the_specific_reason():
    comment = promote_suggestion.comment_for_outcome("invalid", detail="too few views", channel_key="history_aes")
    assert "too few views" in comment


def test_comment_for_outcome_valid_names_the_pending_file_and_videos_json():
    comment = promote_suggestion.comment_for_outcome("valid", detail=None, channel_key="history_aes")
    assert "history_aes.json" in comment
    assert "videos.json" in comment


# --- compute_videos_json_update ----------------------------------------------


def test_compute_videos_json_update_adds_the_new_video_without_touching_other_channels():
    existing_data = {
        "videos": [
            {"id": "other1", "channels": ["Weddings"], "source": "weddings"},
            {"id": "kept1", "channels": ["History"], "source": "history_aes"},
        ],
        "schedules": {"Weddings": {"scheduleStart": "2026-01-01T00:00:00+00:00"}},
    }
    addition = {"id": "v1", "channels": ["History"], "source": "history_aes"}

    updated = promote_suggestion.compute_videos_json_update(
        existing_data, addition, display_name="History", channel_key="history_aes", is_default=False
    )

    ids_by_source = sorted(v["id"] for v in updated["videos"])
    assert ids_by_source == ["kept1", "other1", "v1"]
    assert "History" in updated["schedules"]


def test_compute_videos_json_update_does_not_disturb_a_different_sources_videos_under_the_same_display_name():
    existing_data = {
        "videos": [
            {"id": "eritv1", "channels": ["Sports"], "source": "sports"},
            {"id": "diaspora1", "channels": ["Sports"], "source": "sports_diaspora"},
        ],
        "schedules": {},
    }
    addition = {"id": "v1", "channels": ["Sports"], "source": "sports_diaspora"}

    updated = promote_suggestion.compute_videos_json_update(
        existing_data, addition, display_name="Sports", channel_key="sports_diaspora", is_default=False
    )

    ids_for_sports_diaspora = sorted(
        v["id"] for v in updated["videos"] if v["source"] == "sports_diaspora"
    )
    assert ids_for_sports_diaspora == ["diaspora1", "v1"]
    assert any(v["id"] == "eritv1" for v in updated["videos"])


# --- merge_addition_into_pending ---------------------------------------------


def test_merge_addition_into_pending_creates_a_fresh_file(tmp_path):
    addition = {"id": "v1", "title": "A Video"}

    promote_suggestion.merge_addition_into_pending("history_aes", addition, pending_dir=tmp_path)

    with (tmp_path / "history_aes.json").open() as f:
        summary = json.load(f)
    assert summary == {"channel": "history_aes", "additions": [addition], "removals": []}


def test_merge_addition_into_pending_appends_to_an_existing_files_additions_without_losing_its_removals(tmp_path):
    existing_path = tmp_path / "history_aes.json"
    existing_path.write_text(
        json.dumps({"channel": "history_aes", "additions": [{"id": "other1"}], "removals": [{"id": "gone1"}]})
    )
    addition = {"id": "v1", "title": "A Video"}

    promote_suggestion.merge_addition_into_pending("history_aes", addition, pending_dir=tmp_path)

    with existing_path.open() as f:
        summary = json.load(f)
    assert summary["removals"] == [{"id": "gone1"}]
    assert summary["additions"] == [{"id": "other1"}, addition]


def test_merge_addition_into_pending_replaces_rather_than_duplicates_a_re_promoted_id(tmp_path):
    existing_path = tmp_path / "history_aes.json"
    existing_path.write_text(
        json.dumps({"channel": "history_aes", "additions": [{"id": "v1", "title": "Old Title"}], "removals": []})
    )
    addition = {"id": "v1", "title": "New Title"}

    promote_suggestion.merge_addition_into_pending("history_aes", addition, pending_dir=tmp_path)

    with existing_path.open() as f:
        summary = json.load(f)
    assert summary["additions"] == [addition]

#!/usr/bin/env python3
"""Regenerate docs/data/active-channels.json from curation/channels.yaml.

Mirrors worker/generate_channels.py's pattern of deriving a committed,
consumable channel list from channels.yaml rather than reading the YAML
live — here for the suggest-a-video form's channel picker (ticket #256,
part of #255), fetched the same way the form already fetches
docs/data/videos.json. Re-run this and commit the result after any change
to curation/channels.yaml's `active` fields.
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "curation"))

from pipeline import load_active_channels  # noqa: E402

OUTPUT_FILE = Path(__file__).resolve().parent / "data" / "active-channels.json"


def main():
    channels = load_active_channels()
    OUTPUT_FILE.write_text(json.dumps(channels, indent=2) + "\n")


if __name__ == "__main__":
    main()

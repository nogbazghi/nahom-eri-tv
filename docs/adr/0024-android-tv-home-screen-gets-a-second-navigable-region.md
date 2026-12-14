---
status: accepted
---

# Android TV's Home screen gains a second navigable region, not a flat grid with one more item

**Context:** The Home screen's language toggle (`#lang-toggle`) is unreachable by the TV remote's D-pad: `nav.js`'s `createGridNav` (ADR-0001) manages exactly one flat list of focusable items with Up/Down moving by column count, and the toggle was never part of that list. Folding it in as just another grid item was the lower-effort fix, but it sits in a fixed header position outside the tile layout, not among the tiles — adding it to the flat list would misalign the column math `moveVertical` relies on, and would put a non-channel control at an arbitrary position (first item, interleaved with row 1, etc.) that doesn't match where it visually is.

**Decision:** Give the Home screen two navigable regions instead: the tile grid (unchanged `createGridNav` behavior), and the language toggle as its own one-item region above it. Pressing Up from the grid's top row moves focus to the toggle; Down from the toggle returns to the grid, at the last-remembered tile. `nav.js` itself doesn't need to grow a "regions" concept — this is handled in `tv-home.js` as two independent nav instances plus a boundary check, not a change to the shared module's contract.

**Considered Options:**
- *Add the toggle as an extra item in the same flat `getItems()` list*: rejected — breaks the row/column math `moveVertical` assumes (one extra item shifts every subsequent tile's column alignment), and visually the toggle isn't part of the tile grid in the first place.

**Consequences:**
- `nav.js` stays a single-list primitive (ADR-0001's original shape untouched); any future screen that needs more than one navigable region repeats this same two-instances-plus-boundary-check pattern rather than `nav.js` growing a first-class "region" concept — worth revisiting if a third region shows up somewhere.

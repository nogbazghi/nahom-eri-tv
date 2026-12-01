---
status: accepted
---

# Service worker `CACHE_NAME` is derived from a shell-asset content hash, enforced by CI

`sw.js` precaches a fixed `SHELL_ASSETS` list (including `index.html` and `app.js`) cache-first, and its own comment required `CACHE_NAME` to be bumped by hand "on any shell-asset change" so the `activate` handler's `skipWaiting()`/`clients.claim()` picks up the new content. PR #168 (issue #164's player-construction fix) changed `index.html` and `app.js` without bumping `CACHE_NAME`, so every returning visitor kept being served the stale pre-fix shell indefinitely, with no visible error, until a hard reload bypassed the worker.

A purely runtime-computed hash (no committed value) can't work here: a browser only reinstalls a service worker when it detects the worker *script's own bytes* changed via a byte-for-byte comparison against the previously installed version. If `sw.js`'s text never changes, the browser never re-fetches or reinstalls it, no matter how its `CACHE_NAME` is computed internally. The hash must land as literal committed text inside `sw.js`.

Owner decision: `CACHE_NAME` is computed from a content hash of `SHELL_ASSETS`'s current bytes by a small script (mirroring `worker/generate_channels.py`'s role for `worker/channels.generated.js`), and a CI check fails the build if the committed value doesn't match a freshly computed hash — removing reliance on a human remembering the manual step that just failed in practice.

## Considered Options

- **Keep the manual-bump convention (status quo).** Rejected: this is precisely the step PR #168 skipped, with a real production incident as a result.
- **CI auto-commits the regenerated value back to the PR branch.** Rejected: needs extra write-back tooling and diverges from this repo's existing convention (`channels.generated.js`) of an explicit, developer-run, reviewed commit for generated content.
- **CI check that fails on mismatch, paired with a local regen script (chosen).** Matches the existing generated-file convention while actually enforcing it — something `channels.generated.js` itself still lacks (left as a separate, pre-existing gap, not addressed by this decision).
- **Compute the hash fully at runtime, no committed value.** Rejected as infeasible: the browser's service-worker update check only compares `sw.js`'s own bytes, so a change invisible in that file would never trigger a reinstall.

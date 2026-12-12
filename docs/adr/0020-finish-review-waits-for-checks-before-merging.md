---
status: accepted
---

# Finishing a review waits for the PR's required checks before merging

`finishReview` commits the write-back (removed rejected/duplicate/deferred candidates, appended blocklist entries) straight to the standing branch via the Contents API, then immediately calls the merge endpoint. Branch protection on `main` requires `node-tests`, `browser-tests`, and `python-tests` to pass on the PR's exact head commit before a merge is allowed — but a commit just pushed moments ago can't have a finished (or even started) check run yet, so the merge attempt reliably got GitHub's documented 405 ("Method Not Allowed if merge cannot be performed") on any review with something to write back. Confirmed against a real incident (PR #143): the write-back commit landed, required checks didn't start running until 8 seconds later and didn't finish for another 32 seconds, and the merge attempt happened in between.

Owner decision: before calling the merge endpoint, poll `GET /pulls/{number}` until `mergeable_state` resolves out of `"unknown"` (GitHub still computing it) and `"blocked"` (required checks not yet satisfied) — the two states a freshly-pushed commit passes through before `"clean"`. A `"dirty"` state (a real merge conflict) fails fast with a clear message instead of waiting out the full timeout.

## Considered Options

- **Retry `mergePull` itself on a 405, with backoff (status quo + patch).** Rejected: a bare 405 carries no detail on *why* — it can't distinguish "still waiting on checks, keep going" from "genuine conflict, give up," which `mergeable_state` can.
- **Poll `mergeable_state` before merging (chosen).** Matches GitHub's own documented pattern for merging via the API reliably, and gives the reviewer a specific, actionable error instead of a bare transport-level status code when there's a real conflict.
- **Make the dashboard wait client-side with a visible countdown, no server-side polling needed.** Rejected: the poll belongs next to `mergePull` in the GitHub client regardless of UI framing, and the dashboard's existing "Publishing…" status message already covers the wait without extra UI work.

---
status: accepted
---

# Service worker's fetch handler is an allow-list of shell assets, not a deny-list

`sw.js`'s `fetch` handler cache-first'd every same-origin GET except two explicitly excluded cases (`data/videos.json`, cross-origin requests). That meant any other same-origin page got swept into the cache on first visit too — including `curation-review.html` and its own JS modules, which are deliberately left out of `SHELL_ASSETS` because the dashboard is a live admin tool (it always needs a fresh GitHub API round-trip) and was never meant to work offline or be cached at all.

In practice this opportunistically cached `curation-review-ui.js` the first time a reviewer opened the dashboard, and the cache was never invalidated for it (nothing ties a non-shell file to `CACHE_NAME`), so a reviewer's browser could keep serving a JS bundle from before a dashboard fix shipped — in one observed case, a build that still gated "Finish review" on every candidate being decided, well after that requirement had been relaxed.

Owner decision: the fetch handler now checks each request's path against `SHELL_ASSETS` directly (an allow-list) before doing anything cache-related; anything not on that list — present or future — passes straight to network, the same as a cross-origin request. This closes the whole bug class for any non-shell page added later, rather than requiring a new exclusion pattern be remembered per page the way the deny-list did.

## Considered Options

- **Keep the deny-list, add `curation-review.html`'s paths as a new exclusion pattern (status quo + patch).** Rejected: fixes only the one page found this time; the next new non-shell page (or the next JS file added to the dashboard) would reintroduce the exact same bug silently.
- **Allow-list against `SHELL_ASSETS` (chosen).** A request is cache-first'd only if it is actually one of the files this service worker is responsible for precaching — matches the file's own stated scope ("precache the static shell... serve it cache-first") instead of caching everything by default and special-casing exceptions.

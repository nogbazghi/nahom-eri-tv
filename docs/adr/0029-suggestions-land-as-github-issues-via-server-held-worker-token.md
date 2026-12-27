# Suggestions land as GitHub Issues via a server-held Worker credential, never validated in the Worker itself

The in-app "suggest a channel/video" form (issue #250) is the project's first open public write surface — unlike the Curation review dashboard's client-side PAT (held by the one trusted owner, in their own browser; see [ADR-0013](./0013-curation-review-dashboard-uses-client-side-pat.md)), an anonymous visitor's browser can never hold a repo-write credential without leaking it. We extended the existing anonymous Cloudflare Worker (the viewership counter) with a new route that holds a repo-scoped GitHub token server-side (a Worker secret, never shipped to the client) and opens a `needs-triage` + `public-submission` GitHub Issue on the visitor's behalf — reusing the issue tracker as the review queue rather than building a second one. The Worker does no validation of its own: `validate_record()` already exists in the Python curation pipeline and stays the single place that logic lives, so a maintainer promotes a Suggestion by running the existing pipeline against it (checking the target channel's rules, the blocklist, and whether the video is already present) rather than duplicating that logic in JavaScript.

## Considered Options

- A KV-backed submission queue instead of GitHub Issues — rejected: would require a whole new review UI when GitHub Issues/triage already exists.
- A third-party form service (Google Form, Tally, Formspree) — rejected: a new third-party network dependency, in a project that has otherwise avoided those (see [ADR-0008](./0008-no-third-party-client-side-observability.md)).
- A GitHub issue template with no in-app form at all — rejected: much higher friction (leaves the app), and the ask was explicitly for an in-app form.
- Worker-side validation (porting `validate_record()` to JS) — rejected: would duplicate channel-rule logic in two languages and two places.

## Consequences

This is the project's first server-held credential in client-callable code — the Worker secret must be scoped as narrowly as GitHub permits (issue creation only, not full repo write) and rotated if ever suspected of leaking.

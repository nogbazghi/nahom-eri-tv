# Expired Live event share links show an "ended" state

A `?live=<video-id>` Share link can be opened long after its Live event row has been automatically removed from the guide (Live event rows are a fixed-window, temporary mechanism). Rather than silently falling through to default channel selection — which would look like the link was broken or ignored — the app shows an explicit "this event has ended" state with a path back to the channel list.

## Considered Options

- **Silent fallthrough to default channel selection**: simplest to implement, but a recipient who opens the link hours later lands on an unrelated channel with no explanation — rejected as confusing.
- **Redirect to the underlying YouTube video directly**: keeps the content reachable, but throws the visit away from the app entirely instead of funneling it into the guide — rejected since the whole point of this feature is to bring viewers into Nahom Eri TV.

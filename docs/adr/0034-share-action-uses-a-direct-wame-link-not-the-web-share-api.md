# Share action uses a direct wa.me link, not the Web Share API

Issue #253 asked specifically for a WhatsApp share, so the Share action composes a `https://wa.me/?text=...` link rather than calling `navigator.share()`. The Web Share API would let a viewer pick any installed app, but it's unsupported in some desktop browsers and dilutes a feature meant to be a specific, reliable WhatsApp distribution lever for the Eritrean/Tigrinya diaspora audience.

## Considered Options

- **Web Share API** (`navigator.share()`): more flexible (any app, not just WhatsApp), matches OS share-sheet conventions, but inconsistent browser support and not WhatsApp-specific — rejected because it doesn't reliably deliver the one outcome this feature exists for.

---
status: accepted
---

# Cloudflare Web Analytics added for general site-traffic visibility — the first genuinely third-party signal

**Context:** ADR-0008 rejected third-party client-side observability outright, but reserved that any future want for it should be "its own deliberate decision with its own trade-off discussion, not a rider on ops tooling." ADR-0014 used that reservation once, narrowly, for anonymous per-channel viewership — kept strictly first-party (data only ever reaches this project's own Worker). ADR-0027 extended the same first-party pattern to Android TV app health. None of those answer a different, genuinely wanted question: general site-traffic visibility (page views, referrers, countries, device/browser mix) across both web and Android TV — something a narrow per-channel Worker signal was never meant to answer, and that would be disproportionate effort to build from scratch for a one-person project.

**Decision:** Add Cloudflare Web Analytics — a free, cookie-less, no-fingerprinting, no-consent-banner-required JS beacon snippet — to both the regular web entry point and `androidtv.html`. Unlike every other signal in this project, this one is genuinely third-party: the beacon reports directly from the viewer's browser to Cloudflare's own analytics product, not to this project's own Worker. Accepted explicitly, as its own trade-off, deliberately kept out of ADR-0027's otherwise fully first-party work, per ADR-0008's own instruction not to bundle this kind of want in as a rider. Android TV traffic is distinguishable from regular web traffic by page path (`androidtv.html` is served nowhere else), though the device/browser breakdown will likely bucket it under a generic Android/WebView category rather than a dedicated "Android TV" label.

**Considered Options:**
- *Folding this into ADR-0027*: rejected — ADR-0008 explicitly warns against exactly this. Accepting a third party at all is a materially different trade-off from a backend storage swap, and deserves its own deliberate record rather than riding in on other work.
- *A custom first-party addition to the existing Worker, mirroring Viewership count's approach*: rejected — reinventing referrer/country/device-breakdown tracking from scratch is disproportionate effort next to a free, already-privacy-respecting, drop-in product built for exactly this.

**Consequences:**
- This is the first genuinely third-party client-side signal in the app; the About page's disclosure needs to cover it distinctly from the first-party signals (Viewership count, TV app health signal), since the privacy story is different — this one leaves the project's own infrastructure entirely.
- No weekly git-committed snapshot is planned for this signal, unlike Viewership count and TV app health signal — Cloudflare's own dashboard retains 6 months of history, and nothing currently needs a longer-term or git-diffable record of general site traffic the way curation prioritization or app-health trend-watching do. Revisit if that changes.

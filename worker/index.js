// Single Worker, routed by pathname: the existing anonymous watch-beacon
// stays at the root (the app already posts there — see
// docs/viewership-ui.js's WATCH_BEACON_URL), and the new suggestion
// endpoint (ticket #257) lives at /suggest alongside it.
import watchCounter from "./watch-counter.js";
import suggestChannel from "./suggest-channel.js";

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === "/suggest") {
      return suggestChannel.fetch(request, env, ctx);
    }
    return watchCounter.fetch(request, env, ctx);
  },
};

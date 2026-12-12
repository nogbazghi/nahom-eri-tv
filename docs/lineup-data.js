// Fetches and parses the live lineup — docs/data/videos.json, the live,
// actively-curated broadcast schedule (ADR-0002). Pure fetch/parse, no DOM
// or module-level state, so app.js's phone/web guide and the upcoming
// Android TV Home screen (tv-home.js, ticket #190) can both call this
// instead of each duplicating the same fetch/parse/error-handling logic
// (ticket #188, part of spec #187).
//
// Throws on any failure (a bad response status, or JSON that doesn't
// parse) rather than returning a partial result — callers distinguish
// success from failure the same way they already do around any other
// fetch (e.g. app.js's lineupStatus), by catching around the call.
export async function fetchLineupData() {
  const res = await fetch("data/videos.json", { cache: "no-store" });
  if (!res.ok) throw new Error(`videos.json responded with ${res.status}`);
  const data = await res.json();
  return {
    videos: data.videos || [],
    schedules: data.schedules || {},
    liveEvents: data.liveEvents || [],
  };
}

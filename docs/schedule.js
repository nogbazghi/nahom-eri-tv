// Pure broadcast-position math: given the full video list and a channel's
// fixed schedule, what's playing right now on that channel? No DOM, no
// network, so this is both <script type="module">-loadable by the browser
// (app.js) and import-able directly by node --test (schedule.test.js) — see
// ticket #36.

export function videosForChannel(allVideos, channelName) {
  return allVideos.filter((v) => Array.isArray(v.channels) && v.channels.includes(channelName));
}

export function totalDuration(videoList) {
  return videoList.reduce((sum, v) => sum + v.duration, 0);
}

// Where in a channel's own lineup a given wall-clock moment falls, given that channel's
// fixed broadcast schedule. offsetMs keeps full sub-second precision; currentPosition floors
// it to whole seconds for its own public contract, but dayViewEntries needs the exact value
// to reconstruct unclipped entry boundaries.
function positionAtTime(videoList, scheduleStartMs, atMs) {
  const total = totalDuration(videoList);
  if (total === 0) return { index: -1, offsetMs: 0 };

  const totalMs = total * 1000;
  const elapsedMs = atMs - scheduleStartMs;
  let elapsed = (((elapsedMs % totalMs) + totalMs) % totalMs);

  for (let i = 0; i < videoList.length; i++) {
    const durationMs = videoList[i].duration * 1000;
    if (elapsed < durationMs) {
      return { index: i, offsetMs: elapsed };
    }
    elapsed -= durationMs;
  }
  return { index: 0, offsetMs: 0 };
}

// Where in a channel's own lineup "now" falls, given that channel's fixed broadcast schedule.
export function currentPosition(videoList, scheduleStartMs) {
  const { index, offsetMs } = positionAtTime(videoList, scheduleStartMs, Date.now());
  return { index, offset: Math.floor(offsetMs / 1000) };
}

// A channel's full day of programming, walked forward from dayStartMs instead of "now",
// reusing the same cyclic lineup math as currentPosition/channelNowState. The first entry
// may start before dayStartMs (already in progress); the last may end after dayEndMs (still
// running) — neither is clipped.
export function dayViewEntries(videoList, scheduleStartMs, dayStartMs, dayEndMs) {
  const total = totalDuration(videoList);
  if (total === 0) return [];

  const { index, offsetMs } = positionAtTime(videoList, scheduleStartMs, dayStartMs);
  const entries = [];
  let currentIndex = index;
  let startMs = dayStartMs - offsetMs;

  while (startMs < dayEndMs) {
    const video = videoList[currentIndex];
    const endMs = startMs + video.duration * 1000;
    entries.push({ video, startMs, endMs });
    startMs = endMs;
    currentIndex = (currentIndex + 1) % videoList.length;
  }

  return entries;
}

export function channelNowState(allVideos, schedules, channelName) {
  const videos = videosForChannel(allVideos, channelName);
  const scheduleStartMs = new Date(schedules[channelName].scheduleStart).getTime();
  const { index, offset } = currentPosition(videos, scheduleStartMs);
  return { videos, index, offset };
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

// Whether to show the "New this week" badge (ticket #278, part of spec
// #274). Rejects a missing approvedAt (every video in videos.json before
// this feature ships has none) and a future-dated one (clock skew) rather
// than treating either as perpetually "new."
export function isNewThisWeek(video, nowMs) {
  if (!video.approvedAt) return false;
  const approvedAtMs = Date.parse(video.approvedAt);
  if (Number.isNaN(approvedAtMs)) return false;
  const ageMs = nowMs - approvedAtMs;
  return ageMs >= 0 && ageMs < SEVEN_DAYS_MS;
}

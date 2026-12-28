// GitHub write-back module (ticket #108, part of #105): once a review is
// finished, commits the computed write-back payload (docs/curation-review.js's
// computeWriteBackPayload) to the standing branch and merges its PR — the
// one moment approved additions actually reach main. Async orchestration
// over an injectable GitHub client, the same shape as
// merge_live_events.py's fetch_fn injection and docs/curation-review-data.js's
// client — no DOM, exercised with a fake client in
// curation-review-writeback.test.js rather than any real network call.

import { VIDEOS_JSON_PATH, BLOCKLIST_YAML_PATH } from "./curation-review-data.js";

// Removes every video matching a `{id}` (rejected) or `{id, source}`
// (duplicate, or deferred — ticket #162/#159) entry in `toRemove`. A
// missing `source` matches any source for that id — Reject's existing
// meaning is unchanged: a rejected video is excluded globally, by id
// alone, so any other candidate in this same run sharing that id (another
// discovery of the same actual video) goes with it. A present `source`
// matches exactly — both Duplicate (ADR-0019) and Deferred must drop only
// the one candidate discovery, never a co-candidate that shares its id but
// was independently approved or is still undecided.
export function removeRejectedFromVideosJson(videosJson, toRemove) {
  return {
    ...videosJson,
    videos: videosJson.videos.filter(
      (video) =>
        !toRemove.some(
          (item) => video.id === item.id && (item.source === undefined || video.source === item.source),
        ),
    ),
  };
}

// Matches curation/blocklist.yaml's existing hand-written entry shape
// exactly (`- id: ...\n  reason: "..."\n  date: ...\n`) — JSON.stringify
// gives the reason a double-quoted YAML scalar with the same backslash/
// quote escaping YAML itself requires for that style, with no extra
// dependency needed to serialize just this one shape.
//
// Skips a candidate already present (by id) rather than appending it
// again — finishReview re-reads this file fresh right before calling
// here, so if an earlier attempt's blocklist commit succeeded but a later
// step (the merge, say) then failed, retrying converges instead of
// duplicating that entry.
export function appendBlocklistEntries(blocklistYamlText, rejected, today) {
  const newRejections = rejected.filter(({ id }) => !blocklistYamlText.includes(`- id: ${id}\n`));
  if (newRejections.length === 0) {
    return blocklistYamlText;
  }
  const base = blocklistYamlText.endsWith("\n") ? blocklistYamlText : `${blocklistYamlText}\n`;
  const entries = newRejections
    .map(({ id, reason }) => `- id: ${id}\n  reason: ${JSON.stringify(reason)}\n  date: ${today}\n`)
    .join("");
  return `${base}\n${entries}`;
}

// Stamps `approvedAt: today` on every video in `approvedIds` (spec #274's
// "New this week" badge) — skips a video that already carries an
// `approvedAt`, so a later, unrelated Curation run can never reset an
// already-approved video's "new" window.
export function stampApprovedAt(videosJson, approvedIds, today) {
  return {
    ...videosJson,
    videos: videosJson.videos.map((video) =>
      approvedIds.includes(video.id) && video.approvedAt === undefined
        ? { ...video, approvedAt: today }
        : video,
    ),
  };
}

// Finishing a review (spec #105's "Finishing a review" decision, extended
// by ADR-0019's Duplicate disposition, ticket #162/#159's undecided
// candidates, and spec #274's approvedAt stamp): rewrites the standing
// branch — removes rejected, duplicate, and deferred candidates from that
// branch's videos.json and stamps approvedAt on the newly-approved ones, in
// one pass — appends blocklist.yaml entries only for the rejected ones
// (neither Duplicate nor Deferred ever touches the blocklist — the video
// itself is fine, or simply hasn't been judged yet) — then merges the PR.
// Only the merge actually publishes anything to main; when neither removal
// nor stamping changes anything, the branch's videos.json is already
// correct as-is, so no commit is needed before merging.
export async function finishReview(client, runData, writeBackPayload, today) {
  const { pr, videosJson } = runData;
  const { rejected, duplicates, deferred, approvedIds } = writeBackPayload;
  const toRemove = [...rejected, ...duplicates, ...deferred];

  const newVideosJson = stampApprovedAt(removeRejectedFromVideosJson(videosJson, toRemove), approvedIds, today);
  if (JSON.stringify(newVideosJson) !== JSON.stringify(videosJson)) {
    const videosSha = await client.getFileSha(pr.headRef, VIDEOS_JSON_PATH);
    await client.updateFile(
      pr.headRef,
      VIDEOS_JSON_PATH,
      JSON.stringify(newVideosJson, null, 2),
      videosSha,
      "Remove rejected/duplicate/deferred curation candidates and stamp approvedAt",
    );
  }

  if (rejected.length > 0) {
    // Read the branch's current blocklist.yaml fresh here, rather than
    // trusting whatever runData's load-time snapshot held — if a prior
    // finish attempt already committed this append but failed on a later
    // step (the merge, say), appendBlocklistEntries' already-present
    // check converges instead of duplicating it on retry.
    const currentBlocklistYaml = await client.getFileContent(pr.headRef, BLOCKLIST_YAML_PATH);
    const newBlocklistYaml = appendBlocklistEntries(currentBlocklistYaml, rejected, today);
    if (newBlocklistYaml !== currentBlocklistYaml) {
      const blocklistSha = await client.getFileSha(pr.headRef, BLOCKLIST_YAML_PATH);
      await client.updateFile(
        pr.headRef,
        BLOCKLIST_YAML_PATH,
        newBlocklistYaml,
        blocklistSha,
        "Append rejected curation candidates to blocklist.yaml",
      );
    }
  }

  // Required status checks are evaluated against the PR's current head
  // commit, which the write-back above may have just moved — those checks
  // can't have finished (or started) running yet, so mergePull() would
  // reliably 405 without this wait (ADR-0020).
  await client.waitForMergeable(pr.number);
  await client.mergePull(pr.number);
}

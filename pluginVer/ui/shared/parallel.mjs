// Serialized verbatim into the offline player. Keep this function self-contained.
export function interactionGroups(timeline) {
  const entries = [];
  for (const track of timeline?.tracks ?? []) {
    if (track.hidden || track.type !== 'interaction') continue;
    for (const clip of track.clips ?? []) {
      if (
        clip.type !== 'button' ||
        clip.hidden ||
        clip.enabled === false ||
        clip.activity?.version !== 1 ||
        !(clip.duration > 0)
      )
        continue;
      entries.push({ track, clip });
    }
  }
  entries.sort((a, b) => a.clip.startTime - b.clip.startTime);
  const groups = [];
  const tracks = new Set();
  for (const { track, clip } of entries) {
    const current = groups.at(-1);
    const start = clip.startTime;
    // Normalize floating point sums such as 0.1 + 0.2 at half-open boundaries.
    const end = Math.round((start + clip.duration) * 1e9) / 1e9;
    if (!current || start >= current.end || tracks.has(track)) {
      groups.push({ clips: [clip], start, end });
      tracks.clear();
    } else {
      current.clips.push(clip);
      current.start = start;
      current.end = Math.min(current.end, end);
    }
    tracks.add(track);
  }
  return groups;
}

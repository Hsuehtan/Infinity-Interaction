import { createInteractionTemplate } from './legacy-templates';
import { normalizeInteractions } from '../../shared/normalize-interactions';
import type { OpenFMVGraph, TimelineInteractionClip } from '../../app/_types';
export function modernTemplate(...args: Parameters<typeof createInteractionTemplate>) {
  const clips = createInteractionTemplate(...args);
  const graph = normalizeInteractions({
    nodes: [
      {
        id: 'fixture',
        type: 'start',
        position: { x: 0, y: 0 },
        data: {
          type: 'start',
          title: 'f',
          timeline: {
            version: 2,
            duration: args[2],
            bookmarks: [],
            tracks: [{ id: 'track', type: 'interaction', name: 'i', clips }],
          },
        },
      },
    ],
    edges: [],
  } as OpenFMVGraph);
  return graph.nodes[0].data.timeline!.tracks[0].clips as TimelineInteractionClip[];
}

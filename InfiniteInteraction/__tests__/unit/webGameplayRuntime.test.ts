import { it, expect, describe } from 'vitest';
import { runInNewContext } from 'node:vm';
import { createRuntime, buildRuntimeCoreBrowserScript } from '../../shared/runtimeCore.mjs';
import { componentInstance, componentManifestSchema } from '../../shared/component';
import { budgetScript } from '../../shared/web-budget';
const ctx = {
  window: {} as { OpenFMVRuntimeCore?: { createRuntime: typeof createRuntime } },
  crypto: globalThis.crypto,
  TextEncoder,
  structuredClone,
};
runInNewContext(buildRuntimeCoreBrowserScript(), ctx);
const digest = 'a'.repeat(64);
function run(create: typeof createRuntime, mode = 'external', hidden = false) {
  const manifest = componentManifestSchema.parse({
    packageKey: 'web',
    packageVersion: '1.0.1',
    sdkMajor: 2,
    entry: 'index.html',
    modes: ['playing'],
    input: ['pointer', 'keyboard', 'step'],
    params: {},
    resources: {},
    presentation: 'overlay',
    capabilities: ['media.seek'],
    outputs: { message: { type: 'text', maxLength: 4 } },
    exits: ['outside', 'again'],
  });
  const a = componentInstance(manifest, digest, 'choice');
  a.exits.forEach((r) => (r.resume = false));
  const c = { type: 'button', id: 'board', enabled: true, startTime: 1, duration: 4, activity: a };
  const tracks = [
    { type: 'interaction', id: 't', clips: [c] },
    ...(hidden
      ? [
          {
            type: 'interaction',
            id: 'unused',
            hidden: true,
            clips: [{ ...c, id: 'unused', startTime: 7, activity: { version: 1 } }],
          },
        ]
      : []),
  ];
  const graph = {
    nodes: [
      {
        id: 's',
        type: 'start',
        data: { gameplayMode: mode, timeline: { version: 2, duration: 12, tracks } },
      },
      { id: 'e', type: 'end', data: {} },
    ],
    edges: [
      { source: 's', sourceHandle: 'activity:board:again', target: 's' },
      { source: 's', sourceHandle: 'activity:board:outside', target: 'e' },
    ],
  };
  const player = create(graph);
  player.start();
  const init = player.dispatch({ type: 'timeline.time.update', time: 8 });
  const channel = init.activity?.component?.channel;
  let seq = 0;
  function submit(exit: string, text: string, attempt = 1, visit = 1) {
    return player.dispatch({
      type: 'activity.action',
      action: 'submit',
      clipId: 'board',
      eventId: String(++seq),
      nodeId: 's',
      visit,
      attempt,
      value: { digest, seq: 1, channel, exit, outputs: { message: text } },
    });
  }
  return { player, init, submit, channel };
}
for (const [index, create] of [createRuntime, ctx.window.OpenFMVRuntimeCore!.createRuntime].entries()) {
  describe(index ? 'offline' : 'online', () => {
    it('fails closed on hidden and disabled alternate controls or a wrong scene mode', () => {
      for (const state of [run(create, 'external', true).init, run(create, 'native').init]) {
        expect(state.gameplayError).toEqual('SCENE_GAMEPLAY_CONFLICT');
        expect(state.activity).toBeUndefined();
      }
    });
    it('starts at the trigger, guards seeks and accepts a corrected typed result exactly once', () => {
      const { player, init, submit, channel } = run(create);
      expect(init.timelineTime).toBe(1);
      const seek = { type: 'component.seek', channel, nodeId: 's', visit: 1 };
      expect(player.dispatch({ ...seek, time: 5 }).timelineTime).toBe(1);
      expect(player.dispatch({ ...seek, time: 3 }).timelineTime).toBe(3);
      expect(player.dispatch({ ...seek, time: 2 }).timelineTime).toBe(2);
      expect(submit('undeclared', 'x').activity.rejected).toBe(true);
      expect(submit('outside', '12345').activity.rejected).toBe(true);
      expect(submit('outside', '确认').currentNodeId).toBe('e');
      expect(submit('outside', '确认').records.choice.count).toBe(1);
    });
    it('retains the named result on review and rejects the previous session after revisit', () => {
      const { player, submit, channel } = run(create);
      expect(submit('again', '试').history).toEqual(['s', 's']);
      const re = player.dispatch({ type: 'timeline.time.update', time: 1 });
      expect(re.activity.review).toBe(true);
      expect(re.activity.component.channel).not.toBe(channel);
      const replay = player.dispatch({
        type: 'activity.action',
        action: 'submit',
        clipId: 'board',
        eventId: 'review',
        nodeId: 's',
        visit: 2,
        attempt: 1,
      });
      expect(replay.history).toEqual(['s', 's', 's']);
      expect(replay.records.choice.count).toBe(1);
    });
    it('ignores a submission after timeout', () => {
      const { player, submit } = run(create);
      expect(player.dispatch({ type: 'timeline.time.update', time: 5 }).lastActivityExit).toBe('timeout');
      expect(submit('outside', 'x').records).toBeUndefined();
    });
  });
}
it('instruments loops including single-statement bodies without executing source at import', () => {
  const fn = budgetScript('let i=1;while(i<4)i++;for(let j=0;j<3;j++){i++};i');
  let ticks = 0;
  expect(runInNewContext(fn, { __iiBudget: () => ticks++ })).toBe(7);
  expect(ticks).toBe(6);
});

import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { activitySchema, defaultActivity, activityAssets, activityRoutes } from '../../shared/activity';
import { componentInstance, componentPackageSchema, byteSize, componentLimits } from '../../shared/component';
import { packageText } from '../../shared/component-digest';
import { createRuntime } from '../../shared/runtimeCore.mjs';
const raw = (name = 'channel') =>
  JSON.parse(readFileSync('component-sdk/examples/' + name + '.json', 'utf8'));
const digest = 'b'.repeat(64);
function instance() {
  const a = componentInstance(componentPackageSchema.parse(raw()).manifest, digest, 'water');
  a.resources.map = { assetId: 'a291c5d7-2693-465e-8756-ebd22a0c1afb' };
  a.exits = [
    { id: 'short', name: '接通', when: { field: 'status', equals: 'connected' } },
    { id: 'long', name: '绕行', resume: true },
  ];
  return a;
}
it('validates immutable package paths, local dependencies and exact encoding quota', () => {
  for (const name of ['channel', 'balance', 'starter'])
    expect(componentPackageSchema.parse(raw(name))).toEqual(raw(name));
  const p = raw();
  p.files = [
    { path: 'main.js', content: 'x'.repeat(componentLimits.bytes - byteSize(JSON.stringify(p.manifest))) },
  ];
  expect(componentPackageSchema.safeParse(p).success).toBe(true);
  p.files[0].content += 'x';
  expect(componentPackageSchema.safeParse(p).success).toBe(false);
  const q = raw();
  q.manifest.sdkMajor = 2;
  expect(componentPackageSchema.safeParse(q).success).toBe(false);
  for (const path of ['../main.js', 'https://sample.test', 'main.js', 'other.js', 'C:/a.js']) {
    const p = raw();
    p.files.push({ path, content: 'x' });
    expect(componentPackageSchema.safeParse(p).success).toBe(false);
  }
  const r = raw();
  r.manifest.modules = Array.from({ length: 63 }, (_, i) => i + '.js');
  r.files = [r.files[0], ...r.manifest.modules.map((path: string) => ({ path, content: 'x' }))];
  expect(componentPackageSchema.parse(r).files).toHaveLength(64);
  expect(packageText(r)).toBe(packageText({ ...r, files: [...r.files].reverse() }));
  r.files.push({ path: 'next.js', content: 'x' });
  r.manifest.modules.push('next.js');
  expect(componentPackageSchema.safeParse(r).success).toBe(false);
});
it('round trips independent v2 components without synthetic targets, keeps v1 strict', () => {
  const a = instance();
  expect(activitySchema.parse(JSON.parse(JSON.stringify(a)))).toEqual(a);
  expect(activityAssets(a)).toEqual([{ id: a.resources.map.assetId, type: 'image' }]);
  expect(activityRoutes(a)).toHaveLength(2);
  const many = Array.from({ length: 12 }, (_, i) => ({ ...a.exits[0], id: 'r' + i }));
  expect(activitySchema.safeParse({ ...a, exits: [...many.slice(1), a.exits[1]] }).success).toBe(true);
  for (const invalid of [
    { ...defaultActivity('old'), kind: 'component' },
    { ...a, mode: 'playing' },
    { ...a, targets: [] },
    { ...a, exits: [...many, a.exits[1]] },
    { ...a, exits: [a.exits[0]] },
    { ...a, escape: a.exits[1] },
    { ...a, params: { ...a.params, bad: 0 } },
    { ...a, params: { ...a.params, maxPoints: 129 } },
  ]) {
    expect(activitySchema.safeParse(invalid).success).toBe(false);
  }
});
function game(connected = true, playing = false) {
  const a = instance();
  if (playing) {
    a.mode = 'playing';
    a.manifest.modes.push('playing');
    a.timeout = { id: 'late', name: '超时', resume: true };
  }
  a.milestone = 'first';
  a.effects = [{ achievementId: 'heard', formula: 'X+1' }];
  const doc = JSON.parse(
    readFileSync('../tasks/requirements/REQ-027-interactive-clips/evidence/IC12/horn/snapshot.json', 'utf8'),
  );
  const node = doc.graph.nodes[0],
    clip = node.data.timeline.tracks[1].clips[0];
  clip.activity = activitySchema.parse(a);
  clip.duration = 3;
  doc.graph.edges = connected
    ? [{ id: 'e', source: node.id, sourceHandle: 'activity:' + clip.id + ':short', target: node.id }]
    : [];
  const runtime = createRuntime(doc.graph, { achievementSystem: doc.achievements });
  runtime.start();
  let i = 0;
  function event(action = 'submit') {
    const s = runtime.getSnapshot();
    return {
      type: 'activity.action',
      clipId: clip.id,
      nodeId: node.id,
      visit: s.history.length,
      attempt: s.activity?.attempt,
      eventId: String(++i),
      action,
      ...(action === 'submit'
        ? {
            value: {
              channel: s.activity.component.channel,
              seq: 1,
              digest,
              outputs: { status: 'connected', lengthBand: 'short' },
              review: [{ x: 0.1, y: 0.5 }],
            },
          }
        : {}),
    };
  }
  return { runtime, event };
}
it('rejects bad outputs and stale messages, reviews, cancels and settles redo once', () => {
  const { runtime: r, event } = game();
  const initial = event();
  r.dispatch({ type: 'restart' });
  expect(r.dispatch(initial).records).toBeUndefined();
  for (const patch of [
    { digest: 'wrong' },
    { seq: 0 },
    { scene: 'YES' },
    { review: [{ x: 1, y: -1 }] },
    { outputs: { status: 1 } },
    { outputs: { status: 'connected', lengthBand: 'short', target: 'YES' } },
  ]) {
    const e = event();
    expect(r.dispatch({ ...e, value: { ...e.value, ...patch } }).activity.rejected).toBe(true);
  }
  const ok = event(),
    s = r.dispatch(ok);
  expect(s.records.water.reviewData).toEqual(ok.value?.review);
  expect(s.achievements.values.heard).toBe(1);
  expect(r.dispatch(ok).records.water.count).toBe(1);
  expect(r.dispatch(event('redo')).activity.review).toBe(false);
  expect(r.dispatch(event('cancel')).activity.review).toBe(true);
  r.dispatch(event('redo'));
  const next = r.dispatch(event());
  expect(next.records.water.count).toBe(2);
  expect(next.achievements.values.heard).toBe(1);
});
it('leaves records untouched on missing edge and half-open playing timeout', () => {
  const { runtime: r, event } = game(false);
  expect(r.dispatch(event()).records).toBeUndefined();
  const g = game(true, true),
    e = g.event();
  expect(g.runtime.dispatch({ type: 'timeline.time.update', time: 2.999999 }).activity).toBeDefined();
  expect(g.runtime.dispatch({ type: 'timeline.time.update', time: 3 }).lastActivityExit).toBe('late');
  expect(g.runtime.dispatch(e).records).toBeUndefined();
});

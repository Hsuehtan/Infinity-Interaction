import { activityAssets } from '../../shared/activity';
import { validateProject } from '../../shared/validate-project';
import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRuntime } from '../../shared/runtimeCore.mjs';
import {normalizeInteractions} from '../../shared/normalize-interactions';
import { activityReferences, activitySchema, defaultActivity } from '../../shared/activity';
import { cloneTimelineClip } from '../../app/_features/node-timeline/commands';
import { makeActivity } from '../../app/_features/node-timeline/components/ActivityEditor';
import { applyOperations } from '../../server/project-commands';
const frozen = (name: string) =>
  JSON.parse(
    readFileSync(
      '../tasks/requirements/REQ-027-interactive-clips/evidence/' + name + '/snapshot.json',
      'utf8',
    ),
  );
function play(doc: any) {
  const runtime = createRuntime(normalizeInteractions(doc.graph), { achievementSystem: doc.achievements });
  let s = runtime.start(),
    i = 0;
  function send(action: string, targetId?: string, value?: unknown, eventId = String(++i)) {
    s = runtime.dispatch({
      type: 'activity.action',
      nodeId: s.currentNodeId,
      visit: s.history.length,
      attempt: s.activity?.attempt,
      clipId: s.activity?.clipId,
      action,
      targetId,
      value,
      eventId,
    });
    return s;
  }
  const at = (time: number) => (s = runtime.dispatch({ type: 'timeline.time.update', time }));
  const set = (id: string, value: unknown) => send('set', id, value);
  return { send, set, at, runtime, state: () => s };
}
it('uses a half-open 13–17 second window and one award, even on stale input', () => {
  const doc = frozen('IC12/horn');
  for (const time of [12.99, 13, 16.958333, 17, 18]) {
    const { send, at, runtime } = play(doc);
    send('open', 'sound');
    send('close');
    send('submit');
    at(time);
    const click = () =>
      runtime.dispatch({type:'temporal.input',action:'tap',targetId:'click',nodeId:'meet',clipId:'pick',visit:2,attempt:1,eventId:'hit',time:Math.max(time,13)});
    if (time < 13) {
      expect(click().currentNodeId).toBe('meet');
      at(13);
    }
    const end = click();
    expect(end.currentNodeId).toBe(time < 17 ? 'YES' : 'LATE');
    expect(end.achievements.values.heard).toBe(time < 17 ? 1 : 0);
    expect(click().history.length).toBe(3);
  }
});
it('64 and 80 independent color combinations, undo and one-change constraint', () => {
  const doc = frozen('IC16/art');
  const [a, b] = doc.graph.nodes.slice(0, 2).map((n: any) => n.data.timeline.tracks[1].clips[0].activity);
  for (const length of [4, 5]) {
    if (length === 5)
      for (const config of [a, b])
        config.targets[1].options.push({ id: 'v4', label: '新色', color: '#555555' });
    const results = new Set();
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < length; j++)
        for (let k = 0; k < 4; k++) {
          const { set, send } = play(doc);
          set('sky', 'v' + i);
          set('shop', 'v' + j);
          set('light', 'v' + k);
          results.add(JSON.stringify(send('submit').records.first.values));
          expect(send('submit').activity.rejected).toBe(true);
          set('shop', 'v' + ((j + 1) % length));
          const changed = set('light', 'v' + ((k + 1) % 4));
          expect(changed.activity.values.shop).toBe('v' + j);
          expect(send('undo').activity.values.light).toBe('v' + k);
          expect(send('submit').currentNodeId).toBe('wall');
        }
    expect(results.size).toBe(length * 16);
    expect(doc.graph.nodes.length).toBe(8);
  }
});
it('checks the actual clip, receipt labels and remainder for every meal route', () => {
  const doc = frozen('IC19/meal');
  const files = JSON.parse(
    readFileSync('../tasks/requirements/REQ-027-interactive-clips/evidence/IC19/meal/receipt.json', 'utf8'),
  ).files;
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k++) {
        const { at, set, send, state } = play(doc);
        for (const [field, n] of [
          ['amount', i],
          ['feel', j],
          ['action', k],
        ] as const) {
          set(field, 'v' + n);
          send('submit');
        }
        const node = state().currentNode;
        const [media, buttons] = node.data.timeline.tracks;
        const path = files.find((f: any) => f.id === media.clips[0].assetId).name;
        expect(path).toBe('action-' + i + '-' + ['add' + j, 'finish', 'stop'][k] + '.mp4');
        const s = at(30);
        const labels = buttons.clips[0].activity.targets.map(
          (t: any) =>
            t.options.find((o: any) => o.id === s.records[t.source.record].values[t.source.field]).label,
        );
        const remains = [
          ['饭和菜都吃完了', '添的饭剩两三口，还有一点菜', '原有的饭、添饭的大半和几口菜'][j],
          '饭和菜都吃完了',
          ['两三口饭', '约四分之一勺饭', '约半勺饭'][i] + '和几口菜',
        ][k];
        expect(labels).toEqual([
          ['半勺', '一平勺', '一满勺'][i],
          ['还有点饿', '差不多了', '已经饱了'][j],
          ['又添半勺', '就此吃完', '吃饱停筷'][k],
          remains,
        ]);
      }
});
it('rejects stale text, excessive input and invalid numbers without losing valid fields', () => {
  const doc = frozen('IC15/wps'),
    { set, send, runtime } = play(doc);
  set('f0', '6月13日');
  set('f1', '下午两点');
  set('f2', '二楼培训室');
  for (const v of ['', '安全例会通知_0606.docx', '字'.repeat(49)]) {
    set('f3', v);
    expect(send('submit').activity.rejected).toBe(true);
  }
  const typed = '<i>合成样例</i>';
  set('f3', typed);
  expect(send('submit').records.edit.values.f3).toBe(typed);
  expect(JSON.stringify(doc)).not.toContain(typed);
  expect(runtime.start().records).toBeUndefined();
  const bridge = play(frozen('IC18/bridge'));
  for (const n of [-1, 0, 100, 101]) expect(bridge.set('guess', n).activity.rejected).toBe(n < 0 || n > 100);
});
it('supports ordered actions, retry, repeat suppression and cloning', () => {
  const c = makeActivity('inspect', 0, 5);
  const legacy=defaultActivity('sequence');
  legacy.preset='sequence';
  legacy.targets=['first','second','third'].map((id,i)=>({id,kind:'step',name:id,rect:{x:i*.3,y:.2,width:.2,height:.2},feedback:''}));
  legacy.sequence=legacy.targets.map(t=>t.id);
  c.activity=legacy;
  const doc = frozen('IC12/horn');
  doc.graph.nodes[0].data.timeline.tracks[1].clips = [c];
  const { send } = play(doc);
  if(c.activity?.version!==1)throw new Error("Expected v1 fixture");
  const [a, b, d] = c.activity.targets;
  expect(send('order', b.id).activity.rejected).toBe(true);
  send('order', a.id, undefined, 'test');
  send('order', b.id, undefined, 'test');
  expect(send('submit').activity.rejected).toBe(true);
  send('order', b.id);
  send('order', d.id);
  expect(send('submit').records[c.activity!.record].values.$order).toEqual([a.id, b.id, d.id]);
  const copy = cloneTimelineClip({ clip: c });
  expect(copy.type === 'button' && copy.activity?.record).not.toBe(c.activity!.record);
});
it('rejects dependency cycles and atomic deletion of a referenced producer', () => {
  const doc = frozen('IC15/wps');
  expect(() => applyOperations(doc, [{ type: 'scene.delete', id: 'edit' }])).toThrow(/引用失效/);
  const a = defaultActivity('a'),
    b = defaultActivity('b');
  for (const [target, from] of [
    [a, 'b'],
    [b, 'a'],
  ] as const)
    target.targets.push({
      ...target.targets[1],
      id: 'view',
      kind: 'display',
      source: { record: from, field: 'photo', empty: '无' },
    });
  const nodes = doc.graph.nodes.slice(0, 2);
  nodes[0].data.timeline.tracks[1].clips[0].activity = a;
  nodes[1].data.timeline.tracks.push({ clips: [{ type: 'button', id: 'b', activity: b }] });
  expect(activityReferences(nodes)[0].message).toMatch(/循环/);
  expect(
    activitySchema.safeParse({
      ...a,
      exits: [{ id: 'bad', name: '无效', when: { field: 'photo', equals: 2 } }, ...a.exits],
    }).success,
  ).toBe(false);
});
it('holds on division by zero only for the award, not for the story', () => {
  const doc = frozen('IC12/horn');
  doc.graph.nodes[0].data.timeline.tracks[1].clips[0].activity.effects = [
    { achievementId: 'heard', formula: '1/X' },
  ];
  const { send } = play(doc);
  send('open', 'photo');
  send('close');
  const next = send('submit');
  expect(next.currentNodeId).toBe('meet');
  expect(next.achievements.diagnostics).toHaveLength(1);
});

it('locates and clears action collisions, obscured objects and missing result bindings', () => {
  const doc = frozen('IC12/horn');
  const track = doc.graph.nodes
    .find((n: any) => n.id === 'desk')
    .data.timeline.tracks.find((t: any) => t.type === 'interaction');
  const original = track.clips[0];
  const issues = () =>
    validateProject(normalizeInteractions(doc.graph), [], null, doc.achievements).filter((i) =>
      ['ACTIVITY', 'OVERLAP', 'ACTIVITY_BINDING'].includes(i.code),
    );
  expect(issues()).toEqual([]);
  const duplicate = structuredClone(original);
  duplicate.id = 'collision';
  duplicate.activity.record = 'independent';
  track.clips.push(duplicate);
  expect(issues()).toContainEqual(
    expect.objectContaining({ nodeId: 'desk', clipId: original.id, code: 'OVERLAP', severity: 'error' }),
  );
  expect(issues().find(i=>i.code==='OVERLAP')?.message).toContain('错开');
  duplicate.startTime = original.startTime + original.duration;
  expect(issues()).toEqual([]);
  const [a, b] = duplicate.activity.targets;
  const rect = b.rect;
  b.rect = a.rect;
  expect(issues()).toContainEqual(
    expect.objectContaining({
      nodeId: 'desk',
      clipId: 'collision',
      code: 'ACTIVITY',
      severity: 'error',
    }),
  );
  b.rect = rect;
  const ref = {
    kind: 'display',
    id: 'copy',
    source: { record: 'missing', field: a.id, empty: '未查验' },
    name: '回看',
    feedback: '',
    rect,
  };
  duplicate.activity.targets.push(ref);
  expect(issues()).toContainEqual(
    expect.objectContaining({ nodeId: 'desk', clipId: 'collision', code: 'ACTIVITY_BINDING' }),
  );
  ref.source.record = original.activity.record;
  expect(issues()).toEqual([]);
});

it('uses registered per-count transition videos and clears replay on undo', () => {
  const doc = frozen('IC18/bridge');
  const coin = doc.graph.nodes.find((n: any) => n.id === 'flat1').data.timeline.tracks[1].clips[0].activity;
  const asset = coin.targets[0].options[0].transition.assetId;
  expect(activityAssets(coin)).toContainEqual({ id: asset, type: 'video' });
  expect(doc.achievements.assetUrls[asset]).toContain(asset);
  const broken = structuredClone(coin);
  delete broken.targets[0].options[0].assetId;
  expect(activitySchema.safeParse(broken).success).toBe(false);
  const { send, set } = play(doc);
  set('guess', 3);
  set('paper', 'v0');
  send('submit');
  expect(send('place', 'coin', { x: 0.5, y: 0.5 }).activity.placement).toBe('coin');
  send('place', 'coin', { x: 0.5, y: 0.5 });
  const undone = send('undo').activity;
  expect(undone.values.coin).toBe(1);
  expect(undone.placement).toBeUndefined();
});

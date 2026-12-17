import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadProject, validateActivities, activityDrafts } from './plan.mjs';

const { plan } = await loadProject(fileURLToPath(new URL('../assets/sound-cabinet/', import.meta.url)));
const scenes = new Set(plan.clips.map((c) => c.sceneKey));
const sample = (key) => structuredClone(plan.clips.find((c) => c.clipKey === key));

test('the same operation creates a paused selection and a timed hotspot', () => {
  const [open, meet] = plan.clips.flatMap((c) => activityDrafts(c, plan.canvas.fps));
  assert.deepEqual([open.type, meet.type], ['activity.upsert', 'activity.upsert']);
  assert.deepEqual([open.startTime, open.duration, meet.startTime, meet.duration], [22, 1, 13, 4]);
  assert.equal(open.activity.targets[0].kind, 'select');
  assert.deepEqual(
    open.activity.targets[0].options.map((o) => o.id),
    ['photo', 'listen'],
  );
  assert.deepEqual(meet.activity.targets[0].hit, { type: 'ellipse' });
  assert.deepEqual(
    meet.connections.map((link) => link.targetSceneId),
    ['YES', 'LATE'],
  );
  assert(!('window' in meet));
  assert.deepEqual(activityDrafts(sample('YES'), 24), []);
});

test('use the scene offset once, and round both endpoints before subtraction', () => {
  const c = sample('MEET');
  c.sceneStartFrame = 1;
  c.activities[0].window = [0, 1];
  const [draft] = activityDrafts(c, 24);
  assert.equal(draft.startTime, 0.042);
  assert.equal(draft.duration, 0.041);
});

test('keep stable option names, independent scoring, key and repeated taps intact', () => {
  const c = sample('OPEN');
  const o = c.activities[0].activity.targets[0].options[1];
  o.authorAlias = '试听';
  o.effects = [{ achievementId: 'attention', formula: 'X+5' }];
  validateActivities(c, scenes);
  assert.deepEqual(activityDrafts(c, 24)[0].activity.targets[0].options[1], o);
  for (const fields of [
    { clickCount: 4 },
    { key: 'KeyK' },
    { action: 'hold', trigger: 'threshold', holdSec: 1 },
  ]) {
    const m = sample('MEET');
    Object.assign(m.activities[0].activity.targets[0], fields);
    validateActivities(m, scenes);
    assert.deepEqual(activityDrafts(m, 24)[0].activity, m.activities[0].activity);
  }
});

test('simultaneous tasks need separate records, interaction ids and tracks', () => {
  const c = sample('OPEN');
  const a = c.activities[0];
  const extra = structuredClone(a);
  c.activities.push(extra);
  assert.throws(() => validateActivities(c, scenes), /duplicate id/);
  extra.interactionId = 'name';
  assert.throws(() => validateActivities(c, scenes), /duplicate record/);
  extra.activity.record = 'name_result';
  extra.activity.targets = [
    {
      id: 'player',
      kind: 'text',
      name: '署名',
      feedback: '',
      rect: { x: 0.1, y: 0.55, width: 0.8, height: 0.1 },
    },
  ];
  extra.activity.exits = [{ id: 'saved', name: '保存', resume: true }];
  extra.connections = [];
  assert.throws(() => validateActivities(c, scenes), /distinct tracks/);
  a.trackId = 'clue';
  extra.trackId = 'author';
  validateActivities(c, scenes);
  assert.deepEqual(
    activityDrafts(c, 24).map((op) => op.trackId),
    ['clue', 'author'],
  );
});

test('reject invalid routes, incomplete timing and unexpected fields', () => {
  for (const [change, error] of [
    [(item) => item.connections.pop(), /unconnected/],
    [(item) => (item.connections[1].targetSceneId = 'missing'), /unknown scene/],
    [(item) => (item.connections[0].exitId = 'missing'), /linked exit/],
    [(item) => (item.window[1] = 409), /window/],
    [(item) => delete item.activity.timeout, /timeout/],
    [(item) => (item.activity.targets[0].clickCount = 0), /click count/],
    [(item) => (item.activity.targets[0].rect.x = 1), /needs rect/],
    [(item) => (item.startTime = 16), /unexpected field/],
  ]) {
    const c = sample('MEET');
    change(c.activities[0]);
    assert.throws(() => validateActivities(c, scenes), error);
  }
});

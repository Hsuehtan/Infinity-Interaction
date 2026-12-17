import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createRuntime } from '../shared/runtimeCore.mjs';
import { targetRect } from '../shared/temporalRuntime.mjs';
const root = '../tasks/requirements/REQ-029-advanced-play/evidence/AP14/';
const results = [];
function replay(key, name, inputs, expected) {
  const snapshot = JSON.parse(readFileSync(root + key + '/snapshot.json'));
  const clip = snapshot.graph.nodes[0].data.timeline.tracks[1].clips[0];
  const runtime = createRuntime(snapshot.graph, { achievementSystem: snapshot.achievements });
  runtime.start();
  const trace = [];
  let i = 0;
  for (const [us, action, targetId, x, y] of inputs) {
    const event = {
      nodeId: 'meet',
      visit: 1,
      clipId: 'pick',
      attempt: 1,
      eventId: 'e' + ++i,
      time: us / 1e6,
      ...(action ? { type: 'temporal.input', action, targetId, x, y } : { type: 'timeline.time.update' }),
    };
    const s = runtime.dispatch(event);
    const t = s.activity?.temporal;
    const local = t && t.us / 1e6 - clip.startTime;
    trace.push({
      us,
      event,
      active:
        t &&
        clip.activity.targets
          .filter((q) => !q.window || (q.window[0] <= local && local < q.window[1]))
          .map((q) => ({ id: q.id, rect: targetRect(q, local) })),
      t,
      values: s.activity?.values,
      feedback: s.activity?.feedback,
      history: s.history,
      achievements: s.achievements,
      records: s.records,
      transition: s.lastTransition,
    });
  }
  const s = runtime.getSnapshot();
  assert.deepEqual(s.history, ['meet', expected]);
  assert.equal(s.records.horn.count, 1);
  assert.equal(s.achievements.values.heard, expected === 'YES' ? 1 : 0);
  if (key === 'moving') {
    assert.deepEqual(trace[1].values, {});
    assert.deepEqual(trace[2].values, { left: true });
  }
  results.push({ key, name, expected, trace });
}
for (const fps of [1, 24, 30, 60]) {
  for (const us of [13000000, 16199000, 16200000]) {
    const events = [[12800000], [us], [us, 'down', 'middle']];
    for (let i = 1; us + (i * 1e6) / fps < 17200000; i++) events.push([us + Math.round((i * 1e6) / fps)]);
    replay('horn', fps + ' fps ' + us, [...events, [17200000]], us === 16200000 ? 'LATE' : 'YES');
  }
}
replay('horn', 'skip', [[12800000], [17200000], [18000000]], 'LATE');
replay(
  'horn',
  'retry',
  [
    [13000000],
    [13000000, 'tap', 'left'],
    [13200000, 'down', 'middle'],
    [13999000, 'up', 'middle'],
    [15000000, 'down', 'middle'],
    [17000000],
  ],
  'YES',
);
for (const left of [true, false])
  replay(
    'dual',
    left ? 'both' : 'missing',
    [[13000000], ...(left ? [[13000000, 'tap', 'left']] : []), [14000000, 'down', 'middle'], [17200000]],
    left ? 'YES' : 'LATE',
  );
replay(
  'moving',
  'moving',
  [
    [13000000],
    [14000000, 'tap', 'left', 0.15, 0.26],
    [14000000, 'tap', 'left', 0.35, 0.26],
    [14100000, 'down', 'middle'],
    [17200000],
  ],
  'YES',
);
writeFileSync(process.env.II_V2_REGRESSION ? '../tasks/requirements/REQ-027-interactive-clips/evidence/v2/temporal.json' : root + 'boundaries.json', JSON.stringify(results, null, 2));
console.log('Passed', results.length);

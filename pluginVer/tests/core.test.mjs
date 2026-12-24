import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspect, handleFor } from '../core/project.mjs';

const read = (rel) => JSON.parse(readFileSync(new URL('../' + rel, import.meta.url), 'utf8'));
const story = () => read('examples/story/project.json');
const signal = (p) => p.graph.nodes[0].data.timeline.tracks[1].clips[0];
function issue(p, path, severity = 'error') {
  const { issues, playable } = inspect(p);
  assert.equal(playable, false);
  assert.ok(
    issues.some((x) => x.path.endsWith(path) && x.severity === severity),
    JSON.stringify(issues),
  );
}
test('draft draws without playable media, version and structure are distinct', () => {
  assert.equal(read('core/schema.json').properties.schemaVersion.const, 1);
  const p = read('examples/draft/project.json');
  issue(p, '.timeline', 'warning');
  assert.equal(inspect(p).issues.length, 2);
  p.schemaVersion = 4;
  issue(p, 'schemaVersion');
  p.graph.nodes[1].data.type = 'scene';
  issue(p, '.data.type');
});
test('opening options dispatch through named handles, then default edges to distinct endings', () => {
  const p = story();
  p.custom = { note: '留给下个版本' };
  const before = structuredClone(p);
  assert.deepEqual(inspect(p), { issues: [], playable: true });
  const dest = (source, h) => p.graph.edges.find((e) => e.source === source && e.sourceHandle === h).target;
  const trace = (o) => dest(dest('A', handleFor(signal(p), o)), 'node:default');
  assert.equal(trace('light'), 'D');
  assert.equal(trace('wait'), 'E');
  assert.equal(handleFor(signal(p), 'other'), undefined);
  assert.deepEqual(p, before);
});
test('continue within scene emits no route; unreachable/default handles must not disguise closed loops', () => {
  const p = story();
  signal(p).activity.exits[0].resume = true;
  assert.equal(handleFor(signal(p), 'light'), null);
  issue(p, '.sourceHandle');
  p.graph.edges[0].sourceHandle = 'node:default';
  assert.equal(inspect(p).playable, true);
  p.graph.edges[2].target = 'B';
  issue(p, 'graph.nodes[1]', 'warning');
  p.graph.edges[2].target = 'A';
  p.graph.nodes.splice(3, 1);
  assert.equal(inspect(p).playable, true);
});
test('invalid target, duplicate clip or option, unknown exit and extra end edge', () => {
  const p = story();
  p.graph.edges[0].target = 'unknown';
  issue(p, 'edges[0]');
  p.graph.edges.push({ id: 'end', source: 'D', sourceHandle: 'node:default', target: 'A' });
  issue(p, 'edges[4].sourceHandle');
  const c = signal(p);
  c.id = 'shot-A';
  c.activity.targets[0].options.push({ id: 'wait', label: '重复' });
  issue(p, '.clips[0].id');
  issue(p, '.options[2].id');
  c.activity.exits[0].when.equals = 'other';
  issue(p, '.exits[0].when');
});
test('hidden and unreachable activities cannot bypass scene exclusivity', () => {
  const p = story();
  const n = structuredClone(p.graph.nodes[0]);
  n.id = 'offscreen';
  n.type = n.data.type = 'scene';
  n.data.timeline.tracks[1].hidden = true;
  n.data.timeline.tracks[1].clips[0].enabled = false;
  n.data.gameplayMode = 'external';
  p.graph.nodes.push(n);
  issue(p, 'nodes[5].data.timeline.tracks[1].clips[0].activity');
});
test('time domains include rate and source offset, never truncate the raw clip', () => {
  const p = story();
  const clip = p.graph.nodes[0].data.timeline.tracks[0].clips[0];
  clip.playbackRate = 2;
  assert.equal(inspect(p).playable, true);
  clip.sourceStart = 12.5;
  issue(p, 'clips[0].duration', 'warning');
  assert.equal(clip.sourceStart, 12.5);
  clip.duration = -1;
  issue(p, 'clips[0].duration');
});
test('path boundaries and transient fields', () => {
  const p = story();
  for (const path of [
    'assets/../x.mp4',
    '/x.mp4',
    'assets/./x.mp4',
    'assets/%2f.mp4',
    'http://a/v.mp4',
    'assets/clip.png',
  ]) {
    p.assets[0].relativePath = path;
    issue(p, 'assets[0].relativePath');
  }
  p.graph.nodes[0].data.timeline.tracks[0].clips[0].src = 'blob:temporary';
  issue(p, '.src');
  p.metadata = { command: 'unsafe' };
  issue(p, '.command');
});
test('malformed input produces diagnostics, not exceptions', () => {
  for (const val of [null, false, [], 1, 'x', { id: 'a' }, {}]) {
    assert.equal(inspect(val).playable, false);
    const p = story();
    p.graph.nodes[0].data.timeline.tracks[1].clips[0].activity.exits = [val];
    assert.equal(inspect(p).playable, false);
  }
});
test('schema and both packaged examples parse offline', () => {
  const schema = read('core/schema.json');
  assert.deepEqual(schema.$defs.sceneType.enum, ['start', 'scene', 'end']);
  for (const name of ['story', 'draft']) {
    const project = read('examples/' + name + '/project.json');
    for (const key of schema.required) assert(Object.hasOwn(project, key));
    for (const asset of project.assets) {
      assert.match(asset.relativePath, new RegExp(schema.$defs.asset.properties.relativePath.pattern));
      assert(
        readFileSync(new URL('../examples/' + name + '/' + asset.relativePath, import.meta.url)).length > 0,
      );
    }
  }
});
test('inactive, continued and default exits resolve with no fallback to an unrelated route', () => {
  const p = story(),
    c = signal(p);
  c.activity.exits.splice(0, 1);
  assert.equal(handleFor(c, 'light'), null);
  issue(p, '.sourceHandle');
  p.graph.edges[0].sourceHandle = 'node:default';
  assert.equal(inspect(p).playable, true);
  p.graph.nodes[0].data.timeline.tracks[1].disabled = true;
  issue(p, '.sourceHandle');
});

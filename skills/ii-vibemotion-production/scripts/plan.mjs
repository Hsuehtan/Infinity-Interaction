import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

function expect(condition, issue) {
  if (!condition) throw new Error(issue);
}
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isKey = (value) => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(value);
const integer = (value, min = 0) => Number.isSafeInteger(value) && value >= min;

function checkPath(relative) {
  expect(
    typeof relative === 'string' &&
      relative &&
      !path.isAbsolute(relative) &&
      !relative.includes('\\') &&
      !relative.includes(':') &&
      !relative.split('/').includes('..'),
    'Expected a project-relative path: ' + relative,
  );
}

export async function localFile(root, relative) {
  checkPath(relative);
  const file = await realpath(path.resolve(root, relative));
  expect(
    file.startsWith(root + path.sep) && (await stat(file)).isFile(),
    'File outside project or missing: ' + relative,
  );
  return file;
}

function rectValid(rect) {
  if (!isObject(rect)) return false;
  const { x, y, width, height } = rect;
  return (
    [x, y, width, height].every(Number.isFinite) &&
    x >= 0 &&
    y >= 0 &&
    width > 0 &&
    height > 0 &&
    x + width <= 1 &&
    y + height <= 1
  );
}

// Only frame timing and local references belong to the film. Each activity uses the
// same data as the editor and MCP. The connected service validates its full schema.
const nonempty = (v) => typeof v === 'string' && v.trim().length > 0;
const activityKey = (v) => isKey(v) && v.length <= 100 && !(v in Object.prototype);

function validateTargets(activity, here) {
  if (activity.kind === 'component') {
    expect(
      /^[a-f0-9]{64}$/.test(activity.digest) && isObject(activity.manifest),
      here + ' missing component package',
    );
    return;
  }
  const temporal = activity.version === 2;
  const ids = new Set();
  expect(Array.isArray(activity.targets) && activity.targets.length > 0, here + ' missing targets');
  for (const target of activity.targets) {
    const path = here + '.targets.' + target?.id;
    expect(activityKey(target?.id) && !ids.has(target.id), path + ' invalid or duplicate target');
    ids.add(target.id);
    expect(
      rectValid(target.rect) && nonempty(target.name) && typeof target.feedback === 'string',
      path + ' needs rect, name and feedback',
    );
    if (temporal) {
      expect(
        target.kind === 'inspect' && ['tap', 'hold'].includes(target.action),
        path + ' invalid timed action',
      );
      if (target.clickCount !== undefined) {
        expect(
          target.action === 'tap' && integer(target.clickCount, 1) && target.clickCount <= 20,
          path + ' invalid click count',
        );
      }
      if (target.key !== undefined)
        expect(target.action === 'tap' && nonempty(target.key), path + ' invalid key');
      continue;
    }
    expect(
      ['inspect', 'step', 'select', 'text', 'number', 'mark', 'place', 'display'].includes(target.kind),
      path + ' invalid action',
    );
    if (target.kind !== 'select') continue;
    const options = new Set();
    expect(Array.isArray(target.options) && target.options.length, path + ' needs options');
    for (const o of target.options) {
      expect(
        activityKey(o?.id) && !options.has(o.id) && nonempty(o.label),
        path + ' invalid or duplicate option',
      );
      options.add(o.id);
      if (target.layout === 'objects' || o.rect !== undefined)
        expect(rectValid(o.rect), path + ' invalid option rect');
    }
  }
}

const entryFields = new Set([
  'interactionId',
  'trackId',
  'window',
  'label',
  'authorAlias',
  'activity',
  'connections',
  'rect',
  'timeoutEffects',
  'relatedMediaClipId',
]);

export function validateActivities(clip, scenes, ids = new Set(), records = new Set()) {
  const items = clip.activities ?? [];
  expect(Array.isArray(items), clip.clipKey + '.activities must be an array');
  let hasBranch = false;
  for (const entry of items) {
    const here = clip.clipKey + '.activities.' + entry?.interactionId;
    expect(
      activityKey(entry?.interactionId) && !ids.has(entry.interactionId),
      here + ' invalid or duplicate id',
    );
    ids.add(entry.interactionId);
    for (const key of Object.keys(entry)) expect(entryFields.has(key), here + ' unexpected field: ' + key);
    if (entry.trackId !== undefined) expect(nonempty(entry.trackId), here + ' invalid track');
    const { activity, window: range, connections = [] } = entry;
    expect(nonempty(entry.label) && isObject(activity), here + ' requires label and activity');
    expect(
      Array.isArray(range) &&
        range.length === 2 &&
        range.every((n) => integer(n)) &&
        range[0] < range[1] &&
        range[1] <= clip.frameCount,
      here + ' invalid [in, out) window',
    );
    expect(
      activityKey(activity.record) && !records.has(activity.record),
      here + ' invalid or duplicate record',
    );
    records.add(activity.record);
    const timed = activity.version === 2 && ['native', 'component'].includes(activity.kind);
    expect(
      !('preset' in activity) &&
        ((activity.version === 1 && !activity.kind) ||
          (timed && ['paused', 'playing'].includes(activity.mode))),
      here + ' unsupported activity',
    );
    validateTargets(activity, here);
    if (activity.version === 1) {
      for (const other of items) {
        if (other === entry) break;
        const [start, end] = other.window;
        if (other.activity.version === 1 && start < range[1] && range[0] < end) {
          expect(
            entry.trackId && other.trackId && entry.trackId !== other.trackId,
            here + ' simultaneous tasks need distinct tracks',
          );
        }
      }
    }
    if (activity.kind === 'native' || (activity.kind === 'component' && activity.mode === 'playing'))
      expect(isObject(activity.timeout), here + ' missing timeout');
    if (entry.timeoutEffects !== undefined)
      expect(activity.kind === 'native', here + ' invalid timeout effects');
    expect(Array.isArray(activity.exits) && activity.exits.length, here + ' missing exits');
    for (const [index, route] of activity.exits.entries()) {
      expect(
        Boolean(route?.when) === (index !== activity.exits.length - 1),
        here + ' final exit alone must be unconditional',
      );
    }
    const routes = [...activity.exits, activity.timeout, activity.cancel, activity.escape].filter(Boolean);
    const unique = new Set(),
      pending = new Set();
    for (const route of routes) {
      expect(
        activityKey(route.id) && !unique.has(route.id) && nonempty(route.name),
        here + ' invalid or duplicate exit',
      );
      unique.add(route.id);
      if (!route.resume) pending.add(route.id);
    }
    if (routes.every((route) => !route.resume)) hasBranch = true;
    expect(Array.isArray(connections), here + ' invalid connections');
    for (const link of connections) {
      expect(pending.delete(link?.exitId), here + ' invalid or duplicate linked exit');
      expect(scenes.has(link.targetSceneId), here + ' unknown scene: ' + link.targetSceneId);
    }
    expect(!pending.size, here + ' unconnected exits: ' + [...pending].join(', '));
  }
  const exit = clip.exit;
  const here = clip.clipKey + '.exit';
  expect(
    isObject(exit) && ['next', 'continue', 'end', 'activity'].includes(exit.type),
    here + ' invalid scene exit',
  );
  if (exit.type === 'next') expect(scenes.has(exit.to), here + ' unknown scene: ' + exit.to);
  if (exit.type === 'activity')
    expect(hasBranch, here + ' needs a branching activity or a scene destination');
}

export async function loadProject(directory, { designOnly = false } = {}) {
  const root = await realpath(directory);
  const plan = JSON.parse(await readFile(await localFile(root, 'motion-plan.json'), 'utf8'));
  const { canvas, clips, resources } = plan;
  expect(plan.version === 2 && isObject(canvas), 'Expected motion-plan version 2 and canvas');
  expect(
    [canvas.width, canvas.height].every((n) => integer(n, 2) && n % 2 === 0) && integer(canvas.fps, 1),
    'Use positive integer fps and even dimensions for H.264',
  );
  expect(isObject(resources) && Array.isArray(clips) && clips.length > 0, 'Expected resources and clips');
  if (!designOnly) await localFile(root, 'index.html');
  const files = new Map();
  for (const [id, asset] of Object.entries(resources)) {
    expect(isKey(id) && ['image', 'audio', 'font'].includes(asset.kind), 'Invalid resource: ' + id);
    checkPath(asset.path);
    if (!designOnly) files.set(id, await localFile(root, asset.path));
  }
  const keys = new Set();
  const ids = new Set(),
    records = new Set();
  const windows = new Map();
  const targets = new Set(clips.map((c) => c.sceneKey));
  for (const scene of plan.externalScenes ?? []) {
    expect(isKey(scene), 'Invalid external scene key');
    targets.add(scene);
  }
  for (const clip of clips) {
    const key = clip.clipKey;
    expect(
      isKey(key) && !keys.has(key) && isKey(clip.sceneKey) && isKey(clip.template),
      'Invalid or duplicate clip: ' + key,
    );
    keys.add(key);
    expect(
      integer(clip.frameCount, 1) && integer(clip.sceneStartFrame),
      key + ' needs an integer frame range',
    );
    expect(isObject(clip.cues), key + ' needs named cues');
    for (const [cue, frame] of Object.entries(clip.cues)) {
      expect(isKey(cue) && integer(frame) && frame < clip.frameCount, key + ': invalid cue ' + cue);
    }
    for (const id of Object.values(clip.art ?? {})) {
      expect(resources[id]?.kind === 'image', key + ' missing art: ' + id);
    }
    for (const sound of clip.audio ?? []) {
      expect(
        resources[sound.asset]?.kind === 'audio' &&
          integer(sound.at) &&
          sound.at < clip.frameCount &&
          integer(sound.sourceStartFrame ?? 0) &&
          (sound.lengthFrames === undefined || integer(sound.lengthFrames, 1)) &&
          Number.isFinite(sound.gain ?? 1) &&
          (sound.gain ?? 1) >= 0,
        key + ' invalid sound: ' + sound.asset,
      );
    }
    validateActivities(clip, targets, ids, records);
    activityDrafts(clip, canvas.fps);
    const group = windows.get(clip.sceneKey) ?? [];
    group.push(clip);
    windows.set(clip.sceneKey, group);
  }
  for (const [scene, group] of windows) {
    group.sort((a, b) => a.sceneStartFrame - b.sceneStartFrame);
    for (let i = 1; i < group.length; i++) {
      const prev = group[i - 1];
      expect(
        prev.sceneStartFrame + prev.frameCount <= group[i].sceneStartFrame,
        scene + ': overlapping clips',
      );
      expect(prev.exit.type === 'continue', scene + ': a non-final clip has an exit');
    }
    expect(group.at(-1).exit.type !== 'continue', scene + ': final clip needs a scene exit');
  }
  return { root, plan, files };
}

// Keep local ids until the assembly step resolves them against the project.
export function activityDrafts(clip, fps) {
  const millis = (frame) => Math.round(((clip.sceneStartFrame + frame) * 1000) / fps);
  return (clip.activities ?? []).map(({ window: [from, to], ...operation }) => {
    const duration = millis(to) - millis(from);
    expect(duration > 0, clip.clipKey + ' empty window at millisecond precision');
    return {
      ...operation,
      type: 'activity.upsert',
      sceneId: clip.sceneKey,
      startTime: millis(from) / 1000,
      duration: duration / 1000,
    };
  });
}

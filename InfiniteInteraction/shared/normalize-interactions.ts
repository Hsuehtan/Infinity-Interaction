import { restoreGameplayModes } from './gameplay';
import { hitConflict } from './hit.mjs';
import type { OpenFMVGraph, TimelineInteractionClip as Clip } from '../app/_types';
import type { CheckpointPolicy } from './checkpoint-policy';

// Deterministic for signed snapshots, repeated imports, command history and the browser.
function key(text: string) {
  if (/^[\w-]{1,100}$/.test(text) && !(text in Object.prototype)) return text;
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return 'id_' + (h >>> 0).toString(36);
}
function unique(id: string, used: Set<string>) {
  let candidate = key(id);
  for (let i = 1; used.has(candidate); i++) candidate = key(id + '_' + i);
  used.add(candidate);
  return candidate;
}
function keyCode(k: string) {
  if (/^[a-z]$/i.test(k)) return 'Key' + k.toUpperCase();
  if (/^\d$/.test(k)) return 'Digit' + k;
  return k === ' ' ? 'Space' : k;
}
function presentation(c: Clip) {
  const s = c.style ?? {};
  const style = {
    normal: {
      ...Object.fromEntries(['cueColor','cueFontSize','counterFontSize','counterColor','countdownColor','countdownTrackColor','textWrap','fontWeight','textAlign','lineHeight','borderOpacity'].flatMap(k=>s[k as keyof typeof s]===undefined?[]:[[k,s[k as keyof typeof s]]])),
      showLabel: true,
      fill: s.fillColor ?? '#182d40',
      opacity: s.fillOpacity ?? (s.preset === 'ghost' ? 0 : 0.86),
      color: s.textColor ?? '#ffffff',
      fontSize: Math.max(10, Math.min(s.fontSize ?? 16, 96)),
      stroke: s.borderColor ?? '#ffffff',
      strokeWidth: s.borderOpacity === 0 ? 0 : (s.borderWidth ?? 0),
      radius: s.shape === 'pill' ? 100 : s.shape === 'rounded' || !s.shape ? 10 : 0,
    },
  };
  const poly =
    s.shape === 'diamond'
      ? [
          [0.5, 0],
          [1, 0.5],
          [0.5, 1],
          [0, 0.5],
        ]
      : s.shape === 'hexagon'
        ? [
            [0.25, 0],
            [0.75, 0],
            [1, 0.5],
            [0.75, 1],
            [0.25, 1],
            [0, 0.5],
          ]
        : null;
  const hit = poly
    ? { type: 'polygon', points: poly.map(([x, y]) => ({ x, y })) }
    : s.shape === 'oval'
      ? { type: 'ellipse' }
      : undefined;
  return {
    style,
    ...(hit ? { hit } : {}),
    ...(s.backgroundImageAssetId ? { backgroundImageAssetId: s.backgroundImageAssetId } : {}),
  };
}
// Some authoring versions permitted overlapping drop zones and stacked options.
// Keep the landing area stationary and move the movable item the shortest viable distance.
type Rect = Clip['rect'];
function clearOf(rect: Rect, others: Rect[]): Rect {
  const free = (r: Rect) => !others.some((other) => hitConflict({ rect: r }, { rect: other }));
  if (free(rect)) return rect;
  for (const scale of [1, 0.9, 0.75, 0.5, 0.25, 0.125, 0.0625]) {
    const width = rect.width * scale,
      height = rect.height * scale;
    const candidates: Rect[] = [];
    for (const x of [rect.x, 0, 1 - width, ...others.flatMap((r) => [r.x - width, r.x + r.width])])
      for (const y of [rect.y, 0, 1 - height, ...others.flatMap((r) => [r.y - height, r.y + r.height])]) {
        if (x >= 0 && y >= 0 && x + width <= 1 && y + height <= 1) candidates.push({ x, y, width, height });
      }
    const distance = (r: Rect) => Math.hypot(r.x - rect.x, r.y - rect.y);
    const result = candidates.sort((a, b) => distance(a) - distance(b)).find(free);
    if (result) return result;
  }
  throw new Error('无法无重叠地布置旧互动');
}
function clear(c: Clip) {
  delete c.style;
  delete c.mode;
  delete c.template;
  delete c.choiceGroupId;
  delete c.qte;
}
type Doc = { graph: OpenFMVGraph; checkpoints?: CheckpointPolicy };
export function normalizeDocument<T extends Doc>(input: T, mapped?: (nodeId:string, ids:ReadonlyMap<string,string>)=>void): T {
  const out = structuredClone(input);
  const graph = out.graph;
  const records = new Set<string>();
  for (const node of graph.nodes)
    for (const track of node.data.timeline?.tracks ?? [])
      for (const c of track.clips) if (c.type === 'button' && c.activity) records.add(c.activity.record);
  for (const node of graph.nodes) {
    const tracks = node.data.timeline?.tracks ?? [];
    const hidden = new Set(tracks.filter((t) => t.hidden).flatMap((t) => t.clips.map((c) => c.id)));
    const clips = tracks.flatMap((t) => t.clips);
    const buttons = clips.filter((c): c is Clip => c.type === 'button');
    const handles = new Map<string, string>(),
      ids = new Map<string, string>(),
      removed = new Set<Clip>();
    const seen = new Set<string>();
    const occupied = new Set(clips.map((c) => c.id));
    for (const clip of buttons) {
      if (clip.activity) {
        const a = clip.activity;
        if ('preset' in a && a.preset) {
          delete a.preset;
          if (a.version === 1) {
            a.completion ??= 'submit';
            for (const t of a.targets) {
              if (t.kind === 'place' && t.drop && hitConflict(t, { rect: t.drop })) {
                t.rect = clearOf(t.rect, [
                  t.drop,
                  ...a.targets
                    .filter((x) => x !== t && !x.disabled && x.kind !== 'display')
                    .flatMap((x) => (x.drop ? [x.rect, x.drop] : [x.rect])),
                ]);
              }
              if (t.kind === 'level') t.kind = 'select';
            }
          }
        }
        clear(clip);
        continue;
      }
      const group = clip.choiceGroupId;
      if (group && seen.has(group)) continue;
      if (group) seen.add(group);
      const members = group ? buttons.filter((c) => !c.activity && c.choiceGroupId === group) : [clip];
      const visible = (c: Clip) => c.enabled !== false && !c.hidden && !hidden.has(c.id);
      const main = members.find(visible) ?? clip;
      for (const c of members) if (c !== main) removed.add(c);
      const id = group ? unique(group, occupied) : main.id;
      const record = unique('interaction_' + node.id + '_' + id, records);
      const qte =
        main.mode === 'qte' ||
        !!main.qte ||
        ['timed_click', 'rapid_click', 'region'].includes(main.template ?? '');
      const timed = qte || !main.pauseOnShow;
      const used = new Set(['resume', 'timeout']);
      const entries = members.map((c, index) => {
        const opt = group ? unique(c.id, used) : 'click';
        const label = (c.label?.trim() || c.name?.trim() || '点击').slice(0, 120);
        ids.set(c.id, id);
        handles.set('button:' + c.id + ':click', 'activity:' + id + ':' + opt);
        const appearance = presentation(c);
        return {
          id: opt,
          label,
          rect: c.rect ?? {
            x: 0.1,
            y: 0.1 + index * (0.8 / members.length),
            width: 0.8,
            height: Math.min(0.15, 0.7 / members.length),
          },
          ...appearance,
          ...(group && c.authorAlias ? { authorAlias: c.authorAlias } : {}),
          ...(c.keyframes?.length ? { keyframes: c.keyframes } : {}),
          ...(group && !visible(c) ? { disabled: true } : {}),
          ...(group && c.achievementActions?.success?.length
            ? { effects: c.achievementActions.success }
            : {}),
        };
      });
      if (group) {
        const prior: Rect[] = [];
        for (const o of entries) {
          o.rect = clearOf(o.rect, prior);
          prior.push(o.rect);
        }
      }
      const exits = entries.map((o) => ({
        id: o.id,
        name: o.label,
        ...(group ? { when: timed ? { field: o.id, equals: true } : { field: 'choice', equals: o.id } } : {}),
      }));
      const effects =
        !group && main.achievementActions?.success?.length
          ? { effects: main.achievementActions.success }
          : {};
      const base = {
        record,
        ...effects,
        exits: group ? [...exits, { id: 'resume', name: '其他情况', resume: true }] : exits,
      };
      const q = main.qte;
      if (timed) handles.set('button:' + main.id + ':timeout', 'activity:' + id + ':timeout');
      const linked = graph.edges.some(
        (e) => e.source === node.id && (e.sourceHandle === 'button:' + main.id + ':timeout' || e.sourceHandle === 'activity:' + id + ':timeout'),
      );
      const targets = entries.map((o) => ({
        ...o,
        kind: 'inspect',
        action: 'tap',
        name: o.label,
        feedback: '',
        ...(q?.input === 'space'
          ? { key: keyCode(q.keyLabel || 'Space'), keyLabel: q.keyLabel || 'Space' }
          : {}),
        ...(q?.prompt ? { hint: q.prompt } : {}),
        clickCount: Math.min(20, Math.max(1, q?.clickCount ?? (main.template === 'rapid_click' ? 5 : 1))),
        showCueLabel: q?.showCueLabel ?? qte,
        showCountdown: q?.showCountdown ?? qte,
      }));
      const a = timed
        ? {
            ...base,
            version: 2,
            kind: 'native',
            mode: main.pauseOnShow ? 'paused' : 'playing',
            targets,
            completion: { any: true },
            timeout: { id: 'timeout', name: '超时', ...(!linked ? { resume: true } : {}) },
          }
        : {
            ...base,
            version: 1,
            completion: 'auto',
            minimum: 1,
            targets: group
              ? [
                  {
                    id: 'choice',
                    kind: 'select',
                    name: '选择',
                    rect: main.rect ?? entries[0].rect,
                    layout: 'objects',
                    options: entries,
                    required: true,
                    feedback: '',
                  },
                ]
              : [
                  {
                    ...entries[0],
                    kind: 'inspect',
                    name: entries[0].label,
                    feedback: '',
                    detail: false,
                  },
                ],
          };
      main.activity = a as Clip['activity'];
      main.pauseOnShow = !timed || !!main.pauseOnShow;
      main.id = id;
      main.rect ??= entries[0].rect;
      main.label ||= entries[0].label;
      delete main.keyframes;
      if (group) {
        main.label = '选择';
      }
      if (main.achievementActions?.timeout?.length)
        main.achievementActions = { success: [], timeout: main.achievementActions.timeout };
      else delete main.achievementActions;
      clear(main);
    }
    if (removed.size)
      for (const tr of tracks) tr.clips = tr.clips.filter((c) => c.type !== 'button' || !removed.has(c));
    for (const edge of graph.edges)
      if (edge.source === node.id && edge.sourceHandle && handles.has(edge.sourceHandle))
        edge.sourceHandle = handles.get(edge.sourceHandle)!;
    if(ids.size) mapped?.(node.id,ids);
    const policy = out.checkpoints;
    if (policy?.clips) {
      const overrides = new Map<string, (typeof policy.clips)[number]>();
      policy.clips = policy.clips.filter((rule) => {
        if (rule.nodeId !== node.id) return true;
        rule.clipId = ids.get(rule.clipId) ?? rule.clipId;
        const prev = overrides.get(rule.clipId);
        if (!prev) {
          overrides.set(rule.clipId, rule);
          return true;
        }
        prev.sensitive ||= rule.sensitive;
        for (const phase of ['before', 'after'] as const)
          if (rule[phase] === 'manual' || prev[phase] === 'off') prev[phase] = rule[phase];
        return false;
      });
    }
  }
  // Old undo snapshots can still point at already deleted scenes or controls.
  // All live legacy handles have been mapped above. Never guess by destination.
  out.graph.edges = out.graph.edges.filter(edge => {
    const match = /^button:(.+):(click|timeout)$/.exec(edge.sourceHandle ?? '');
    if (!match) return true;
    const source = out.graph.nodes.find(n => n.id === edge.source);
    if (!source || !out.graph.nodes.some(n => n.id === edge.target)) return false;
    for (const track of source.data.timeline?.tracks ?? []) for (const clip of track.clips) {
      if (clip.type !== 'button' || !clip.activity) continue;
      const a = clip.activity;
      const route = match[2] === 'timeout'
        ? (clip.id === match[1] && 'timeout' in a ? a.timeout : undefined)
        : a.exits.find(r => r.id === match[1] || (clip.id === match[1] && r.id === 'click'));
      if (!route || route.resume) continue;
      edge.sourceHandle = 'activity:' + clip.id + ':' + route.id;
      return true;
    }
    return false;
  });
  restoreGameplayModes(graph.nodes);
  return out;
}
export function normalizeInteractions<T extends OpenFMVGraph>(graph: T): T {
  return normalizeDocument({ graph }).graph;
}

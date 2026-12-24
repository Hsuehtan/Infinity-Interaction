import { trackIssues } from './tracks.mjs';
import { referenceIssues } from './references.mjs';
// Local v1. Mirrors NodeTimeline v2 and nodeOutputs at platform 138406c.
// Validation never normalizes or edits the source object. No filesystem or browser imports.
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => typeof v === 'string' && v.trim().length > 0;
const id = (v) =>
  text(v) &&
  v.length <= 160 &&
  !/[\s:/\\?#%\u0000-\u001f]/u.test(v) &&
  !Object.hasOwn(Object.prototype, v) &&
  v !== 'prototype' &&
  !/[\ud800-\udfff]/u.test(v);
const positive = (v) => Number.isFinite(v) && v > 0;
const nonneg = (v) => Number.isFinite(v) && v >= 0;
const formats = { image: /\.(png|jpe?g|webp|svg)$/i, video: /\.(mp4|webm)$/i, audio: /\.(wav|mp3|m4a|ogg)$/i };
const media = (t) => typeof t === 'string' && Object.hasOwn(formats, t);
// Local sourceDuration is the whole file. sourceSpan reserves an explicitly
// edited in/out range even if playback uses a shorter interval.
export function sourceEnd(clip) {
  if (clip.type === 'video' && clip.freezeFrameTime !== undefined) return clip.freezeFrameTime;
  return (clip.sourceStart ?? 0) + Math.max(clip.sourceSpan ?? 0, clip.duration * (clip.playbackRate ?? 1));
}
export function handleFor(clip, optionId) {
  const a = clip?.activity,
    t = a?.targets?.[0];
  if (
    t?.kind !== 'select' ||
    !Array.isArray(t.options) ||
    !t.options.some((o) => o?.id === optionId) ||
    !Array.isArray(a.exits)
  )
    return;
  const exit = a.exits.find((e) => e && (!e.when || (e.when.field === t.id && e.when.equals === optionId)));
  if (exit) return exit.resume ? null : 'activity:' + clip.id + ':' + exit.id;
}
function reachable(seeds, adj) {
  const seen = new Set(seeds);
  for (const n of seen) for (const next of adj.get(n) ?? []) seen.add(next);
  return seen;
}
export function inspect(project) {
  const issues = [];
  function error(path, message) {
    issues.push({ path, message, severity: 'error' });
  }
  function warn(path, message) {
    issues.push({ path, message, severity: 'warning' });
  }
  function rows(xs, path, f, ids = new Set()) {
    if (!Array.isArray(xs)) {
      error(path, '应为列表');
      return;
    }
    xs.forEach((x, i) => {
      const p = path + '[' + i + ']';
      if (!object(x)) {
        error(p, '应为对象');
        return;
      }
      if (!id(x.id)) error(p + '.id', '需要稳定的标识，不含空格或路径分隔符');
      else if (ids.has(x.id)) error(p + '.id', '标识重复：' + x.id);
      else ids.add(x.id);
      f(x, p);
    });
  }
  if (!object(project)) {
    error('$', '应为工程对象');
    return { issues, playable: false };
  }
  if (project.format !== 'ii-local') error('format', '仅支持 ii-local');
  if (project.schemaVersion !== 1) error('schemaVersion', '工程版本不受支持');
  if (!id(project.id)) error('id', '工程标识无效');
  if (!text(project.title)) error('title', '请填写工程名称');
  if (!['16:9', '9:16', '1:1'].includes(project.settings?.ratio))
    error('settings.ratio', '请选择 16:9、9:16 或 1:1');
  if (!text(project.settings?.language)) error('settings.language', '请填写语言');
  if (!Array.isArray(project.references)) error('references', '需要设定列表，可为空');
  const assets = new Map(),
    nodes = new Map(),
    starts = [],
    ends = [],
    adj = new Map(),
    back = new Map();
  rows(project.assets, 'assets', (a, p) => {
    assets.set(a.id, a);
    if (!media(a.type)) error(p + '.type', '未知素材类型');
    const path = a.relativePath;
    if (
      !text(path) ||
      !path.startsWith('assets/') ||
      /[\\:%?#\u0000-\u001f]/.test(path) ||
      path.split('/').some((s) => ['', '.', '..'].includes(s))
    )
      error(p + '.relativePath', '只允许 assets/ 内的普通相对路径');
    else if (media(a.type) && !formats[a.type].test(path))
      error(p + '.relativePath', '文件扩展名与素材类型不符');
    if (a.duration !== undefined && !positive(a.duration)) error(p + '.duration', '源时长必须大于 0 秒');
  });
  // Inspect even inactive branches. Never interpret unknown extension data as an action.
  const stack = [[project, '', 0]];
  while (stack.length) {
    const [obj, p, depth] = stack.pop();
    if (depth > 80) {
      error(p, '字段嵌套过深');
      break;
    }
    for (const [key, v] of Object.entries(obj)) {
      const field = Array.isArray(obj) ? p + '[' + key + ']' : (p ? p + '.' : '') + key;
      if (
        [
          '__proto__',
          'constructor',
          'prototype',
          'src',
          'poster',
          'backgroundImageSrc',
          'assetUrls',
          'apiKey',
          'accessToken',
          'shell',
          'command',
          'onload',
          'onerror',
        ].includes(key)
      )
        error(field, '请移除临时地址、凭据或执行指令');
      if (v && typeof v === 'object') stack.push([v, field, depth + 1]);
      if (typeof v === 'number' && !Number.isFinite(v)) error(field, '数值超出范围');
    }
  }
  rows(project.graph?.nodes, 'graph.nodes', (node, p) => {
    const { data, type } = node;
    if (!['scene', 'start', 'end'].includes(type)) error(p + '.type', '未知场景类型');
    if (!Number.isFinite(node.position?.x) || !Number.isFinite(node.position?.y))
      error(p + '.position', '需要画布坐标 x 与 y');
    if (type === 'start') starts.push(node.id);
    if (type === 'end') ends.push(node.id);
    const outputs = new Set(),
      required = new Set(),
      linked = new Set();
    nodes.set(node.id, { p, outputs, required, linked });
    if (!object(data)) return error(p + '.data', '缺少场景内容');
    if (data.type !== type) error(p + '.data.type', '节点类型与场景类型不一致');
    if (!text(data.title)) error(p + '.data.title', '请填写场景标题');
    if (data.bodyText !== undefined && typeof data.bodyText !== 'string')
      error(p + '.data.bodyText', '正文必须是文字');
    if (!['native', 'external'].includes(data.gameplayMode))
      error(p + '.data.gameplayMode', '请选择原生或外部玩法');

    let visual = false,
      needsDefault = true;
    const tl = data.timeline,
      q = p + '.data.timeline',
      clipIds = new Set();
    if (tl !== undefined) {
      if (tl?.version !== 2) error(q + '.version', '需要时间线版本 2');
      if (!nonneg(tl?.duration)) error(q + '.duration', '时间线时长不能小于 0 秒');
      rows(tl?.tracks, q + '.tracks', (track, r) => {
        if (!['media', 'audio', 'interaction', 'achievement', 'overlay', 'subtitle'].includes(track.type))
          error(r + '.type', '轨道类型不受支持');
        for (const k of ['hidden', 'enabled', 'disabled'])
          if (track[k] !== undefined && typeof track[k] !== 'boolean')
            error(r + '.' + k, '轨道状态必须是布尔值');
        rows(
          track.clips,
          r + '.clips',
          (c, s) => {
            const active =
              !track.hidden && !track.disabled && track.enabled !== false && !c.hidden && c.enabled !== false;
            if (!positive(c.duration)) error(s + '.duration', '片段时长须大于 0 秒');
            if (!nonneg(c.startTime)) error(s + '.startTime', '片段起点不能小于 0 秒');
            if (!(c.type==='subtitle' && c.mediaClipId) && c.startTime + c.duration > tl.duration + 0.001) warn(s + '.duration', '片段超出时间线末尾');
            for (const k of ['enabled', 'hidden'])
              if (c[k] !== undefined && typeof c[k] !== 'boolean') error(s + '.' + k, '应为布尔值');
            if (media(c.type)) {
              if (
                !['media', 'audio', 'overlay'].includes(track.type) ||
                (track.type === 'audio' && c.type !== 'audio')
              )
                error(s + '.type', '轨道与媒体不匹配');
              if (active && c.type !== 'audio') visual = true;
              const a = assets.get(c.assetId);
              if (!id(c.assetId)) error(s + '.assetId', '请指定素材标识');
              else if (!a) warn(s + '.assetId', '未登记素材 ' + c.assetId);
              else if (c.type !== a.type && !(c.type === 'audio' && a.type === 'video'))
                error(s + '.assetId', '片段与素材类型不符');
              if (c.sourceStart !== undefined && !nonneg(c.sourceStart))
                error(s + '.sourceStart', '源入点不能小于 0 秒');
              if (c.playbackRate !== undefined && !positive(c.playbackRate))
                error(s + '.playbackRate', '速度必须大于 0');
              if (c.sourceDuration !== undefined && !positive(c.sourceDuration))
                error(s + '.sourceDuration', '源时长必须大于 0');
              if (c.sourceSpan !== undefined && !positive(c.sourceSpan))
                error(s + '.sourceSpan', '源区间长度必须大于 0');
              if (c.freezeFrameTime !== undefined && (c.type !== 'video' || !nonneg(c.freezeFrameTime)))
                error(s + '.freezeFrameTime', '请指定视频定格时间');
              const length = a?.duration ?? c.sourceDuration;
              if (
                c.type !== 'image' &&
                length !== undefined &&
                sourceEnd(c) > length + 0.001
              )
                warn(s + '.duration', '裁剪超过素材实际时长');
              return;
            }
            if (c.type === 'achievement' || c.type === 'subtitle') {

              return;
            }
            if (c.type !== 'button' || track.type !== 'interaction')
              return error(s + '.type', '互动只能放在互动轨道');
            const a = c.activity,
              b = s + '.activity';
            if (!object(a)) return error(b, '缺少互动数据');
            if (a.version === 2 && !['native', 'component'].includes(a.kind))
              return error(b + '.kind', '未知互动类型');
            const external = a.version === 2 && a.kind === 'component';
            if (external !== (data.gameplayMode === 'external'))
              error(b, '场景内原生和外部玩法不能混用，隐藏或禁用轨也需检查');
            if (![1, 2].includes(a.version)) return error(b + '.version', '未知互动版本');
            if (!external && !Array.isArray(a.targets)) return error(b + '.targets', '需要互动目标列表');
            if (!Array.isArray(a.exits)) return error(b + '.exits', '需要互动出口列表');
            if (active && type === 'end') error(b, '结局不能再设置互动去向');
            const handles = new Set();
            const route = (e, j) => {
              if (e.name !== undefined && !text(e.name)) error(j + '.name', '无效的出口名称');
              if (e.resume !== undefined && typeof e.resume !== 'boolean')
                error(j + '.resume', '续播标记应为布尔值');
              if (active && !e.resume) {
                const handle = 'activity:' + c.id + ':' + e.id;
                outputs.add(handle);
                required.add(handle);
              }
            };
            // Same route order as shared/activity.ts and nodeOutputs.ts.
            rows(a.exits, b + '.exits', route, handles);
            for (const key of a.version === 2 ? ['timeout', 'cancel', 'escape'] : ['cancel', 'escape'])
              if (a[key] !== undefined) rows([a[key]], b + '.' + key, route, handles);
            if (a.version !== 1 || a.targets[0]?.kind !== 'select' || a.targets.length !== 1) {
              if (!external) {
                rows(a.targets, b + '.targets', (t, loc) => {
                  if (!text(t.kind)) error(loc + '.kind', '缺少互动目标类型');
                  if (t.kind === 'select' || t.options !== undefined)
                    rows(t.options, loc + '.options', (o, j) => {
                      if (!text(o.label)) error(j + '.label', '请填写选项文案');
                    });
                });
                if (a.version === 2 && !object(a.completion)) error(b + '.completion', '需要完成条件');
              }
              const allBranch = a.version === 2 && a.kind === 'native' && a.completion?.any &&
                a.targets.every(t => t?.disabled || a.exits.some(e => e?.when?.field === t?.id && !e?.resume));
              if (active && !a.cancel?.resume && !a.timeout?.resume && (allBranch || !a.exits.some(e => e?.resume)))
                needsDefault = false;
              return;
            }
            if (a.targets[0].disabled && active) warn(b + '.targets[0]', '当前唯一选项组已禁用');
            const t = a.targets[0],
              opts = new Set(),
              used = new Set();
            if (!id(t.id)) error(b + '.targets[0].id', '无效的选项目标');
            rows(
              t.options,
              b + '.targets[0].options',
              (o, j) => {
                if (!text(o.label)) error(j + '.label', '请填写选项文案');
              },
              opts,
            );
            if (!opts.size) warn(b + '.targets[0].options', '尚无可选项');
            let fallback = false;
            if (Array.isArray(a.exits))
              a.exits.forEach((e, i) => {
                if (!object(e)) return;
                const loc = b + '.exits[' + i + ']';
                if (fallback) error(loc, '兜底出口必须置于最后');
                if (e.when === undefined) fallback = true;
                else if (e.when?.field !== t.id || !opts.has(e.when?.equals))
                  error(loc + '.when', '出口条件未对应已有选项');
                else if (used.has(e.when.equals)) error(loc + '.when', '同一选项重复设置去向');
                else used.add(e.when.equals);
              });
            if (!active) return;
            const enabled = Array.isArray(t.options) ? t.options.filter(o => object(o) && !o.disabled) : [];
            const routes = enabled.map(o => handleFor(c, o.id));
            if (routes.includes(undefined)) warn(b + '.exits', '选项缺少结果');
            if (!a.cancel?.resume && (!a.exits.some(e => e?.resume) ||
              (!t.disabled && !t.when && (t.required || a.minimum > 0) && routes.every(Boolean))))
              needsDefault = false;
          },
          clipIds,
        );
      });
    }
    if (!visual) warn(q, '尚未设置可见画面');
    if (type !== 'end') {
      outputs.add('node:default');
      if (needsDefault) required.add('node:default');
    }
  });
  if (starts.length !== 1) warn('graph.nodes', '请设置唯一开场');
  if (!ends.length) warn('graph.nodes', '请添加结局');
  rows(project.graph?.edges, 'graph.edges', (e, p) => {
    const n = nodes.get(e.source);
    if (!n || !nodes.has(e.target)) return error(p, '连线指向不存在的场景');
    if (!n.outputs.has(e.sourceHandle))
      return error(p + '.sourceHandle', '出口无效，请检查场景、互动和续播设置');
    if (n.linked.has(e.sourceHandle)) return error(p + '.sourceHandle', '同一出口不能连接多个场景');
    n.linked.add(e.sourceHandle);
    if (n.required.has(e.sourceHandle)) {
      if (!adj.has(e.source)) adj.set(e.source, []);
      if (!back.has(e.target)) back.set(e.target, []);
      adj.get(e.source).push(e.target);
      back.get(e.target).push(e.source);
    }
  });
  const live = reachable(starts, adj),
    finished = reachable(ends, back);
  for (const [key, n] of nodes) {
    for (const h of n.required) if (!n.linked.has(h)) warn(n.p, '缺少去向 ' + h);
    if (!live.has(key)) warn(n.p, '从开场无法到达此幕');
    else if (!finished.has(key)) warn(n.p, '无法抵达结局，请检查断线或循环');
  }
  if (!issues.some(i=>i.severity==='error')) issues.push(...trackIssues(project), ...referenceIssues(project));
  return { issues, playable: !issues.length };
}

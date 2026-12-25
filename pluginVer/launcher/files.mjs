import {assetUses} from '../core/references.mjs';
import { guardReferences } from './references.mjs';
import { inspectPackages } from './gameplay.mjs';
import { validateSvg } from './svg.mjs';
import { movieDuration } from './duration.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { inspect, sourceEnd } from '../core/project.mjs';

export const hash = (data) => crypto.createHash('sha256').update(data).digest('hex');
export const token = () => crypto.randomBytes(24).toString('hex');
export const limit = 8 * 1024 * 1024;
export function fail(error, status = 422, issues = []) {
  throw Object.assign(new Error(error), { status, issues });
}
export function rootOf(dir) {
  const root = fs.realpathSync(dir);
  if (!fs.statSync(root).isDirectory() || root === path.parse(root).root) fail('请选择具体的工程目录');
  return root;
}
function ordinary(root, relative) {
  if (
    typeof relative !== 'string' ||
    relative.includes('\\') ||
    relative.includes('\0') ||
    relative.split('/').some((x) => !x || x === '.' || x === '..')
  )
    fail('路径必须在工程内');
  let p = root;
  for (const part of relative.split('/')) {
    p = path.join(p, part);
    if (fs.lstatSync(p).isSymbolicLink()) fail('不允许符号链接');
  }
  const s = fs.statSync(p, { bigint: true });
  if (!s.isFile() || fs.realpathSync(p) !== p) fail('不是普通工程文件');
  return { p, s };
}
export function read(root) {
  try {
    const { p, s } = ordinary(root, 'project.json');
    if (s.size > limit) fail('project.json 超出 8 MiB');
    const bytes = fs.readFileSync(p);
    const project = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return { bytes, project, digest: hash(bytes) };
  } catch (e) {
    if (e.status) throw e;
    fail('project.json 不可读或尚未写完，请检查文件和 JSON 格式');
  }
}
export function validate(project) {
  if (project?.format !== 'ii-local' || project?.schemaVersion !== 1)
    fail('project.json 的 format 或 schemaVersion 不支持，禁止回写');
  const result = inspect(project);
  if (result.issues.some((x) => x.severity === 'error')) fail('请修复工程结构后再保存', 422, result.issues);
  return result;
}
const types = {
  '.svg':'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
};
const cache = new Map();
// Probe track handlers, never the compressed payload. An unreadable container
// has unknown sound state, so the editor cannot silently drop a soundtrack.
function movieAudio(fd, size) {
  const boxes = ['moov', 'trak', 'mdia', 'hdlr'];
  const buf = Buffer.alloc(28);
  let budget = 4096, hasAudio;
  function visit(pos, end, level) {
    while (pos + 8 <= end) {
      const n = fs.readSync(fd, buf, 0, Math.min(end - pos, buf.length), pos);
      if (--budget < 0 || n < 8) return false;
      const type = buf.toString('ascii', 4, 8);
      let len = buf.readUInt32BE(0), header = 8;
      if (len === 1) {
        if (n < 16) return false;
        header = 16;
        len = Number(buf.readBigUInt64BE(8));
      }
      if (!len) len = end - pos;
      if (len < header || !Number.isSafeInteger(len) || len > end - pos) return false;
      if (type === boxes[level]) {
        if (type === 'hdlr') {
          if (Math.min(n, len) < header + 12) return false;
          const handler = buf.toString('ascii', header + 8, header + 12);
          if (handler === 'soun') hasAudio = true;
          if (handler === 'vide') hasAudio ??= false;
        } else if (!visit(pos + header, pos + len, level + 1)) return false;
      }
      pos += len;
    }
    return true;
  }
  if (visit(0, size, 0)) return hasAudio;
}
export function asset(root, a) {
  if (!a?.relativePath?.startsWith('assets/')) fail('仅能读取 assets/ 下的文件');
  const { p, s } = ordinary(root, a.relativePath);
  const ext = path.extname(p).toLowerCase(),
    type = types[ext];
  if (!type?.startsWith(a.type + '/') || !s.size) fail('文件为空或媒体类型不符');
  const key = [p, s.ino, s.size, s.ctimeNs, s.mtimeNs].join(':');
  let info = cache.get(key);
  if (!info) {
    const fd = fs.openSync(p, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      const buf = Buffer.alloc(256 * 1024),
        h = crypto.createHash('sha256');
      let count = fs.readSync(fd, buf);
      const sig = buf.subarray(0, Math.min(count, 32)).toString('latin1');
      const signatures = {
        '.png': /^\x89PNG\r\n\x1a\n/,
        '.jpg': /^\xff\xd8\xff/,
        '.jpeg': /^\xff\xd8\xff/,
        '.webp': /^RIFF....WEBP/s,
        '.mp4': /^....ftyp/s,
        '.m4a': /^....ftyp/s,
        '.ogg': /^OggS/,
        '.webm': /^\x1aE\xdf\xa3/,
        '.mp3': /^(ID3|\xff[\xe0-\xff])/,
        '.wav': /^RIFF....WAVE/s,
      };
      if(ext==='.svg'){
        if(s.size>2097152n)fail('SVG 文件过大');
        validateSvg(fs.readFileSync(p));
      } else if (!signatures[ext].test(sig)) fail('文件内容与格式不符');
      while (count) {
        h.update(buf.subarray(0, count));
        count = fs.readSync(fd, buf);
      }
      info = {
        digest: h.digest('hex'),
        duration: type.endsWith('/mp4') ? movieDuration(p, Number(s.size)) : undefined,
        hasAudio: type === 'video/mp4' ? movieAudio(fd, Number(s.size)) : undefined,
      };
      if (cache.size > 2000) cache.clear();
      cache.set(key, info);
    } finally {
      fs.closeSync(fd);
    }
  }
  return {
    p,
    type,
    size: Number(s.size),
    ...info,
  };
}
export function state(root) {
  const { project, digest } = read(root);
  const { issues, playable } = validate(project);
  const media = Object.create(null);
  for (const [i, a] of project.assets.entries()) {
    try {
      const info = asset(root, a);
      media[a.id] = {
        url: './media/' + encodeURIComponent(a.id) + '/' + info.digest,
        digest: info.digest,
        size: info.size,
        mime: info.type,
        hasAudio: info.hasAudio,
        duration: info.duration,
      };
    } catch (e) {
      issues.push({
        path: 'assets[' + i + '].relativePath',
        message: a.relativePath + ' · ' + (e.status ? e.message : '文件缺失或不可读'),
        severity: 'warning',
      });
    }
  }
  const uses=assetUses(project);
  project.assets.forEach((a,i)=>{
    const frame=a.metadata?.frameSource;
    if(!frame)return;
    const warn=reason=>issues.push({path:'assets['+i+'].metadata.frameSource',severity:'warning',
      message:(a.name||a.id)+' · '+reason+' · '+(uses.get(a.id)?.map(u=>u.label).join('、')||'暂无引用')});
    if(media[a.id]&&a.metadata.sha256&&media[a.id].digest!==a.metadata.sha256)warn('抽帧图片已被替换，当前图片与原始抽帧不符');
    if(media[frame.assetId]&&media[frame.assetId].digest!==frame.digest)warn('源视频已变更，请核对抽帧来源');
  });
  let inRange = true;
  project.graph.nodes.forEach((n, i) =>
    n.data.timeline?.tracks.forEach((t, j) =>
      t.clips.forEach((c, k) => {
        const duration = media[c.assetId]?.duration;
        if (duration && sourceEnd(c) > duration + 0.001) {
          inRange = false;
          issues.push({
            path: 'graph.nodes[' + i + '].data.timeline.tracks[' + j + '].clips[' + k + ']',
            message: '源出点超过文件实际时长 ' + duration + ' 秒',
            severity: 'warning',
          });
        }
      }),
    ),
  );
  const gameplay = inspectPackages(root,project);
  issues.push(...gameplay.issues);
  const revision = hash(digest + JSON.stringify(media)+ (gameplay.revision??''));
  return {
    digest,
    revision,
    project,
    media,
    issues,
    playable: playable && !gameplay.issues.length && inRange && Object.keys(media).length === project.assets.length,
  };
}
// Only the platform's local edit surface is writable. In particular an HTTP
// client can never register a file, replace the asset table or write an API key.
function protectedProject(p) {
  const { title, settings, graph, achievements, references, checkpoints, ...project } = p;
  const { ratio, language, ...otherSettings } = settings;
  const { nodes, edges, ...otherGraph } = graph;
  return { project, otherSettings, otherGraph };
}

function protectedNode(n) {
  const { id, type, position, data, ...node } = n;
  const { x, y, ...otherPosition } = position;
  const { title, type: kind, bodyText, timeline, gameplayMode, ...otherData } = data;
  return { node, otherPosition, otherData };
}

function protectedEdge(e) {
  const { id, source, sourceHandle, target, ...fields } = e;
  return fields;
}

function validLanguage(value) {
  if (value.length > 20) return false;
  if (/^x(?:-[a-z0-9]{1,8})+$/i.test(value)) return true;
  try {
    return Intl.getCanonicalLocales(value).length === 1;
  } catch {
    return false;
  }
}

function checkInteractionAssets(activity, file) {
  const requireType = (id, type) => {
    if (id !== undefined && file(id).asset.type !== type) fail('互动素材类型不匹配');
  };
  if(activity.kind==='component')return;
  for (const target of activity.targets) {
    requireType(target.assetId, activity.version === 2 ? 'audio' : target.media ?? 'image');
    requireType(target.backgroundImageAssetId, 'image');
    for (const option of target.options ?? []) {
      requireType(option.assetId, 'image');
      requireType(option.backgroundImageAssetId, 'image');
      requireType(option.transition?.assetId, 'video');
    }
  }
}

// Recognize exact snapshots previously served in this process so that undo can
// restore a deleted extension-bearing node or a clip lacking optional metadata.
// Never skip project ownership, file/type checks or trim checks for a restore.
const history = new Map();
function remember(root, project) {
  if (!history.has(root) && history.size >= 64) history.delete(history.keys().next().value);
  const ids = history.get(root) ?? new Set();
  if (ids.size >= 128) ids.delete(ids.values().next().value);
  ids.add(hash(JSON.stringify(project)));
  history.set(root, ids);
}

function restrict(root, old, next) {
  if (!isDeepStrictEqual(protectedProject(old), protectedProject(next)))
    fail('请由 Agent 修改素材登记、设定和其他工程字段');
  const restoring = history.get(root)?.has(hash(JSON.stringify(next)));
  if (next.title !== old.title && next.title.length > 120) fail('项目名称最多 120 个字');
  if (next.settings.language !== old.settings.language && !validLanguage(next.settings.language))
    fail('语言标识无效，请使用 zh-CN、en 或 ja-JP 等格式');
  if (next.graph.nodes.length > 1000 && next.graph.nodes.length > old.graph.nodes.length)
    fail('场景数量超限');

  const assets = new Map(old.assets.map(a => [a.id, a]));
  const checked = new Map();
  const file = id => {
    if (!checked.has(id)) {
      const a = assets.get(id);
      if (!a) fail('素材尚未登记，请先由 Agent 添加');
      try {
        checked.set(id, { asset: a, ...asset(root, a) });
      } catch {
        fail('素材文件不可读，请检查 ' + a.relativePath);
      }
    }
    return checked.get(id);
  };
  const nodes = new Map(old.graph.nodes.map(n => [n.id, n]));
  for (const node of next.graph.nodes) {
    const prior = nodes.get(node.id);
    const before = prior?.data;
    const data = node.data;
    if (before && before.gameplayMode!==data.gameplayMode && before.timeline?.tracks.some(t=>t.locked&&t.clips.some(c=>c.type==='button')))
      fail('请先解锁互动轨');
    if (!restoring) {
      const fields = protectedNode(node);
      if (prior ? !isDeepStrictEqual(fields, protectedNode(prior)) :
          (Object.values(fields).some(f => Object.keys(f).length) &&
           !old.graph.nodes.some(n => isDeepStrictEqual(fields, protectedNode(n)))))
        fail('场景含不可编辑字段');
    }
    if (data.title !== before?.title && data.title.length > 120) fail('场景名称最多 120 个字');
    if (data.bodyText !== before?.bodyText && data.bodyText?.length > 100000) fail('场景正文过长');
    if (isDeepStrictEqual(before?.timeline, data.timeline)) continue;
    const clips = new Map(before?.timeline?.tracks.flatMap(t => t.clips.map(c => [c.id, c])));
    for (const track of data.timeline?.tracks ?? []) {
      for (const c of track.clips) {
        const previous = clips.get(c.id);
        if (isDeepStrictEqual(previous, c)) continue;
        if (c.type === 'button') {
          checkInteractionAssets(c.activity, file);
          continue;
        }
        if (!['audio', 'image', 'video'].includes(c.type)) continue;
        const info = file(c.assetId);
        const extracted = c.type === 'audio' && info.asset.type === 'video' && info.hasAudio;
        if (c.type !== info.asset.type && !extracted) fail('片段与素材类型不匹配');
        if (c.type === 'image') continue;
        const duration = info.duration ?? info.asset.duration;
        const changed = previous && c.assetId !== previous.assetId;
        if (changed && !duration) fail('无法确认替换素材时长');
        if (changed && c.type === 'video' && previous.type === 'video') {
          const oldAudio = file(previous.assetId).hasAudio;
          if (oldAudio === undefined || oldAudio !== info.hasAudio) fail('替换前后的视频原声状态必须一致');
        }
        if (duration && (c.sourceDuration !== undefined ? Math.abs(duration - c.sourceDuration) > 0.01 :
            changed && !restoring))
          fail('新素材时长不符，请重新选择');
        const length = duration ?? previous?.sourceDuration;
        if (length && ((c.sourceStart ?? 0) >= length || sourceEnd(c) > length + 0.001))
          fail('裁剪超过素材实际时长，请先调整出点');
      }
    }
  }
  if (!restoring) {
    const edges = new Map(old.graph.edges.map(e => [e.id, protectedEdge(e)]));
    for (const edge of next.graph.edges) {
      const fields = protectedEdge(edge);
      const prior = edges.get(edge.id);
      if (prior ? !isDeepStrictEqual(fields, prior) :
          (Object.keys(fields).length && !Array.from(edges.values()).some(v => isDeepStrictEqual(v, fields))))
        fail('连线含不可编辑字段');
    }
  }
}
function privateDir(root) {
  const dir = path.join(root, '.ii');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { mode: 0o700 });
  if (!fs.lstatSync(dir).isDirectory() || fs.realpathSync(dir) !== dir)
    fail('恢复目录必须为本工程的普通目录');
  return dir;
}
function keep(dir, kind, bytes) {
  const file = kind + '-' + Date.now() + '-' + token().slice(0, 8) + '.json';
  fs.writeFileSync(path.join(dir, file), bytes, { flag: 'wx', mode: 0o600 });
  const names = fs
    .readdirSync(dir)
    .filter((x) => new RegExp('^' + kind + '-[0-9]+-[a-f0-9]{8}\\.json$').test(x))
    .sort();
  for (const old of names.slice(0, -30)) fs.unlinkSync(path.join(dir, old));
  return file;
}
export function save(root, expected, next, web = false) {
  validate(next);
  const data = Buffer.from(JSON.stringify(next, null, 2) + '\n');
  if (data.length > limit) fail('工程超出 8 MiB');
  const dir = privateDir(root),
    lock = path.join(dir, 'save.lock'),
    tmp = path.join(root, '.ii-' + token() + '.tmp');
  try {
    fs.mkdirSync(lock);
  } catch {
    fail('另一方正在写入，请重试并核对最新稿', 409);
  }
  try {
    const old = read(root);
    validate(old.project);
    function conflict() {
      const file = keep(dir, 'conflict', data);
      fail('磁盘已有新稿，未覆盖。当前修改保存在 .ii/' + file, 409);
    }
    if (old.digest !== expected) conflict();
    guardReferences(old.project,next);
    const problems=inspectPackages(root,next).issues.filter(i=>i.severity==='error');
    if(problems.length)fail('玩法包校验失败',422,problems);
    if (web) restrict(root, old.project, next);
    if (old.project.id !== next.id) fail('不能换成另一个工程');
    keep(dir, 'backup', old.bytes);
    fs.writeFileSync(tmp, data, { flag: 'wx', mode: 0o600, flush: true });
    if (read(root).digest !== expected) conflict();
    fs.renameSync(tmp, path.join(root, 'project.json'));
    const result = state(root);
    if (result.digest !== hash(data)) conflict();
    if (web) remember(root, old.project);
    return result;
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    fs.rmdirSync(lock);
  }
}

// Only project-manifest entries are addressable. Neither listing nor validating runs package code.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { verifyWebPackage, canonical, packageText, componentInstance, componentActivitySchema, gameplayIssues, missingResources } from './validate-web.mjs';

const hash = s => createHash('sha256').update(s).digest('hex');
const filename = d => 'gameplay/' + d + '.json';
const check = (ok, message) => { if (!ok) throw Error(message); };
const maxBytes = 32 * 1024 * 1024;
export function packWeb(raw, record = 'web') {
  const pkg = verifyWebPackage(raw);
  const digest = hash(packageText(pkg));
  return {pkg, digest, activity:componentInstance(pkg.manifest, digest, record)};
}

function directory(root) {
  const dir = path.join(root, 'gameplay');
  check(fs.lstatSync(dir).isDirectory(), '玩法目录不能是链接');
  return dir;
}

function parseFile(root, item) {
  check(item && /^[a-f0-9]{64}$/.test(item.digest) && item.relativePath === filename(item.digest), '玩法包路径或摘要无效');
  const full = path.join(directory(root), item.digest + '.json');
  check(fs.lstatSync(full).isFile(), '玩法包必须是普通文件');
  const fd = fs.openSync(full, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const st = fs.fstatSync(fd);
    check(st.isFile() && st.nlink === 1 && st.size <= maxBytes, '玩法文件过大或不是独立文件');
    const bytes = Buffer.alloc(st.size);
    check(fs.readSync(fd, bytes) === st.size, '玩法包未完整读取');
    const {pkg, digest} = packWeb(JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes)));
    check(digest === item.digest, '玩法包已改变，请以新版本重新导入');
    return pkg;
  } finally { fs.closeSync(fd); }
}

export function readPackage(root, project, digest) {
  const entry = project.packages?.find(item => item.digest === digest);
  check(entry, '工程中没有这个玩法包');
  return parseFile(root, entry);
}

export function inspectPackages(root, project) {
  const issues = [], packages = [], versions = new Set();
  const error = (path,message) => issues.push({path, message, severity:'error'});
  const nodes = project.graph?.nodes ?? [];
  const entries = project.packages ?? [];
  if (!Array.isArray(entries) || entries.length > 128) error('packages','每份工程最多登记 128 个玩法包');
  else entries.forEach((entry,i) => {
    try {
      const {manifest} = parseFile(root, entry);
      const version = manifest.packageKey + '@' + manifest.packageVersion;
      check(!versions.has(version),'版本冲突，请为每次更改指定不同版本');
      versions.add(version);
      packages.push({digest:entry.digest,manifest});
    } catch(e) { error('packages.'+i, e.code ? '无法读取玩法包，请补齐原文件' : e.message.slice(0,200)); }
  });
  for (const issue of gameplayIssues(nodes)) error('graph.nodes.'+issue.nodeId,issue.message);
  const assets = new Map((project.assets??[]).map(a=>[a.id,a.type]));
  for (const node of nodes) for (const track of node.data.timeline?.tracks ?? []) for (const clip of track.clips) {
    if (clip.type !== 'button' || clip.activity?.kind !== 'component') continue;
    const p = 'graph.nodes.' + node.id + '.' + clip.id;
    const result = componentActivitySchema.safeParse(clip.activity);
    if (!result.success) { error(p, '检查玩法参数和目标：' + result.error.issues[0].path.join('.')); continue; }
    const a = result.data;
    if (!packages.some(x => x.digest === a.digest && canonical(x.manifest) === canonical(a.manifest)))
      error(p, '玩法包缺失或版本不符');
    for (const [k, {assetId:id}] of Object.entries(a.resources))
      if (assets.get(id) !== a.manifest.resources[k].type) error(p, '请为 ' + k + ' 绑定本工程对应类型的素材');
    for (const k of missingResources(a)) issues.push({path:p,message:'缺少必需的玩法素材 '+k,severity:'warning'});
  }
  return {packages, issues, revision:hash(canonical(packages))};
}

// Caller holds the project's write lock and validates the expected revision before changing project.json.
export function storeWeb(root, project, raw) {
  const {pkg,digest} = packWeb(raw);
  const {packages,issues} = inspectPackages(root,project);
  check(!issues.some(i => i.path.startsWith('packages')), '请先处理现有玩法包错误');
  if (packages.some(p => p.digest === digest)) return project;
  check(packages.length < 128, '玩法包数量已达上限');
  check(!packages.some(p => p.manifest.packageKey === pkg.manifest.packageKey &&
    p.manifest.packageVersion === pkg.manifest.packageVersion),'此版本已有不同内容，请更新版本号');
  if (!fs.existsSync(path.join(root,'gameplay'))) fs.mkdirSync(path.join(root,'gameplay'),{mode:0o700});
  const dir = directory(root);
  const tmp = path.join(dir,randomUUID()+'.tmp');
  const entry = {digest,relativePath:filename(digest)};
  const dest = path.join(root,entry.relativePath);
  if (fs.existsSync(dest)) parseFile(root,entry);
  else {
    fs.writeFileSync(tmp, JSON.stringify(pkg), {flag:'wx',mode:0o600});
    try { fs.linkSync(tmp,dest); } finally { fs.unlinkSync(tmp); }
  }
  return {...project, packages:[...(project.packages??[]),entry]};
}

import { writeFileSync, readFileSync, readdirSync, lstatSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { componentLimits, componentManifestSchema, type ComponentPackage } from '../../shared/component';
import { packageText } from '../../shared/component-digest';
import { binaryFile } from '../../shared/web-assets';
import { readWebArchive, writeWebArchive, verifyWebPackage } from '../../shared/web-package';

const base = dirname(process.argv[1]);
const [action = 'help', dir = 'demo', target] = process.argv.slice(2);
const root = resolve(dir);
function file(path: string, max = 5242880) {
  const info = lstatSync(path);
  if (!info.isFile() || info.size > max) throw Error('文件体积或类型错误 ' + path);
  return readFileSync(path);
}
function save(path: string, body: string | Buffer | Uint8Array) {
  writeFileSync(path, body, { flag: 'wx' });
}
function unpack(pkg: ComponentPackage) {
  mkdirSync(root);
  save(join(root, 'manifest.json'), JSON.stringify(pkg.manifest, null, 2));
  for (const f of pkg.files) {
    const path = join(root, f.path);
    mkdirSync(dirname(path), { recursive: true });
    save(path, binaryFile(f.path) ? Buffer.from(f.content, 'base64') : f.content);
  }
  save(join(root, 'ii.d.ts'), file(join(base, 'ii.d.ts')));
}
function read() {
  const manifest = componentManifestSchema.parse(JSON.parse(file(join(root, 'manifest.json')).toString()));
  const files: ComponentPackage['files'] = [];
  let size = 0;
  function scan(dir: string) {
    for (const name of readdirSync(join(root, dir)).sort()) {
      const path = dir + name;
      if (path === 'manifest.json' || path === 'ii.d.ts' || path === 'preview-assets' || name === '.DS_Store')
        continue;
      const full = join(root, path);
      if (path.length > 160 || lstatSync(full).isSymbolicLink())
        throw Error('文件路径过长或为符号链接 ' + path);
      if (lstatSync(full).isDirectory()) {
        scan(path + '/');
        continue;
      }
      const data = file(full);
      if ((size += data.length) > componentLimits.bytes || files.length >= componentLimits.files)
        throw Error('超过玩法包限制');
      files.push({
        path,
        content: binaryFile(path)
          ? data.toString('base64')
          : new TextDecoder('utf8', { fatal: true }).decode(data),
      });
    }
  }
  scan('');
  return verifyWebPackage({ manifest, files });
}
function preview(pkg: ComponentPackage) {
  const resources: Record<string, string> = {};
  const folder = join(root, 'preview-assets');
  for (const [key, s] of Object.entries(pkg.manifest.resources)) {
    if (!readdirSync(root).includes('preview-assets')) {
      if (s.required) throw Error('缺少 preview-assets/' + key);
      continue;
    }
    if (lstatSync(folder).isSymbolicLink()) throw Error('拒绝资源目录链接');
    const formats = s.type === 'image' ? ['png', 'jpeg', 'webp'] : ['mpeg', 'wav'];
    const ext = formats.find((ext) => readdirSync(folder).includes(key + '.' + ext));
    if (!ext) {
      if (s.required) throw Error('缺少资源 preview-assets/' + key + '.' + formats[0]);
      continue;
    }
    resources[key] =
      'data:' +
      s.type +
      '/' +
      ext +
      ';base64,' +
      file(join(folder, key + '.' + ext), 20 * 1024 * 1024).toString('base64');
  }
  const template = file(join(base, 'preview.html')).toString();
  const payload = JSON.stringify({ pkg, resources }).replaceAll('<', '\\u003c');
  save(
    resolve(target ?? 'preview.html'),
    template.replace('II_PAYLOAD', () => payload),
  );
}
try {
  if (action === 'init' || action === 'unpack') {
    if (action === 'init' && target && !['web', 'route', 'search'].includes(target))
      throw Error('请选择 web、route 或 search');
    const source = action === 'init' ? join(base, 'examples', (target ?? 'web') + '.json') : resolve(target!);
    const data = file(source, 32 * 1024 * 1024);
    unpack(source.endsWith('.zip') ? readWebArchive(data) : verifyWebPackage(JSON.parse(data.toString())));
  } else if (['check', 'pack', 'preview'].includes(action)) {
    const pkg = read(),
      json = packageText(pkg);
    if (action === 'pack')
      save(resolve(target ?? 'component.zip'), target?.endsWith('.json') ? json : writeWebArchive(pkg));
    if (action === 'preview') preview(pkg);
    console.log(
      pkg.manifest.packageKey,
      pkg.manifest.packageVersion,
      createHash('sha256').update(json).digest('hex'),
    );
  } else
    console.log(
      'node ii.cjs init DIR [web|route|search] | unpack DIR package.zip | check DIR | pack DIR FILE | preview DIR FILE',
    );
} catch (err) {
  console.error(err instanceof Error ? err.message : '构建失败');
  process.exitCode = 1;
}

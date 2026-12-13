import { writeFileSync, readFileSync, readdirSync, lstatSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import {
  componentPackageSchema,
  declaredFiles,
  componentManifestSchema,
  type ComponentPackage,
} from '../../shared/component';
import { validateSource } from '../../shared/component-source';
import { packageText } from '../../shared/component-digest';

const base = dirname(process.argv[1]);
const [action = 'help', dir = 'demo', target] = process.argv.slice(2);
const root = resolve(dir);
function file(path: string, max = 5242880) {
  const info = lstatSync(path);
  if (!info.isFile() || info.size > max) throw Error('文件体积或类型错误 ' + path);
  return readFileSync(path);
}
function save(path: string, body: string | Buffer) {
  writeFileSync(path, body, { flag: 'wx' });
}
function unpack(pkg: ComponentPackage) {
  mkdirSync(root);
  save(join(root, 'manifest.json'), JSON.stringify(pkg.manifest, null, 2));
  for (const f of pkg.files) {
    const path = join(root, f.path);
    mkdirSync(dirname(path), { recursive: true });
    save(path, f.content);
  }
  save(join(root, 'ii.d.ts'), file(join(base, 'ii.d.ts')).toString());
  mkdirSync(join(root, 'assets'));
  for (const [name, s] of Object.entries(pkg.manifest.resources)) {
    if (s.type === 'image')
      save(
        join(root, 'assets', name + '.png'),
        file(join(base, 'assets', name === 'weight' ? 'weight.png' : 'map.png')),
      );
  }
}
function read() {
  const manifest = componentManifestSchema.parse(
    JSON.parse(file(join(root, 'manifest.json')).toString()),
  );
  const files = declaredFiles(manifest).map((path) => {
    let p = root;
    for (const chunk of path.split('/')) {
      p = join(p, chunk);
      if (lstatSync(p).isSymbolicLink()) throw Error('拒绝符号链接 ' + path);
    }
    return { path, content: new TextDecoder('utf-8', { fatal: true }).decode(file(p)) };
  });
  const pkg = componentPackageSchema.parse({ manifest, files });
  validateSource(pkg);
  return pkg;
}
function preview(pkg: ComponentPackage) {
  const resources: Record<string, string> = {};
  const folder = join(root, 'assets');
  if (lstatSync(folder).isSymbolicLink()) throw Error('拒绝资源目录链接');
  for (const [key, s] of Object.entries(pkg.manifest.resources)) {
    const formats = s.type === 'image' ? ['png', 'jpeg', 'webp'] : ['mpeg', 'wav'];
    const ext = formats.find((ext) => readdirSync(folder).includes(key + '.' + ext));
    if (!ext) {
      if (s.required) throw Error('缺少资源 assets/' + key + '.' + formats[0]);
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
    const source =
      action === 'init'
        ? join(base, 'examples', (target ?? 'starter') + '.json')
        : resolve(target!);
    const pkg = componentPackageSchema.parse(JSON.parse(file(source, 32 * 1024 * 1024).toString()));
    validateSource(pkg);
    unpack(pkg);
  } else if (['check', 'pack', 'preview'].includes(action)) {
    const pkg = read(),
      json = packageText(pkg);
    if (action === 'pack') save(resolve(target ?? 'component.json'), json);
    if (action === 'preview') preview(pkg);
    console.log(
      pkg.manifest.packageKey,
      pkg.manifest.packageVersion,
      createHash('sha256').update(json).digest('hex'),
    );
  } else
    console.log(
      'node ii.cjs init DIR [starter|channel|balance] | unpack DIR package.json | check DIR | pack DIR FILE | preview DIR FILE',
    );
} catch (err) {
  console.error(err instanceof Error ? err.message : '构建失败');
  process.exitCode = 1;
}

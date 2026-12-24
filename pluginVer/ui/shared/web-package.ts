import { unzipSync, zipSync } from 'fflate';
import { componentLimits, componentPackageSchema, type ComponentPackage } from './component';
import { binaryFile, encodeBinary, webDocument } from './web-assets';

const text = (bytes: Uint8Array) => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
const bytes = (s: string) => new TextEncoder().encode(s);
const fileLimit = 32 * 1024 * 1024;
export function verifyWebPackage(raw: unknown) {
  const p = componentPackageSchema.parse(raw);
  if (p.manifest.sdkMajor !== 2) throw Error('请使用 SDK 2 的 HTML 玩法包');
  webDocument(p);
  return p;
}
export function readWebArchive(data: Uint8Array) {
  if (data.length > fileLimit) throw Error('文件过大');
  let size = 0;
  const seen = new Map<string, number>();
  const entries = unzipSync(data, {
    filter: ({ name, originalSize, compression }) => {
      if (
        seen.size > componentLimits.files ||
        seen.has(name.toLowerCase()) ||
        !/^([A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.[a-z0-9]+$/.test(name)
      )
        throw Error('路径重复、非法或文件过多 ' + name);
      seen.set(name.toLowerCase(), originalSize);
      if ((size += originalSize) > componentLimits.bytes || ![0, 8].includes(compression))
        throw Error('ZIP 超出限制');
      return true;
    },
  });
  if (!entries['manifest.json']) throw Error('请在 ZIP 根目录添加 manifest.json');
  const manifest = JSON.parse(text(entries['manifest.json']));
  const files = Object.entries(entries)
    .filter(([path]) => path !== 'manifest.json')
    .map(([path, b]) => {
      if (b.byteLength !== seen.get(path.toLowerCase())) throw Error('损坏的文件 ' + path);
      return { path, content: binaryFile(path) ? encodeBinary(b) : text(b) };
    });
  return verifyWebPackage({ manifest, files });
}
export function writeWebArchive(pkg: ComponentPackage) {
  const p = verifyWebPackage(pkg);
  const contents: Record<string, Uint8Array> = { 'manifest.json': bytes(JSON.stringify(p.manifest)) };
  for (const { path, content } of p.files)
    contents[path] = binaryFile(path)
      ? Uint8Array.from(atob(content), (s) => s.charCodeAt(0))
      : bytes(content);
  return zipSync(contents, { level: 6, mtime: new Date('2026-01-01T00:00:00Z') });
}
export async function readWebFile(
  file: File,
  options: { packageKey?: string; packageVersion?: string; selector?: string; exit?: string } = {},
) {
  if (file.size > fileLimit) throw Error('请导入 32 MiB 以内的文件');
  const content = new Uint8Array(await file.arrayBuffer());
  if (/\.zip$/i.test(file.name)) return readWebArchive(content);
  if (/\.json$/i.test(file.name)) return verifyWebPackage(JSON.parse(text(content)));
  if (!/\.html?$/i.test(file.name)) throw Error('请上传 HTML、ZIP 或 JSON');
  const exit = options.exit?.trim() || 'done';
  const selector = options.selector?.trim();
  const html = text(content);
  if (!selector && !/\bii\s*\.\s*submit\s*\(/.test(html))
    throw Error('请指定完成按钮的 #id，或在页面中调用 ii.submit');
  return verifyWebPackage({
    manifest: {
      sdkMajor: 2,
      entry: 'index.html',
      packageKey: options.packageKey || 'web-' + crypto.randomUUID(),
      packageVersion: options.packageVersion || '1.0.0',
      modes: ['paused', 'playing'],
      input: ['pointer', 'keyboard', 'step'],
      params: {},
      resources: {},
      outputs: {},
      presentation: 'overlay',
      capabilities: ['layout', 'media.time'],
      exits: [exit],
      ...(selector ? { bindings: { [selector]: exit } } : {}),
    },
    files: [{ path: 'index.html', content: html }],
  });
}

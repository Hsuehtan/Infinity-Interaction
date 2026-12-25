import { budgetScript } from './web-budget';
import { parse, serialize, type DefaultTreeAdapterMap } from 'parse5';
import type { ComponentPackage } from './component';

const mime: Record<string, string> = {
  js: 'text/javascript',
  css: 'text/css',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
};
export const binaryFile = (path: string) => /\.(png|jpe?g|gif|webp|woff2?|ttf|otf|wav|mp3)$/.test(path);
export function encodeBinary(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
// Resolve author files only. The sandbox and CSP are separate mandatory run-time boundaries.
export function webDocument(pkg: ComponentPackage, nonce?: string) {
  const { entry, bindings } = pkg.manifest;
  const files = new Map(pkg.files.map((f) => [f.path, f.content]));
  const html = files.get(entry);
  if (!html) throw Error('缺少入口 ' + entry);
  const fail = (path: string, reason: string): never => {
    throw Error(path + ' · ' + reason);
  };
  let remaining = 16 * 1024 * 1024;
  function compile(raw: string, path: string) {
    if (/\b(?:import\s*[(]|import\s+[^\n]*from\s*["']|export\s+\{)/.test(raw))
      fail(path, '请先将 JS 依赖构建为独立脚本');
    try {
      return budgetScript(raw);
    } catch (e) {
      return fail(path, e instanceof Error ? e.message : '脚本语法错误');
    }
  }
  for (const [path, raw] of files) {
    if (binaryFile(path)) {
      try {
        if (btoa(atob(raw)) !== raw) throw Error();
      } catch {
        fail(path, '二进制资源需要标准 Base64');
      }
    }
    if (
      path.endsWith('.svg') &&
      /<(?:script|foreignObject|image|use|iframe)\b|\bon\w+\s*=|@import|<!ENTITY/i.test(raw)
    )
      fail(path, '请使用静态 SVG');
    if (path.endsWith('.js')) files.set(path, compile(raw, path));
  }
  function url(ref: string, from: string, kind: 'js' | 'css' | 'asset') {
    if (ref.startsWith('#') && kind === 'asset') return ref;
    const path = from.slice(0, from.lastIndexOf('/') + 1) + ref.replace(/^\.\//, '');
    const raw = files.get(path);
    if (!raw || !Object.hasOwn(mime, path.split('.').at(-1)!))
      return fail(from, '缺少本地文件或引用了外部资源 ' + ref.slice(0, 100));
    const ext = path.split('.').at(-1)!;
    if (kind === 'asset' ? ['css', 'js'].includes(ext) : kind !== ext) fail(from, '资源类型错误 ' + path);
    const data = binaryFile(path)
      ? raw
      : encodeBinary(new TextEncoder().encode(kind === 'css' ? css(raw, path) : raw));
    remaining -= data.length;
    if (remaining < 0) fail(from, '展开后资源超过 16 MiB');
    return 'data:' + mime[ext] + ';base64,' + data;
  }
  function css(raw: string, path: string): string {
    if (/@import|image-set\s*\(/i.test(raw)) fail(path, '请将样式依赖合并到本地 CSS');
    return raw.replace(
      /url\(\s*["']?([^"')\s]+)["']?\s*\)/gi,
      (_, ref) => 'url(' + url(ref, path, 'asset') + ')',
    );
  }
  const doc = parse(html);
  const nodes: DefaultTreeAdapterMap['element'][] = [];
  function walk(root: DefaultTreeAdapterMap['parentNode'], depth = 0) {
    if (depth > 180) fail(entry, 'HTML 嵌套过深');
    for (const el of root.childNodes)
      if ('tagName' in el) {
        nodes.push(el);
        walk(el, depth + 1);
        if ('content' in el) walk(el.content as DefaultTreeAdapterMap['documentFragment'], depth + 1);
      }
  }
  walk(doc);
  if (!nodes.length || nodes.length > 12000) fail(entry, '请检查 HTML 元素数量');
  const ids = new Map<string, number>();
  for (const node of nodes) {
    const tag = node.tagName.toLowerCase();
    if (tag === 'script' && nonce) {
      node.attrs = node.attrs.filter((attr) => attr.name !== 'nonce');
      node.attrs.push({ name: 'nonce', value: nonce });
    }
    const attrs = Object.fromEntries(node.attrs.map((a) => [a.name, a.value]));
    if (attrs.id) ids.set('#' + attrs.id, (ids.get('#' + attrs.id) ?? 0) + 1);
    if (['object', 'iframe', 'frame', 'frameset', 'embed', 'base', 'portal'].includes(tag))
      fail(entry, '不支持 ' + tag);
    for (const child of node.childNodes)
      if ('value' in child) {
        if (tag === 'style') child.value = css(child.value, entry);
        if (
          tag === 'script' &&
          !attrs.src &&
          !['application/json', 'application/ld+json'].includes(attrs.type)
        )
          child.value = compile(child.value, entry);
      }
    for (const item of node.attrs) {
      const { name: attr, value } = item;
      const name = attr.toLowerCase();
      if (name.startsWith('on')) fail(entry, '事件请通过脚本 addEventListener 绑定');
      if (
        ['target', 'ping', 'http-equiv', 'srcdoc', 'srcset', 'action', 'formaction', 'manifest'].includes(
          name,
        )
      )
        fail(entry, '不支持 ' + name);
      if (name === 'style') item.value = css(value, entry);
      if (['src', 'href', 'xlink:href', 'poster', 'background'].includes(name)) {
        if (tag === 'a' && !value.startsWith('#')) fail(entry, '不支持外部导航');
        if (tag === 'link' && attrs.rel !== 'stylesheet') fail(entry, '仅支持本地样式表');
        item.value = url(value, entry, tag === 'script' ? 'js' : tag === 'link' ? 'css' : 'asset');
      }
    }
  }
  for (const id of Object.keys(bindings ?? {}))
    if (ids.get(id) !== 1) fail(entry, '请确保绑定元素存在且唯一 ' + id);
  return serialize(doc);
}

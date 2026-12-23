import { readFileSync } from 'node:fs';
import { zipSync } from 'fflate';
import { it, expect } from 'vitest';
import { componentActivitySchema, componentInstance, type ComponentPackage } from '../../shared/component';
import { verifyWebPackage, readWebArchive, readWebFile, writeWebArchive } from '../../shared/web-package';
import { webDocument } from '../../shared/web-assets';
import { packageText } from '../../shared/component-digest';

function pkg(name = 'web'): ComponentPackage {
  return verifyWebPackage(JSON.parse(readFileSync('component-sdk/examples/' + name + '.json', 'utf8')));
}
it.each(['web', 'route', 'search'])(
  'SDK 2 %s packages round-trip with immutable source and named results',
  (name) => {
    const p = pkg(name);
    const before = packageText(p);
    const copy = readWebArchive(writeWebArchive(p));
    expect(packageText(copy)).toBe(before);
    const source = webDocument(copy);
    expect(source).not.toContain('src="main.js"');
    expect(packageText(copy)).toBe(before);
    const a = componentInstance(copy.manifest, 'd'.repeat(64), 'test');
    expect(componentActivitySchema.parse(a).exits.map((r) => r.id)).toEqual(copy.manifest.exits);
    expect(componentActivitySchema.safeParse({ ...a, exits: [{ id: 'other', name: '其他' }] }).success).toBe(
      false,
    );
  },
);
it('rejects unsafe paths, navigation, missing dependencies and scripts outside the budget', () => {
  const p = pkg();
  for (const html of [
    '<iframe></iframe>',
    '<a href="https://example.invalid">离开</a>',
    '<form action="send"></form>',
    '<meta http-equiv="Refresh" content="0">',
    '<script src="main.js"></script>',
    '<link rel="stylesheet" href="missing.css">',
    '<style>body{background:url(https://example.invalid)}</style>',
    '<div onclick="x()"></div>',
    '<script>let __iiBudget=0</script>',
  ]) {
    expect(() => verifyWebPackage({ ...p, files: [{ path: 'index.html', content: html }] }), html).toThrow();
  }
  const doc = webDocument({
    ...p,
    files: [{ path: 'index.html', content: '<script>while(false){break}</script>' }],
  });
  expect(doc).toContain('globalThis.__iiBudget()');
  expect(() => readWebArchive(zipSync({ '../bad.js': new Uint8Array([1]) }))).toThrow();
  expect(() => readWebArchive(zipSync({ 'manifest.json': new Uint8Array(5242881) }))).toThrow();
});
it('binds a single explicit element and never infers a click', async () => {
  const file = new File(['<button id="finish">完成</button>'], 'finish.html');
  await expect(readWebFile(file)).rejects.toThrow('#id');
  await expect(readWebFile(file, { selector: '#missing' })).rejects.toThrow('绑定元素');
  const p = await readWebFile(file, { selector: '#finish', exit: 'pass' });
  expect(p.manifest.bindings).toEqual({ '#finish': 'pass' });
  expect(p.manifest.exits).toEqual(['pass']);
});
it('expands static nested CSS, local fonts and images without executing scripts', () => {
  const p = pkg();
  p.files = [
    {
      path: 'index.html',
      content:
        '<link href="css/style.css" rel="stylesheet"><img src="x.png"><script>throw Error("not evaluated")</script>',
    },
    { path: 'css/style.css', content: '@font-face{src:url(./f.woff2)}' },
    { path: 'css/f.woff2', content: 'AA==' },
    { path: 'x.png', content: 'AQ==' },
  ];
  const rendered = webDocument(readWebArchive(writeWebArchive(p)));
  expect(rendered).toContain('data:image/png;base64,AQ==');
  expect(atob(rendered.match(/data:text\/css;base64,([^"]+)/)![1])).toContain('data:font/woff2;base64,AA==');
});

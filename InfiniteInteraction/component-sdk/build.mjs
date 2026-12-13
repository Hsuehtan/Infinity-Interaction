import { build } from 'esbuild';
import { zipSync } from 'fflate';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import './build-worker.mjs';
const base = fileURLToPath(new URL('.', import.meta.url));
const output = resolve(
  process.argv[2] || '../tasks/requirements/REQ-028-custom-interactions/ii-sdk-1.0.0.zip',
);
const bundle = async (entryPoint, platform) =>
  (
    await build({
      entryPoints: [join(base, 'src', entryPoint)],
      target: 'es2021',
      bundle: true,
      minify: true,
      platform,
      write: false,
      jsx: 'automatic',
      legalComments: 'inline',
      outfile: 'bundle.js',
      define: { 'process.env.NODE_ENV': '"production"' },
    })
  ).outputFiles;
const preview = await bundle('preview.tsx', 'browser');
const js = preview.find((f) => f.path.endsWith('.js')).text.replaceAll('</script', '<\\/script');
const css = preview.find((f) => f.path.endsWith('.css')).text;
const template = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; worker-src blob:; style-src 'unsafe-inline'; img-src data:; media-src data:; base-uri 'none'; form-action 'none'">
<title>II · 组件预览</title><style>
*{box-sizing:border-box}body{background:#0b111c;color:#eef4ff;font:16px/1.5 system-ui;margin:auto;padding:12px;max-width:1080px}
main>header,form{display:flex;flex-wrap:wrap;gap:12px;align-items:end;justify-content:space-between}
main>header span{color:#b3c0d4}
.stage{position:relative;display:grid;place-items:center;border:1px solid #2e4766;margin:16px auto;min-height:280px;height:min(68dvh,640px);background:#162332;border-radius:12px;overflow:hidden}
form label{display:grid;gap:4px;flex:1;min-width:100px}
form input,form button{font:inherit;border:1px solid #647a96;background:#142339;color:#eef4ff;border-radius:8px;padding:8px;min-width:0}
form button{background:#ffbb72;color:#201408;cursor:pointer}
${css}</style><body><div id="root"></div><script id="package" type="application/json">II_PAYLOAD</script><script>${js}</script></body></html>`;
const cli = (await bundle('cli.ts', 'node'))[0];
const bytes = (s) => new TextEncoder().encode(s);
const zip = { 'ii.cjs': cli.contents, 'preview.html': bytes(template) };
for (const path of [
  'ii.d.ts',
  'README.md',
  'NOTICE',
  'examples/channel.json',
  'examples/balance.json',
  'examples/starter.json',
])
  zip[path] = readFileSync(join(base, path));
for (const name of ['react', 'react-dom', 'scheduler', 'zod'])
  zip['licenses/' + name + '.txt'] = readFileSync(join(base, '../node_modules', name, 'LICENSE'));
for (const [name, src] of Object.entries({
  map: '<svg width="1000" height="600" xmlns="http://www.w3.org/2000/svg"><defs><pattern id="p" width="50" height="50" patternUnits="userSpaceOnUse"><rect width="50" height="50" fill="#183038"/><path d="M0 50V0H50" stroke="#365355" fill="none"/></pattern></defs><rect width="1000" height="600" fill="url(#p)"/><path d="M0 115Q80 55 147 201T380 400T560 600H0Z" fill="#132433"/><circle cx="100" cy="300" r="36" fill="#217f96"/><rect x="865" y="265" width="70" height="70" rx="14" fill="#315837"/></svg>',
  weight:
    '<svg width="160" height="160" xmlns="http://www.w3.org/2000/svg"><path d="M49 57C-1 0 161 0 111 57" fill="none" stroke="#fdd987" stroke-width="12"/><path d="M37 44H123L156 150H4Z" fill="#dd8a4b" stroke="#ffde94" stroke-width="6"/><path d="M120 73L141 136H90Z" fill="#bd623e"/></svg>',
})) {
  zip['assets/' + name + '.png'] = await sharp(Buffer.from(src)).png().toBuffer();
}
writeFileSync(output, zipSync(zip, { level: 9, mtime: new Date('2026-12-13T00:00:00Z') }));
console.log(output);

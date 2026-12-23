import { build } from 'esbuild';
import { zipSync } from 'fflate';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';

const base = fileURLToPath(new URL('.', import.meta.url));
const output = resolve(process.argv[2] || '../tasks/requirements/REQ-032-web-gameplay-sdk/ii-sdk-2.0.0.zip');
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
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' data:; worker-src blob:; style-src 'unsafe-inline' data:; img-src data:; media-src data: blob:; frame-src 'self'; font-src data:; base-uri 'none'; form-action 'none'">
<title>II · 组件预览</title><style>
*{box-sizing:border-box}body{background:#0b111c;color:#eef4ff;font:16px/1.5 system-ui;margin:auto;padding:12px;max-width:1080px}
main>header,form{display:flex;flex-wrap:wrap;gap:12px;align-items:end;justify-content:space-between}
main>header span{color:#b3c0d4}
.stage .absolute{position:absolute;inset:0}.stage{position:relative;display:grid;place-items:center;border:1px solid #2e4766;margin:16px auto;min-height:280px;height:min(68dvh,640px);background:#162332;border-radius:12px;overflow:hidden}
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
  'examples/web.json',
  'examples/search.json',
  'examples/route.json',
])
  zip[path] = readFileSync(join(base, path));
for (const name of ['react', 'react-dom', 'scheduler', 'zod'])
  zip['licenses/' + name + '.txt'] = readFileSync(join(base, '../node_modules', name, 'LICENSE'));
for (const [name, src] of [
  ['fflate', 'fflate/LICENSE'],
  ['parse5', 'parse5/LICENSE'],
  ['entities', 'parse5/node_modules/entities/LICENSE'],
])
  zip['licenses/' + name + '.txt'] = readFileSync(join(base, '../node_modules', src));
writeFileSync(output, zipSync(zip, { level: 9, mtime: new Date('2026-12-13T00:00:00Z') }));
console.log(output);

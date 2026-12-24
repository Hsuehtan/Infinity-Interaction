import { build } from 'esbuild';
import postcss from 'postcss';
import tailwind from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
await import('./build-gameplay.mjs');await import('./build-tracks.mjs');
const read = file => readFileSync(file, 'utf8');
const out = resolve('../viewer');
const styles = postcss([tailwind('./tailwind.config.js'), autoprefixer()]);
const { outputFiles, metafile } = await build({
  entryPoints: {app:'main.tsx', player:'player-entry.tsx'},
  outdir:out,
  tsconfig: './tsconfig.json',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['chrome110', 'safari16.4'],
  minify: true,
  charset: 'utf8',
  legalComments: 'eof',
  define: { 'process.env.NODE_ENV': '"production"' },
  write: false,
  metafile: true,
  plugins: [{
    name: 'platform-styles',
    setup(builder) {
      builder.onLoad({ filter: /\/app\/globals\.css$/ }, async ({ path }) => {
        const result = await styles.process(read(path), { from: path });
        for (const warning of result.warnings()) console.warn(warning.toString());
        return { contents: result.css, loader: 'css' };
      });
    },
  }],
});

const packages = new Set(['node_modules/@xmldom/xmldom','node_modules/tailwindcss', 'node_modules/tailwindcss-animate']);
for (const output of Object.values(metafile.outputs)) {
  if (output.imports.some(record => record.external)) throw new Error('未打包的运行时依赖');
  for (const [input, { bytesInOutput }] of Object.entries(output.inputs)) {
    if (input.startsWith('..') && input!=='../core/references.mjs' || input.startsWith('/')) throw new Error('越界依赖 ' + input);
    const dir = input.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0];
    if (dir && bytesInOutput) packages.add(dir);
  }
}

function license(dir) {
  const { name, version, license, author } = JSON.parse(read(dir + '/package.json'));
  const title = name + ' ' + version + ' (' + license + ')';
  const files = readdirSync(dir).filter(f => /^(license|notice|copyright|copying)/i.test(f)).sort();
  if (files.length) return [title, ...files.map(f => read(dir + '/' + f).trim())].join('\n\n');
  // The npm tarball declares MIT in both its manifest and README but has no LICENSE file.
  if (name === 'react-remove-scroll-bar' && license === 'MIT') {
    const terms = read('LICENSE').split('Permission is hereby granted')[1];
    return title + '\n\n' + author + '\n\nMIT License\n\nPermission is hereby granted' + terms;
  }
  throw new Error('缺少许可证 ' + title);
}

const notices = [
  read('LICENSE').trim(),
  'Infinite Interaction · component-sdk\n\n' + read('component-sdk/NOTICE').trim(),
  ...Array.from(packages).sort().map(license),
];
mkdirSync(out, { recursive: true });
for (const { path, contents } of outputFiles) {
  const file = basename(path) === 'app.css' ? 'style.css' : basename(path);
  writeFileSync(resolve(out, file), contents);
  console.log(file, contents.byteLength, 'bytes');
}
writeFileSync(resolve(out, 'THIRD-PARTY-NOTICES.txt'), notices.join('\n\n----------------------------------------\n\n') + '\n');
await build({entryPoints:['film.ts'],outfile:'../launcher/film.mjs',platform:'node',format:'esm',bundle:true,minify:true,charset:'utf8'});

// Build once with the web app. There are no creator inputs to this build.
const { build } = require('esbuild'),
  fs = require('node:fs');
async function main() {
  const result = await build({
    stdin: {
      contents: `import React from 'react';import {createRoot} from 'react-dom/client';
 import {NextIntlClientProvider} from 'next-intl';
 import Player from './app/p/[versionId]/PublishedPlayer';import messages from './messages/zh-CN.json';
 fetch('./play.json').then(r=>r.json()).then(props=>createRoot(document.querySelector('main')).render(<NextIntlClientProvider locale="zh-CN" timeZone="Asia/Shanghai" messages={messages}><Player {...props} offline/></NextIntlClientProvider>));`,
      resolveDir: process.cwd(),
      loader: 'tsx',
    },
    outfile: 'player.js',
    bundle: true,
    write: false,
    minify: true,
    jsx: 'automatic',
    tsconfig: 'tsconfig.json',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const css = await require('postcss')([require('tailwindcss')(require('../tailwind.config.js'))]).process(
    fs.readFileSync('app/globals.css', 'utf8'),
    { from: 'app/globals.css' },
  );
  const dir = 'build/playback-v4/';
  fs.mkdirSync(dir, { recursive: true });
  for (const output of result.outputFiles) {
    if (output.path.endsWith('.js')) fs.writeFileSync(dir + 'player.js', output.contents);
    else
      fs.writeFileSync(
        dir + 'player.css',
        [css.css, fs.readFileSync('app/infinite/workbench.css', 'utf8'), output.text].join('\n'),
      );
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

// Run from InfiniteInteraction with node -r tsx/cjs scripts/web-gameplay-browser.cjs.
// Intercept the entire network. This is an isolated PublishedPlayer exercise,
// not a public release and not a substitute for a physical device.
const { chromium } = require('playwright-core'),
  { buildSync } = require('esbuild'),
  fs = require('node:fs'),
  assert = require('node:assert/strict'),
  crypto = require('node:crypto');
const { componentPackageSchema, componentInstance } = require('../shared/component.ts');
const { packageText } = require('../shared/component-digest.ts');
const { offlineLauncher } = require('../server/publishing/offline-launcher.ts');
const folder = '../tasks/requirements/REQ-032-web-gameplay-sdk/evidence/player/';
const origin = 'http://127.0.0.1:36891',
  video = fs.readFileSync('__tests__/fixtures/media/test-motion.mp4');
const code = buildSync({
  stdin: {
    contents: `
import React from 'react';import {createRoot} from 'react-dom/client';
import {NextIntlClientProvider} from 'next-intl';
import Player from './app/p/[versionId]/PublishedPlayer';import messages from './messages/zh-CN.json';
fetch('./play.json').then(r=>r.json()).then(props=>createRoot(document.querySelector('main')).render(<NextIntlClientProvider locale="zh-CN" timeZone="Asia/Shanghai" messages={messages}><Player {...props}/></NextIntlClientProvider>));`,
    resolveDir: process.cwd(),
    loader: 'tsx',
  },
  bundle: true,
  outfile: 'player.js',
  write: false,
  jsx: 'automatic',
  minify: true,
  platform: 'browser',
  define: { 'process.env.NODE_ENV': '"production"' },
}).outputFiles[0].text;
const css = fs.readFileSync('build/playback-v4/player.css', 'utf8');
const form = `<style>body{color:white;font:20px system-ui}form,article{position:absolute;left:25%;width:50%;top:30%;height:40%;background:#12121a;border-radius:14px;overflow:auto}input{padding:0 12px;position:absolute;inset:0 0 auto;width:100%;box-sizing:border-box;height:25%;font-size:20px}p{margin:20% 10%}article div{height:420px;padding:20px}</style>
<form><input placeholder="输入检索词"><p>输入「晚上」，按回车查看记录</p><button hidden>搜索</button></form><article hidden><div>第一条 · 向下滚动</div><div>第二条</div><div>第三条</div></article><script src="search.js"></script>`;
const search = `ii.ready.then(async ctx=>{
  let denied=false;
  try{parent.document.body}catch{denied=true}
  if(!denied||!ctx.layout.width)throw Error();
  top.postMessage({seq:1,action:'submit',value:{exit:'go',outputs:{ok:true}}},'*');
  try{await ii.media.resume();throw Error('Allowed forbidden command')}catch(e){if(e.message==='Allowed forbidden command')throw e}
  await ii.media.seek(.4);
  const form=document.querySelector('form'),list=document.querySelector('article');
  form.onsubmit=e=>{e.preventDefault();if(form.querySelector('input').value==='晚上'){form.hidden=true;list.hidden=false}};
  list.onscroll=()=>{if(list.scrollTop>550)ii.submit({exit:'go',outputs:{ok:true}})};
})`;
function fixture(offline, kind) {
  const pkg = componentPackageSchema.parse({
    manifest: {
      packageKey: 'web',
      packageVersion: '1.0.1',
      sdkMajor: 2,
      entry: 'index.html',
      modes: ['paused'],
      input: ['pointer', 'keyboard', 'step'],
      params: {},
      resources: {},
      presentation: 'overlay',
      capabilities: ['layout', 'media.seek'],
      outputs: { ok: { type: 'boolean' } },
      exits: ['go'],
    },
    files: [
      { path: 'index.html', content: form },
      {
        path: 'search.js',
        content:
          {
            loop: 'while(true){}',
            network: 'fetch("/denied").catch(()=>{})',
            navigation: 'location.assign("/denied")',
            flood: 'ii.ready.then(async()=>{for(let n=0;n<100;n++)await ii.media.pause().catch(()=>{})})',
          }[kind] || search,
      },
    ],
  });
  const digest = crypto.createHash('sha256').update(packageText(pkg)).digest('hex');
  const activity = componentInstance(pkg.manifest, digest, 'answer');
  activity.exits[0].resume = false;
  const tracks = [
    {
      id: 'm',
      type: 'media',
      name: 'Media',
      clips: [
        {
          id: 'v',
          type: 'video',
          assetId: 'asset',
          src: '/clip.mp4',
          enabled: true,
          startTime: 0,
          duration: 3,
        },
      ],
    },
    {
      id: 't',
      type: 'interaction',
      name: 'Web',
      clips: [
        {
          type: 'button',
          id: 'c',
          enabled: true,
          startTime: 0.15,
          duration: 2,
          rect: { x: 0, y: 0, width: 1, height: 1 },
          activity,
        },
      ],
    },
  ];
  const snapshot = {
    schemaVersion: 4,
    interactionVersion: 7,
    title: '滚动检索',
    ratio: '16:9',
    language: 'zh-CN',
    graph: {
      nodes: [
        {
          id: 'start',
          type: 'start',
          position: { x: 0, y: 0 },
          data: {
            type: 'start',
            gameplayMode: 'external',
            title: '开始',
            timeline: { version: 2, duration: 3, bookmarks: [], tracks },
          },
        },
        {
          id: 'end',
          type: 'end',
          position: { x: 0, y: 0 },
          data: { type: 'end', gameplayMode: 'native', title: '结局' },
        },
      ],
      edges: [{ id: 'e', source: 'start', sourceHandle: 'activity:c:go', target: 'end' }],
    },
  };
  return { pkg, digest, props: { snapshot, offline, versionId: 'v', workId: 'w' } };
}
async function main() {
  fs.mkdirSync(folder, { recursive: true });
  const b = await chromium.launch({ channel: 'chrome' }),
    results = [];
  try {
    for (const kind of ['online', 'offline', 'loop', 'network', 'navigation', 'flood']) {
      const offline = kind === 'offline',
        page = await b.newPage({
          viewport: offline ? { width: 390, height: 844 } : { width: 1080, height: 680 },
        }),
        denied = [],
        errors = [];
      page.setDefaultTimeout(5500);
      const { props, digest, pkg } = fixture(offline, kind);
      const nonce = crypto.randomBytes(20).toString('hex');
      const csp = offlineLauncher.match(/Policy',"(.+)"/)[1].replace('"+nonce+"', nonce);
      page.on('pageerror', (e) => errors.push(e.message.slice(0, 100)));
      page.on('console', (e) => {
        if (e.type() === 'error') console.log(e.text().slice(0, 160));
      });
      await page.route('**/*', async (r) => {
        const url = new URL(r.request().url());
        if (url.origin === origin) {
          if (url.pathname === '/')
            return r.fulfill({
              contentType: 'text/html',
              headers: offline ? { 'Content-Security-Policy': csp } : {},
              body:
                '<!doctype html><html class="dark"><meta charset="utf-8"><link rel="stylesheet" href="player.css"><main></main><script nonce="' +
                nonce +
                '" src="./player.js"></script></html>',
            });
          if (url.pathname === '/player.css') return r.fulfill({ contentType: 'text/css', body: css });
          if (url.pathname === '/player.js') return r.fulfill({ contentType: 'text/javascript', body: code });
          if (url.pathname === '/clip.mp4') {
            const offset = Number(
              r
                .request()
                .headers()
                .range?.match(/bytes=(\d+)/)?.[1] || 0,
            );
            return r.fulfill({
              status: 206,
              headers: {
                'Accept-Ranges': 'bytes',
                'Content-Range': 'bytes ' + offset + '-' + (video.length - 1) + '/' + video.length,
              },
              contentType: 'video/mp4',
              body: video.subarray(offset),
            });
          }
          if (url.pathname === '/play.json') return r.fulfill({ json: props });
          if (url.pathname === (offline ? '' : '/api/published/v') + '/components/' + digest) {
            await new Promise((resolve) => setTimeout(resolve, 400));
            return r.fulfill({ json: pkg });
          }
        }
        denied.push(url.pathname);
        return r.abort();
      });
      const shot = (s) => page.screenshot({ path: folder + kind + '-' + s + '.png' });
      try {
        await page.goto(origin);
        await page.getByRole('button', { name: '开始体验' }).click();
        if (kind === 'online' || kind === 'offline') {
          const frame = page.locator('[data-web-gameplay] iframe');
          await frame.waitFor();
          await page.waitForTimeout(300);
          const rect = await frame.boundingBox(),
            x = rect.x + rect.width * 0.5,
            y = rect.y + rect.height * 0.35;
          const position = await page
            .locator('video')
            .first()
            .evaluate((v) => v.currentTime);
          assert(Math.abs(position - 0.4) < 0.06, 'seek ' + position);
          await page.mouse.click(x, y);
          await page.keyboard.insertText('下班');
          await page.keyboard.press('Enter');
          await page.keyboard.press('Backspace');
          await page.keyboard.press('Backspace');
          await page.keyboard.insertText('晚上');
          await shot('form');
          await page.keyboard.press('Enter');
          await page.waitForTimeout(200);
          await page.mouse.move(x, rect.y + rect.height * 0.5);
          await page.mouse.wheel(0, 140);
          await page.waitForTimeout(250);
          await shot('scroll');
          assert(await frame.isVisible());
          await page.mouse.wheel(0, 700);
          await frame.waitFor({ state: 'detached' });
          await page.getByText('重新开始', { exact: true }).first().waitFor();
          await shot('end');
          assert.deepEqual(errors, []);
        } else {
          await page.getByText('重试本段', { exact: true }).waitFor();
          await shot('blocked');
          await page.getByRole('button', { name: '安全退出' }).click();
          await page.getByRole('button', { name: '开始体验' }).waitFor();
        }
        assert.deepEqual(denied, []);
        results.push({ kind, digest, errors, denied, passed: true });
        console.log(kind, 'PASS');
      } catch (error) {
        console.log(kind, denied, errors, await page.locator('body').innerText());
        await page.screenshot({ path: '/tmp/web32-debug.png' });
        throw error;
      } finally {
        await page.close();
      }
    }
    fs.writeFileSync(folder + 'results.json', JSON.stringify({ chrome: b.version(), results }, null, 2));
  } finally {
    await b.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

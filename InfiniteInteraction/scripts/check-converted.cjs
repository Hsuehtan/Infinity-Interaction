const { chromium } = require('playwright-core');
const fs = require('node:fs'),
  path = require('node:path'),
  { execFileSync } = require('node:child_process');
const { convertPackage } = require('../server/compile-gameplay.ts');
const { componentInstance } = require('../shared/component.ts');
const { checkPackage } = require('../server/interaction-packages.ts');
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ii-upgrade-'));
const dir = path.resolve('../tasks/requirements/REQ-032-web-gameplay-sdk');
execFileSync('unzip', ['-q', dir + '/ii-sdk-2.0.0.zip'], { cwd: root });
const { pkg, digest } = checkPackage(require('../component-sdk/examples/starter.json'));
const result = convertPackage(pkg, componentInstance(pkg.manifest, digest, 'flight'));
fs.mkdirSync(root + '/converted');
for (const f of result.pkg.files) fs.writeFileSync(root + '/converted/' + f.path, f.content);
fs.writeFileSync(root + '/converted/manifest.json', JSON.stringify(result.pkg.manifest));
execFileSync(process.execPath, ['ii.cjs', 'preview', 'converted', 'test.html'], { cwd: root });
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await b.newPage();
    await p.context().setOffline(true);
    p.on('console', (m) => console.log(m.text().slice(0, 180)));
    p.on('pageerror', (e) => console.error(e.message.slice(0, 150)));
    p.setDefaultTimeout(4500);
    await p.goto(require('node:url').pathToFileURL(root + '/test.html').href);
    await p.getByText('开始预览', { exact: true }).click();
    await p.waitForTimeout(900);
    console.log(await p.locator('body').innerText(), p.frames().length);
    const box = await p.locator('.stage').boundingBox();
    await p.mouse.click(box.x + 90, box.y + 80);
    await p.screenshot({ path: dir + '/evidence/converted.png' });
    await p.mouse.click(box.x + box.width / 2, box.y + box.height - 12);
    await p.getByText(/已提交/).waitFor();
    console.log(b.version(), digest, result.digest, 'submitted');
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e.message.slice(0, 240));
  process.exitCode = 1;
});

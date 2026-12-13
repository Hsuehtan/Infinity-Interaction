// Render the original local illustration and extract registered transparent color layers.
const { chromium } = require('playwright-core'),
  fs = require('node:fs'),
  sharp = require('sharp');
const dir = '/private/tmp/req27-media/';
fs.mkdirSync(dir, { recursive: true });
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ path: '../evaluations/education-video/v3-playable/art/source/street.js' });
    const drawings = await page.evaluate(() => {
      const { W, H, palette, street } = StreetArt;
      function draw(colors) {
        const c = document.createElement('canvas');
        c.width = W;
        c.height = H;
        const g = c.getContext('2d', { willReadFrequently: true });
        street(g, colors);
        return { c, g, p: g.getImageData(0, 0, W, H) };
      }
      const base = draw({}),
        files = { base: base.c.toDataURL() };
      for (const k of Object.keys(palette))
        for (const [i, [, color]] of palette[k].entries()) {
          const { c, g, p } = draw({ [k]: color });
          for (let n = 0; n < p.data.length; n += 4)
            if ([0, 1, 2].every((j) => p.data[n + j] === base.p.data[n + j])) p.data[n + 3] = 0;
          g.putImageData(p, 0, 0);
          files[k + i] = c.toDataURL();
        }
      return { files, palette };
    });
    for (const [k, url] of Object.entries(drawings.files))
      fs.writeFileSync(dir + k + '.png', Buffer.from(url.split(',')[1], 'base64'));
    fs.writeFileSync(dir + 'palette.json', JSON.stringify(drawings.palette));
    for (const i of [0, 1]) {
      const pictures = await Promise.all(
        [0, 1].map(async (j) => ({
          input: await sharp('../evaluations/education-video/v3-product/art/media/save-' + i + j + '0.png')
            .resize(1000)
            .extract({ left: 40, top: 100, width: 560, height: 328 })
            .png()
            .toBuffer(),
          left: 38 + 627 * j,
          top: 158,
        })),
      );
      await sharp({ create: { width: 1280, height: 720, channels: 3, background: '#eee5d4' } })
        .composite(pictures)
        .png()
        .toFile(dir + 'pair' + i + '.png');
    }
  } finally {
    await browser.close();
  }
})();

import { spawn, execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parseArgs, promisify } from 'node:util';
import { activityDrafts, loadProject, localFile } from './plan.mjs';

const run = promisify(execFile);
const usage =
  'node vm.mjs plan|operations|validate|preview|check|still|render PROJECT [--clip KEY] [--frame N] [--out DIR]';
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
};

async function serve(root) {
  const server = createServer(async (request, response) => {
    try {
      const name =
        decodeURIComponent(new URL(request.url, 'http://localhost').pathname.slice(1)) || 'index.html';
      const file = await localFile(root, name);
      response.writeHead(200, {
        'Content-Type': types[path.extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
        'Content-Security-Policy':
          "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'",
      });
      const stream = createReadStream(file);
      stream.on('error', () => response.destroy());
      response.on('close', () => stream.destroy());
      stream.pipe(response);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return { server, url: 'http://127.0.0.1:' + server.address().port };
}

async function capturePage(browser, canvas, url) {
  const page = await browser.newPage({
    viewport: { width: canvas.width, height: canvas.height },
    deviceScaleFactor: 1,
    locale: 'zh-CN',
    timezoneId: 'UTC',
  });
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === url ? route.continue() : route.abort(),
  );
  await page.goto(url + '/?capture=1');
  await page.evaluate(async () => {
    if (!window.motionReady) throw new Error('index.html must expose motionReady');
    await window.motionReady;
    await document.fonts.ready;
  });
  return page;
}

const draw = (page, key, frame) => page.evaluate(([k, f]) => window.renderFrame(k, f), [key, frame]);
const png = (page) => page.screenshot({ type: 'png', scale: 'css', timeout: 30_000 });

async function verifySeeks(browser, canvas, url, clip) {
  const last = clip.frameCount - 1;
  const points = [
    ...new Set([
      0,
      Math.floor(last / 2),
      last,
      ...Object.values(clip.cues),
      ...(clip.activities ?? []).flatMap(({ window: [from, to] }) => [from, to - 1]),
    ]),
  ].sort((a, b) => a - b);
  const forward = await capturePage(browser, canvas, url);
  const random = await capturePage(browser, canvas, url);
  try {
    const expected = new Map();
    let from = 0;
    for (const to of points) {
      await forward.evaluate(
        async ([key, a, b]) => {
          for (let frame = a; frame <= b; frame++) await window.renderFrame(key, frame);
        },
        [clip.clipKey, from, to],
      );
      expected.set(to, await png(forward));
      from = to + 1;
    }
    for (const frame of points.reverse()) {
      await draw(random, clip.clipKey, frame);
      if (!(await png(random)).equals(expected.get(frame)))
        throw new Error(clip.clipKey + ': seek mismatch at frame ' + frame);
    }
  } finally {
    await Promise.all([forward.close(), random.close()]);
  }
  console.log(clip.clipKey + ': seek check passed at ' + points.length + ' frames');
}

function encodingArgs(clip, project, filename) {
  const { fps } = project.plan.canvas;
  const sample = (f) => Math.round((f * 48_000) / fps);
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-f',
    'image2pipe',
    '-framerate',
    String(fps),
    '-c:v',
    'png',
    '-i',
    'pipe:0',
  ];
  const sounds = clip.audio ?? [];
  const filters = [];
  for (const [i, s] of sounds.entries()) {
    args.push('-i', project.files.get(s.asset));
    const start = sample(s.sourceStartFrame ?? 0);
    const end = start + sample(Math.min(s.lengthFrames ?? clip.frameCount, clip.frameCount - s.at));
    filters.push(
      `[${i + 1}:a]aresample=48000,atrim=start_sample=${start}:end_sample=${end},asetpts=PTS-STARTPTS,volume=${s.gain ?? 1},adelay=${sample(s.at)}S:all=1[a${i}]`,
    );
  }
  args.push('-map', '0:v:0');
  if (sounds.length) {
    const sources = sounds.map((_, i) => '[a' + i + ']').join('');
    filters.push(
      sources +
        'amix=inputs=' +
        sounds.length +
        ':normalize=0,apad,atrim=end_sample=' +
        sample(clip.frameCount) +
        '[mix]',
    );
    args.push(
      '-filter_complex',
      filters.join(';'),
      '-map',
      '[mix]',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-ar',
      '48000',
    );
  }
  return [
    ...args,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '17',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    '-f',
    'mp4',
    filename,
  ];
}

async function encode(page, clip, project, file) {
  const proc = spawn(process.env.VM_FFMPEG || 'ffmpeg', encodingArgs(clip, project, file), {
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  let details = '';
  proc.stderr.on('data', (data) => {
    details = (details + data).slice(-6000);
  });
  const done = new Promise((resolve, reject) => {
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error('FFmpeg failed: ' + details))));
  });
  async function* frames() {
    for (let frame = 0; frame < clip.frameCount; frame++) {
      await draw(page, clip.clipKey, frame);
      yield await png(page);
    }
  }
  try {
    await Promise.all([pipeline(Readable.from(frames()), proc.stdin), done]);
  } catch (error) {
    proc.kill();
    throw new Error(clip.clipKey + ': ' + error.message + ' ' + details);
  }
}

async function probe(filename, clip, canvas) {
  const { stdout } = await run(process.env.VM_FFPROBE || 'ffprobe', [
    '-v',
    'error',
    '-count_frames',
    '-show_entries',
    'stream=codec_type,codec_name,width,height,pix_fmt,avg_frame_rate,nb_read_frames,duration,sample_rate',
    '-of',
    'json',
    filename,
  ]);
  const { streams } = JSON.parse(stdout);
  const video = streams.find((stream) => stream.codec_type === 'video');
  const audio = streams.find((stream) => stream.codec_type === 'audio');
  const [num, den] = video.avg_frame_rate.split('/').map(Number);
  const duration = clip.frameCount / canvas.fps;
  if (
    video.codec_name !== 'h264' ||
    video.pix_fmt !== 'yuv420p' ||
    video.width !== canvas.width ||
    video.height !== canvas.height ||
    num / den !== canvas.fps ||
    Number(video.nb_read_frames) !== clip.frameCount ||
    Math.abs(Number(video.duration) - duration) > 0.001 ||
    ((clip.audio?.length ?? 0) > 0 &&
      (audio?.codec_name !== 'aac' || Math.abs(Number(audio.duration) - duration) > 1 / canvas.fps))
  ) {
    throw new Error('Encoded media does not match ' + clip.clipKey + ': ' + stdout);
  }
  return {
    durationSeconds: Number(video.duration),
    frames: Number(video.nb_read_frames),
    width: video.width,
    height: video.height,
    fps: num / den,
    videoCodec: video.codec_name,
    audioCodec: audio?.codec_name ?? null,
  };
}

async function fileHash(file) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  return digest.digest('hex');
}

async function renderClip(page, project, clip, out, planHash) {
  const staging = await mkdtemp(path.join(out, '.render-'));
  try {
    const video = path.join(staging, 'media.mp4');
    await encode(page, clip, project, video);
    const media = await probe(video, clip, project.plan.canvas);
    const sha256 = await fileHash(video);
    const file = clip.clipKey + '-' + sha256.slice(0, 16) + '.mp4';
    const record = {
      version: 2,
      clipKey: clip.clipKey,
      sceneKey: clip.sceneKey,
      file,
      sha256,
      planHash,
      ...media,
      sceneStartSeconds: Number((clip.sceneStartFrame / media.fps).toFixed(3)),
      exit: clip.exit,
      operations: activityDrafts(clip, media.fps),
    };
    const sidecar = path.join(staging, 'record.json');
    await writeFile(sidecar, JSON.stringify(record, null, 2) + '\n');
    await rename(video, path.join(out, file));
    await rename(sidecar, path.join(out, clip.clipKey + '.json'));
    console.log(clip.clipKey + ' → ' + file + '  (' + media.frames + ' frames)');
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { clip: { type: 'string' }, frame: { type: 'string' }, out: { type: 'string' } },
  });
  const [cmd, directory] = positionals;
  if (
    positionals.length !== 2 ||
    !['plan', 'operations', 'validate', 'check', 'preview', 'still', 'render'].includes(cmd)
  )
    throw new Error(usage);
  const project = await loadProject(directory, { designOnly: cmd === 'plan' || cmd === 'operations' });
  const { clips, canvas } = project.plan;
  const selected = values.clip ? clips.filter((c) => c.clipKey === values.clip) : clips;
  if (!selected.length) throw new Error('Unknown clip: ' + values.clip);
  if (cmd === 'operations')
    return console.log(
      JSON.stringify(
        selected.flatMap((clip) => activityDrafts(clip, canvas.fps)),
        null,
        2,
      ),
    );
  if (cmd === 'plan' || cmd === 'validate')
    return console.log(
      `Valid ${cmd === 'plan' ? 'design' : 'project'}: ${clips.length} clips · ${canvas.width}×${canvas.height} · ${canvas.fps} fps`,
    );
  const frame = Number(values.frame ?? 0);
  if (
    cmd === 'still' &&
    (selected.length !== 1 || !Number.isInteger(frame) || frame < 0 || frame >= selected[0].frameCount)
  ) {
    throw new Error('still needs a single clip and a valid zero-based --frame');
  }
  const out = path.resolve(values.out || path.join(project.root, 'out'));
  if (cmd === 'render' || cmd === 'still') await mkdir(out, { recursive: true });
  const { server, url } = await serve(project.root);
  if (cmd === 'preview') {
    console.log(url + '/');
    return;
  }
  let browser;
  try {
    const { chromium } = await import('playwright-core');
    browser = await chromium.launch(
      process.env.VM_CHROME ? { executablePath: process.env.VM_CHROME } : { channel: 'chrome' },
    );
    if (cmd === 'check') {
      for (const clip of selected) await verifySeeks(browser, canvas, url, clip);
    } else {
      const page = await capturePage(browser, canvas, url);
      if (cmd === 'still') {
        await draw(page, selected[0].clipKey, frame);
        await writeFile(path.join(out, selected[0].clipKey + '-f' + frame + '.png'), await png(page));
      } else {
        const planHash = await fileHash(path.join(project.root, 'motion-plan.json'));
        for (const clip of selected) await renderClip(page, project, clip, out, planHash);
      }
    }
  } finally {
    await browser?.close();
    server.close();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

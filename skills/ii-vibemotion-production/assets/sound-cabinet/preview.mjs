import { drawScene, validateTreatment } from './templates.mjs';

const canvas = document.querySelector('#screen');
const ctx = canvas.getContext('2d', { alpha: false });
const selector = document.querySelector('#clips'),
  slider = document.querySelector('#seek');
const play = document.querySelector('#play'),
  readout = document.querySelector('#position');
let plan,
  current,
  frame = 0,
  audioContext,
  playing = false,
  run = 0;
const images = new Map(),
  samples = new Map(),
  sources = new Set();

async function get(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('资源读取失败 ' + url);
  return r;
}

window.renderFrame = function renderFrame(clipKey, f) {
  const clip = plan.clips.find((c) => c.clipKey === clipKey);
  if (!clip || !Number.isInteger(f) || f < 0 || f >= clip.frameCount)
    throw new RangeError(clipKey + ' / ' + f);
  ctx.reset();
  const [width, height] = plan.style?.designSize ?? [540, 960];
  ctx.scale(canvas.width / width, canvas.height / height);
  drawScene(ctx, clip, f, images, plan.style);
};

function show(f) {
  frame = f;
  window.renderFrame(current.clipKey, f);
  slider.value = f;
  readout.value = f + ' / ' + (current.frameCount - 1);
}
function stop() {
  playing = false;
  run++;
  for (const s of sources) s.stop();
  sources.clear();
  play.textContent = '播放';
}
async function start() {
  stop();
  const token = run;
  audioContext ??= new AudioContext();
  await audioContext.resume();
  const c = current,
    fps = plan.canvas.fps;
  if (frame === c.frameCount - 1) show(0);
  const offset = frame / fps;
  const events = c.audio ?? [];
  await Promise.all(
    [...new Set(events.map((e) => e.asset))].map(async (id) => {
      if (!samples.has(id))
        samples.set(
          id,
          await audioContext.decodeAudioData(await (await get(plan.resources[id].path)).arrayBuffer()),
        );
    }),
  );
  if (run !== token) return;
  const origin = audioContext.currentTime + 0.05 - offset;
  for (const e of events) {
    const sample = samples.get(e.asset);
    const skip = Math.max(0, offset - e.at / fps);
    const at = (e.sourceStartFrame ?? 0) / fps;
    const length =
      Math.min(sample.duration - at, (e.lengthFrames ?? c.frameCount) / fps, (c.frameCount - e.at) / fps) -
      skip;
    if (length <= 0) continue;
    const source = audioContext.createBufferSource(),
      volume = audioContext.createGain();
    source.buffer = sample;
    volume.gain.value = e.gain ?? 1;
    source.connect(volume).connect(audioContext.destination);
    sources.add(source);
    source.onended = () => sources.delete(source);
    source.start(origin + e.at / fps + skip, at + skip, length);
  }
  playing = true;
  play.textContent = '暂停';
  function tick() {
    if (token !== run) return;
    const f = Math.max(0, Math.floor((audioContext.currentTime - origin) * fps));
    if (f >= c.frameCount) {
      show(c.frameCount - 1);
      stop();
      return;
    }
    show(f);
    requestAnimationFrame(tick);
  }
  tick();
}

window.motionReady = (async () => {
  plan = await (await get('./motion-plan.json')).json();
  document.title = plan.title;
  canvas.setAttribute('aria-label', plan.title);
  plan.clips.forEach(validateTreatment);
  await Promise.all(
    Object.entries(plan.resources).map(async ([id, r]) => {
      if (r.kind === 'image') {
        const img = new Image();
        img.src = r.path;
        await img.decode();
        images.set(id, img);
      } else if (r.kind === 'font') {
        const font = new FontFace(id, 'url("' + r.path + '")');
        document.fonts.add(await font.load());
      }
    }),
  );
  await document.fonts.ready;
  canvas.width = plan.canvas.width;
  canvas.height = plan.canvas.height;
  for (const c of plan.clips) selector.add(new Option(c.sceneKey + ' · ' + c.clipKey, c.clipKey));
  const select = () => {
    stop();
    current = plan.clips.find((c) => c.clipKey === selector.value);
    slider.max = current.frameCount - 1;
    show(0);
  };
  selector.onchange = select;
  slider.oninput = () => {
    stop();
    show(Number(slider.value));
  };
  play.onclick = () =>
    playing
      ? stop()
      : start().catch((e) => {
          stop();
          readout.value = e.message;
        });
  select();
})();
window.motionReady.catch((e) => {
  readout.value = e.message;
});

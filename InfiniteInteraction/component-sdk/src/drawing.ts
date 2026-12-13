import { accepts, type ComponentPackage } from '../../shared/component';
import type { Command } from './bridge';

export type AssetMap = Map<string, HTMLImageElement | HTMLAudioElement>;
function error(): never {
  throw Error('组件绘制参数错误');
}
function number(v: unknown, min = -4, max = 4) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) error();
  return v;
}
function color(v: unknown) {
  if (typeof v !== 'string' || !/^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(v)) error();
  return v;
}
function text(v: unknown, max = 240) {
  if (typeof v !== 'string' || v.length > max) error();
  return v;
}
export function draw(
  canvas: HTMLCanvasElement,
  commands: Command[],
  pkg: ComponentPackage,
  assets: AssetMap,
) {
  const rect = canvas.getBoundingClientRect();
  const width = Math.min(2560, Math.max(1, Math.round(rect.width))),
    height = Math.min(1440, Math.max(1, Math.round(rect.height)));
  const ratio = Math.max(1, Math.min(devicePixelRatio, 2, 2560 / width, 1440 / height));
  if (Math.round(width * ratio) !== canvas.width || Math.round(height * ratio) !== canvas.height) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) error();
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.lineCap = 'round';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const x = (v: unknown) => number(v) * width,
    y = (v: unknown) => number(v) * height;
  const buttons = new Map<string, string>();
  let draft: Record<string, unknown> | undefined;
  let hint: string | undefined,
    frame = false,
    submit: Command | undefined,
    cancel = false,
    sound: string | undefined;
  let images = 0,
    glyphs = 0;
  for (const [op, a, b, c, d, e, f] of commands) {
    switch (op) {
      case 'clear':
        ctx.clearRect(0, 0, width, height);
        break;
      case 'rect':
        ctx.fillStyle = color(e);
        ctx.fillRect(x(a), y(b), x(c), y(d));
        break;
      case 'line':
        ctx.strokeStyle = color(e);
        ctx.lineWidth = number(f ?? 3, 0.5, 24);
        ctx.beginPath();
        ctx.moveTo(x(a), y(b));
        ctx.lineTo(x(c), y(d));
        ctx.stroke();
        break;
      case 'circle':
        ctx.fillStyle = color(d);
        ctx.beginPath();
        ctx.arc(x(a), y(b), number(c, 0, 2) * Math.min(width, height), 0, 2 * Math.PI);
        ctx.fill();
        break;
      case 'text':
        glyphs += text(c).length;
        if (glyphs > 2048) error();
        ctx.font = 'bold ' + number(e ?? 16, 12, 48) + 'px system-ui';
        ctx.strokeStyle = '#07111f';
        ctx.lineWidth = 4;
        ctx.strokeText(text(c), x(a), y(b));
        ctx.fillStyle = color(d);
        ctx.fillText(text(c), x(a), y(b));
        break;
      case 'image':
      case 'svg': {
        if (++images > 24) error();
        const slot = op === 'svg' ? '$svg' : text(a, 100);
        if (op === 'svg' ? !pkg.manifest.svg : pkg.manifest.resources[slot]?.type !== 'image')
          error();
        const img = assets.get(slot);
        if (img instanceof HTMLImageElement) {
          if (op === 'svg') ctx.drawImage(img, x(a), y(b), x(c), y(d));
          else ctx.drawImage(img, x(b), y(c), x(d), y(e));
        }
        break;
      }
      case 'sound':
        if (sound || pkg.manifest.resources[text(a, 100)]?.type !== 'audio') error();
        sound = text(a);
        break;
      case 'hint':
        hint = text(a, 500);
        break;
      case 'button':
        if (buttons.size >= 12 || buttons.has(text(a, 64))) error();
        buttons.set(text(a, 64), text(b, 40));
        break;
      case 'frame':
        frame = true;
        break;
      case 'cancel':
        cancel = true;
        break;
      case 'draft': {
        if (!a || typeof a !== 'object' || Array.isArray(a)) error();
        for (const [name, v] of Object.entries(a)) {
          const o = pkg.manifest.outputs[name];
          if (!o || !accepts(o, v)) error();
        }
        draft = { ...draft, ...a };
        break;
      }
      case 'submit':
        if (
          submit ||
          typeof a !== 'object' ||
          a === null ||
          Array.isArray(a) ||
          d !== undefined ||
          c !== undefined
        )
          error();
        submit = [a, b];
        break;
      default:
        error();
    }
  }
  return { buttons: [...buttons], hint, frame, submit, cancel, sound, draft };
}

export async function loadAssets(
  pkg: ComponentPackage,
  resources: Record<string, string>,
  svg: string,
  assets: AssetMap,
  signal: AbortSignal,
) {
  const slots = Object.entries(pkg.manifest.resources);
  if (svg) slots.push(['$svg', { type: 'image', required: true }]);
  await Promise.all(
    slots.map(
      ([slot, s]) =>
        new Promise<void>((resolve, reject) => {
          const url =
            slot === '$svg'
              ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
              : resources[slot];
          const fail = () => reject(Error('资源不可用 · ' + slot));
          if (!url) {
            if (s.required) fail();
            else resolve();
            return;
          }
          // All URLs come from the trusted host, never from package markup or JS.
          const u = new URL(url, location.href);
          if (
            u.origin !== location.origin &&
            u.protocol !== 'blob:' &&
            !(u.protocol === 'data:' && url.startsWith('data:' + s.type + '/'))
          ) {
            fail();
            return;
          }
          const el = s.type === 'image' ? new Image() : new Audio();
          assets.set(slot, el);
          el.addEventListener('error', fail, { once: true, signal });
          el.addEventListener(s.type === 'image' ? 'load' : 'canplay', () => resolve(), {
            once: true,
            signal,
          });
          el.src = url;
        }),
    ),
  );
}

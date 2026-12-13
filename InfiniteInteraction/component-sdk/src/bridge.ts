import type { ComponentPackage } from '../../shared/component';
import { workerSource } from './worker-source';

export type Command = unknown[];
export type Input = {
  type: string;
  key?: string;
  id?: string;
  x?: number;
  y?: number;
  duration?: number;
  hidden?: boolean;
};
export type Initial = {
  pkg: ComponentPackage;
  params: Record<string, unknown>;
  inputs?: Record<string, unknown>;
  review?: unknown;
  readOnly?: boolean;
};
export type Hooks = {
  size: () => { width: number; height: number };
  clock: () => number | undefined;
  ready: () => void;
  render: (commands: Command[], event: Input) => void;
  fail: (reason: string) => void;
};
export const unavailable = '当前浏览器无法隔离运行此组件，请改用已验证的 Chrome 159 或退出';
export function supported() {
  return (
    typeof Worker === 'function' &&
    typeof ResizeObserver === 'function' &&
    typeof structuredClone === 'function' &&
    typeof crypto?.randomUUID === 'function' &&
    typeof URL.createObjectURL === 'function' &&
    typeof PointerEvent === 'function' &&
    /(?:Chrome|Chromium)\/(?:151|159)\./.test(navigator.userAgent) &&
    !/Edg\/|OPR\//.test(navigator.userAgent)
  );
}
export function connect(initial: Initial, hooks: Hooks) {
  if (!supported()) throw Error(unavailable);
  const session = crypto.randomUUID();
  // Never put package data or author text into a Blob URL.
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  let worker: Worker;
  try {
    worker = new Worker(url, { name: 'II SDK 1' });
  } finally {
    URL.revokeObjectURL(url);
  }
  let live = true,
    ready = false,
    busy = false,
    paused = false,
    seq = 0,
    alarm = 0,
    queueTimer = 0;
  let start = performance.now(),
    pauseStart = 0,
    lastTime = start;
  let current: Input = { type: 'mount' };
  let pausedSinceRequest = false;
  const queued: Input[] = [];
  function stop() {
    if (!live) return;
    live = false;
    window.clearTimeout(alarm);
    window.clearTimeout(queueTimer);
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate();
    queued.length = 0;
  }
  function fail(reason: string) {
    if (!live) return;
    stop();
    hooks.fail(reason);
  }
  function watch() {
    window.clearTimeout(alarm);
    if (!paused && busy)
      alarm = window.setTimeout(
        () => fail(ready ? '运行超过 2 秒未响应' : '启动超过 5 秒未响应'),
        ready ? 2000 : 5000,
      );
  }
  function elapsed() {
    return ((paused ? pauseStart : performance.now()) - start) / 1000;
  }
  function pump() {
    if (!live || busy || !queued.length) return;
    // A single physical input produces one bounded batch. Back-pressure coalesces
    // high-frequency motion, never confirmations. Enforce at most 60/s.
    const delay = 17 - (performance.now() - lastTime);
    if (delay > 0 && seq) {
      window.clearTimeout(queueTimer);
      queueTimer = window.setTimeout(pump, Math.ceil(delay));
      return;
    }
    current = queued.shift()!;
    if (
      paused &&
      current.type !== 'pause' &&
      current.type !== 'visibility' &&
      current.type !== 'cancel'
    )
      return;
    lastTime = performance.now();
    const event = {
      ...current,
      ...hooks.size(),
      time: elapsed(),
      mediaTime: initial.pkg.manifest.modes.includes('playing') ? hooks.clock() : undefined,
    };
    busy = true;
    pausedSinceRequest = false;
    watch();
    worker.postMessage({ session, seq: ++seq, event });
  }
  function send(event: Input) {
    if (!live || !ready || paused) return;
    if (['frame', 'tick', 'move', 'resize', 'hold'].includes(event.type)) {
      const i = queued.findIndex((t) => t.type === event.type);
      if (i >= 0) queued.splice(i, 1);
    }
    if (queued.length >= 64) {
      fail('输入事件超限');
      return;
    }
    queued.push(event);
    pump();
  }
  function setPaused(next: boolean) {
    if (!live || paused === next) return;
    if (next) {
      pausedSinceRequest = true;
      pauseStart = performance.now();
      queued.length = 0;
      queued.push({ type: 'cancel' }, { type: 'pause' });
    } else {
      start += performance.now() - pauseStart;
      queued.push({ type: 'resume' });
    }
    paused = next;
    watch();
    pump();
  }
  worker.onerror = () => fail('无法启动隔离环境');
  worker.onmessageerror = () => fail('无法读取组件消息');
  worker.onmessage = ({ data }) => {
    if (!live || !busy || data?.session !== session || data?.seq !== seq) return;
    busy = false;
    window.clearTimeout(alarm);
    if (data.error) {
      fail(data.error);
      return;
    }
    if (
      !Array.isArray(data.commands) ||
      data.commands.length > 512 ||
      new TextEncoder().encode(JSON.stringify(data.commands)).length > 32768
    ) {
      fail('组件消息超限');
      return;
    }
    try {
      if (!paused && !pausedSinceRequest && current.type !== 'pause')
        hooks.render(data.commands, current);
      if (!ready) {
        ready = true;
        hooks.ready();
      }
    } catch (err) {
      fail(err instanceof Error ? err.message : '组件绘制出错');
      return;
    }
    pump();
  };
  const { pkg, params, inputs, review, readOnly } = initial;
  const select = (v: Record<string, unknown> | undefined, declared: object) =>
    Object.fromEntries(Object.keys(declared).map((k) => [k, v?.[k]]));
  busy = true;
  watch();
  try {
    worker.postMessage({
      session,
      seq: ++seq,
      pkg,
      initial: {
        params: select(params, pkg.manifest.params),
        inputs: select(inputs, pkg.manifest.inputs ?? {}),
        review: pkg.manifest.review ? review : undefined,
        readOnly: !!readOnly,
      },
      event: {
        type: 'mount',
        ...hooks.size(),
        time: 0,
        mediaTime: pkg.manifest.modes.includes('playing') ? hooks.clock() : undefined,
        reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      },
    });
  } catch (err) {
    stop();
    throw err;
  }
  return { send, setPaused, stop, elapsed };
}

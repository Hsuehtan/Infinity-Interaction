'use client';
import React, { useEffect, useRef, useState } from 'react';
import type { ComponentStageProps } from './ComponentStage';
import { webFrame } from './web-frame';
import { accepts, componentLimits } from '@/shared/component';

async function readResources(p: ComponentStageProps, signal: AbortSignal) {
  const data: Record<string, string> = {};
  let remaining = 24 * 1024 * 1024;
  for (const [key, url] of Object.entries(p.resources)) {
    const slot = p.pkg.manifest.resources[key];
    if (!slot || !url) throw Error();
    if (url.startsWith('data:')) {
      const header = /^data:(image\/(?:png|jpeg|webp|gif|svg\+xml)|audio\/(?:wav|mpeg|mp4|ogg));base64,/.exec(
        url,
      );
      if (!header || !header[1].startsWith(slot.type + '/') || url.length > (remaining * 4) / 3 + 128)
        throw Error();
      const encoded = url.slice(header[0].length),
        bytes = atob(encoded);
      if (!bytes.length || btoa(bytes) !== encoded || (remaining -= bytes.length) < 0) throw Error();
      data[key] = url;
      continue;
    }
    const src = new URL(url, location.href);
    if (src.origin !== location.origin || !['http:', 'https:', 'blob:'].includes(src.protocol)) throw Error();
    const res = await fetch(src, { signal, credentials: 'same-origin', redirect: 'error' });
    if (!res.ok || !res.body || Number(res.headers.get('Content-Length')) > remaining) throw Error();
    const type = res.headers.get('Content-Type')?.split(';')[0] ?? '';
    if (!type.startsWith(slot.type + '/')) throw Error();
    const chunks: BlobPart[] = [];
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((remaining -= value.length) < 0) {
        await reader.cancel();
        throw Error();
      }
      chunks.push(value.slice());
    }
    data[key] = await new Promise<string>((resolve, reject) => {
      const file = new FileReader();
      file.onload = () => resolve(String(file.result));
      file.onerror = reject;
      file.readAsDataURL(new Blob(chunks, { type }));
    });
  }
  return data;
}

function context(p: ComponentStageProps, frame: HTMLIFrameElement) {
  const stageElement = frame.closest('[data-openfmv-runtime-stage]');
  const box = frame.getBoundingClientRect(),
    stage = stageElement?.getBoundingClientRect() ?? box;
  const sceneTime = p.mediaTime ?? 0;
  const layer =
    Array.from(stageElement?.querySelectorAll<HTMLVideoElement>('video') ?? []).at(-1) ??
    Array.from(stageElement?.querySelectorAll<HTMLImageElement>('img') ?? []).at(-1);
  const naturalWidth = layer instanceof HTMLVideoElement ? layer.videoWidth : layer?.naturalWidth;
  const naturalHeight = layer instanceof HTMLVideoElement ? layer.videoHeight : layer?.naturalHeight;
  const fit = layer ? getComputedStyle(layer).objectFit : (p.fit ?? 'contain');
  let media;
  if (layer && naturalWidth && naturalHeight) {
    const bounds = layer.getBoundingClientRect();
    const sx = bounds.width / naturalWidth,
      sy = bounds.height / naturalHeight;
    const scale = fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
    const scaleX = fit === 'fill' ? sx : scale,
      scaleY = fit === 'fill' ? sy : scale;
    const width = naturalWidth * scaleX,
      height = naturalHeight * scaleY;
    // Negative offsets describe the cropped portions of cover-mode video.
    media = {
      x: bounds.left - box.left + (bounds.width - width) / 2,
      y: bounds.top - box.top + (bounds.height - height) / 2,
      width,
      height,
      naturalWidth,
      naturalHeight,
      scaleX,
      scaleY,
    };
  }
  const viewport = window.visualViewport;
  const controls = stageElement?.closest('.native-player')?.querySelectorAll('.tp-host,.tp-controls');
  const top = Math.max(
    viewport?.offsetTop ?? 0,
    ...Array.from(controls ?? []).map((el) => el.getBoundingClientRect().bottom),
  );
  const layout = {
    width: box.width,
    height: box.height,
    pixelRatio: devicePixelRatio,
    rect: { x: box.left - stage.left, y: box.top - stage.top, width: box.width, height: box.height },
    stage: { width: stage.width, height: stage.height },
    safeArea: {
      top: Math.max(0, top - box.top),
      bottom: Math.max(0, box.bottom - (viewport ? viewport.height + viewport.offsetTop : innerHeight)),
      left: Math.max(0, (viewport?.offsetLeft ?? 0) - box.left),
      right: Math.max(0, box.right - (viewport ? viewport.width + viewport.offsetLeft : innerWidth)),
    },
    fit,
    media,
  };
  const time = {
    sceneTime,
    clipTime: sceneTime - (p.startTime ?? 0),
    sourceTime: p.sourceTime ?? sceneTime,
    rate: p.rate ?? 1,
    paused: p.mediaPaused ?? !!p.paused,
  };
  return { layout, time };
}

export function WebStage(props: ComponentStageProps) {
  const latest = useRef(props);
  latest.current = props;
  const container = useRef<HTMLDivElement>(null);
  const [fault, fail] = useState('');
  const [started, start] = useState(false);
  const channel = useRef<MessagePort | null>(null);
  const pending = useRef(false);
  const lastLayout = useRef('');
  useEffect(() => {
    const p = latest.current,
      manifest = p.pkg.manifest,
      slot = container.current!;
    let live = true,
      ready = false,
      sequence = 0,
      count = 0,
      last = performance.now(),
      ping = last,
      settled = false;
    const secret = crypto.randomUUID();
    const frame = document.createElement('iframe');
    const abort = new AbortController();
    const observer = new ResizeObserver(layout);
    const watch = window.setInterval(() => {
      if (document.hidden) {
        ping = performance.now();
        return;
      }
      if (performance.now() - ping > (ready ? 4000 : 15000)) stop('玩法响应超时');
    }, 500);
    function layout() {
      if (!ready || !live) return;
      channel.current?.postMessage({ name: 'layout', value: context(latest.current, frame).layout });
    }
    function stop(reason?: string) {
      if (!live) return;
      live = false;
      abort.abort();
      observer.disconnect();
      clearInterval(watch);
      channel.current?.postMessage({ name: 'dispose' });
      channel.current?.close();
      channel.current = null;
      frame.remove();
      latest.current.onReadyChange?.(false);
      latest.current.onManualPauseChange?.(false);
      if (reason) {
        fail(reason);
        start(false);
      }
    }
    function receive(e: MessageEvent) {
      if (
        e.source !== frame.contentWindow ||
        e.data !== secret ||
        e.ports.length !== 1 ||
        channel.current ||
        !live
      )
        return;
      const port = e.ports[0];
      channel.current = port;
      port.onmessage = async ({ data }) => {
        if (!live || settled) return;
        const now = performance.now();
        if (now - last > 1000) {
          count = 0;
          last = now;
        }
        if (
          ++count > componentLimits.rate ||
          typeof data !== 'string' ||
          data.length > componentLimits.message
        )
          return stop('玩法消息超限');
        if (data === 'alive') {
          if (ready) ping = now;
          return;
        }
        if (data === 'error') return stop('玩法运行失败');
        const host = latest.current;
        if (data === 'ready' && !ready) {
          ready = true;
          ping = now;
          start(true);
          host.onReadyChange?.(true);
          layout();
          return;
        }
        if (data === 'escape') {
          host.onExit();
          return;
        }
        let msg;
        try {
          msg = JSON.parse(data);
        } catch {
          return stop('玩法消息格式错误');
        }
        if (!ready || !msg || msg.seq !== sequence + 1 || !Number.isSafeInteger(msg.seq))
          return stop('无效的玩法消息');
        sequence = msg.seq;
        const { seq, action, value } = msg;
        const reject = (error: string) => {
          if (live) port.postMessage({ seq, error });
        };
        if (host.paused || document.hidden || pending.current || host.readOnly) return reject('当前不可操作');
        pending.current = true;
        try {
          let position: number | undefined;
          if (action === 'cancel') {
            host.onCancel();
          } else if (action === 'submit') {
            const outputs = value?.outputs;
            if (
              !value ||
              Object.keys(value).some((k) => !['exit', 'outputs', 'review'].includes(k)) ||
              !manifest.exits?.includes(value.exit) ||
              !outputs ||
              typeof outputs !== 'object' ||
              Array.isArray(outputs) ||
              Object.keys(outputs).length !== Object.keys(manifest.outputs).length ||
              !Object.entries(manifest.outputs).every(
                ([key, schema]) => Object.hasOwn(outputs, key) && accepts(schema, outputs[key]),
              )
            )
              return reject('请检查出口和输出字段');
            const error = host.onSubmit(outputs, value.review, value.exit);
            if (error) return reject(error);
            settled = true;
          } else {
            if (
              !['pause', 'resume', 'seek'].includes(action) ||
              !manifest.capabilities?.some((c) => c === 'media.' + action) ||
              !host.onMedia
            )
              return reject('未授权的媒体操作');
            if (
              action === 'seek' &&
              (!Number.isFinite(value) ||
                value < (host.startTime ?? 0) ||
                value >= (host.startTime ?? 0) + (host.duration ?? 0))
            )
              return reject('定位超出当前片段');
            position = await host.onMedia(action, value);
          }
          if (live) port.postMessage({ seq, value: position });
        } catch {
          reject('当前操作未完成');
        } finally {
          pending.current = false;
        }
      };
      port.postMessage({
        name: 'init',
        value: {
          ...context(latest.current, frame),
          params: p.params,
          inputs: p.inputs ?? {},
          resources,
          bindings: manifest.bindings ?? {},
          capabilities: manifest.capabilities,
          readOnly: !!p.readOnly,
          review: p.review,
          paused: !!latest.current.paused,
        },
      });
    }
    let resources: Record<string, string> = {};
    async function mount() {
      if (window !== window.top && location.protocol === 'file:') throw Error();
      resources = await readResources(p, abort.signal);
      if (!live) return;
      frame.sandbox.add('allow-scripts');
      frame.title = '外部玩法';
      frame.referrerPolicy = 'no-referrer';
      frame.allow =
        "camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'; fullscreen 'none'; payment 'none'";
      frame.style.cssText = 'width:100%;height:100%;display:block;border:0;background:transparent';
      frame.srcdoc = webFrame(p.pkg, secret);
      window.addEventListener('message', receive, { signal: abort.signal });
      window.visualViewport?.addEventListener('resize', layout, { signal: abort.signal });
      window.visualViewport?.addEventListener('scroll', layout, { signal: abort.signal });
      const stage = slot.closest('[data-openfmv-runtime-stage]');
      stage?.addEventListener('loadedmetadata', layout, { capture: true, signal: abort.signal });
      stage?.addEventListener('load', layout, { capture: true, signal: abort.signal });
      slot.appendChild(frame);
      observer.observe(frame);
    }
    mount().catch(() => stop('玩法或资源加载失败'));
    return () => stop();
  }, []);
  useEffect(() => {
    if (!started) return;
    channel.current?.postMessage({ name: props.paused ? 'pause' : 'resume' });
  }, [props.paused, started]);
  useEffect(() => {
    const frame = container.current?.firstElementChild;
    if (!started || !(frame instanceof HTMLIFrameElement)) return;
    const { time, layout } = context(props, frame);
    const key = JSON.stringify(layout);
    if (lastLayout.current !== key) {
      lastLayout.current = key;
      channel.current?.postMessage({ name: 'layout', value: layout });
    }
    channel.current?.postMessage({ name: 'time', value: time });
  }, [props, started]);
  return (
    <>
      <div
        data-web-gameplay=""
        ref={container}
        className="absolute inset-0"
        inert={!started || !!props.paused}
        style={{ visibility: started ? 'visible' : 'hidden' }}
      />
      {!started && (
        <div
          className="absolute inset-0 grid place-content-center gap-2 bg-black/70 text-white"
          role="status"
        >
          {fault || '正在准备玩法…'}
          {fault && <button onClick={props.onRetry}>重试本段</button>}
          <button onClick={props.onExit}>安全退出</button>
        </div>
      )}
    </>
  );
}

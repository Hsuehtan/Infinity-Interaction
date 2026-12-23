'use client';
import { WebStage } from './WebStage';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { componentView, type Heading } from '../../../shared/component-source';
import {
  connect,
  supported,
  unavailable,
  type Initial,
  type Input,
} from '../../../component-sdk/src/bridge';
import { draw, loadAssets, type AssetMap } from '../../../component-sdk/src/drawing';
import './component-stage.css';

export type ComponentStageProps = Initial & {
  channel: string;
  resources: Record<string, string>;
  paused?: boolean;
  mediaTime?: number;
  onDraft?: (delta: Record<string, unknown>) => void;
  onSubmit: (outputs: Record<string, unknown>, review?: unknown, exit?: string) => void | string;
  startTime?: number; duration?: number; sourceTime?: number; rate?: number; mediaPaused?:boolean; fit?:string;
  onMedia?: (action:'pause'|'resume'|'seek',time?:number)=>Promise<number>;
  onExit: () => void;
  onCancel: () => void;
  onRetry?: () => void;
  onManualPauseChange?: (v: boolean) => void;
  onReadyChange?: (ready: boolean) => void;
};
export function ComponentStage(props: ComponentStageProps) {
  const [attempt, retry] = useState(0);
  const Stage = props.pkg.manifest.sdkMajor===2 ? WebStage : Instance;
  return (
    <Stage
      key={props.channel + ':' + attempt}
      {...props}
      onRetry={() => {
        props.onRetry?.();
        retry((i) => i + 1);
      }}
    />
  );
}
function Instance(props: ComponentStageProps) {
  const latest = useRef(props);
  latest.current = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fault, setFault] = useState('');
  const [ready, setReady] = useState(false);
  const [buttons, setButtons] = useState<string[][]>([]);
  const [head, setHead] = useState<Heading[]>([]);
  const [hint, setHint] = useState('正在准备互动…');
  const [manual, setManual] = useState(false);
  const [hidden, setHidden] = useState(false);
  const paused = !!props.paused || manual || hidden;
  const client = useRef<ReturnType<typeof connect> | undefined>(undefined);
  const active = useRef<{ id: number; time: number; x: number; y: number } | null>(null);
  const clean = useRef(() => {});
  const suspended = useRef(paused);
  suspended.current = paused;
  useEffect(() => {
    latest.current.onManualPauseChange?.(manual || hidden);
  }, [manual, hidden]);
  // Stage coordinates remain within the authored rectangle. Reserve only the
  // portion intersecting the player's fixed transport controls.
  useLayoutEffect(() => {
    const stage = canvas.current!.parentElement!;
    const rect = stage.parentElement!;
    const player = rect.closest('.native-player');
    if (!player) return;
    const controls = Array.from(player.querySelectorAll('.tp-host,.tp-controls'));
    const measure = () => {
      const box = rect.getBoundingClientRect();
      let inset = 0;
      for (const control of controls) {
        const r = control.getBoundingClientRect();
        if (r.left < box.right && r.right > box.left && r.bottom > box.top && r.top < box.bottom)
          inset = Math.max(inset, r.bottom - box.top + 6);
      }
      stage.style.top = Math.ceil(inset) + 'px';
      stage.style.bottom = props.readOnly ? '42px' : '0';
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : undefined;
    observer?.observe(rect);
    for (const control of controls) observer?.observe(control);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [props.readOnly]);
  function leave(cancel: boolean) {
    clean.current();
    if (cancel) props.onCancel();
    else props.onExit();
  }
  useEffect(() => {
    const p = latest.current;
    const surface = canvas.current!;
    const abort = new AbortController(),
      assets: AssetMap = new Map();
    let live = true,
      frame = 0,
      clock = 0,
      observer: ResizeObserver | undefined,
      settled = false;
    let wantFrame = false;
    function stopAudio() {
      for (const el of assets.values()) if (el instanceof HTMLAudioElement) el.pause();
    }
    const guard = window.setTimeout(() => fail('素材加载超时'), 15000);
    function stop() {
      if (!live) return;
      live = false;
      window.clearTimeout(guard);
      window.clearTimeout(clock);
      cancelAnimationFrame(frame);
      observer?.disconnect();
      abort.abort();
      active.current = null;
      client.current?.stop();
      client.current = undefined;
      stopAudio();
      for (const el of assets.values()) {
        el.removeAttribute('src');
        if (el instanceof HTMLAudioElement) el.load();
      }
      assets.clear();
      latest.current.onReadyChange?.(false);
      latest.current.onManualPauseChange?.(false);
    }
    clean.current = stop;
    function fail(reason: string) {
      if (!live) return;
      stop();
      setFault(reason);
      setReady(false);
    }
    function visibility() {
      if (document.hidden) suspended.current = true;
      if (document.hidden) {
        stopAudio();
        client.current?.setPaused(true);
      }
      setHidden(document.hidden);
    }
    function animate() {
      if (!live) return;
      if (!suspended.current && wantFrame) {
        wantFrame = false;
        client.current?.send({ type: 'frame' });
      }
      const a = active.current;
      if (
        a &&
        !suspended.current &&
        client.current &&
        a.x >= 0 &&
        a.x <= 1 &&
        a.y >= 0 &&
        a.y <= 1
      ) {
        const now = latest.current.mediaTime ?? client.current.elapsed();
        if (now - a.time >= 0.15)
          client.current.send({ type: 'hold', duration: now - a.time, x: a.x, y: a.y });
      }
      if (!suspended.current && (wantFrame || a)) frame = requestAnimationFrame(animate);
    }
    function request() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(animate);
    }
    surface.addEventListener('pointerdown', request, { signal: abort.signal });
    surface.addEventListener('ii-resume', request, { signal: abort.signal });
    function interrupt() {
      if (!active.current) return;
      active.current = null;
      client.current?.send({ type: 'cancel' });
    }
    window.addEventListener('blur', interrupt, { signal: abort.signal });
    const start = async () => {
      if (!supported()) throw Error(unavailable);
      document.addEventListener('visibilitychange', visibility, { signal: abort.signal });
      setHidden(document.hidden);
      const { html, svg } = componentView(p.pkg);
      setHead(html);
      await loadAssets(p.pkg, p.resources, svg, assets, abort.signal);
      if (!live) return;
      clearTimeout(guard);
      client.current = connect(p, {
        size: () => ({ width: surface.clientWidth, height: surface.clientHeight }),
        clock: () => latest.current.mediaTime,
        fail,
        ready() {
          if (!live) return;
          setReady(true);
          latest.current.onReadyChange?.(true);
          if (!suspended.current) surface.focus({ preventScroll: true });
          observer = new ResizeObserver(() => client.current?.send({ type: 'resize' }));
          observer.observe(surface);
        },
        render(commands, event) {
          if (!live || settled) return;
          const view = draw(surface, commands, p.pkg, assets);
          if (view.hint !== undefined) setHint(view.hint);
          else if (event.type === 'mount') setHint('');
          setButtons(view.buttons);
          if (view.frame) {
            wantFrame = true;
            request();
          }
          if (view.sound && !suspended.current) {
            const audio = assets.get(view.sound);
            if (audio instanceof HTMLAudioElement) {
              stopAudio();
              audio.currentTime = 0;
              void audio.play().catch(() => {
                if (live && !suspended.current) setHint('音效不可用，请检查设备设置');
              });
            }
          }
          if (
            p.readOnly ||
            suspended.current ||
            document.hidden ||
            ['mount', 'pause', 'resume', 'cancel', 'resize', 'reject'].includes(event.type)
          )
            return;
          if (view.draft) latest.current.onDraft?.(view.draft);
          if (view.cancel) {
            stop();
            latest.current.onCancel();
          } else if (view.submit) {
            const [outputs, review] = view.submit;
            settled = true;
            // Queue a host turn so that an exit already pending wins over a submission.
            clock = window.setTimeout(() => {
              if (!live) return;
              if (suspended.current || document.hidden) {
                settled = false;
                return;
              }
              const reason = latest.current.onSubmit(outputs as Record<string, unknown>, review);
              if (reason) {
                settled = false;
                setHint(reason);
                client.current?.send({ type: 'reject' });
              }
            }, 0);
          }
        },
      });
      if (document.hidden || suspended.current) client.current.setPaused(true);
    };
    const pause = () => {
      stopAudio();
      active.current = null;
    };
    surface.addEventListener('ii-pause', pause, { signal: abort.signal });
    p.onReadyChange?.(false);
    void start().catch((err) => fail(err instanceof Error ? err.message : '启动失败'));
    return stop;
  }, []);
  useEffect(() => {
    canvas.current?.dispatchEvent(new Event(paused ? 'ii-pause' : 'ii-resume'));
    client.current?.setPaused(paused);
  }, [paused, ready]);
  useEffect(() => {
    if (props.mediaTime !== undefined && latest.current.pkg.manifest.modes.includes('playing'))
      client.current?.send({ type: 'tick' });
  }, [props.mediaTime]);
  function send(event: Input) {
    if (ready && !paused && !props.readOnly) client.current?.send(event);
  }
  function pointer(e: React.PointerEvent<HTMLCanvasElement>, type: string) {
    if (paused || !ready || props.readOnly || !client.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width,
      y = (e.clientY - rect.top) / rect.height;
    const now = props.mediaTime ?? client.current.elapsed();
    if (type === 'down') {
      if (active.current || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      active.current = { id: e.pointerId, time: now, x, y };
    }
    if (!active.current || e.pointerId !== active.current.id) return;
    if (props.mediaTime !== undefined && (x < 0 || x > 1 || y < 0 || y > 1)) type = 'cancel';
    send({ type, x, y, duration: now - active.current.time });
    active.current.x = x;
    active.current.y = y;
    if (type === 'up' || type === 'cancel') active.current = null;
  }
  return (
    <section
      className="ii-component"
      aria-label="场景互动"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          leave(false);
        }
      }}
    >
      <header>
        <div className="ii-head-text">
          {head.map(({ tag: Tag, text, style }, i) => (
            <Tag key={i} style={style}>
              {text}
            </Tag>
          ))}
          <span role="status">
            {fault ? '互动未完成 · ' + fault : paused ? '互动已暂停' : hint}
          </span>
        </div>
        {ready && !props.paused && (
          <button type="button" onClick={() => setManual(!manual)}>
            {manual ? '继续互动' : '暂停互动'}
          </button>
        )}
        <button className="ii-exit" type="button" onClick={() => leave(false)}>
          安全退出
        </button>
      </header>
      <canvas
        ref={canvas}
        aria-label="互动区域，方向键移动，回车确认"
        tabIndex={ready && !paused && !props.readOnly ? 0 : -1}
        onPointerDown={(e) => pointer(e, 'down')}
        onPointerMove={(e) => pointer(e, 'move')}
        onPointerUp={(e) => pointer(e, 'up')}
        onPointerCancel={(e) => pointer(e, 'cancel')}
        onLostPointerCapture={(e) => pointer(e, 'cancel')}
        onKeyDown={(e) => {
          if (
            e.altKey ||
            e.ctrlKey ||
            e.metaKey ||
            ![
              'ArrowLeft',
              'ArrowRight',
              'ArrowUp',
              'ArrowDown',
              'Enter',
              ' ',
              'Backspace',
            ].includes(e.key)
          )
            return;
          e.preventDefault();
          e.stopPropagation();
          send({ type: 'key', key: e.key });
        }}
      />
      <footer>
        {fault ? (
          <button type="button" onClick={props.onRetry}>
            重试本段
          </button>
        ) : (
          ready &&
          !props.readOnly && (
            <>
              {buttons.map(([id, label]) => (
                <button
                  type="button"
                  disabled={paused}
                  key={id}
                  data-action={id}
                  onClick={() => send({ type: 'action', id })}
                >
                  {label}
                </button>
              ))}
              <button type="button" disabled={paused} onClick={() => leave(true)}>
                取消
              </button>
            </>
          )
        )}
      </footer>
    </section>
  );
}

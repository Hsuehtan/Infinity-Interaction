'use client';
import React, { useRef, useEffect, useState } from 'react';
import type { RuntimeSnapshot, RuntimeEvent } from '../../_utils/graphRuntime';
import type { OverlayRect, TimelineInteractionClip } from '../../_types';
import type { actions } from '../../../shared/activity';
import './activity.css';

const position = (r: OverlayRect) => ({
  left: r.x * 100 + '%',
  top: r.y * 100 + '%',
  width: r.width * 100 + '%',
  height: r.height * 100 + '%',
});
type Action = (typeof actions)[number];

function LocalPreview({
  src,
  kind,
  label,
  close,
}: {
  src?: string;
  kind?: string;
  label: string;
  close: () => void;
}) {
  const [failed, fail] = useState(false),
    [retry, setRetry] = useState(0);
  const dismiss = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = dismiss.current;
    button?.focus();
    const media = button?.parentElement?.querySelector('audio,video') as HTMLMediaElement | null;
    const pause = () => {
      if (document.hidden) media?.pause();
    };
    document.addEventListener('visibilitychange', pause);
    return () => {
      media?.pause();
      document.removeEventListener('visibilitychange', pause);
    };
  }, [retry]);
  return (
    <div
      role="dialog"
      aria-label={label}
      className="ic-preview"
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
      }}
    >
      <button ref={dismiss} onClick={close}>
        关闭
      </button>
      <strong>{label}</strong>
      {failed ? (
        <button
          onClick={() => {
            fail(false);
            setRetry((n) => n + 1);
          }}
        >
          加载失败，重试
        </button>
      ) : (
        src &&
        (kind === 'audio' ? (
          <audio key={retry} controls autoPlay src={src} onEnded={close} onError={() => fail(true)} />
        ) : kind === 'video' ? (
          <video
            key={retry}
            controls
            playsInline
            autoPlay
            src={src}
            onEnded={close}
            onError={() => fail(true)}
          />
        ) : (
          <img key={retry} alt={label} src={src} onError={() => fail(true)} />
        ))
      )}
    </div>
  );
}

function PlacementLayer({
  src,
  still,
  label,
  style,
}: {
  src: string;
  still: string;
  label: string;
  style: React.CSSProperties;
}) {
  const [done, setDone] = useState(false);
  return (
    <>
      <img className="ic-layer" alt={label} src={still} style={style} />
      {!done && (
        <video
          className="ic-layer"
          style={style}
          aria-hidden="true"
          src={src}
          muted
          playsInline
          autoPlay
          onEnded={() => setDone(true)}
          onError={() => setDone(true)}
          onStalled={() => setDone(true)}
        />
      )}
    </>
  );
}

export default function ActivityStage({
  snapshot,
  dispatch,
  adaptiveSheet=false,
}: {
  snapshot: RuntimeSnapshot;
  adaptiveSheet?:boolean;
  dispatch: (e: RuntimeEvent) => void;
}) {
  const draft = snapshot.activity;
  const clips =
    snapshot.currentNode?.data.timeline?.tracks
      .filter((t) => !t.hidden && t.type === 'interaction')
      .flatMap((t) => t.clips)
      .filter(
        (c): c is TimelineInteractionClip => c.type === 'button' && !!c.activity && c.enabled && !c.hidden,
      ) ?? [];
  const clip = clips.find((c) => c.id === draft?.clipId);
  const escape = clips.find((c) => c.activity?.escape);
  const stage = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLElement | null>(null);
  const [selected, setSelected] = useState('');
  const [preview, setPreview] = useState<{ id: string; value: number } | null>(null);
  const pending = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (pending.current !== null) cancelAnimationFrame(pending.current);
    },
    [],
  );
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  useEffect(() => {
    const cancel = () => {
      setDrag(null);
      setPreview(null);
      setSelected('');
    };
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', cancel);
    return () => {
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', cancel);
    };
  }, []);
  const paired = draft?.comparison === 'both';
  const split =
    typeof draft?.comparison === 'number' ? draft.comparison : draft?.comparison === 'original' ? 100 : 0;
  const url = (id?: string) => (id ? snapshot.achievementSystem?.assetUrls?.[id] : undefined);
  const send = (action: Action, targetId?: string, value?: unknown) => {
    const active = action === 'exit' ? escape : clip;
    if (!active || !snapshot.currentNodeId) return;
    const event: RuntimeEvent = {
      type: 'activity.action',
      clipId: active.id,
      eventId: crypto.randomUUID(),
      nodeId: snapshot.currentNodeId,
      visit: snapshot.history.length,
      attempt: draft?.attempt ?? 0,
      action,
      targetId,
      value,
    };
    if (action === 'exit' && pending.current !== null) {
      cancelAnimationFrame(pending.current);
      pending.current = null;
    }
    if (action === 'submit' && escape) {
      if (pending.current === null)
        pending.current = requestAnimationFrame(() => {
          pending.current = null;
          dispatch(event);
        });
    } else dispatch(event);
  };
  const exit = escape && (
    <button className="ic-exit" onClick={() => send('exit')}>
      {escape.activity?.escape?.name}
    </button>
  );
  if (!draft || clip?.activity?.version !== 1) return exit ?? null;
  const a = clip.activity;
  // In a narrow viewport, give paused layer-based tasks their own flow beneath the artwork.
  const sheet=adaptiveSheet&&a.targets.some(t=>t.layer)&&a.targets.every(t=>['color','display','text','inspect'].includes(t.kind))&&!a.compareTo;
  const opened = a.targets.find((t) => t.id === draft.opened);
  const close = () => {
    send('close');
    requestAnimationFrame(() => trigger.current?.focus());
  };
  const source = snapshot.records?.[a.compareTo ?? '']?.values;
  const point = (e: React.PointerEvent) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  return (
    <div className={sheet?"ic-stage ic-sheet":"ic-stage"} ref={stage} onKeyDown={(e) => e.stopPropagation()} onBlur={() => setDrag(null)}>
      {exit}
      <div inert={!!opened} className="ic-actions">
        {a.targets.some((t) => (t.layer && t.kind === 'color') || (t.kind === 'display' && t.layer)) && (
          <div className="ic-mat" />
        )}
        {a.targets
          .filter((t) => t.layer && (t.kind === 'color' || t.kind === 'display'))
          .map((t) => {
            const r = t.layer!;
            if (a.targets.find((s) => s.layer && JSON.stringify(s.layer) === JSON.stringify(r)) !== t)
              return null;
            const base = snapshot.currentNode?.data.timeline?.tracks
              .flatMap((track) => track.clips)
              .find((c) => c.type === 'image');
            if (base?.type !== 'image') return null;
            return (paired ? [true, false] : [false]).map((left) => (
              <img
                alt=""
                key={t.id + left}
                className="ic-layer"
                src={base.src}
                style={{
                  ...position(r),
                  ...(paired
                    ? { width: r.width * 49 + '%', left: (left ? r.x : r.x + r.width * 0.51) * 100 + '%' }
                    : {}),
                }}
              />
            ));
          })}
        {a.targets.map((t) => {
          if (!t.layer || (t.when && draft.values[t.when.field] !== t.when.equals)) return null;
          const v = t.source
            ? snapshot.records?.[t.source.record]?.values[t.source.field]
            : t.kind === 'level' && preview?.id === t.id
              ? t.options?.[preview.value]?.id
              : draft.values[t.id];
          const layer = (value: unknown, original: boolean) => {
            const item = t.options?.find((o) => o.id === String(value));
            const asset = item?.assetId ?? t.assetId;
            if (!asset) return null;
            const r = t.layer!;
            const transition = url(item?.transition?.assetId);
            if (transition && !draft.review && t.kind === 'place' && draft.placement === t.id)
              return (
                <PlacementLayer
                  key={t.id + '-' + value}
                  src={transition}
                  still={url(asset)!}
                  label={item?.label ?? t.name}
                  style={position(r)}
                />
              );
            return (
              <img
                key={String(original)}
                alt={item?.label ?? t.name}
                className="ic-layer"
                src={url(asset)}
                style={{
                  ...position(r),
                  ...(paired
                    ? { width: r.width * 49 + '%', left: (original ? r.x : r.x + r.width * 0.51) * 100 + '%' }
                    : original
                      ? { clipPath: 'inset(0 ' + (100 - split) + '% 0 0)' }
                      : {}),
                }}
              />
            );
          };
          return (
            <React.Fragment key={t.id}>
              {layer(v, false)}
              {source && layer(source[t.id], true)}
            </React.Fragment>
          );
        })}
        {a.targets.map((t) => {
          if (t.when && draft.values[t.when.field] !== t.when.equals) return null;
          const value = t.source
            ? snapshot.records?.[t.source.record]?.values[t.source.field]
            : draft.values[t.id];
          const level = preview?.id === t.id ? preview.value : null;
          const setLevel = (n: number | null) => setPreview(n === null ? null : { id: t.id, value: n });
          const label = t.name;
          const style = position(t.rect);
          const opts = t.options ?? [];
          const displayed = opts.find((o) => o.id === String(value));
          const handle = (v: unknown) => send('set', t.id, v);
          if (t.kind === 'display' && t.layer && value !== undefined) return null;
          if (t.kind === 'display')
            return (
              <output key={t.id} style={style}>
                {!t.layer && displayed?.assetId && <img src={url(displayed.assetId)} alt={displayed.label} />}
                {label}{' '}
                {displayed?.label ??
                  (typeof value === 'object' ? '已标记' : String(value ?? t.source?.empty ?? '—'))}
              </output>
            );
          if (t.kind === 'text' || t.kind === 'number')
            return (
              <label key={t.id} style={style}>
                {label}
                <input
                  key={draft.attempt + '-' + String(value) + '-' + (draft.inputEpoch ?? 0)}
                  aria-invalid={!!draft.invalid?.[t.id]}
                  disabled={draft.review}
                  type={t.kind}
                  autoComplete="off"
                  defaultValue={String(value ?? '')}
                  min={t.min}
                  max={t.max}
                  onBlur={(e) => {
                    const v = e.currentTarget.value;
                    if (draft.invalid?.[t.id] || v !== String(value ?? ''))
                      handle(t.kind === 'number' && v !== '' ? Number(v) : v);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
                  }}
                />
                {draft.invalid?.[t.id] ? (
                  <small role="alert">{draft.invalid[t.id]}</small>
                ) : (
                  t.kind === 'text' && <small>最多 {t.maxLength ?? 120} 字</small>
                )}
              </label>
            );
          if (t.kind === 'color' || t.kind === 'select') {
            const prior = opts.find((o) => o.id === source?.[t.id]);
            const paint = (o: typeof displayed, mask?: string) =>
              o && (
                <span className="ic-paint" style={{ backgroundColor: o.color, clipPath: mask }}>
                  {o.assetId && <img alt="" src={url(o.assetId)} />}
                </span>
              );
            return (
              <div key={t.id} style={style} className="ic-options">
                {!t.layer && paint(displayed)}
                {!t.layer && source && paint(prior, 'inset(0 ' + (100 - split) + '% 0 0)')}
                <strong>{label}</strong>
                {opts.map((o) => (
                  <button
                    disabled={draft.review}
                    key={o.id}
                    aria-pressed={value === o.id}
                    onClick={() => handle(o.id)}
                  >
                    {o.color && <i style={{ background: o.color }} />}
                    {o.label}
                  </button>
                ))}
              </div>
            );
          }
          if (t.kind === 'level')
            return (
              <label key={t.id} style={style}>
                {label} {opts[level ?? opts.findIndex((o) => o.id === value)]?.label}
                <input
                  disabled={draft.review}
                  type="range"
                  min={0}
                  max={opts.length - 1}
                  value={
                    level ??
                    Math.max(
                      0,
                      opts.findIndex((o) => o.id === value),
                    )
                  }
                  onChange={(e) => setLevel(Number(e.target.value))}
                  onBlur={() => setLevel(null)}
                  onPointerCancel={() => setLevel(null)}
                  onPointerUp={(e) => {
                    if (preview?.id === t.id) handle(opts[Number(e.currentTarget.value)].id);
                    setLevel(null);
                  }}
                  onKeyUp={(e) => {
                    if (level !== null) {
                      handle(opts[Number(e.currentTarget.value)].id);
                      setLevel(null);
                    }
                  }}
                />
                {opts.map((o) => (
                  <button key={o.id} disabled={draft.review} onClick={() => handle(o.id)}>
                    {o.label}
                  </button>
                ))}
              </label>
            );
          if (t.kind === 'place' && t.drop) {
            const drop = t.drop;
            return (
              <React.Fragment key={t.id}>
                <button
                  style={{ ...style, touchAction: 'none' }}
                  disabled={draft.review}
                  onPointerDown={(e) => {
                    e.currentTarget.focus();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setDrag({ id: t.id, ...point(e) });
                  }}
                  onPointerMove={(e) => {
                    if (drag?.id === t.id) setDrag({ id: t.id, ...point(e) });
                  }}
                  onPointerCancel={() => setDrag(null)}
                  onPointerUp={(e) => {
                    if (drag?.id === t.id) {
                      const p = point(e);
                      if (
                        p.x < t.rect.x ||
                        p.x > t.rect.x + t.rect.width ||
                        p.y < t.rect.y ||
                        p.y > t.rect.y + t.rect.height
                      )
                        send('place', t.id, p);
                    }
                    setDrag(null);
                  }}
                  onClick={() => setSelected(t.id)}
                >
                  {label} · {String(value ?? 0)}
                </button>
                <button
                  style={position(drop)}
                  disabled={draft.review || selected !== t.id}
                  onClick={() => {
                    send('place', t.id, { x: drop.x + drop.width / 2, y: drop.y + drop.height / 2 });
                    setSelected('');
                  }}
                >
                  放到这里
                </button>
              </React.Fragment>
            );
          }
          return (
            <button
              key={t.id}
              aria-label={label}
              aria-pressed={value !== undefined}
              className={t.kind === 'mark' ? 'ic-mark' : t.kind === 'step' ? 'ic-step' : undefined}
              style={style}
              disabled={draft.review}
              onClick={(e) => {
                trigger.current = e.currentTarget;
                if (t.kind === 'mark') {
                  const r = e.currentTarget.getBoundingClientRect();
                  send(
                    'mark',
                    t.id,
                    e.detail
                      ? { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
                      : { x: 0.5, y: 0.5 },
                  );
                } else send(t.kind === 'step' ? 'order' : 'open', t.id);
              }}
            >
              <span className="ic-target-label">{label}{value !== undefined ? ' ✓' : ''}</span>
              {typeof value === 'object' && !Array.isArray(value) && (
                <span className="ic-point" style={{ position: 'absolute', left: value.x * 100 + '%', top: value.y * 100 + '%' }}>
                  ●
                </span>
              )}
            </button>
          );
        })}
        {drag && (
          <span className="ic-drag" style={{ left: drag.x * 100 + '%', top: drag.y * 100 + '%' }}>
            ●
          </span>
        )}
        <footer>
          <span role="status">{draft.feedback || clip.label}</span>
          {source && (
            <>
              <button onClick={() => send('compare', undefined, paired ? 'current' : 'both')}>
                {paired ? '原位' : '并排'}
              </button>
              <button onClick={() => send('compare', undefined, split === 100 ? 'current' : 'original')}>
                切换原稿
              </button>
              <input
                aria-label="拖动对照线"
                type="range"
                value={split}
                onChange={(e) => send('compare', undefined, +e.target.value)}
              />
            </>
          )}
          {draft.review ? (
            <button onClick={() => send('redo')}>重做</button>
          ) : (
            <>
              <button disabled={!draft.undo.length} onClick={() => send('undo')}>
                撤销
              </button>
              <button onClick={() => send('reset')}>还原</button>
            </>
          )}
          {(a.cancel || (!draft.review && snapshot.records?.[a.record])) && (
            <button onClick={() => send('cancel')}>
              {!draft.review && snapshot.records?.[a.record] ? '取消重做' : (a.cancel?.name ?? '取消')}
            </button>
          )}
          <button className="ic-submit" onClick={() => send('submit')}>
            {a.submitLabel ?? '提交'}
          </button>
        </footer>
      </div>
      {opened && (
        <LocalPreview
          src={url(opened.assetId)}
          kind={opened.media}
          label={opened.feedback || opened.name}
          close={close}
        />
      )}
    </div>
  );
}

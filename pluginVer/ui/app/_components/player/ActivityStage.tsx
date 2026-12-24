'use client';
import {targetRect} from '@/shared/temporalRuntime.mjs';
import React, { useRef, useEffect, useState } from 'react';
import type { RuntimeSnapshot, RuntimeEvent } from '../../_utils/graphRuntime';
import type { OverlayRect, TimelineInteractionClip } from '../../_types';
import { Pause, Play, X } from 'lucide-react';
import type { actions, ActivityTarget } from '../../../shared/activity';
import {
  ActivityButton,
  optionControl,
  controlStyle,
  resolveControl,
  type ControlState,
} from './ActivityControl';
import { hitContains } from '../../../shared/hit.mjs';
import { contentBox } from './TemporalStage';
import './activity.css';

const position = (r: OverlayRect) => ({
  left: r.x * 100 + '%',
  top: r.y * 100 + '%',
  width: r.width * 100 + '%',
  height: r.height * 100 + '%',
});
type Action = (typeof actions)[number];

function feedbackStyle(target?: ActivityTarget): React.CSSProperties {
  const skin = target?.style?.done;
  if (!skin) return {};
  const visual = controlStyle(target, 'done');
  return {
    color: skin.color,
    fontSize: skin.fontSize,
    backgroundColor: skin.fill && visual.backgroundColor,
    ...(skin.strokeWidth !== undefined
      ? { borderWidth: skin.strokeWidth, borderColor: skin.stroke, borderStyle: 'solid' }
      : {}),
    borderRadius: skin.radius,
  };
}

function LocalPreview({
  src,
  kind,
  label,
  close,
  neighbors,
  target,
}: {
  src?: string;
  kind?: string;
  label: string;
  close: () => void;
  neighbors: ActivityTarget[];
  target?: ActivityTarget;
}) {
  const anchor = target?.rect;
  // Keep playback controls outside nearby clues when there is room above or below.
  const clues = neighbors.filter((t) => !t.disabled && t.kind === 'inspect').map((t) => t.rect);
  const top = Math.min(...clues.map((r) => r.y), anchor?.y ?? 1);
  const bottom = Math.max(...clues.map((r) => r.y + r.height), anchor ? anchor.y + anchor.height : 0);
  const audioBounds =
    Math.max(top, 1 - bottom) >= 0.18
      ? { top, bottom }
      : { top: anchor?.y ?? 0, bottom: anchor ? anchor.y + anchor.height : 1 };
  const basic = !!anchor;
  const compact = anchor && kind === 'audio' && src;
  const audio = useRef<HTMLAudioElement>(null);
  const [paused, setPaused] = useState(true);
  const [failed, fail] = useState(false),
    [retry, setRetry] = useState(0);
  const dismiss = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = dismiss.current;
    button?.focus();
    const media = button?.parentElement?.querySelector('audio,video') as HTMLMediaElement | null;
    // Strict Mode re-mounts effects after pausing the same media element.
    if (media && basic) void media.play().catch(() => setPaused(true));
    const pause = () => {
      if (document.hidden) media?.pause();
    };
    document.addEventListener('visibilitychange', pause);
    return () => {
      media?.pause();
      document.removeEventListener('visibilitychange', pause);
    };
  }, [retry, basic]);
  return (
    <div
      role="dialog"
      aria-label={label}
      className={
        anchor ? 'ic-preview ic-detail' + (compact ? ' ic-listen' : !src ? ' ic-local' : '') : 'ic-preview'
      }
      style={
        compact
          ? {
              ...feedbackStyle(target),
              left:
                'clamp(min(47%, 124px), ' +
                (anchor.x + anchor.width / 2) * 100 +
                '%, max(53%, 100% - 124px))',
              ...(audioBounds.top > 1 - audioBounds.bottom
                ? { bottom: 'calc(' + (1 - audioBounds.top) * 100 + '% + 8px)' }
                : { top: 'calc(' + audioBounds.bottom * 100 + '% + 8px)' }),
            }
          : anchor && !src
            ? {
                ...feedbackStyle(target),
                left:
                  'clamp(min(47%, 165px), ' +
                  (anchor.x + anchor.width / 2) * 100 +
                  '%, max(53%, 100% - 165px))',
                top:
                  'clamp(min(49%, 78px), ' +
                  (anchor.y + anchor.height / 2) * 100 +
                  '%, max(51%, 100% - 78px))',
              }
            : undefined
      }
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
      }}
    >
      <button ref={dismiss} onClick={close} aria-label="关闭">
        {compact ? <X size={16} /> : '关闭'}
      </button>
      {(!compact || target.feedback) && <strong>{label}</strong>}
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
          <>
            <audio
              ref={audio}
              key={retry}
              controls={!compact}
              autoPlay
              src={src}
              onEnded={close}
              onError={() => fail(true)}
              onPlaying={() => setPaused(false)}
              onPause={() => setPaused(true)}
            />
            {compact && (
              <button
                aria-label={paused ? '播放' : '暂停'}
                onClick={() => {
                  const el = audio.current;
                  if (!el) return;
                  if (el.paused) void el.play().catch(() => setPaused(true));
                  else el.pause();
                }}
              >
                {paused ? <Play size={16} /> : <Pause size={16} />}
              </button>
            )}
          </>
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

type StageProps = {
  snapshot: RuntimeSnapshot;
  adaptiveSheet?: boolean;
  dispatch: (e: RuntimeEvent) => void;
};

export default function ActivityStage(props: StageProps) {
  const members = props.snapshot.activity?.members;
  // Keep each member's target IDs, input focus, drag state and record isolated.
  if (!members?.length) return <ActivityLayer {...props} />;
  return (
    <>
      {members.map((member) => (
        <ActivityLayer key={member.clipId} {...props} member={member} />
      ))}
    </>
  );
}

function ActivityLayer({
  snapshot,
  dispatch,
  adaptiveSheet = false,
  member,
}: StageProps & { member?: RuntimeSnapshot['activity'] }) {
  const session = snapshot.activity;
  const draft = member ?? session;
  const primary = !member || member.clipId === session?.clipId;
  const frozen = !!(session?.members?.some((m) => m.opened) ?? draft?.opened);
  const clips =
    snapshot.currentNode?.data.timeline?.tracks
      .filter((t) => !t.hidden && t.type === 'interaction')
      .flatMap((t) => t.clips)
      .filter(
        (c): c is TimelineInteractionClip =>
          c.type === 'button' && !!c.activity && c.enabled !== false && !c.hidden,
      ) ?? [];
  const clip = clips.find((c) => c.id === draft?.clipId);
  const peers = member
    ? (session?.members
        ?.map((m) => clips.find((c) => c.id === m.clipId))
        .filter((c): c is TimelineInteractionClip => !!c) ?? [])
    : [];
  const escape = clips.find((c) => c.activity?.escape);
  const repeatingGroup =
    !!member &&
    !session?.review &&
    peers.some((c) => c.activity?.version === 1 && snapshot.records?.[c.activity.record]);
  const cancelClip =
    member && !repeatingGroup ? peers.find((c) => c.activity?.version === 1 && c.activity.cancel) : clip;
  const cancel = cancelClip?.activity?.version === 1 ? cancelClip.activity.cancel : undefined;
  const groupTargets = peers.flatMap((c) => (c.activity?.version === 1 ? c.activity.targets : []));
  const stage = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLElement | null>(null);
  const contact = useRef<{ clientX: number; clientY: number } | null>(null);
  const basic = clip?.activity?.version === 1;
  const [box, setBox] = useState<ReturnType<typeof contentBox>>();
  React.useLayoutEffect(() => {
    const parent = stage.current?.parentElement;
    if (!basic || !parent) return;
    const media = Array.from(parent.querySelectorAll('img,video')).find(
      (el) => !stage.current?.contains(el) && el.closest('.object-contain,.object-cover'),
    ) as HTMLImageElement | HTMLVideoElement | undefined;
    if (!media) return;
    function measure() {
      if (!media || !parent) return;
      const bounds = parent.getBoundingClientRect(),
        frame = media.getBoundingClientRect();
      const ratio =
        media instanceof HTMLImageElement
          ? media.naturalWidth / media.naturalHeight
          : media.videoWidth / media.videoHeight;
      const area = contentBox(
        frame.width,
        frame.height,
        ratio,
        media.classList.contains('object-cover') ? 'cover' : 'contain',
      );
      if (area.width && area.height)
        setBox({
          ...area,
          left: area.left + frame.left - bounds.left,
          top: area.top + frame.top - bounds.top,
        });
    }
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : undefined;
    observer?.observe(media);
    media.addEventListener('loadedmetadata', measure);
    media.addEventListener('load', measure);
    measure();
    return () => {
      media.removeEventListener('loadedmetadata', measure);
      media.removeEventListener('load', measure);
      observer?.disconnect();
    };
  }, [basic]);
  // Prefer the usual bottom-right corner, moving the shared confirmation only
  // when it would cover a member's hit area. Use the rendered label size.
  React.useLayoutEffect(() => {
    const frame = stage.current;
    const commit = frame?.querySelector<HTMLElement>('.ic-commit');
    if (!member || !primary || !frame || !commit) return;
    const fit = () => {
      const { width, height } = frame.getBoundingClientRect();
      if (!width || !height) return;
      const w = commit.offsetWidth / width,
        h = commit.offsetHeight / height;
      const zones = groupTargets
        .filter((t) => !t.disabled)
        .flatMap((t) => {
          if (t.kind === 'select' && t.layout !== 'text' && t.options?.every((o) => o.rect))
            return t.options.map((o) => o.rect!);
          return t.drop ? [t.rect, t.drop] : [t.rect];
        });
      const overlap = (x: number, y: number) =>
        zones.reduce(
          (sum, r) =>
            sum +
            Math.max(0, Math.min(x + w, r.x + r.width) - Math.max(x, r.x)) *
              Math.max(0, Math.min(y + h, r.y + r.height) - Math.max(y, r.y)),
          0,
        );
      let best = Infinity;
      for (const y of [0.97 - h, 0.16, 0.5 - h / 2]) {
        for (const x of [0.97 - w, 0.03, 0.5 - w / 2]) {
          const cost = overlap(x, y);
          if (cost >= best) continue;
          best = cost;
          commit.style.right = Math.max(0, 1 - w - x) * 100 + '%';
          commit.style.bottom = Math.max(0, 1 - h - y) * 100 + '%';
          if (!cost) return;
        }
      }
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    observer.observe(frame);
    observer.observe(commit);
    return () => observer.disconnect();
  }, [member, primary, groupTargets]);
  const [selected, setSelected] = useState('');
  const [inputState, setInputState] = useState<{ id: string; state: ControlState }>();
  const dragged = useRef(false);
  const [preview, setPreview] = useState<{ id: string; value: number } | null>(null);
  const pending = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (pending.current !== null) cancelAnimationFrame(pending.current);
    },
    [],
  );
  const [drag, setDrag] = useState<{
    id: string;
    x: number;
    y: number;
    startX: number;
    startY: number;
    pointer: number;
  } | null>(null);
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
  const send = (action: Action, targetId?: string, value?: unknown, point?: { x: number; y: number }) => {
    const active = action === 'exit' ? escape : action === 'cancel' ? cancelClip : clip;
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
      ...(point ? { point } : {}),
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
  const exit = primary && escape && (
    <button className="ic-exit" onClick={() => send('exit')}>
      {escape.activity?.escape?.name}
    </button>
  );
  if (!draft || clip?.activity?.version !== 1) return exit ?? null;
  const a = clip.activity;
  const placed = (t:{rect?:{x:number;y:number;width:number;height:number};backgroundImageAssetId?:string})=>{
    const r=targetRect(t,snapshot.timelineTime-clip.startTime);
    return {...position(r),opacity:r.opacity,transform:r.rotation?'rotate('+r.rotation+'deg)':undefined,
      ...(t.backgroundImageAssetId?{backgroundImage:'url('+JSON.stringify(url(t.backgroundImageAssetId))+')',backgroundSize:'cover'}:{})};
  };
  // In a narrow viewport, give paused layer-based tasks their own flow beneath the artwork.
  const interactive = a.targets.filter((t) => !t.disabled && t.kind !== 'display');
  const optionalInput =
    interactive.length === 1 && ['text', 'number'].includes(interactive[0].kind) && !interactive[0].required;
  const automatic =
    !member &&
    basic &&
    interactive.length > 0 &&
    !optionalInput &&
    (a.completion === 'auto' ||
      (!a.completion && a.targets.every((t) => ['inspect', 'step'].includes(t.kind))));
  const sheet =
    adaptiveSheet &&
    a.targets.some((t) => t.layer) &&
    a.targets.every((t) => ['color', 'display', 'text', 'inspect'].includes(t.kind)) &&
    !a.compareTo;
  const review = session?.review;
  const redoInProgress = repeatingGroup || (!member && !review && !!snapshot.records?.[a.record] && !(automatic && a.targets.length===1 && ['select','inspect'].includes(a.targets[0].kind)));
  const hasAction = member
    ? groupTargets.some((t) => !t.disabled && t.kind !== 'display')
    : interactive.length > 0;
  const submitLabel = review ? '继续' : (a.submitLabel ?? (hasAction ? '确认' : '继续'));
  const feedback = session?.feedback;
  const opened = a.targets.find((t) => t.id === draft.opened);
  const close = () => {
    send('close');
    requestAnimationFrame(() => trigger.current?.focus());
  };
  const source = snapshot.records?.[a.compareTo ?? '']?.values;
  const point = (e: { clientX: number; clientY: number }) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  return (
    <div
      className={sheet ? 'ic-stage ic-sheet' : basic ? 'ic-stage ic-basic' : 'ic-stage'}
      data-member={member?.clipId}
      data-primary={member ? primary : undefined}
      data-opened={member?.opened || undefined}
      style={basic ? box : undefined}
      ref={stage}
      onPointerDownCapture={(e) => {
        contact.current = e.pointerType === 'touch' ? { clientX: e.clientX, clientY: e.clientY } : null;
      }}
      onTouchStartCapture={(e) => {
        // Chromium can snap the synthesized click to a nearby button. Test the physical contact.
        const touch = e.changedTouches[0];
        if (touch) contact.current = { clientX: touch.clientX, clientY: touch.clientY };
      }}
      onTouchCancelCapture={() => {
        contact.current = null;
      }}
      onClickCapture={(e) => {
        const touch = contact.current;
        contact.current = null;
        if (!basic || !touch || !e.detail || !(e.target instanceof Element)) return;
        const button = e.target.closest('button.ic-control');
        if (!button) return;
        const target = a.targets.find(
          (t) => t.id === button.closest('[data-target]')?.getAttribute('data-target'),
        );
        const option = target?.options?.find((o) => o.id === button.getAttribute('data-option'));
        const zone =
          target?.layout !== 'text' && option?.rect ? option : target;
        if (zone && !hitContains({...zone,rect:targetRect(zone,snapshot.timelineTime-clip.startTime)}, point(touch))) {
          e.stopPropagation();
          e.preventDefault();
        }
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onBlur={() => setDrag(null)}
    >
      {exit}
      <div inert={frozen} className="ic-actions">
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
                      ? {
                          width: r.width * 49 + '%',
                          left: (left ? r.x : r.x + r.width * 0.51) * 100 + '%',
                        }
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
            if (!asset || (basic && value === undefined) || (t.kind === 'display' && !url(asset)))
              return null;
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
                    ? {
                        width: r.width * 49 + '%',
                        left: (original ? r.x : r.x + r.width * 0.51) * 100 + '%',
                      }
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
          const label = t.label ?? t.name;
          const disabled = draft.review || !!t.disabled;
          const state = disabled ? 'disabled' : inputState?.id === t.id ? inputState.state : 'normal';
          const skin = basic
            ? controlStyle(
                t,
                t.kind === 'display' ? 'normal' : state,
                t.kind !== 'display' && value !== undefined,
              )
            : {};
          const style = { ...skin, ...position(t.rect) };
          const attrs = basic ? { 'data-target': t.id, title: t.hint } : {};
          const opts = t.options?.filter(o=>!o.disabled) ?? [];
          const displayed = opts.find((o) => o.id === String(value));
          const handle = (v: unknown) => send('set', t.id, v);
          if (t.kind === 'display' && t.layer && value !== undefined && url(displayed?.assetId ?? t.assetId))
            return null;
          if (t.kind === 'display')
            return (
              <output key={t.id} style={style} {...attrs}>
                {!t.layer && displayed?.assetId && <img src={url(displayed.assetId)} alt={displayed.label} />}
                {(!basic || t.style?.normal?.showLabel !== false) && label}{' '}
                {draft.labels?.[t.id] ??
                  displayed?.label ??
                  (basic && typeof value === 'boolean'
                    ? value
                      ? '已点击'
                      : '未点击'
                    : typeof value === 'object'
                      ? '已标记'
                      : String(value ?? t.source?.empty ?? '—'))}
              </output>
            );
          if (t.kind === 'text' || t.kind === 'number')
            return (
              <label
                key={t.id}
                style={style}
                {...attrs}
                {...(basic
                  ? {
                      onFocus: () => setInputState({ id: t.id, state: 'focus' }),
                      onBlur: () => setInputState(undefined),
                      onPointerEnter: (e: React.PointerEvent) => {
                        if (!e.currentTarget.matches(':focus-within') && e.pointerType !== 'touch')
                          setInputState({ id: t.id, state: 'hover' });
                      },
                      onPointerLeave: (e: React.PointerEvent) => {
                        if (!e.currentTarget.matches(':focus-within')) setInputState(undefined);
                      },
                    }
                  : {})}
              >
                {(!basic || resolveControl(t, state, value !== undefined).showLabel) && label}
                <input
                  key={draft.attempt + '-' + String(value) + '-' + (draft.inputEpoch ?? 0)}
                  aria-invalid={!!draft.invalid?.[t.id]}
                  disabled={disabled}
                  aria-label={t.name}
                  placeholder={t.hint}
                  type={t.kind}
                  autoComplete="off"
                  defaultValue={String(value ?? '')}
                  min={t.min}
                  max={t.max}
                  onBlur={(e) => {
                    const v = e.currentTarget.value;
                    if (t.kind === 'number' && e.currentTarget.validity.badInput) handle(v || null);
                    else if (draft.invalid?.[t.id] || v !== String(value ?? ''))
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
          if (t.kind === 'select') {
            const spatial = t.layout !== 'text' && opts.every((o) => o.rect);
            return (
              <div
                {...attrs}
                key={t.id}
                role="group"
                aria-label={t.name}
                style={spatial ? { display: 'contents' } : position(t.rect)}
                className={spatial ? 'ic-choice-objects' : 'ic-choice'}
              >
                {opts.map((o) => (
                  <ActivityButton
                    key={o.id}
                    data-option={o.id}
                    target={optionControl(t, o)}
                    style={spatial && o.rect ? placed(o) : { position: 'relative', ...(o.backgroundImageAssetId?{backgroundImage:'url('+JSON.stringify(url(o.backgroundImageAssetId))+')',backgroundSize:'cover'}:{}) }}
                    disabled={disabled}
                    selected={value === o.id}
                    label={o.label}
                    onClick={(e) =>
                      send('set', t.id, o.id, e.detail && spatial && o.rect ? point(e) : undefined)
                    }
                  />
                ))}
              </div>
            );
          }
          if (t.kind === 'color') {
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
            const complete = !!t.assetId && Number(value ?? 0) >= (t.max ?? 1);
            const sourceProps: React.ButtonHTMLAttributes<HTMLButtonElement> = {
              ...attrs,
              disabled,
              style: {
                ...position(t.rect),
                touchAction: 'none',
                ...(basic && drag?.id === t.id
                  ? {
                      zIndex: 5,
                      left: (t.rect.x + drag.x - drag.startX) * 100 + '%',
                      top: (t.rect.y + drag.y - drag.startY) * 100 + '%',
                    }
                  : {}),
              },
              onPointerDown: (e) => {
                if (!e.isPrimary) return;
                dragged.current = false;
                e.currentTarget.focus();
                e.currentTarget.setPointerCapture(e.pointerId);
                const start = point(e);
                setDrag({ id: t.id, ...start, startX: start.x, startY: start.y, pointer: e.pointerId });
              },
              onPointerMove: (e) => {
                if (drag?.id === t.id && drag.pointer === e.pointerId) setDrag({ ...drag, ...point(e) });
              },
              onPointerCancel: () => setDrag(null),
              onPointerUp: (e) => {
                if (drag?.id !== t.id || drag.pointer !== e.pointerId) return;
                const p = point(e);
                if (
                  p.x < t.rect.x ||
                  p.x > t.rect.x + t.rect.width ||
                  p.y < t.rect.y ||
                  p.y > t.rect.y + t.rect.height
                ) {
                  dragged.current = true;
                  setSelected('');
                  send('place', t.id, p);
                }
                setDrag(null);
              },
              onClick: (e) => {
                if (!e.detail || !dragged.current) setSelected(t.id);
              },
            };
            const dropProps = {
              style: position(drop),
              disabled: disabled || selected !== t.id,
              onClick: () => {
                send('place', t.id, { x: drop.x + drop.width / 2, y: drop.y + drop.height / 2 });
                setSelected('');
              },
            };
            const count = label + ' · ' + String(value ?? 0);
            return (
              <React.Fragment key={t.id}>
                <>
                    {!!value && t.assetId && !t.layer && (
                      <img className="ic-layer" style={position(drop)} alt={t.name} src={url(t.assetId)} />
                    )}
                    {!complete && (
                      <ActivityButton
                        target={t}
                        {...sourceProps}
                        selected={selected === t.id || !!value}
                        label={t.assetId ? label : count}
                        aria-label={t.name}
                      >
                        {t.assetId && (
                          <img
                            alt=""
                            className={drag?.id === t.id || selected === t.id ? 'ic-lifted' : undefined}
                            src={url(t.assetId)}
                            draggable={false}
                          />
                        )}
                      </ActivityButton>
                    )}
                    {!complete && (
                      <ActivityButton
                        target={t}
                        {...dropProps}
                        label={t.assetId ? '' : '放到这里'}
                        aria-label={'放到这里 · ' + t.name}
                        aria-pressed={undefined}
                      />
                    )}
                  </>
              </React.Fragment>
            );
          }
          return (
              <ActivityButton
                key={t.id}
                {...attrs}
                target={t}
                style={placed(t)}
                selected={value !== undefined}
                disabled={disabled}
                onClick={(e) => {
                  trigger.current = e.currentTarget;
                  if (t.kind === 'mark') {
                    const r = e.currentTarget.getBoundingClientRect();
                    send(
                      'mark',
                      t.id,
                      e.detail
                        ? { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
                        : t.hit?.type === 'polygon'
                          ? t.hit.points[0]
                          : { x: 0.5, y: 0.5 },
                    );
                  } else send(t.kind === 'step' ? 'order' : 'open', t.id, e.detail ? point(e) : undefined);
                }}
              >
                {typeof value === 'object' && !Array.isArray(value) && (
                  <span
                    aria-hidden
                    className="ic-point"
                    style={{ left: value.x * 100 + '%', top: value.y * 100 + '%' }}
                  >
                    ●
                  </span>
                )}
              </ActivityButton>
            );
        })}
          <>
            {primary && !frozen && feedback && (
              <span
                role="status"
                className="ic-feedback"
                style={feedbackStyle(
                  (member ? groupTargets : a.targets).find(
                    (t) => t.feedback === feedback || t.errorHint === feedback,
                  ),
                )}
              >
                {feedback}
              </span>
            )}
            {primary && !frozen && (!automatic || review || cancel || redoInProgress) && (
              <div className="ic-commit">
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
                {!review && !automatic && (a.targets.length > 1 || a.targets.some(t=>t.kind==='color')) && (<>
                  <button disabled={!draft.undo.length} onClick={() => send('undo')}>撤销</button>
                  <button onClick={() => send('reset')}>还原</button>
                </>)}
                {review && <button onClick={() => send('redo')}>重做</button>}
                {(cancel || redoInProgress) && (
                  <button onClick={() => send('cancel')}>{redoInProgress ? '取消重做' : cancel?.name}</button>
                )}
                {(!automatic || review) && (
                  <ActivityButton
                    className="ic-control ic-submit"
                    aria-pressed={undefined}
                    style={{ position: 'relative', fontSize: a.submitStyle?.normal?.fontSize ?? 15 }}
                    target={{
                      id: 'submit',
                      kind: 'select',
                      name: submitLabel,
                      feedback: '',
                      rect: clip.rect,
                      style: a.submitStyle,
                    }}
                    onClick={() => send('submit')}
                  >
                    <span aria-hidden style={{ display: 'block', visibility: 'hidden', padding: '0 1em' }}>
                      {submitLabel}
                    </span>
                  </ActivityButton>
                )}
              </div>
            )}
          </>
      </div>
      {opened && (
        <LocalPreview
          neighbors={member ? groupTargets : a.targets}
          target={basic ? opened : undefined}
          src={url(opened.assetId)}
          kind={opened.media}
          label={opened.feedback || opened.name}
          close={close}
        />
      )}
    </div>
  );
}

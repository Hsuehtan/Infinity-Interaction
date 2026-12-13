'use client';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { targetRect } from '@/shared/temporalRuntime.mjs';
import type { TemporalGesture, TemporalTarget } from '@/shared/temporal';
import type { RuntimeEvent, RuntimeSnapshot } from '../../_utils/graphRuntime';
import type { TimelineInteractionClip } from '../../_types';
import './temporal.css';

export function contentBox(
  width: number,
  height: number,
  ratio: number,
  fit: 'contain' | 'cover' = 'contain',
) {
  if (!ratio || !height || !width || fit === 'cover') return { left: 0, top: 0, width, height };
  const w = Math.min(width, height * ratio),
    h = Math.min(height, width / ratio);
  return { left: (width - w) / 2, top: (height - h) / 2, width: w, height: h };
}
type Props = {
  snapshot: RuntimeSnapshot;
  clip: TimelineInteractionClip;
  dispatch: (e: RuntimeEvent) => void;
  video: React.RefObject<HTMLVideoElement | null>;
  blocked: boolean;
  readTime: () => number;
  alternative: boolean;
  buffering: boolean;
  fit?: 'contain' | 'cover';
};
export function TemporalStage({
  snapshot,
  clip,
  dispatch,
  video,
  blocked,
  readTime,
  alternative,
  buffering,
  fit,
}: Props) {
  const a = clip.activity!;
  const draft = snapshot.activity!,
    temp = draft.temporal!;
  const layer = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<ReturnType<typeof contentBox>>();
  const [audioError, setAudioError] = useState(false);
  const base = useRef({ time: clip.startTime, wall: 0 });
  const paused = temp.mode === 'paused';
  const speed = snapshot.practice ? 0.5 : 1;
  const { attempt, clipId } = draft;
  const nodeId = snapshot.currentNodeId!,
    visit = snapshot.history.length;
  const read = useCallback(() => {
    if (!paused) return readTime();
    return (
      base.current.time + (base.current.wall ? ((performance.now() - base.current.wall) * speed) / 1000 : 0)
    );
  }, [paused, readTime, speed]);
  const send = useCallback(
    (gesture: TemporalGesture) => {
      dispatch({
        ...gesture,
        type: 'temporal.input',
        nodeId,
        visit,
        clipId,
        attempt,
        time: read(),
        eventId: crypto.randomUUID(),
      });
    },
    [attempt, clipId, dispatch, nodeId, read, visit],
  );
  const src = video.current?.currentSrc;
  useLayoutEffect(() => {
    const el = layer.current!.parentElement!;
    const media = video.current;
    const image = el.querySelector('img');
    const measure = () => {
      const ratio = media
        ? media.videoWidth / media.videoHeight
        : image
          ? image.naturalWidth / image.naturalHeight
          : 0;
      setBox(contentBox(el.clientWidth, el.clientHeight, ratio, fit));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    media?.addEventListener('loadedmetadata', measure);
    image?.addEventListener('load', measure);
    measure();
    return () => {
      observer.disconnect();
      media?.removeEventListener('loadedmetadata', measure);
      image?.removeEventListener('load', measure);
    };
  }, [video, src, fit]);
  useLayoutEffect(() => {
    if (!paused || blocked || buffering) return;
    base.current.wall = performance.now();
    let frame = 0;
    const tick = () => {
      send({ action: 'tick' });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      base.current = { time: read(), wall: 0 };
    };
  }, [blocked, buffering, paused, read, send]);
  useLayoutEffect(() => {
    if (blocked) send({ action: 'interrupt' });
  }, [blocked, send]);
  useLayoutEffect(() => {
    if (!paused && buffering !== temp.buffering) send({ action: buffering ? 'buffer' : 'resume' });
  }, [buffering, paused, send, temp.buffering]);
  const lastInput = useRef({ src, alternative });
  useLayoutEffect(() => {
    const previous = lastInput.current;
    lastInput.current = { src, alternative };
    if (previous.src !== src || previous.alternative !== alternative) send({ action: 'interrupt' });
  }, [send, alternative, src]);
  const hit =
    a.version === 2 && a.kind === 'native' ? a.targets.find((t) => t.id === temp.lastId) : undefined;
  const url = hit?.assetId ? snapshot.achievementSystem?.assetUrls?.[hit.assetId] : undefined;
  const preview = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (!url || !temp.serial) return;
    const audio = new Audio(url);
    preview.current = audio;
    audio.playbackRate = speed;
    let disposed = false;
    void audio.play().then(
      () => {
        if (!disposed) setAudioError(false);
      },
      () => {
        if (!disposed) setAudioError(true);
      },
    );
    return () => {
      disposed = true;
      audio.pause();
      preview.current = null;
    };
  }, [url, temp.serial, speed]);
  useEffect(() => {
    if (blocked || buffering) preview.current?.pause();
  }, [blocked, buffering, temp.serial]);
  if (a.version !== 2 || a.kind !== 'native') return null;
  const local = temp.us / 1e6 - clip.startTime;
  const point = (e: React.PointerEvent) => {
    const r = layer.current!.getBoundingClientRect();
    return {
      pointer: 'p:' + e.pointerId,
      x: (e.clientX - r.left) / r.width,
      y: (e.clientY - r.top) / r.height,
    };
  };
  const active = a.targets.filter((t) => !t.window || (local >= t.window[0] && local < t.window[1]));
  const click = (t: TemporalTarget) =>
    send({ action: t.action === 'tap' ? 'tap' : 'alternative', targetId: t.id, pointer: 'alt:' + t.id });
  const keys = [' ', 'Enter'];
  const actionButton = (t: TemporalTarget, small = false) => {
    const r = targetRect(t, local);
    const hold = temp.holds.find((h) => h.id === t.id),
      elapsed = hold ? (temp.us - hold.start) / 1e6 : 0;
    const progress = Math.min(1, elapsed / (t.holdSec ?? 1)),
      ready = progress >= 1;
    const done = !!draft.values[t.id];
    const tip = temp.feedbackId === t.id ? draft.feedback || '' : '';
    const keyPointer = 'key:' + t.id;
    const label = hold
      ? ready
        ? '◆ 现在松开'
        : (alternative ? '再点' : '按住') + ' ' + Math.round(progress * 100) + '%'
      : (done ? '✓ ' : '') + t.name;
    const localTip =
      tip && !hold
        ? tip
        : t.action === 'hold' && !hold
          ? (t.trigger === 'release' ? '松开 ' : '按住 ') + t.holdSec + ' 秒'
          : '';
    return (
      <button
        key={t.id}
        type="button"
        data-target={t.id}
        aria-label={t.name}
        aria-pressed={!!hold}
        className={small ? 'tp-small' : 'tp-object'}
        data-hit={done || undefined}
        style={
          small
            ? {}
            : {
                left: r.x * 100 + '%',
                top: r.y * 100 + '%',
                width: r.width * 100 + '%',
                height: r.height * 100 + '%',
                zIndex: 1 + (t.priority ?? 0),
              }
        }
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (e.button !== 0 || small || alternative) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          send({ action: 'down', targetId: t.id, ...point(e) });
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) send({ action: 'move', ...point(e) });
        }}
        onPointerUp={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) send({ action: 'up', ...point(e) });
        }}
        onPointerCancel={(e) => send({ action: 'cancel', pointer: 'p:' + e.pointerId })}
        onLostPointerCapture={(e) => send({ action: 'cancel', pointer: 'p:' + e.pointerId })}
        onKeyDown={(e) => {
          if (!keys.includes(e.key)) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.repeat) return;
          if (small || alternative) click(t);
          else send({ action: 'down', targetId: t.id, pointer: keyPointer });
        }}
        onKeyUp={(e) => {
          if (keys.includes(e.key)) {
            e.preventDefault();
            e.stopPropagation();
            if (!small && !alternative) send({ action: 'up', targetId: t.id, pointer: keyPointer });
          }
        }}
        onBlur={() => {
          if (hold?.pointer === keyPointer) send({ action: 'cancel', pointer: keyPointer });
        }}
        onClick={(e) => {
          if (small || alternative || !e.detail) click(t);
        }}
      >
        <span>
          {label}
          {hold &&
            (t.progress === 'ring' ? (
              <svg aria-hidden width={18} height={18}>
                <circle
                  cx="9"
                  cy="9"
                  r="7"
                  fill="none"
                  stroke="#82efde"
                  strokeWidth="3"
                  pathLength="1"
                  strokeDasharray={progress + ' 1'}
                />
              </svg>
            ) : (
              <progress value={progress} max={1} />
            ))}
          {localTip && <small>{localTip}</small>}
        </span>
      </button>
    );
  };
  const smallTargets = active.filter((t) => {
    const r = targetRect(t, local);
    return box && (r.width * box.width < 44 || r.height * box.height < 44);
  });
  return (
    <>
      <div className="tp-layer" ref={layer} style={box} inert={blocked}>
        {active.map((t) => actionButton(t))}
        <span role="status" className="sr-only">
          {draft.feedback}
        </span>
      </div>
      {smallTargets.length > 0 && (
        <div className="tp-alt" inert={blocked} aria-label="小目标点按操作">
          {smallTargets.map((t) => actionButton(t, true))}
        </div>
      )}
      {(audioError || buffering) && (
        <span className="tp-notice">{buffering ? '缓冲中 · 保留进度' : '试听暂不可用 · 可再次点按'}</span>
      )}
    </>
  );
}

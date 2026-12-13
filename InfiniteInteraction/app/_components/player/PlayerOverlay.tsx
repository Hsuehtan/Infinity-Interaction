'use client';
import {useRestart,SaveControls,useProgress} from '@/app/_features/playback-save/PlayerProgress';
import {TemporalStage} from './TemporalStage';
import {ComponentHost} from './ComponentHost';
import ActivityStage from './ActivityStage';
import {getButtonLabelStyle,getButtonCueStyle,getButtonCounterStyle} from '@/app/_features/node-timeline/button-style';

import AchievementView from '../../infinite/achievements/AchievementView';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, Info, RotateCcw, X } from 'lucide-react';

import { getButtonClipInlineStyle, getTimelineQteDisplayName } from '@/app/_features/node-timeline';
import { useRuntimeSessionStore } from '@/app/_features/runtime-session/store';
import { useResolvedMediaSrc } from '../../_hooks/useResolvedMediaSrc';
import { usePlayerStore } from '../../_store/usePlayerStore';
import { AppNode, ButtonQteConfig, OverlayRect, TimelineInteractionClip } from '../../_types';
import OpenFMVVideo from '../video/OpenFMVVideo';
import { getRuntimeMediaPlaybackRate, shouldResetRuntimeTimelineTriggerState, shouldUseRuntimeTimelineIntervalClock } from './timelineClock';
import { getActiveTimelineClips, getTimelineClipEndTime, RuntimeEffect, RuntimeEvent } from '../../_utils/graphRuntime';

const getEffect = <T extends RuntimeEffect['type']>(effects: RuntimeEffect[], type: T) => {
  return effects.find((effect): effect is Extract<RuntimeEffect, { type: T }> => effect.type === type);
};

type PlayMediaEffect = Extract<RuntimeEffect, { type: 'playMedia' }>;
type VisualMediaEffect = Extract<PlayMediaEffect, { mediaType: 'video' | 'image' }>;
type AudioMediaEffect = Extract<PlayMediaEffect, { mediaType: 'audio' }>;

const DEFAULT_RUNTIME_STAGE_ASPECT_RATIO = 16 / 9;
const MIN_RUNTIME_STAGE_ASPECT_RATIO = 1 / 4;
const MAX_RUNTIME_STAGE_ASPECT_RATIO = 4;
const RUNTIME_TIMELINE_UPDATE_EPSILON = 0.02;
const RUNTIME_INTERACTION_PAUSE_EPSILON = 0.001;

const shouldDispatchTimelineTimeUpdate = (currentTime: number, nextTime: number) => (
  Number.isFinite(nextTime) && Math.abs(nextTime - currentTime) > RUNTIME_TIMELINE_UPDATE_EPSILON
);

const getNaturalMediaAspectRatio = (width: number, height: number) => {
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) return null;
  return Math.max(MIN_RUNTIME_STAGE_ASPECT_RATIO, Math.min(MAX_RUNTIME_STAGE_ASPECT_RATIO, width / height));
};

const getRuntimeStageStyle = (aspectRatio: number): React.CSSProperties => ({
  aspectRatio,
  width: `min(100vw, calc(100vh * ${aspectRatio}))`,
});

const getPlayMediaEffects = (effects: RuntimeEffect[]) => {
  return effects.filter((effect): effect is PlayMediaEffect => effect.type === 'playMedia');
};

const getVisualMediaEffects = (effects: RuntimeEffect[]) => {
  return getPlayMediaEffects(effects).filter((effect): effect is VisualMediaEffect => effect.mediaType === 'video' || effect.mediaType === 'image');
};

const getVisualMediaEffect = (effects: RuntimeEffect[]) => {
  return getPlayMediaEffects(effects).find((effect): effect is VisualMediaEffect => effect.mediaType === 'video' || effect.mediaType === 'image');
};

const getAudioMediaEffects = (effects: RuntimeEffect[]) => {
  return getPlayMediaEffects(effects).filter((effect): effect is AudioMediaEffect => effect.mediaType === 'audio');
};

const getTimelineClipRect = (clip: TimelineInteractionClip): OverlayRect => {
  if ('rect' in clip && clip.rect) return clip.rect;
  return { x: 0.38, y: 0.76, width: 0.24, height: 0.1 };
};

const getVisualMediaRect = (effect?: VisualMediaEffect | null): OverlayRect => {
  return effect?.rect || { x: 0, y: 0, width: 1, height: 1 };
};

const getVisualMediaFitClassName = (effect?: VisualMediaEffect | null) => {
  const fit = effect?.fit || 'contain';
  return `h-full w-full ${fit === 'cover' ? 'object-cover' : 'object-contain'}`;
};

const getClipOpacity = (clip?: { opacity?: number } | null) => {
  const opacity = Number(clip?.opacity);
  return Number.isFinite(opacity) ? Math.max(0, Math.min(1, opacity)) : 1;
};

const getClipRotation = (clip?: { rotation?: number } | null) => {
  const rotation = Number(clip?.rotation);
  return Number.isFinite(rotation) ? rotation : 0;
};

const getMediaPlaybackRate = (effect?: { playbackRate?: number } | null) => {
  return getRuntimeMediaPlaybackRate(effect);
};

const getMediaSourceEnd = (effect?: { sourceStart?: number; sourceDuration?: number } | null) => {
  const sourceDuration = Number(effect?.sourceDuration);
  if (!Number.isFinite(sourceDuration) || sourceDuration <= 0) return null;
  return Math.max(0, Number(effect?.sourceStart) || 0) + sourceDuration;
};

const applyMediaPlaybackOptions = (element: HTMLMediaElement, effect: { playbackRate?: number; preservePitch?: boolean }) => {
  element.playbackRate = getMediaPlaybackRate(effect);
  if ('preservesPitch' in element) element.preservesPitch = effect.preservePitch !== false;
};

const assignVideoRef = (ref: React.Ref<HTMLVideoElement> | undefined, value: HTMLVideoElement | null) => {
  if (!ref) return;
  if (typeof ref === 'function') {
    ref(value);
    return;
  }
  (ref as React.MutableRefObject<HTMLVideoElement | null>).current = value;
};

const getTimelineClipLabel = (clip: TimelineInteractionClip) => {
  return typeof clip.label === 'string' ? clip.label : clip.name || 'Continue';
};

const isQteButtonClip = (clip: TimelineInteractionClip) => {
  return clip.type === 'button' && clip.mode === 'qte';
};

const normalizeQteKeyToken = (value: string | undefined) => {
  if (value === ' ') return 'space';
  const normalized = value?.trim().toLowerCase().replace(/\s+/g, '') || '';
  if (normalized === 'spacebar') return 'space';
  if (normalized === 'esc') return 'escape';
  return normalized;
};

const getQteClickCount = (config: ButtonQteConfig) => {
  const count = Number(config.clickCount);
  if (!Number.isFinite(count)) return 1;
  return Math.max(1, Math.min(20, Math.round(count)));
};

const getQteInputLabel = (config: ButtonQteConfig) => (
  config.input === 'space' ? config.keyLabel || 'Space' : getQteClickCount(config) > 1 ? `Click x${getQteClickCount(config)}` : 'Click'
);

const getQteCueLabel = (config: ButtonQteConfig, completedClicks = 0) => {
  if (config.input === 'space') return config.keyLabel || 'Space';
  const clickCount = getQteClickCount(config);
  if (clickCount <= 1) return null;
  return completedClicks > 0 ? `${Math.min(completedClicks, clickCount)}/${clickCount}` : `x${clickCount}`;
};

const doesKeyboardEventMatchQte = (event: KeyboardEvent, config: ButtonQteConfig) => {
  if (config.input !== 'space') return false;
  const expected = normalizeQteKeyToken(config.keyLabel || 'Space');
  const codeAlias = event.code.startsWith('Key')
    ? event.code.slice('Key'.length)
    : event.code.startsWith('Digit')
      ? event.code.slice('Digit'.length)
      : event.code;
  return [event.key, event.code, codeAlias, event.key === ' ' ? 'Space' : undefined]
    .some((candidate) => normalizeQteKeyToken(candidate) === expected);
};

const getQteConfig = (clip: TimelineInteractionClip): ButtonQteConfig => {
  const input = clip.qte?.input === 'space' ? 'space' : 'click';
  return {
    input,
    prompt: clip.qte?.prompt,
    clickCount: clip.qte?.clickCount,
    keyLabel: input === 'space' ? (clip.qte?.keyLabel && clip.qte.keyLabel !== 'Click' ? clip.qte.keyLabel : 'Space') : 'Click',
    showCountdown: clip.qte?.showCountdown !== false,
    showCueLabel: clip.qte?.showCueLabel !== false,
  };
};

const getTimelineClipClassName = (clip: TimelineInteractionClip) => {
  const base = 'pointer-events-auto absolute flex min-h-10 min-w-12 items-center justify-center overflow-hidden border px-3 text-xs font-bold backdrop-blur-xl transition hover:scale-[1.02]';
  return isQteButtonClip(clip) ? `${base} select-none` : base;
};

const isTextEditingTarget = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName.toLowerCase();
  return target.isContentEditable || tagName === 'input' || tagName === 'textarea' || tagName === 'select';
};

function RuntimeVisualMediaLayer({
  effect,
  sceneTitle,
  playerRef,
  onAspectRatioReady,
  timelineTime,
  speed=1,
  paused,
  onBlocked,
}: {
  effect: VisualMediaEffect;
  onBlocked:(media:HTMLMediaElement)=>void;
  sceneTitle?: string;
  playerRef?: React.Ref<HTMLVideoElement>;
  onAspectRatioReady?: (aspectRatio: number) => void;
  timelineTime: number;
  speed?:number;
  paused: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imageSrc = useResolvedMediaSrc(effect.mediaType === 'image' ? effect.src : undefined);
  const rect = getVisualMediaRect(effect);
  const freezeFrameTime = effect.mediaType === 'video' && Number.isFinite(Number(effect.freezeFrameTime)) ? Math.max(0, Number(effect.freezeFrameTime)) : null;
  const playbackRate = effect.mediaType === 'video' ? getMediaPlaybackRate(effect) : 1;
  const sourceStart = effect.mediaType === 'video' ? effect.sourceStart || 0 : 0;
  const timelineStart = effect.timelineStartTime || 0;
  const sourceEnd = effect.mediaType === 'video' ? getMediaSourceEnd(effect) : null;
  const unclampedTargetTime = Math.max(0, sourceStart + Math.max(0, timelineTime - timelineStart) * playbackRate);
  const targetTime = freezeFrameTime ?? (sourceEnd === null ? unclampedTargetTime : Math.min(unclampedTargetTime, sourceEnd));
  const sourceEnded = sourceEnd !== null && targetTime >= sourceEnd;
  const reportNaturalSize = useCallback((width: number, height: number) => {
    const aspectRatio = getNaturalMediaAspectRatio(width, height);
    if (aspectRatio) onAspectRatioReady?.(aspectRatio);
  }, [onAspectRatioReady]);

  const setVideoRef = useCallback((element: HTMLVideoElement | null) => {
    videoRef.current = element;
    assignVideoRef(playerRef, element);
  }, [playerRef]);

  useEffect(() => {
    if (effect.mediaType !== 'video') return;
    const video = videoRef.current;
    if (!video) return;
    applyMediaPlaybackOptions(video, {...effect,playbackRate:playbackRate*speed});

    const syncTargetTime = () => {
      if (Number.isFinite(targetTime) && Math.abs(video.currentTime - targetTime) > (paused ? 0.001 : 0.25)) {
        video.currentTime = targetTime;
      }
    };

    if (video.readyState >= 1) syncTargetTime();

    if (paused || freezeFrameTime !== null || sourceEnded) {
      video.pause();
    } else {
      void video.play().catch(error => {if(error?.name!=='AbortError')onBlocked(video);});
    }

    video.addEventListener('loadedmetadata', syncTargetTime, { once: true });
    return () => video.removeEventListener('loadedmetadata', syncTargetTime);
  }, [speed,playbackRate,effect, freezeFrameTime, paused, sourceEnded, targetTime, onBlocked]);

  useEffect(() => {
    if (effect.mediaType !== 'video' || !onAspectRatioReady) return;
    const video = videoRef.current;
    if (!video) return;

    const syncAspectRatio = () => reportNaturalSize(video.videoWidth, video.videoHeight);
    syncAspectRatio();
    video.addEventListener('loadedmetadata', syncAspectRatio);
    video.addEventListener('loadeddata', syncAspectRatio);
    return () => {
      video.removeEventListener('loadedmetadata', syncAspectRatio);
      video.removeEventListener('loadeddata', syncAspectRatio);
    };
  }, [effect.mediaType, effect.src, onAspectRatioReady, reportNaturalSize]);

  return (
    <div
      className="absolute overflow-hidden"
      style={{
        left: `${rect.x * 100}%`,
        top: `${rect.y * 100}%`,
        width: `${rect.width * 100}%`,
        height: `${rect.height * 100}%`,
        opacity: getClipOpacity(effect),
        transform: `rotate(${getClipRotation(effect)}deg)`,
        transformOrigin: 'center',
      }}
    >
      {effect.mediaType === 'image' ? (
        <img src={imageSrc} alt={sceneTitle || ''} className={getVisualMediaFitClassName(effect)} onLoad={(event) => reportNaturalSize(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} />
      ) : (
        <OpenFMVVideo src={effect.src} playbackId={effect.playbackId} poster={effect.poster} autoPlay muted={effect.muted} playsInline controls={false} className={getVisualMediaFitClassName(effect)} playerRef={setVideoRef} onError={()=>{if(videoRef.current)onBlocked(videoRef.current);}} />
      )}
    </div>
  );
}

function RuntimeAudioMediaLayer({
  effect,
  timelineTime,
  speed=1,
  paused,
  onBlocked,
}: {
  effect: AudioMediaEffect;
  onBlocked:(media:HTMLMediaElement)=>void;
  timelineTime: number;
  speed?:number;
  paused: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const audioSrc = useResolvedMediaSrc(effect.src);
  const playbackRate = getMediaPlaybackRate(effect);
  const sourceStart = effect.sourceStart || 0;
  const timelineStart = effect.timelineStartTime || 0;
  const sourceEnd = getMediaSourceEnd(effect);
  const unclampedTargetTime = Math.max(0, sourceStart + Math.max(0, timelineTime - timelineStart) * playbackRate);
  const targetTime = sourceEnd === null ? unclampedTargetTime : Math.min(unclampedTargetTime, sourceEnd);
  const sourceEnded = sourceEnd !== null && targetTime >= sourceEnd;
  const volume = Math.max(0, Math.min(1, effect.volume ?? 1));

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !audioSrc) return;
    audio.volume = volume;
    applyMediaPlaybackOptions(audio, {...effect,playbackRate:playbackRate*speed});

    const syncTargetTime = () => {
      if (Number.isFinite(targetTime) && Math.abs(audio.currentTime - targetTime) > (paused ? 0.001 : 0.25)) {
        audio.currentTime = targetTime;
      }
    };

    if (audio.readyState >= 1) syncTargetTime();

    if (paused || sourceEnded) {
      audio.pause();
    } else {
      void audio.play().catch(error=>{if(error?.name!=='AbortError')onBlocked(audio);});
    }

    audio.addEventListener('loadedmetadata', syncTargetTime, { once: true });
    return () => audio.removeEventListener('loadedmetadata', syncTargetTime);
  }, [speed,playbackRate,audioSrc, effect, paused, sourceEnded, targetTime, volume, onBlocked]);

  if (effect.muted) return null;

  return <audio ref={audioRef} src={audioSrc} autoPlay className="hidden" onError={()=>{if(audioRef.current)onBlocked(audioRef.current);}} />;
}

const TimelineRuntimeOverlay = ({
  currentNode,
  timelineEffect,
  currentTime,
  videoRef,
  onPauseTimeline,
  onResumeTimeline,
  dispatch,
}: {
  currentNode: AppNode | null;
  timelineEffect?: Extract<RuntimeEffect, { type: 'timelineOverlay' }>;
  currentTime: number;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  onPauseTimeline: () => void;
  onResumeTimeline: () => void;
  dispatch: (event: RuntimeEvent) => void;
}) => {
  const shownClipIdsRef = useRef<Set<string>>(new Set());
  const timedOutClipIdsRef = useRef<Set<string>>(new Set());
  const resolvedQteClipIdsRef = useRef<Set<string>>(new Set());
  const qteStartedAtRef = useRef<Map<string, number>>(new Map());
  const qteClickCountsRef = useRef<Map<string, number>>(new Map());
  const triggerStateRef = useRef<{ nodeId?: string | null; time: number }>({ nodeId: null, time: 0 });
  const [qteClockTick, setQteClockTick] = useState(0);
  const runtimeNodeId = timelineEffect?.nodeId ?? currentNode?.id ?? null;

  useEffect(() => {
    const nextNodeId = timelineEffect?.nodeId ?? currentNode?.id ?? null;
    if (shouldResetRuntimeTimelineTriggerState({
      previousNodeId: triggerStateRef.current.nodeId,
      nextNodeId,
      previousTime: triggerStateRef.current.time,
      nextTime: currentTime,
    })) {
      shownClipIdsRef.current = new Set();
      timedOutClipIdsRef.current = new Set();
      resolvedQteClipIdsRef.current = new Set();
      qteStartedAtRef.current = new Map();
      qteClickCountsRef.current = new Map();
    }
    triggerStateRef.current = { nodeId: nextNodeId, time: currentTime };
  }, [currentNode?.id, currentTime, timelineEffect?.nodeId]);

  const activeClips = useMemo(() => (
    currentNode && timelineEffect ? getActiveTimelineClips(currentNode, currentTime) : []
  ), [currentNode, currentTime, timelineEffect]);

  const visibleActiveClips = activeClips.filter((clip) => !isQteButtonClip(clip) || !resolvedQteClipIdsRef.current.has(clip.id));
  const activeQteClips = activeClips.filter((clip) => isQteButtonClip(clip) && !resolvedQteClipIdsRef.current.has(clip.id));

  const completeQteClip = useCallback((clip: TimelineInteractionClip, reason: 'success' | 'timeout') => {
    if (!isQteButtonClip(clip) || resolvedQteClipIdsRef.current.has(clip.id)) return;
    resolvedQteClipIdsRef.current.add(clip.id);
    qteClickCountsRef.current.delete(clip.id);
    setQteClockTick(window.performance.now());

    if (reason === 'timeout') timedOutClipIdsRef.current.add(clip.id);
    dispatch({ type: reason === 'timeout' ? 'timeline.clip.timeout' : 'timeline.clip.triggered', clipId: clip.id, nodeId: runtimeNodeId });
  }, [dispatch, runtimeNodeId]);

  useEffect(() => {
    const video = videoRef.current;

    activeClips.forEach((clip) => {
      if (shownClipIdsRef.current.has(clip.id)) return;
      if (clip.pauseOnShow && isQteButtonClip(clip)) {
        shownClipIdsRef.current.add(clip.id);
        video?.pause();
        onPauseTimeline();
      }
    });
  }, [activeClips, onPauseTimeline, videoRef]);

  useEffect(() => {
    if (!timelineEffect) return;
    const video = videoRef.current;
    timelineEffect.clips.forEach((clip) => {
      if (isQteButtonClip(clip) || clip.type !== 'button' || !clip.pauseOnShow || shownClipIdsRef.current.has(clip.id)) return;
      const endTime = getTimelineClipEndTime(clip);
      if (currentTime < endTime - RUNTIME_INTERACTION_PAUSE_EPSILON) return;
      shownClipIdsRef.current.add(clip.id);
      dispatch({ type: 'timeline.time.update', time: Math.max(clip.startTime, endTime - RUNTIME_INTERACTION_PAUSE_EPSILON), nodeId: runtimeNodeId });
      video?.pause();
      onPauseTimeline();
    });
  }, [currentTime, dispatch, onPauseTimeline, runtimeNodeId, timelineEffect, videoRef]);

  useEffect(() => {
    if (activeQteClips.length === 0) return;
    const now = window.performance.now();
    const activeQteClipIds = new Set(activeQteClips.map((clip) => clip.id));
    activeQteClips.forEach((clip) => {
      if (!qteStartedAtRef.current.has(clip.id)) qteStartedAtRef.current.set(clip.id, now);
    });
    qteStartedAtRef.current.forEach((_startedAt, clipId) => {
      if (!activeQteClipIds.has(clipId)) qteStartedAtRef.current.delete(clipId);
    });
    qteClickCountsRef.current.forEach((_count, clipId) => {
      if (!activeQteClipIds.has(clipId)) qteClickCountsRef.current.delete(clipId);
    });
  }, [activeQteClips]);

  const clickQteClip = useCallback((clip: TimelineInteractionClip) => {
    const qteConfig = getQteConfig(clip);
    const clickCount = getQteClickCount(qteConfig);
    const nextCount = (qteClickCountsRef.current.get(clip.id) ?? 0) + 1;
    qteClickCountsRef.current.set(clip.id, nextCount);
    setQteClockTick(window.performance.now());
    if (nextCount >= clickCount) completeQteClip(clip, 'success');
  }, [completeQteClip]);

  useEffect(() => {
    if (activeQteClips.length === 0) return;
    const timers = activeQteClips.filter(clip => clip.pauseOnShow).map((clip) => {
      const startedAt = qteStartedAtRef.current.get(clip.id) ?? window.performance.now();
      const durationMs = Math.max(0, clip.duration * 1000);
      const remainingMs = Math.max(0, startedAt + durationMs - window.performance.now());
      return window.setTimeout(() => completeQteClip(clip, 'timeout'), remainingMs);
    });
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [activeQteClips, completeQteClip]);

  useEffect(() => {
    if (!activeQteClips.some((clip) => getQteConfig(clip).showCountdown !== false)) return;
    const timer = window.setInterval(() => setQteClockTick(window.performance.now()), 100);
    return () => window.clearInterval(timer);
  }, [activeQteClips]);

  const activeKeyboardQteClips = useMemo(() => (
    activeQteClips.filter((clip) => getQteConfig(clip).input === 'space')
  ), [activeQteClips]);

  useEffect(() => {
    if (activeKeyboardQteClips.length === 0) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTextEditingTarget(event.target)) return;
      const clip = activeKeyboardQteClips.find((item) => doesKeyboardEventMatchQte(event, getQteConfig(item)));
      if (!clip) return;
      event.preventDefault();
      completeQteClip(clip, 'success');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeKeyboardQteClips, completeQteClip]);

  useEffect(() => {
    if (!timelineEffect) return;
    timelineEffect.clips.forEach((clip) => {
      const endTime = getTimelineClipEndTime(clip);
      if (isQteButtonClip(clip) || currentTime < endTime || timedOutClipIdsRef.current.has(clip.id)) return;
      timedOutClipIdsRef.current.add(clip.id);
      dispatch({ type: 'timeline.clip.timeout', clipId: clip.id, nodeId: runtimeNodeId });
    });
  }, [currentTime, dispatch, runtimeNodeId, timelineEffect]);

  if (!timelineEffect || !currentNode || visibleActiveClips.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-20" data-openfmv-runtime-overlay>
      {visibleActiveClips.map((clip) => {
        const rect = getTimelineClipRect(clip);
        const isQte = isQteButtonClip(clip);
        const qteConfig = getQteConfig(clip);
        const label = getTimelineClipLabel(clip);
        const qteStartedAt = qteStartedAtRef.current.get(clip.id);
        const qteCompletedClicks = qteClickCountsRef.current.get(clip.id) ?? 0;
        const qteCueLabel = isQte && qteConfig.showCueLabel !== false ? getQteCueLabel(qteConfig, qteCompletedClicks) : null;
        const qteDurationMs = Math.max(1, clip.duration * 1000);
        const qteNow = qteClockTick || (typeof window !== 'undefined' ? window.performance.now() : qteStartedAt || 0);
        const qteRemainingRatio = !clip.pauseOnShow ? Math.max(0, Math.min(1, 1 - (currentTime-clip.startTime)/clip.duration)) : qteStartedAt
          ? Math.max(0, Math.min(1, 1 - (qteNow - qteStartedAt) / qteDurationMs))
          : 1;

        return (
          <button
            key={clip.id}
            type="button"
            onClick={() => {
              if (isQte) {
                if (qteConfig.input !== 'click') return;
                clickQteClip(clip);
                return;
              }
              dispatch({ type: 'timeline.clip.triggered', clipId: clip.id, nodeId: runtimeNodeId });
            }}
            className={getTimelineClipClassName(clip)}
            data-qte-input={isQte ? qteConfig.input : undefined}
            style={{
              ...getButtonClipInlineStyle(clip),
              left: `${rect.x * 100}%`,
              top: `${rect.y * 100}%`,
              width: `${rect.width * 100}%`,
              height: `${rect.height * 100}%`,
              opacity: getClipOpacity(clip),
              transform: `rotate(${getClipRotation(clip)}deg)`,
              transformOrigin: 'center',
            }}
          >
            {isQte ? (
              <>
                <span style={clip.style?.textAlign?{width:'100%'}:undefined} className="flex min-w-0 max-w-full flex-col items-center justify-center gap-0.5 text-center leading-tight">
                  {qteConfig.showCueLabel !== false && qteConfig.prompt && <span style={getButtonCueStyle(clip)} className="block max-w-full truncate text-[10px] text-white/75">{qteConfig.prompt}</span>}
                  {qteCueLabel && (
                    <span style={getButtonCounterStyle(clip)} className="block max-w-full truncate font-mono text-[10px] font-semibold leading-none text-white/75">
                      {qteCueLabel}
                    </span>
                  )}
                  <span style={getButtonLabelStyle(clip)} className="block max-w-full truncate">{getTimelineQteDisplayName(clip)}</span>
                </span>
                {qteConfig.showCountdown !== false && (
                  <span style={{backgroundColor:clip.style?.countdownTrackColor}} className="absolute bottom-1 left-2 right-2 h-1 overflow-hidden rounded-full bg-white/18">
                    <span className="block h-full rounded-full bg-white" style={{ width: `${qteRemainingRatio * 100}%`,backgroundColor:clip.style?.countdownColor }} />
                  </span>
                )}
              </>
            ) : (
              <span style={getButtonLabelStyle(clip)} className="truncate">{label}</span>
            )}
          </button>
        );
      })}
    </div>
  );
};

const ContinueControl = ({ effects, dispatch }: { effects: RuntimeEffect[]; dispatch: (event: RuntimeEvent) => void }) => {
  const t = useTranslations('player');
  const continueEffect = getEffect(effects, 'showContinue');

  if (!continueEffect) return null;

  return (
    <button onClick={() => dispatch({ type: 'navigate', nodeId: continueEffect.targetNodeId })} className="inline-flex items-center gap-2 rounded-full bg-openfmv-accent px-6 py-3 text-sm font-semibold text-white transition hover:bg-openfmv-accent-hover">
      {t('continue')}
      <ArrowRight size={16} />
    </button>
  );
};

function useMediaClock(videoRef:React.RefObject<HTMLVideoElement|null>, timelineTimeRef:React.RefObject<number>,clock:React.RefObject<{time:number;wall:number}>,master:boolean,activeVideoPlaybackRate:number,activeVideoSourceStart:number,activeVideoTimelineStart:number,videoEnd:number,timelineDuration:number,speed:number){
  return useCallback(()=>{
    const video=videoRef.current;
    if(master){
      if(!video||video.readyState<1||video.seeking)return timelineTimeRef.current;
      const time=activeVideoTimelineStart+(video.currentTime-activeVideoSourceStart)/activeVideoPlaybackRate;
      return Math.max(timelineTimeRef.current,Math.min(videoEnd,time));
    }
    const {time,wall}=clock.current;
    return Math.max(timelineTimeRef.current,wall?Math.min(timelineDuration,time+(performance.now()-wall)*speed/1000):0);
  },[clock,timelineTimeRef,videoRef,master,activeVideoPlaybackRate,activeVideoSourceStart,activeVideoTimelineStart,videoEnd,timelineDuration,speed]);
}

export default function PlayerOverlay({aspectRatio,componentBase}:{aspectRatio?:number;componentBase?:string}={}) {
  const t = useTranslations('player');
  const restart=useRestart();
  const progress=useProgress();
  const { isPlaying, setIsPlaying, reset } = usePlayerStore();
  const snapshot = useRuntimeSessionStore((state) => state.snapshot);
  const dispatchRuntimeEvent = useRuntimeSessionStore((state) => state.dispatch);
  const stopRuntimeSession = useRuntimeSessionStore((state) => state.stop);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const timelineTimeRef = useRef(0);
  const [manualPause, setIsTimelineClockPaused] = useState(false);
  const [alternative,setAlternative]=useState(false);
  const [buffering,setBuffering]=useState(false);
  const [seekGuard,setSeekGuard]=useState(false);
  const [userPause,pause]=useState(false);
  const [videoEnded,setVideoEnded]=useState(false);
  const [isSceneInfoOpen, setIsSceneInfoOpen] = useState(false);
  const blockedMedia=useRef(new Set<HTMLMediaElement>());
  const [mediaBlocked,setMediaBlocked]=useState(false);
  const onMediaBlocked=useCallback((media:HTMLMediaElement)=>{if(media.isConnected){blockedMedia.current.add(media);setMediaBlocked(true);}},[]);
  const retryMedia=async()=>{
    const candidates=[...blockedMedia.current].filter(media=>media.isConnected);
    const results=await Promise.allSettled(candidates.map(media=>{if(media.error)media.load();return media.play();}));
    blockedMedia.current=new Set(candidates.filter((_media,index)=>results[index].status==='rejected'));
    setMediaBlocked(blockedMedia.current.size>0);
  };
  const effects = snapshot?.effects || [];
  const currentNode = snapshot?.currentNode ?? null;
  const currentNodeId = currentNode?.id ?? null;
  const timedClips=currentNode?.data.timeline?.tracks.filter(tr=>!tr.hidden&&tr.type==='interaction').flatMap(tr=>tr.clips).filter((c):c is TimelineInteractionClip=>c.type==='button'&&c.activity?.version===2&&c.enabled&&!c.hidden)??[];
  const timedClip=timedClips.find(c=>c.id===snapshot?.activity?.clipId);
  const hasTimed=!!timedClips.length;
  // Hold one decoded frame across a timed cut until the next video can paint.
  // The canvas lives only inside this player and is never read back or saved.
  const bridge=useRef<HTMLCanvasElement>(null);
  const attachPrimary=useCallback((next:HTMLVideoElement|null)=>{
    const old=videoRef.current;
    const canvas=bridge.current;
    videoRef.current=next;
    if(!canvas)return;
    if(!next&&hasTimed&&old&&old.readyState>=2&&old.videoWidth&&old.videoHeight){
      const scale=Math.min(1,1280/Math.max(old.videoWidth,old.videoHeight));
      canvas.width=Math.round(old.videoWidth*scale);
      canvas.height=Math.round(old.videoHeight*scale);
      const context=canvas.getContext('2d');
      if(!context)return;
      try{
        context.drawImage(old,0,0,canvas.width,canvas.height);
        canvas.style.objectFit=old.classList.contains('object-cover')?'cover':'contain';
        canvas.hidden=false;
      }catch{canvas.hidden=true;}
    }
    if(!next||canvas.hidden)return;
    const retire=()=>{
      if(videoRef.current!==next)return;
      canvas.hidden=true;
      canvas.width=canvas.height=1;
    };
    if(next.requestVideoFrameCallback)next.requestVideoFrameCallback(retire);
    else next.addEventListener('loadeddata',retire,{once:true});
  },[hasTimed]);
  const speed=snapshot?.practice?0.5:1;
  const hostPaused=!!progress?.open||manualPause||userPause||mediaBlocked||(hasTimed&&isSceneInfoOpen);
  const [componentReady,setComponentReady]=useState(''),[componentPaused,setComponentPaused]=useState(false);
  const component=snapshot?.activity?.component;
  const componentLive=component?.mode==='playing'&&componentReady===component.channel&&!componentPaused;
  const isTimelineClockPaused=hostPaused||!!snapshot?.activity&&!componentLive&&snapshot.activity.temporal?.mode!=='playing';
  const sceneEffect = getEffect(effects, 'scene');
  const sceneInfoType = sceneEffect?.nodeType || snapshot?.status || '';
  const sceneInfoTitle = sceneEffect?.title || t('playEnded');
  const sceneInfoText = sceneEffect?.text || '';
  const hasSceneInfo = Boolean(sceneInfoType || sceneInfoTitle || sceneInfoText);
  const visualMediaEffects = getVisualMediaEffects(effects);
  const visualMediaEffect = visualMediaEffects.at(-1) ?? getVisualMediaEffect(effects);
  const stageReferenceVisualMediaEffect = visualMediaEffects[0] ?? null;
  const timelineSyncVideoEffect = visualMediaEffects.filter((effect) => effect.mediaType === 'video').at(-1) ?? null;
  const audioMediaEffects = getAudioMediaEffects(effects);
  const audioMediaEffect = audioMediaEffects.at(-1) ?? null;
  const autoNavigateEffect = getEffect(effects, 'autoNavigate');
  const timelinePlaybackEffect = getEffect(effects, 'timelinePlayback');
  const timelineEffect = getEffect(effects, 'timelineOverlay');
  const hasTimelinePlaybackEffect = Boolean(timelinePlaybackEffect);
  const hasTimelineSyncVideoEffect = Boolean(timelineSyncVideoEffect);
  const autoNavigateTargetNodeId = autoNavigateEffect?.targetNodeId ?? null;
  const timelineTime = snapshot?.timelineTime ?? 0;
  const snapshotStatus = snapshot?.status;
  const timelineDuration = timelinePlaybackEffect?.duration ?? timelineEffect?.duration ?? visualMediaEffect?.timelineDuration ?? audioMediaEffect?.timelineDuration ?? 0;
  const activeVideoTimelineStart = timelineSyncVideoEffect?.timelineStartTime || 0;
  const activeVideoSourceStart = timelineSyncVideoEffect?.sourceStart || 0;
  const activeVideoPlaybackRate = timelineSyncVideoEffect ? getMediaPlaybackRate(timelineSyncVideoEffect) : 1;
  const activeVideoFreezeFrameTime = timelineSyncVideoEffect && Number.isFinite(Number(timelineSyncVideoEffect.freezeFrameTime)) ? Math.max(0, Number(timelineSyncVideoEffect.freezeFrameTime)) : null;
  const activeVideoSrc = timelineSyncVideoEffect?.src;
  const shouldUseTimelineIntervalClock = !hasTimed&&shouldUseRuntimeTimelineIntervalClock({ timelineSyncVideoEffect, timelineTime });
  const videoEnd=activeVideoTimelineStart+Math.min(timelineSyncVideoEffect?.duration??Infinity,(timelineSyncVideoEffect?.sourceDuration??Infinity)/activeVideoPlaybackRate);
  const master=hasTimed&&!!activeVideoSrc&&!videoEnded&&activeVideoFreezeFrameTime===null&&timelineTime<videoEnd;
  const clock=useRef({time:0,wall:0});
  const mediaTime=useMediaClock(videoRef,timelineTimeRef,clock,master,activeVideoPlaybackRate,activeVideoSourceStart,activeVideoTimelineStart,videoEnd,timelineDuration,speed);
  const [runtimeStageAspectRatio, setRuntimeStageAspectRatio] = useState(DEFAULT_RUNTIME_STAGE_ASPECT_RATIO);
  const runtimeStageStyle = useMemo(() => getRuntimeStageStyle(aspectRatio??runtimeStageAspectRatio), [aspectRatio,runtimeStageAspectRatio]);
  const handleRuntimeStageAspectRatioReady = useCallback((nextAspectRatio: number) => {
    setRuntimeStageAspectRatio((currentAspectRatio) => (
      Math.abs(currentAspectRatio - nextAspectRatio) <= 0.001 ? currentAspectRatio : nextAspectRatio
    ));
  }, []);

  useEffect(() => {
    if (!isPlaying) stopRuntimeSession();
  }, [isPlaying, stopRuntimeSession]);

  const closePlayer = () => {
    stopRuntimeSession();
    reset();
    setIsPlaying(false);
  };

  const [playthrough, setPlaythrough] = useState(0);
  const dispatch = useCallback((event: RuntimeEvent) => {
    if (event.type === 'restart') setPlaythrough(n => n + 1);
    if (event.type === 'timeline.time.update' && !shouldDispatchTimelineTimeUpdate(timelineTimeRef.current, event.time)) return;
    const scoped = event.type === 'timeline.time.update' || event.type === 'timeline.clip.triggered' || event.type === 'timeline.clip.timeout';
    const nextSnapshot = dispatchRuntimeEvent(scoped ? { ...event,visit:snapshot?.history.length } : event);
    if (nextSnapshot) {
      timelineTimeRef.current = nextSnapshot.timelineTime;
    }
  }, [dispatchRuntimeEvent, snapshot?.history.length]);

  useEffect(() => {
    timelineTimeRef.current = timelineTime;
  }, [timelineTime]);

  useLayoutEffect(() => {
    if (!autoNavigateTargetNodeId || snapshotStatus !== 'running') return;
    dispatch({ type: 'navigate', nodeId: autoNavigateTargetNodeId });
  }, [autoNavigateTargetNodeId, dispatch, snapshotStatus]);

  useEffect(() => {
    setIsTimelineClockPaused(false);
    pause(false);
    setIsSceneInfoOpen(false);setSeekGuard(false);
    blockedMedia.current.clear();setMediaBlocked(false);
  }, [currentNodeId, snapshot?.history.length]);

  useEffect(() => {
    if (stageReferenceVisualMediaEffect) return;
    setRuntimeStageAspectRatio(DEFAULT_RUNTIME_STAGE_ASPECT_RATIO);
  }, [stageReferenceVisualMediaEffect]);

  // A scene with v2 targets uses the decoded media position, including at pointer events.
  // Stills and frozen tails have no decoder clock; accumulate foreground time there.
  useLayoutEffect(()=>{if(!activeVideoSrc&&bridge.current)bridge.current.hidden=true;setVideoEnded(false);setBuffering(false);},[activeVideoSrc,activeVideoTimelineStart,currentNodeId,snapshot?.history.length]);
  useEffect(()=>{
    if(!hasTimed)return;
    const interrupt=()=>{pause(true);videoRef.current?.pause();};
    const hidden=()=>{if(document.hidden)interrupt();};
    window.addEventListener('blur',interrupt);document.addEventListener('visibilitychange',hidden);
    return ()=>{window.removeEventListener('blur',interrupt);document.removeEventListener('visibilitychange',hidden);};
  },[hasTimed]);
  useEffect(()=>{
    const video=videoRef.current;
    if(!video||!hasTimelineSyncVideoEffect||!hasTimelinePlaybackEffect)return;
    const guard=()=>{
      if(!master)return;
      const requested=activeVideoTimelineStart+(video.currentTime-activeVideoSourceStart)/activeVideoPlaybackRate;
      if(requested<=timelineTimeRef.current+.001)return;
      const next=dispatchRuntimeEvent({type:'timeline.seek',time:requested,nodeId:currentNodeId,visit:snapshot?.history.length??0});
      if(!next?.activity?.temporal||requested<=next.timelineTime)return;
      timelineTimeRef.current=next.timelineTime;
      video.currentTime=activeVideoSourceStart+Math.max(0,next.timelineTime-activeVideoTimelineStart)*activeVideoPlaybackRate;
      setSeekGuard(true);pause(true);
    };
    video.addEventListener('seeking',guard);
    const wait=()=>{if(master&&!video.paused)setBuffering(true);};
    const ready=()=>setBuffering(false);
    const finish=()=>{
      if(activeVideoFreezeFrameTime!==null||video.duration<=activeVideoSourceStart)return;
      const end=Math.min(hasTimed?videoEnd:Infinity,activeVideoTimelineStart+(video.duration-activeVideoSourceStart)/activeVideoPlaybackRate);
      setVideoEnded(true);ready();
      if(Number.isFinite(end)&&end>=timelineTimeRef.current)dispatchRuntimeEvent({type:'timeline.time.update',time:end,nodeId:currentNodeId,visit:snapshot?.history.length});
    };
    video.addEventListener('waiting',wait);video.addEventListener('playing',ready);
    video.addEventListener('canplay',ready);video.addEventListener('ended',finish);
    return ()=>{video.removeEventListener('seeking',guard);video.removeEventListener('waiting',wait);video.removeEventListener('playing',ready);video.removeEventListener('canplay',ready);video.removeEventListener('ended',finish);};
  },[activeVideoFreezeFrameTime,dispatchRuntimeEvent,snapshot?.history.length,activeVideoPlaybackRate,activeVideoSourceStart,activeVideoTimelineStart,activeVideoSrc,currentNodeId,hasTimelinePlaybackEffect,hasTimelineSyncVideoEffect,hasTimed,master,videoEnd]);
  useLayoutEffect(()=>{
    if(!hasTimed||isTimelineClockPaused||buffering||snapshotStatus!=='running')return;
    clock.current={time:timelineTimeRef.current,wall:performance.now()};
    let frame=0;
    const tick=()=>{
      const time=mediaTime();
      if(time>timelineTimeRef.current){
        const next=dispatchRuntimeEvent({type:'timeline.time.update',time,nodeId:currentNodeId,visit:snapshot?.history.length});
        if(next)timelineTimeRef.current=next.timelineTime;
      }
      frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    return ()=>{cancelAnimationFrame(frame);clock.current.wall=0;};
  },[buffering,dispatchRuntimeEvent,snapshot?.history.length,currentNodeId,hasTimed,isTimelineClockPaused,mediaTime,snapshotStatus]);

  useEffect(() => {
    if (!hasTimelinePlaybackEffect || snapshotStatus !== 'running' || isTimelineClockPaused || mediaBlocked || !shouldUseTimelineIntervalClock) return;
    const timer = window.setInterval(() => {
      const nextTime = timelineDuration > 0
        ? Math.min(timelineDuration, Math.round((timelineTimeRef.current + speed*0.1)*1e6)/1e6)
        : timelineTimeRef.current + speed*0.1;
      if(nextTime===timelineDuration&&timelineTimeRef.current<nextTime){
        const after=dispatchRuntimeEvent({type:'timeline.time.update',time:nextTime,nodeId:currentNodeId,visit:snapshot?.history.length});
        if(after)timelineTimeRef.current=after.timelineTime;
      }else if (shouldDispatchTimelineTimeUpdate(timelineTimeRef.current, nextTime)) {
        dispatch({ type: 'timeline.time.update', time: nextTime, nodeId: currentNodeId });
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [speed,dispatchRuntimeEvent,snapshot?.history.length,currentNodeId, dispatch, hasTimelinePlaybackEffect, isTimelineClockPaused, mediaBlocked, shouldUseTimelineIntervalClock, snapshotStatus, timelineDuration]);

  if (!isPlaying || !snapshot) return null;

  return (
    <div className="native-player fixed inset-0 z-[100] bg-[linear-gradient(135deg,#090b10,#15110d)] text-white">
      <div className="absolute left-4 top-4 z-50 flex items-center gap-2 tp-host">
        <button type="button" onClick={closePlayer} className="flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.11] px-4 py-2 text-sm font-medium text-white/85 backdrop-blur-3xl transition hover:border-openfmv-accent/70 hover:text-white"><X size={16} />{t('exit')}</button>
        <button type="button" onClick={() => restart(()=>dispatch({ type: 'restart' }))} className="flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.11] px-4 py-2 text-sm font-medium text-white/85 backdrop-blur-3xl transition hover:border-openfmv-accent/70 hover:text-white"><RotateCcw size={16} />{t('replay')}</button>
        <SaveControls/>
        {hasSceneInfo && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsSceneInfoOpen((value) => !value)}
              aria-expanded={isSceneInfoOpen}
              aria-label="Info"
              title="Info"
              className={`grid h-10 w-10 place-items-center rounded-full border text-white/85 backdrop-blur-3xl transition hover:border-openfmv-accent/70 hover:text-white ${isSceneInfoOpen ? 'border-openfmv-accent/70 bg-white/[0.16]' : 'border-white/15 bg-white/[0.11]'}`}
            >
              <Info size={17} />
            </button>
            {isSceneInfoOpen && (
              <div className="absolute left-0 top-12 w-80 max-w-[calc(100vw-2rem)] rounded-openfmv-card border border-white/15 bg-black/[0.78] p-4 text-white shadow-[0_18px_56px_rgba(0,0,0,0.48)] backdrop-blur-3xl">
                {sceneInfoType && <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.24em] text-openfmv-accent">{sceneInfoType}</div>}
                <h1 className="text-xl font-semibold leading-tight tracking-tight">{sceneInfoTitle}</h1>
                {sceneInfoText && <p className="mt-3 max-h-48 overflow-y-auto whitespace-pre-wrap text-sm leading-6 text-white/[0.78]">{sceneInfoText}</p>}
              </div>
            )}
          </div>
        )}
      </div>

      {hasTimed&&<div className="tp-controls fixed top-3 right-3 z-50">
        {seekGuard&&<span className="tp-notice" role="status">请先完成互动，已返回窗口起点</span>}
        <button onClick={()=>{setSeekGuard(false);pause(!userPause);}}>{userPause?'继续播放':'暂停'}</button>
        {timedClips.some(c=>c.activity?.version===2&&c.activity.kind==='native')&&<button aria-pressed={alternative} onClick={()=>setAlternative(!alternative)}>{alternative?'点按起停 ✓':'点按起停'}</button>}
        {snapshot.practice&&<span>练习 · 半速</span>}
      </div>}
      {mediaBlocked&&<div role="alert" className="absolute top-20 inset-x-4 z-[60] rounded-xl bg-black/90 p-4 text-center"><p>播放未启动或媒体暂不可用。</p><button type="button" className="mt-2 rounded-full bg-orange-500 px-5 py-2 text-black" onClick={()=>void retryMedia()}>重试播放与声音</button></div>}
      <div className="absolute inset-0 grid place-items-center bg-black" inert={mediaBlocked}>
        <div
          className="relative max-h-screen max-w-screen overflow-hidden bg-black"
          data-openfmv-runtime-stage
          style={runtimeStageStyle}
        >
          <canvas hidden aria-hidden="true" className="pointer-events-none absolute inset-0 z-[1] h-full w-full" ref={bridge}/>
          {visualMediaEffects.length > 0 ? (
            visualMediaEffects.map((effect, index) => (
              <RuntimeVisualMediaLayer
                key={`${currentNodeId ?? 'node'}-${effect.src}-${effect.timelineStartTime ?? 0}-${index}`}
                effect={effect}
                sceneTitle={sceneEffect?.title}
                onAspectRatioReady={effect === stageReferenceVisualMediaEffect ? handleRuntimeStageAspectRatioReady : undefined}
                playerRef={effect === timelineSyncVideoEffect ? attachPrimary : undefined}
                timelineTime={timelineTime} speed={speed}
                onBlocked={onMediaBlocked}
                paused={snapshotStatus !== 'running' || isTimelineClockPaused || mediaBlocked}
              />
            ))
          ) : (
            <div className="h-full w-full bg-[radial-gradient(circle_at_50%_24%,rgba(249,115,22,0.22),transparent_34%),radial-gradient(circle_at_78%_12%,rgba(255,255,255,0.09),transparent_30%),linear-gradient(135deg,#151821,#070a10_62%,#17120f)]" />
          )}
          <div className="pointer-events-none absolute inset-0 z-10 bg-gradient-to-b from-black/62 via-black/18 to-black/88" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-1/2 bg-[radial-gradient(circle_at_50%_100%,rgba(249,115,22,0.15),transparent_45%)]" />
          {snapshot.achievementSystem && snapshot.achievements && currentNode?.data.timeline?.tracks.filter(track=>track.type==='achievement'&&!track.hidden).flatMap(track=>track.clips).filter(clip=>clip.type==='achievement'&&clip.enabled&&!clip.hidden&&timelineTime>=clip.startTime&&timelineTime<clip.startTime+clip.duration).map(clip=>{
            if(clip.type!=='achievement')return null;const component=snapshot.achievementSystem!.components.find(c=>c.id===clip.componentId);if(!component)return null;
            return <div key={clip.id} className="absolute pointer-events-none" style={{zIndex:15,left:`${clip.rect.x*100}%`,top:`${clip.rect.y*100}%`,width:`${clip.rect.width*100}%`,height:`${clip.rect.height*100}%`,opacity:clip.opacity??1,transform:`rotate(${clip.rotation??0}deg)`}}><AchievementView component={component} system={snapshot.achievementSystem!} state={snapshot.achievements} assetUrl={id=>snapshot.achievementSystem!.assetUrls?.[id]??''}/></div>;
          })}
          {timedClip&&snapshot.activity?.temporal&&<TemporalStage key={'time-'+playthrough+'-'+snapshot.history.length+'-'+timedClip.id+'-'+snapshot.activity.attempt} snapshot={snapshot} clip={timedClip} dispatch={dispatch} video={videoRef} blocked={hostPaused} readTime={mediaTime} alternative={alternative} buffering={buffering} fit={timelineSyncVideoEffect?.fit??visualMediaEffect?.fit}/>}
          {timedClip?.activity?.version===2&&timedClip.activity.kind==='component'&&component&&<ComponentHost key={component.channel} snapshot={snapshot} clip={timedClip} activity={timedClip.activity} base={componentBase} paused={hostPaused||buffering} onReady={setComponentReady} onPause={setComponentPaused} close={closePlayer} readTime={mediaTime} dispatch={dispatch}/>}
          <ActivityStage adaptiveSheet={!!progress} key={playthrough+'-'+snapshot.history.length+'-'+snapshot.activity?.clipId} snapshot={snapshot} dispatch={dispatch}/>
          {timelineEffect && !snapshot.activity && (
            <TimelineRuntimeOverlay
              key={snapshot.history.length}
              currentNode={currentNode}
              timelineEffect={timelineEffect}
              currentTime={timelineTime}
              videoRef={videoRef}
              onPauseTimeline={() => setIsTimelineClockPaused(true)}
              onResumeTimeline={() => setIsTimelineClockPaused(false)}
              dispatch={dispatch}
            />
          )}
        </div>
        {audioMediaEffects.map((effect, index) => (
          <RuntimeAudioMediaLayer
            key={`${currentNodeId ?? 'node'}-${effect.src}-${effect.timelineStartTime ?? 0}-${effect.sourceStart ?? 0}-${index}`}
            effect={effect}
            timelineTime={timelineTime} speed={speed}
            onBlocked={onMediaBlocked}
                paused={snapshotStatus !== 'running' || isTimelineClockPaused || mediaBlocked}
          />
        ))}
      </div>

      <div className="pointer-events-none relative z-10 flex min-h-full flex-col justify-end px-5 py-8 md:px-12 md:py-12 [&_button]:pointer-events-auto">
        <div className="mx-auto w-full max-w-5xl">
          {snapshot.status === 'ended' || currentNode?.type === 'end' ? (
            <button type="button" onClick={() => restart(()=>dispatch({ type: 'restart' }))} className="inline-flex items-center gap-2 rounded-full bg-openfmv-accent px-6 py-3 text-sm font-semibold text-white transition hover:bg-openfmv-accent-hover"><RotateCcw size={16} />{t('restart')}</button>
          ) : (
            <ContinueControl effects={effects} dispatch={dispatch} />
          )}
        </div>
      </div>
    </div>
  );
}




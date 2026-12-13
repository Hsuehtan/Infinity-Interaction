import {temporalStep as timeReducer,targetRect as interpolateTarget} from './temporalRuntime.mjs';
const temporalStep=timeReducer,targetRect=interpolateTarget;
import {activityStep as stepModule} from './activityRuntime.mjs';
const activityStep=stepModule;
import { evaluateAchievementFormula as formulaModule, initialAchievementState as initialModule, settleAchievementEvent as settleModule } from './achievementRuntime.mjs';
const evaluateAchievementFormula=formulaModule, initialAchievementState=initialModule, settleAchievementEvent=settleModule;

export function getEntryNodeId(graph, preferredEntryNodeId) {
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  if (preferredEntryNodeId && nodes.some((node) => node.id === preferredEntryNodeId)) {
    return preferredEntryNodeId;
  }

  return nodes.find((node) => node.type === 'start')?.id ?? nodes[0]?.id ?? null;
}

export function getNodeText(node) {
  const data = node?.data || {};
  return String(data.bodyText || '');
}

export function getNodeTitle(node) {
  const data = node?.data || {};
  if (node?.type === 'start') return String(data.title || data.label || 'Start');
  if (node?.type === 'end') return String(data.title || data.label || '结束');
  return String(data.title || 'Scene');
}

export function getOutgoingEdges(nodeId, edges) {
  return (Array.isArray(edges) ? edges : []).filter((edge) => edge.source === nodeId);
}

export function resolveNextNodeId(node, edges, choice = {}) {
  const outgoing = getOutgoingEdges(node?.id, edges);
  if (outgoing.length === 0) return null;

  if (choice.handleId) {
    const exactEdge = outgoing.find((edge) => edge.sourceHandle === choice.handleId);
    if (exactEdge) return exactEdge.target;
  }

  return outgoing.find((edge) => edge.sourceHandle === 'node:default')?.target ?? null;
}

export function getNodeById(nodes, nodeId) {
  if (!nodeId) return null;
  return (Array.isArray(nodes) ? nodes : []).find((node) => node.id === nodeId) ?? null;
}

export function isTimelineMediaClipType(type) {
  return type === 'video' || type === 'image' || type === 'audio';
}

export function isTimelineInteractionClipType(type) {
  return type === 'button';
}

export function getTimelineClipOutputHandleId(clipId, kind = 'click') {
  return kind === 'timeout' ? `button:${clipId}:timeout` : `button:${clipId}:click`;
}

export function resolveOutputTargetNodeId(node, edges, outputId) {
  if (!node || !outputId) return null;
  return getOutgoingEdges(node.id, edges).find((edge) => edge.sourceHandle === outputId)?.target ?? null;
}

export function getTimelineTracks(node) {
  return Array.isArray(node?.data?.timeline?.tracks) ? node.data.timeline.tracks : [];
}

export function getVisibleTimelineTracks(node) {
  return getTimelineTracks(node).filter((track) => track?.hidden !== true);
}

export function getTimelineClips(node) {
  return getTimelineTracks(node).flatMap((track) => (Array.isArray(track.clips) ? track.clips : []));
}

export function getVisibleTimelineClips(node) {
  return getVisibleTimelineTracks(node)
    .flatMap((track) => (Array.isArray(track.clips) ? track.clips : []))
    .filter((clip) => clip?.hidden !== true);
}

export function getTimelineMediaClips(node) {
  return getVisibleTimelineTracks(node)
    .filter((track) => track?.type === 'media')
    .flatMap((track) => (Array.isArray(track.clips) ? track.clips.map((clip) => ({ ...clip, muted: track.muted === true || clip?.muted === true || (clip?.type === 'video' && clip?.sourceAudioEnabled === false) })) : []))
    .filter((clip) => clip?.enabled !== false && clip?.hidden !== true && isTimelineMediaClipType(clip?.type) && typeof clip.src === 'string' && clip.src.length > 0)
    .sort((first, second) => (Number(first.startTime) || 0) - (Number(second.startTime) || 0));
}

export function getTimelineInteractionClips(node) {
  return getVisibleTimelineTracks(node)
    .filter((track) => track?.type === 'interaction')
    .flatMap((track) => (Array.isArray(track.clips) ? track.clips : []))
    .filter((clip) => clip?.enabled !== false && clip?.hidden !== true && !clip.activity && isTimelineInteractionClipType(clip?.type))
    .sort((first, second) => (Number(first.startTime) || 0) - (Number(second.startTime) || 0));
}

export function getTimelineClipEndTime(clip) {
  const startTime = Number(clip?.startTime) || 0;
  const duration = Number(clip?.duration);
  if (Number.isFinite(duration) && duration > 0) return startTime + duration;
  const endTime = Number(clip?.endTime);
  return Number.isFinite(endTime) && endTime > startTime ? endTime : startTime + 0.1;
}

export function getTimelineMediaPlaybackRate(clip) {
  const playbackRate = Number(clip?.playbackRate);
  if (!Number.isFinite(playbackRate) || playbackRate <= 0) return 1;
  return Math.max(0.01, Math.min(5, playbackRate));
}

export function getTimelineClipRuntimeEndTime(clip) {
  const clipEndTime = getTimelineClipEndTime(clip);
  if (clip?.type !== 'video' && clip?.type !== 'audio') return clipEndTime;
  if (clip.type === 'video' && Number.isFinite(Number(clip.freezeFrameTime))) return clipEndTime;

  const sourceDuration = Number(clip.sourceDuration);
  if (!Number.isFinite(sourceDuration) || sourceDuration <= 0) return clipEndTime;

  const startTime = Number(clip.startTime) || 0;
  return Math.min(clipEndTime, startTime + sourceDuration / getTimelineMediaPlaybackRate(clip));
}

export function isTimelineClipActive(clip, time) {
  if (!clip || clip.enabled === false || clip.hidden === true) return false;
  const startTime = Number(clip.startTime) || 0;
  return time >= startTime && time < getTimelineClipEndTime(clip);
}

function clampTimelineClipOpacity(opacity) {
  const value = Number(opacity);
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
}

function clampTimelineKeyframeValue(property, value) {
  if (property === 'opacity') return clampTimelineClipOpacity(value);
  if (property === 'volume') {
    const nextValue = Number(value);
    return Number.isFinite(nextValue) ? Math.max(0, Math.min(2, nextValue)) : 1;
  }
  const nextValue = Number(value);
  if (!Number.isFinite(nextValue)) return property === 'width' || property === 'height' ? 0.1 : 0;
  if (property === 'width' || property === 'height') return Math.max(0.01, Math.min(1, nextValue));
  if (property === 'x' || property === 'y') return Math.max(0, Math.min(1, nextValue));
  return nextValue;
}

function getTimelineClipLocalTime(clip, timelineTime) {
  const startTime = Number(clip?.startTime) || 0;
  const duration = Math.max(0, Number(clip?.duration) || 0);
  return Math.max(0, Math.min(duration, (Number(timelineTime) || 0) - startTime));
}

function getTimelineClipKeyframesForProperty(clip, property) {
  return (Array.isArray(clip?.keyframes) ? clip.keyframes : [])
    .filter((keyframe) => keyframe?.property === property)
    .sort((first, second) => (Number(first.time) || 0) - (Number(second.time) || 0));
}

function resolveTimelineKeyframedValue({ clip, property, timelineTime, fallback }) {
  const keyframes = getTimelineClipKeyframesForProperty(clip, property);
  if (keyframes.length === 0) return fallback;
  const localTime = getTimelineClipLocalTime(clip, timelineTime);
  const previous = [...keyframes].reverse().find((keyframe) => Number(keyframe.time) <= localTime);
  const next = keyframes.find((keyframe) => Number(keyframe.time) >= localTime);
  if (!previous) return clampTimelineKeyframeValue(property, keyframes[0]?.value);
  if (!next) return clampTimelineKeyframeValue(property, keyframes[keyframes.length - 1]?.value);
  if (previous.id === next.id || Number(previous.time) === Number(next.time)) return clampTimelineKeyframeValue(property, previous.value);
  const progress = (localTime - Number(previous.time)) / (Number(next.time) - Number(previous.time));
  return clampTimelineKeyframeValue(property, Number(previous.value) + (Number(next.value) - Number(previous.value)) * progress);
}

export function resolveTimelineClipKeyframes(clip, timelineTime) {
  if (!Array.isArray(clip?.keyframes) || clip.keyframes.length === 0) return clip;
  const resolved = {
    ...clip,
    opacity: resolveTimelineKeyframedValue({ clip, property: 'opacity', timelineTime, fallback: clampTimelineClipOpacity(clip.opacity) }),
    rotation: resolveTimelineKeyframedValue({ clip, property: 'rotation', timelineTime, fallback: Number.isFinite(Number(clip.rotation)) ? Number(clip.rotation) : 0 }),
  };
  if (clip.type === 'video' || clip.type === 'image' || clip.type === 'button' || clip.type === 'achievement') {
    const rect = clip.rect || (clip.type === 'video' || clip.type === 'image' ? { x: 0, y: 0, width: 1, height: 1 } : { x: 0.38, y: 0.76, width: 0.24, height: 0.1 });
    resolved.rect = {
      x: resolveTimelineKeyframedValue({ clip, property: 'x', timelineTime, fallback: Number(rect.x) || 0 }),
      y: resolveTimelineKeyframedValue({ clip, property: 'y', timelineTime, fallback: Number(rect.y) || 0 }),
      width: resolveTimelineKeyframedValue({ clip, property: 'width', timelineTime, fallback: Number(rect.width) || 1 }),
      height: resolveTimelineKeyframedValue({ clip, property: 'height', timelineTime, fallback: Number(rect.height) || 1 }),
    };
  }
  if (clip.type === 'video' || clip.type === 'audio') {
    resolved.volume = resolveTimelineKeyframedValue({ clip, property: 'volume', timelineTime, fallback: Number.isFinite(Number(clip.volume)) ? Number(clip.volume) : 1 });
  }
  return resolved;
}

export function getActiveTimelineClips(node, time) {
  const timelineTime = Number(time) || 0;
  return getTimelineInteractionClips(node)
    .filter((clip) => isTimelineClipActive(clip, timelineTime))
    .map((clip) => resolveTimelineClipKeyframes(clip, timelineTime));
}

export function getActiveTimelineMediaClips(node, time) {
  const timelineTime = Number(time) || 0;
  return getTimelineMediaClips(node)
    .filter((clip) => isTimelineClipActive(clip, timelineTime))
    .map((clip) => resolveTimelineClipKeyframes(clip, timelineTime));
}

export function clampRuntimeTimelineTime(time, duration = 0) {
  const normalizedTime = Number(time);
  const normalizedDuration = Number(duration);
  if (!Number.isFinite(normalizedTime)) return 0;
  if (!Number.isFinite(normalizedDuration) || normalizedDuration <= 0) return Math.max(0, normalizedTime);
  return Math.max(0, Math.min(normalizedDuration, normalizedTime));
}

export function getTimelineAchievementClips(node) {
  return getVisibleTimelineTracks(node).filter(track=>track.type==='achievement').flatMap(track=>track.clips||[]).filter(clip=>clip.type==='achievement'&&clip.enabled!==false&&clip.hidden!==true);
}
function settleClipAchievements(program,state,clip,outcome) {
  if (state.practice||!program.achievementSystem) return state;
  const eventKey=`${state.history.length}:${clip.choiceGroupId || clip.id}`;
  return {...state,achievements:settleAchievementEvent(program.achievementSystem,state.achievements,clip.achievementActions?.[outcome]||[],eventKey)};
}
function isClipSettled(state,clip) {
  return Boolean(state.achievements?.settled[`${state.history.length}:${clip.choiceGroupId || clip.id}`]);
}

export function getTimelineDuration(node) {
  const mediaDuration = getTimelineMediaClips(node).reduce((duration, clip) => Math.max(duration, getTimelineClipRuntimeEndTime(clip)), 0);
  const interactionDuration = getTimelineInteractionClips(node).reduce((duration, clip) => Math.max(duration, getTimelineClipEndTime(clip)), 0);
  return Math.max(mediaDuration, interactionDuration, ...getVisibleTimelineClips(node).filter(c=>c.activity&&c.enabled!==false).map(getTimelineClipEndTime), ...getTimelineAchievementClips(node).map(getTimelineClipEndTime), 0);
}

export function compileNodeTimeline(node) {
  const mediaClips = getTimelineMediaClips(node);
  const visualMediaClips = mediaClips.filter((clip) => clip.type === 'video' || clip.type === 'image');
  const interactionClips = getTimelineInteractionClips(node);
  return {
    nodeId: node?.id,
    duration: getTimelineDuration(node),
    mediaClips,
    visualMediaClips,
    interactionClips,
    primaryMediaClip: visualMediaClips[0] ?? mediaClips[0] ?? null,
  };
}

export function compileRuntimeGraph(graph, options = {}) {
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  return {
    graph: { nodes, edges },
    ...(options.achievementSystem ? {achievementSystem:options.achievementSystem} : {}),
    entryNodeId: getEntryNodeId({ nodes, edges }, options.entryNodeId ?? graph?.metadata?.entryNodeId),
  };
}

export function createRuntimeState(program, seed = {}) {
  const currentNodeId = seed.currentNodeId ?? program.entryNodeId ?? null;
  const currentNode = getNodeById(program.graph.nodes, currentNodeId);
  return enterActivity(program,{
    ...(seed.practice ? {practice:true}:{}),
    status: currentNodeId ? 'running' : 'ended',
    currentNodeId,
    history: currentNodeId ? [currentNodeId] : [],
    variables: { ...(seed.variables || {}) },
    ...(program.achievementSystem ? {achievements: initialAchievementState(program.achievementSystem)} : {}),
    timelineTime: clampRuntimeTimelineTime(seed.timelineTime, getTimelineDuration(currentNode)),
  });
}

export function buildNodeEffects(node, edges, timelineTime = 0) {
  if (!node) {
    return [{ type: 'end' }];
  }

  const data = node.data || {};
  const effects = [
    {
      type: 'scene',
      nodeId: node.id,
      nodeType: node.type,
      title: getNodeTitle(node),
      text: getNodeText(node),
    },
  ];

  const compiledTimeline = compileNodeTimeline(node);
  const hasNodeTimeline = Array.isArray(data.timeline?.tracks);
  const currentTimelineTime = clampRuntimeTimelineTime(timelineTime, compiledTimeline.duration);
  const shouldDeferRuntimeControls = hasNodeTimeline && compiledTimeline.duration > 0 && currentTimelineTime < compiledTimeline.duration;
  if (hasNodeTimeline && compiledTimeline.duration > 0) {
    effects.push({ type: 'timelinePlayback', nodeId: node.id, duration: compiledTimeline.duration });
  }
  const activeTimelineMediaClips = hasNodeTimeline
    ? compiledTimeline.mediaClips
      .filter((clip) => isTimelineClipActive(clip, currentTimelineTime))
      .map((clip) => resolveTimelineClipKeyframes(clip, currentTimelineTime))
    : [];
  const activeVisualTimelineMediaClips = activeTimelineMediaClips.filter((clip) => clip.type === 'video' || clip.type === 'image');
  const activeAudioTimelineMediaClips = activeTimelineMediaClips.filter((clip) => clip.type === 'audio');

  const pushMediaEffect = (timelineMediaClip) => {
    if (!timelineMediaClip) return;
    if (timelineMediaClip.type === 'video') {
      effects.push({
        type: 'playMedia',
        mediaType: 'video',
        src: timelineMediaClip.src,
        playbackId: timelineMediaClip.playbackId,
        poster: timelineMediaClip.poster,
        timelineStartTime: Number(timelineMediaClip.startTime) || 0,
        sourceStart: Number(timelineMediaClip.sourceStart) || 0,
        sourceDuration: Number.isFinite(Number(timelineMediaClip.sourceDuration)) ? Math.max(0, Number(timelineMediaClip.sourceDuration)) : undefined,
        duration: Number(timelineMediaClip.duration) || undefined,
        timelineDuration: compiledTimeline.duration,
        muted: timelineMediaClip.muted === true,
        rect: timelineMediaClip.rect,
        fit: timelineMediaClip.fit,
        opacity: Number.isFinite(Number(timelineMediaClip.opacity)) ? Math.max(0, Math.min(1, Number(timelineMediaClip.opacity))) : undefined,
        rotation: Number.isFinite(Number(timelineMediaClip.rotation)) ? Number(timelineMediaClip.rotation) : undefined,
        playbackRate: Number.isFinite(Number(timelineMediaClip.playbackRate)) ? Math.max(0.01, Math.min(5, Number(timelineMediaClip.playbackRate))) : undefined,
        preservePitch: timelineMediaClip.preservePitch !== false,
        freezeFrameTime: Number.isFinite(Number(timelineMediaClip.freezeFrameTime)) ? Math.max(0, Number(timelineMediaClip.freezeFrameTime)) : undefined,
      });
      return;
    }
    if (timelineMediaClip.type === 'image') {
      effects.push({
        type: 'playMedia',
        mediaType: 'image',
        src: timelineMediaClip.src,
        timelineStartTime: Number(timelineMediaClip.startTime) || 0,
        duration: Number(timelineMediaClip.duration) || undefined,
        timelineDuration: compiledTimeline.duration,
        rect: timelineMediaClip.rect,
        fit: timelineMediaClip.fit,
        opacity: Number.isFinite(Number(timelineMediaClip.opacity)) ? Math.max(0, Math.min(1, Number(timelineMediaClip.opacity))) : undefined,
        rotation: Number.isFinite(Number(timelineMediaClip.rotation)) ? Number(timelineMediaClip.rotation) : undefined,
      });
      return;
    }
    effects.push({
      type: 'playMedia',
      mediaType: 'audio',
      src: timelineMediaClip.src,
      timelineStartTime: Number(timelineMediaClip.startTime) || 0,
      sourceStart: Number(timelineMediaClip.sourceStart) || 0,
      sourceDuration: Number.isFinite(Number(timelineMediaClip.sourceDuration)) ? Math.max(0, Number(timelineMediaClip.sourceDuration)) : undefined,
      duration: Number(timelineMediaClip.duration) || undefined,
      timelineDuration: compiledTimeline.duration,
      muted: timelineMediaClip.muted === true,
      volume: Number.isFinite(Number(timelineMediaClip.volume)) ? Math.max(0, Math.min(2, Number(timelineMediaClip.volume))) : undefined,
      playbackRate: Number.isFinite(Number(timelineMediaClip.playbackRate)) ? Math.max(0.01, Math.min(5, Number(timelineMediaClip.playbackRate))) : undefined,
      preservePitch: timelineMediaClip.preservePitch !== false,
    });
  };

  activeVisualTimelineMediaClips.forEach(pushMediaEffect);
  activeAudioTimelineMediaClips.forEach(pushMediaEffect);

  if (compiledTimeline.interactionClips.length > 0) {
    effects.push({ type: 'timelineOverlay', nodeId: node.id, clips: compiledTimeline.interactionClips, duration: compiledTimeline.duration });
  }

  if (node.type === 'end') {
    if (!shouldDeferRuntimeControls) effects.push({ type: 'showRestart' });
    return effects;
  }

  const defaultEdge = getOutgoingEdges(node.id, edges).find((edge) => edge.sourceHandle === 'node:default');
  if (hasNodeTimeline && compiledTimeline.duration > 0 && !shouldDeferRuntimeControls && defaultEdge) {
    effects.push({ type: 'autoNavigate', targetNodeId: defaultEdge.target });
  } else if (!shouldDeferRuntimeControls && defaultEdge) {
    effects.push({ type: 'showContinue', label: '继续', targetNodeId: defaultEdge.target });
  }

  return effects;
}

export function getRuntimeSnapshot(program, state) {
  const node = state.status === 'running' ? getNodeById(program.graph.nodes, state.currentNodeId) : null;
  const timelineTime = clampRuntimeTimelineTime(state.timelineTime, getTimelineDuration(node));
  return {
    ...(state.practice?{practice:true}:{}),
    ...(state.passed?{passed:state.passed}:{}),
    status: state.status,
    currentNodeId: state.currentNodeId,
    currentNode: node,
    history: [...state.history],
    ...(state.activity?{activity:state.activity}:{}),
    ...(state.records?{records:state.records}:{}),
    ...(state.lastActivityExit?{lastActivityExit:state.lastActivityExit}:{}),
    lastTransition: state.lastTransition,
    variables: { ...state.variables },
    ...(program.achievementSystem ? {achievementSystem:program.achievementSystem,achievements:state.achievements} : {}),
    timelineTime,
    effects: buildNodeEffects(node, program.graph.edges, timelineTime),
  };
}

function enterActivity(program,state){
  return activityStep(program,state,{type:'timeline.time.update',time:state.timelineTime},settleAchievementEvent,temporalStep,targetRect)??state;
}
export function dispatchRuntimeEvent(program,state,event){
  let next=dispatchBaseEvent(program,state,event);
  // A resumed native window may end inside a coarse media sample. Consume
  // remaining boundaries only in this visit, never in a newly entered scene.
  if(event?.type==='timeline.time.update'){
    let previous=state;
    while(next.history.length===state.history.length&&!next.activity&&next.passed!==previous.passed&&next.timelineTime<event.time){
      previous=next;
      next=dispatchBaseEvent(program,previous,event);
    }
  }
  return next.history.length!==state.history.length||next.currentNodeId!==state.currentNodeId?enterActivity(program,next):next;
}
function dispatchBaseEvent(program, state, event) {
  const type = event?.type || 'continue';
  if (type === 'practice') return createRuntimeState(program,{practice:true});
  if (type === 'restart' || type === 'runtime.start') {
    return createRuntimeState(program,{practice:state.practice});
  }

  const isNodeScopedTimelineEvent = type === 'timeline.seek' || type === 'timeline.time.update' || type === 'timeline.clip.triggered' || type === 'timeline.clip.timeout';
  if (isNodeScopedTimelineEvent && event?.visit !== undefined && event.visit !== state.history.length) return state;
  if (isNodeScopedTimelineEvent && event?.nodeId && event.nodeId !== state.currentNodeId) {
    return state;
  }

  if(type==='timeline.seek'){
    if(state.status!=='running'||!Number.isFinite(event.time))return state;
    const node=getNodeById(program.graph.nodes,state.currentNodeId);
    const pending=(node?.data.timeline?.tracks??[]).filter(t=>!t.hidden&&t.type==='interaction')
      .flatMap(t=>t.clips).filter(c=>c.activity&&c.enabled!==false&&!c.hidden&&!state.passed?.[state.history.length+':'+c.id])
      .sort((a,b)=>a.startTime-b.startTime)[0];
    if(!pending||pending.activity.version!==2||pending.activity.kind!=='native'||event.time<pending.startTime)return state;
    const retry={...state,timelineTime:pending.startTime,activity:undefined,attemptSeed:(state.activity?.attempt??state.attemptSeed??0)+1};
    return enterActivity(program,retry);
  }
  const activityResult=activityStep(program,state,event,settleAchievementEvent,temporalStep,targetRect);
  if(activityResult&&activityResult.history.length!==state.history.length)return activityResult;
  if(activityResult&&(type!=='timeline.time.update'||state.activity))return activityResult;
  if (type === 'timeline.time.update') {
    const currentNode = getNodeById(program.graph.nodes, state.currentNodeId);
    if (!currentNode || state.status !== 'running') return state;
    let nextTime = clampRuntimeTimelineTime(activityResult?.timelineTime??event.time, getTimelineDuration(currentNode));
    const clips = getTimelineInteractionClips(currentNode).sort((a,b) => getTimelineClipEndTime(a)-getTimelineClipEndTime(b));
    for (const clip of clips) {
      const end = getTimelineClipEndTime(clip);
      if (nextTime < end || state.timelineTime > end) continue;
      if (clip.mode === 'qte' && !clip.pauseOnShow) {
        const target = getNodeById(program.graph.nodes, resolveOutputTargetNodeId(currentNode, program.graph.edges, getTimelineClipOutputHandleId(clip.id,'timeout')));
        if (target && !isClipSettled(state,clip)) return { ...settleClipAchievements(program,state,clip,'timeout'),currentNodeId:target.id,history:[...state.history,target.id],timelineTime:0,lastTransition:{sourceSceneId:currentNode.id,outputId:getTimelineClipOutputHandleId(clip.id,'timeout'),targetSceneId:target.id} };
      } else if (clip.pauseOnShow && clip.mode !== 'qte') {
        nextTime = Math.max(clip.startTime,end-0.001); break;
      }
    }
    return activityResult?.timelineTime===nextTime?activityResult:{ ...state,timelineTime:nextTime };
  }

  if (type === 'timeline.clip.triggered' || type === 'timeline.clip.timeout') {
    const currentNode = getNodeById(program.graph.nodes, state.currentNodeId);
    if (!currentNode || state.status !== 'running') return state;
    const compiledTimeline = compileNodeTimeline(currentNode);
    const currentTimelineTime = clampRuntimeTimelineTime(state.timelineTime, compiledTimeline.duration);
    const interactionClip = compiledTimeline.interactionClips.find((item) => item.id === event.clipId);
    if (interactionClip && isClipSettled(state,interactionClip)) return state;
    const isQteInteractionClip = interactionClip?.type === 'button' && interactionClip.mode === 'qte';

    if (type === 'timeline.clip.triggered' && (!interactionClip || !isTimelineClipActive(interactionClip, currentTimelineTime))) return state;
    if (type === 'timeline.clip.timeout' && (!interactionClip || !isQteInteractionClip)) return state;
    if (type === 'timeline.clip.timeout' && isQteInteractionClip && currentTimelineTime < (interactionClip.startTime || 0)) return state;
    if (type === 'timeline.clip.timeout' && isQteInteractionClip && !interactionClip.pauseOnShow && currentTimelineTime < getTimelineClipEndTime(interactionClip)) return state;

    const outputId = getTimelineClipOutputHandleId(interactionClip.id, type === 'timeline.clip.timeout' ? 'timeout' : 'click');
    const targetNodeId = resolveOutputTargetNodeId(currentNode, program.graph.edges, outputId);
    const targetNode = getNodeById(program.graph.nodes, targetNodeId);
    if (!targetNode) return state;
    return {
      ...settleClipAchievements(program,state,interactionClip,type==='timeline.clip.timeout'?'timeout':'success'),
      status: 'running',
      currentNodeId: targetNode.id,
      lastTransition: {sourceSceneId:currentNode.id,outputId,targetSceneId:targetNode.id},
      history: [...state.history, targetNode.id],
      timelineTime: 0,
    };
  }

  const currentNode = getNodeById(program.graph.nodes, state.currentNodeId);
  if (!currentNode || state.status !== 'running') return state;

  const targetNodeId = type === 'navigate'
    ? event.nodeId
    : resolveNextNodeId(currentNode, program.graph.edges, { handleId: 'node:default' });
  const targetNode = getNodeById(program.graph.nodes, targetNodeId);
  if (!targetNode) {
    return {
      ...state,
      status: 'ended',
      currentNodeId: null,
      timelineTime: 0,
    };
  }

  return {
    ...state,
    status: 'running',
    currentNodeId: targetNode.id,
    history: [...state.history, targetNode.id],
    lastTransition: type === 'navigate' ? undefined : {sourceSceneId:currentNode.id,outputId:'node:default',targetSceneId:targetNode.id},
    timelineTime: 0,
  };
}

export function createRuntime(graph, options = {}) {
  const program = compileRuntimeGraph(graph, options);
  // Only the checkpoint validator constructs these seeds. Never restore a draft or an input channel.
  const initialize = () => {
    const point = options.checkpoint;
    if (!point) return createRuntimeState(program, options.initialState || {});
    return enterActivity(program, {
      status:point.currentNodeId?'running':'ended',
      currentNodeId:point.currentNodeId,
      timelineTime:point.timelineTime,
      history:[...point.history],
      variables:{},
      records:point.records,
      passed:point.passed,
      ...(point.achievements ? {achievements:{...point.achievements,diagnostics:[]}} : {}),
      attemptSeed:Math.floor(Math.random()*1000000000)+1000000,
    });
  };
  let state = initialize();

  return {
    program,
    start() {
      state = initialize();
      return getRuntimeSnapshot(program, state);
    },
    dispatch(event) {
      state = dispatchRuntimeEvent(program, state, event);
      return getRuntimeSnapshot(program, state);
    },
    getSnapshot() {
      return getRuntimeSnapshot(program, state);
    },
  };
}

const runtimeFunctions = [
  getEntryNodeId,
  getNodeText,
  getNodeTitle,
  getOutgoingEdges,
  resolveNextNodeId,
  getNodeById,
  isTimelineMediaClipType,
  isTimelineInteractionClipType,
  getTimelineClipOutputHandleId,
  resolveOutputTargetNodeId,
  getTimelineTracks,
  getTimelineClips,
  getTimelineMediaClips,
  getTimelineInteractionClips,
  getTimelineClipEndTime,
  getTimelineMediaPlaybackRate,
  getTimelineClipRuntimeEndTime,
  isTimelineClipActive,
  resolveTimelineClipKeyframes,
  getActiveTimelineClips,
  getActiveTimelineMediaClips,
  clampRuntimeTimelineTime,
  getTimelineDuration,
  compileNodeTimeline,
  compileRuntimeGraph,
  createRuntimeState,
  buildNodeEffects,
  getRuntimeSnapshot,
  dispatchRuntimeEvent,
  createRuntime,
];

export function buildRuntimeCoreBrowserScript() {
  return `(() => {
  const evaluateAchievementFormula = ${evaluateAchievementFormula.toString()};
  const initialAchievementState = ${initialAchievementState.toString()};
  const settleAchievementEvent = ${settleAchievementEvent.toString()};
  const settleClipAchievements = ${settleClipAchievements.toString()};
  const isClipSettled = ${isClipSettled.toString()};
  const getTimelineAchievementClips = ${getTimelineAchievementClips.toString()};
  const temporalStep = ${temporalStep.toString()};
  const targetRect = ${targetRect.toString()};
  const activityStep = ${activityStep.toString()};
  const enterActivity = ${enterActivity.toString()};
  const dispatchBaseEvent = ${dispatchBaseEvent.toString()};
  const getEntryNodeId = ${getEntryNodeId.toString()};
  const getNodeText = ${getNodeText.toString()};
  const getNodeTitle = ${getNodeTitle.toString()};
  const getOutgoingEdges = ${getOutgoingEdges.toString()};
  const resolveNextNodeId = ${resolveNextNodeId.toString()};
  const getNodeById = ${getNodeById.toString()};
  const isTimelineMediaClipType = ${isTimelineMediaClipType.toString()};
  const isTimelineInteractionClipType = ${isTimelineInteractionClipType.toString()};
  const getTimelineClipOutputHandleId = ${getTimelineClipOutputHandleId.toString()};
  const resolveOutputTargetNodeId = ${resolveOutputTargetNodeId.toString()};
  const getTimelineTracks = ${getTimelineTracks.toString()};
  const getVisibleTimelineTracks = ${getVisibleTimelineTracks.toString()};
  const getTimelineClips = ${getTimelineClips.toString()};
  const getVisibleTimelineClips = ${getVisibleTimelineClips.toString()};
  const getTimelineMediaClips = ${getTimelineMediaClips.toString()};
  const getTimelineInteractionClips = ${getTimelineInteractionClips.toString()};
  const getTimelineClipEndTime = ${getTimelineClipEndTime.toString()};
  const getTimelineMediaPlaybackRate = ${getTimelineMediaPlaybackRate.toString()};
  const getTimelineClipRuntimeEndTime = ${getTimelineClipRuntimeEndTime.toString()};
  const isTimelineClipActive = ${isTimelineClipActive.toString()};
  const clampTimelineClipOpacity = ${clampTimelineClipOpacity.toString()};
  const clampTimelineKeyframeValue = ${clampTimelineKeyframeValue.toString()};
  const getTimelineClipLocalTime = ${getTimelineClipLocalTime.toString()};
  const getTimelineClipKeyframesForProperty = ${getTimelineClipKeyframesForProperty.toString()};
  const resolveTimelineKeyframedValue = ${resolveTimelineKeyframedValue.toString()};
  const resolveTimelineClipKeyframes = ${resolveTimelineClipKeyframes.toString()};
  const getActiveTimelineClips = ${getActiveTimelineClips.toString()};
  const getActiveTimelineMediaClips = ${getActiveTimelineMediaClips.toString()};
  const clampRuntimeTimelineTime = ${clampRuntimeTimelineTime.toString()};
  const getTimelineDuration = ${getTimelineDuration.toString()};
  const compileNodeTimeline = ${compileNodeTimeline.toString()};
  const compileRuntimeGraph = ${compileRuntimeGraph.toString()};
  const createRuntimeState = ${createRuntimeState.toString()};
  const buildNodeEffects = ${buildNodeEffects.toString()};
  const getRuntimeSnapshot = ${getRuntimeSnapshot.toString()};
  const dispatchRuntimeEvent = ${dispatchRuntimeEvent.toString()};
  const createRuntime = ${createRuntime.toString()};
  window.OpenFMVRuntimeCore = {
    getEntryNodeId,
    getNodeText,
    getNodeTitle,
    getOutgoingEdges,
    resolveNextNodeId,
    getNodeById,
    isTimelineMediaClipType,
    isTimelineInteractionClipType,
    getTimelineClipOutputHandleId,
    resolveOutputTargetNodeId,
    getTimelineTracks,
    getVisibleTimelineTracks,
    getTimelineClips,
    getVisibleTimelineClips,
    getTimelineMediaClips,
    getTimelineInteractionClips,
    getTimelineClipEndTime,
    getTimelineMediaPlaybackRate,
    getTimelineClipRuntimeEndTime,
    isTimelineClipActive,
    resolveTimelineClipKeyframes,
    getActiveTimelineClips,
    getActiveTimelineMediaClips,
    clampRuntimeTimelineTime,
    getTimelineDuration,
    compileNodeTimeline,
    compileRuntimeGraph,
    createRuntimeState,
    buildNodeEffects,
    getRuntimeSnapshot,
    dispatchRuntimeEvent,
    createRuntime,
  };
  window.OpenFMVGraphRuntime = window.OpenFMVRuntimeCore;
})();`;
}

export const runtimeCoreFunctionNames = runtimeFunctions.map((runtimeFunction) => runtimeFunction.name);
export const graphRuntimeFunctionNames = runtimeCoreFunctionNames;
export const buildGraphRuntimeBrowserScript = buildRuntimeCoreBrowserScript;

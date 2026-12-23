import { assertGameplay,gameplayLocks,assertGameplaySwitches,requireCurrentPackages } from './gameplay';
import { restoreGameplayModes } from '../shared/gameplay';
import {retainCheckpoints,validCheckpoints} from '../shared/checkpoint-policy';
import {activityReferences,activitySchema,activityRoutes} from '../shared/activity';
import { emptyAchievements, achievementActionsSchema, achievementReferences } from '../shared/achievements';
import { copyScene } from './copy-scene';
import { getNodeOutputIds } from '../app/_utils/timelineOutputEdges';
import { ensureNodeTimeline } from '../app/_features/node-timeline/schema';
import { type ProjectDocument, type Operation, blankTimeline } from '../app/infinite/model';
import type { AppNode, NodeTimeline } from '../app/_types';
import { requireCondition } from './errors';

function getNode(doc: ProjectDocument, id: string) {
  const node = doc.graph.nodes.find(n => n.id === id);
  requireCondition(node, 409, 'TARGET_MISSING', '目标场景已删除，请重新选择。');
  return node;
}
export function validateTimeline(value: unknown): asserts value is NodeTimeline {
  const timeline = value as NodeTimeline;
  requireCondition(timeline?.version === 2 && Array.isArray(timeline.tracks) && timeline.tracks.length <= 100, 400, 'INVALID_TIMELINE', '时间线格式不正确。');
  requireCondition(Number.isFinite(timeline.duration) && timeline.duration >= 0 && timeline.duration <= 86400, 400, 'INVALID_TIMELINE', '场景时长超出范围。');
  const ids = new Set<string>();
  for (const track of timeline.tracks) {
    requireCondition(track && ['media','interaction','achievement'].includes(track.type) && Array.isArray(track.clips) && track.clips.length <= 1000, 400, 'INVALID_TRACK', '轨道格式不正确。');
    requireCondition(typeof track.id === 'string' && !ids.has(track.id), 400, 'DUPLICATE_ID', '轨道身份重复。'); ids.add(track.id);
    for (const clip of track.clips) {
      requireCondition(clip && typeof clip.id === 'string' && !ids.has(clip.id), 400, 'DUPLICATE_ID', '片段身份重复。'); ids.add(clip.id);
      requireCondition((track.type === 'interaction' ? ['button'] : track.type === 'achievement' ? ['achievement'] : ['video','audio','image']).includes(clip.type), 400, 'INVALID_CLIP', '片段类型不支持。');
      requireCondition(Number.isFinite(clip.startTime) && clip.startTime >= 0 && Number.isFinite(clip.duration) && clip.duration > 0 && clip.startTime + clip.duration <= 86400, 400, 'INVALID_TIME', '片段时间无效。');
      if (clip.type === 'achievement') {
        requireCondition(typeof clip.componentId === 'string' && clip.rect && ['x','y','width','height'].every(key=>Number.isFinite(clip.rect[key as keyof typeof clip.rect])),400,'INVALID_COMPONENT_CLIP','成就组件片段无效。');
      } else if (clip.type === 'button') {
        requireCondition(clip.activity && typeof clip.activity==='object' && !('preset' in clip.activity) && !clip.mode && !clip.template && !clip.choiceGroupId && !clip.qte,400,'INVALID_ACTIVITY','请使用新版互动并刷新工程。');
        const parsed=activitySchema.safeParse(clip.activity);
        requireCondition(parsed.success,400,'INVALID_ACTIVITY',parsed.success?'':clip.id+' · '+parsed.error.issues[0].path.join('.')+' '+parsed.error.issues[0].message);
        requireCondition(activityRoutes(clip.activity).every(r=>r.resume||clip.id.length+r.id.length<=90),400,'INVALID_OUTPUT','互动和出口标识合计超过 90 字符');
        requireCondition((!clip.achievementActions||clip.activity.version===2&&clip.activity.kind==='native'&&!clip.achievementActions.success?.length)&&clip.pauseOnShow===(clip.activity.version===1||clip.activity.mode==='paused'),400,'ACTIVITY_CONFLICT','停帧片段不能混用旧互动配置');
        requireCondition(!clip.achievementActions || achievementActionsSchema.safeParse(clip.achievementActions).success,400,'INVALID_ACHIEVEMENT_EFFECT','成就变化公式无效。');
        requireCondition(clip.rect && ['x','y','width','height'].every(k => Number.isFinite(clip.rect[k as keyof typeof clip.rect])), 400, 'INVALID_RECT', '互动区域无效。');
      } else {
        requireCondition(typeof clip.assetId === 'string', 400, 'MISSING_ASSET', '媒体片段必须引用项目素材。');
        requireCondition(clip.sourceDuration === undefined || (Number.isFinite(clip.sourceDuration) && clip.sourceDuration >= 0), 400, 'INVALID_TRIM', '源素材区间无效。');
        requireCondition(clip.playbackRate === undefined || (Number.isFinite(clip.playbackRate) && clip.playbackRate > 0 && clip.playbackRate <= 16), 400, 'INVALID_RATE', '播放速度无效。');
        requireCondition(clip.freezeFrameTime === undefined || (Number.isFinite(clip.freezeFrameTime) && clip.freezeFrameTime >= 0), 400, 'INVALID_FREEZE', '定格位置无效。');
        requireCondition(clip.sourceStart === undefined || (Number.isFinite(clip.sourceStart) && clip.sourceStart >= 0), 400, 'INVALID_TRIM', '源素材裁剪范围无效。');
      }
    }
  }
}
export function applyOperations(source: ProjectDocument, operations: Operation[]): ProjectDocument {
  const doc = structuredClone(source);
  restoreGameplayModes(doc.graph.nodes);
  const originalModes=gameplayLocks(doc.graph.nodes);
  for (const operation of operations) {
    switch (operation.type) {
      case 'achievement.upsert': { const system=doc.achievements??emptyAchievements();doc.achievements={...system,definitions:system.definitions.some(d=>d.id===operation.definition.id)?system.definitions.map(d=>d.id===operation.definition.id?operation.definition:d):[...system.definitions,operation.definition]};break; }
      case 'achievement-component.upsert': { const system=doc.achievements??emptyAchievements();doc.achievements={...system,components:system.components.some(c=>c.id===operation.component.id)?system.components.map(c=>c.id===operation.component.id?operation.component:c):[...system.components,operation.component]};break; }
      case 'achievement.remove': case 'achievement-component.remove': {
        const system=doc.achievements??emptyAchievements(),kind=operation.type==='achievement.remove'?'definition':'component';
        const uses=achievementReferences(system,doc.graph,kind,operation.id);
        requireCondition(!uses.length,409,'ACHIEVEMENT_IN_USE',`仍被引用：${uses.slice(0,3).map(use=>use.label).join('、')}。请先解除引用。`);
        doc.achievements={...system,definitions:kind==='definition'?system.definitions.filter(d=>d.id!==operation.id):system.definitions,components:kind==='component'?system.components.filter(c=>c.id!==operation.id):system.components};break;
      }

      case 'checkpoints.set': doc.checkpoints=structuredClone(operation.policy); break;
      case 'project.rename': doc.title = operation.title; break;
      case 'project.settings': doc.settings = { ratio: operation.ratio, language: operation.language }; break;
      case 'scene.create': {
        requireCondition(doc.graph.nodes.length < 1000 && !doc.graph.nodes.some(n => n.id === operation.id), 400, 'INVALID_NODE', '场景数量超限或身份重复。');
        doc.graph.nodes.push({ id: operation.id, type: operation.kind, position: operation.position, data: { gameplayMode:'native', type: operation.kind, title: operation.title, bodyText: '', timeline: ensureNodeTimeline(blankTimeline()) } } as AppNode);
        break;
      }
      case 'scene.copy': {
        const source = getNode(doc, operation.sourceId);
        requireCondition(doc.graph.nodes.length < 1000 && !doc.graph.nodes.some(n => n.id === operation.id), 400, 'INVALID_NODE', '场景数量超限或身份重复。');
        copyScene(doc, source, operation.id, operation.position);
        break;
      }
      case 'scene.gameplay': getNode(doc,operation.id).data.gameplayMode=operation.gameplayMode; break;
      case 'scene.update': {
        const node = getNode(doc, operation.id); node.type = operation.kind;
        node.data = { ...node.data, type: operation.kind, title: operation.title, bodyText: operation.bodyText } as AppNode['data']; break;
      }
      case 'scene.delete': getNode(doc, operation.id); doc.graph.nodes = doc.graph.nodes.filter(n => n.id !== operation.id); break;
      case 'scene.move': getNode(doc, operation.id).position = operation.position; break;
      case 'edge.connect': {
        const node = getNode(doc, operation.source); getNode(doc, operation.target);
        requireCondition(getNodeOutputIds(node).has(operation.sourceHandle), 400, 'INVALID_OUTPUT', '故事出口已变化，请重新选择。');
        const remaining = doc.graph.edges.filter(e => !(e.source === operation.source && e.sourceHandle === operation.sourceHandle));
        requireCondition(!remaining.some(e => e.id === operation.id), 400, 'DUPLICATE_ID', '连线身份重复。');
        doc.graph.edges = [...remaining, { id: operation.id, source: operation.source, sourceHandle: operation.sourceHandle, target: operation.target }]; break;
      }
      case 'edge.disconnect': doc.graph.edges = doc.graph.edges.filter(e => !(e.source === operation.source && e.sourceHandle === operation.sourceHandle)); break;
      case 'timeline.replace': {
        validateTimeline(operation.timeline);
        const normalized = ensureNodeTimeline(operation.timeline);
        delete normalized.zoom; delete normalized.playheadTime;
        getNode(doc, operation.id).data.timeline = normalized; break;
      }
      case 'generation.insert': requireCondition(false,500,'UNRESOLVED_GENERATION_INSERT','生成结果插入必须先由服务端校验。');
      case 'generation.replace': requireCondition(false,500,'UNRESOLVED_GENERATION_REPLACE','生成结果替换必须先由服务端校验。');
      case 'reference.upsert': doc.references = [...doc.references.filter(r => r.id !== operation.reference.id), operation.reference]; break;
      case 'reference.remove': doc.references = doc.references.filter(r => r.id !== operation.id); break;
    }
  }
  assertGameplaySwitches(originalModes,doc.graph.nodes);
  assertGameplay(doc.graph.nodes);
  requireCurrentPackages(doc.graph.nodes);
  if(doc.checkpoints){
    if(operations.some(op=>op.type==='checkpoints.set')) requireCondition(validCheckpoints(doc.checkpoints,doc.graph),400,'INVALID_CHECKPOINT','检查点对应的场景或片段不存在。');
    else doc.checkpoints=retainCheckpoints(doc.checkpoints,doc.graph);
  }
  const invalid=activityReferences(doc.graph.nodes);
  requireCondition(!invalid.length,409,'ACTIVITY_BINDING',invalid.map(i=>i.nodeId+'/'+i.clipId+' '+i.message).join('，'));
  return doc;
}

import type { PoolClient } from 'pg';
import type { ProjectDocument } from '../app/infinite/model';
import { interactionEffects, achievementSystemSchema, emptyAchievements, componentAchievementIds, componentAssetIds, achievementActionsSchema } from '../shared/achievements';
import { requireCondition } from './errors';
export async function validateAchievements(client:PoolClient,projectId:string,document:ProjectDocument){
  const parsed=achievementSystemSchema.safeParse(document.achievements??emptyAchievements());
  requireCondition(parsed.success,400,'INVALID_ACHIEVEMENTS',parsed.success?'':parsed.error.issues[0]?.message??'成就配置无效。');
  const system=parsed.data,definitions=new Set(system.definitions.map(d=>d.id)),components=new Set(system.components.map(c=>c.id));
  requireCondition(definitions.size===system.definitions.length&&components.size===system.components.length,400,'DUPLICATE_ID','成就或组件身份重复。');
  const ids=system.components.flatMap(componentAssetIds);
  const {rows:assets}=await client.query("SELECT id,metadata FROM assets WHERE project_id=$1 AND status='ready' AND archived_at IS NULL AND id=ANY($2::uuid[])",[projectId,ids]);
  requireCondition(ids.every(id=>assets.some(a=>a.id===id&&a.metadata.mime==='image/svg+xml')),409,'SVG_UNAVAILABLE','组件 SVG 不属于项目或尚未通过校验。');
  for(const component of system.components)requireCondition(componentAchievementIds(component).every(id=>definitions.has(id)),409,'ACHIEVEMENT_MISSING','组件引用的成就已不存在。');
  for(const node of document.graph.nodes)for(const track of node.data.timeline?.tracks??[])for(const clip of track.clips){
    if(clip.type==='achievement')requireCondition(components.has(clip.componentId),409,'COMPONENT_MISSING','片段引用的成就组件已不存在。');
    if(clip.type==='button'&&clip.activity)requireCondition(interactionEffects(clip.activity).every(e=>definitions.has(e.achievementId)),409,'ACHIEVEMENT_MISSING','片段成就不存在');
    if(clip.type==='button'&&clip.achievementActions){
      const actions=achievementActionsSchema.safeParse(clip.achievementActions);requireCondition(actions.success,400,'INVALID_ACHIEVEMENT_EFFECT','成就变化公式无效。');
      requireCondition([...actions.data.success,...actions.data.timeout].every(e=>definitions.has(e.achievementId)),409,'ACHIEVEMENT_MISSING','互动引用的成就已不存在。');
    }
  }
}

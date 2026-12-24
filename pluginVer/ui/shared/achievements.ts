import type { OpenFMVGraph } from '../app/_types';
import { z } from 'zod';
import { evaluateAchievementFormula } from './achievementRuntime.mjs';
export { evaluateAchievementFormula, achievementProgress, initialAchievementState } from './achievementRuntime.mjs';
const id = z.string().min(1).max(100).regex(/^[\w:-]+$/).refine(value => !['__proto__','constructor','prototype'].includes(value), '身份包含保留名称。');
const number = z.number().finite().min(-1e9).max(1e9).refine(value => Math.abs(value - Number(value.toFixed(4))) <= Number.EPSILON * Math.max(1, Math.abs(value)), '数值最多四位小数。');
export const achievementDefinitionSchema = z.object({ id, name:z.string().trim().min(1).max(120), description:z.string().max(4000), min:number, max:number, initial:number, target:number }).strict().superRefine((d,ctx)=>{
  if (!(d.min < d.max && d.initial >= d.min && d.initial <= d.max && d.target >= d.min && d.target <= d.max)) ctx.addIssue({code:'custom',message:'区间需递增，初始值和目标值必须在区间内。'});
});
export const achievementEffectSchema = z.object({achievementId:id,formula:z.string().trim().min(1).max(256).superRefine((value,ctx)=>{try{evaluateAchievementFormula(value,0,true);}catch(error){ctx.addIssue({code:'custom',message:error instanceof Error?error.message:'公式无效。'});}})}).strict();
export const achievementEffectsSchema = z.array(achievementEffectSchema).max(100).refine(items=>new Set(items.map(item=>item.achievementId)).size===items.length,'同一事件每项成就只能配置一条公式。');
export const achievementActionsSchema = z.object({success:achievementEffectsSchema,timeout:achievementEffectsSchema}).strict();
export const bindingFields = ['name','value','min','max','percent','status'] as const;
export const textTokenSchema = z.union([z.object({type:z.literal('text'),text:z.string().max(1000)}).strict(),z.object({type:z.literal('binding'),achievementId:id,field:z.enum(bindingFields)}).strict()]);
const color=z.string().regex(/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/);
const layerBase={id,name:z.string().min(1).max(120),x:z.number().finite().min(0).max(4096),y:z.number().finite().min(0).max(4096),width:z.number().finite().min(1).max(4096),height:z.number().finite().min(1).max(4096),rotation:z.number().finite().min(-360).max(360),opacity:z.number().min(0).max(1),visible:z.boolean()};
export const achievementLayerSchema=z.discriminatedUnion('type',[
  z.object({...layerBase,type:z.literal('svg'),assetId:z.string().min(1).max(160)}).strict(),
  z.object({...layerBase,type:z.literal('text'),tokens:z.array(textTokenSchema).max(100),fontSize:z.number().min(8).max(300),fontFamily:z.enum(['sans-serif','serif','monospace']),color,align:z.enum(['left','center','right']),bold:z.boolean()}).strict(),
  z.object({...layerBase,type:z.literal('progress'),achievementId:id,style:z.enum(['bar','segments','ring']),color,background:color,borderColor:color,borderWidth:z.number().min(0).max(10),showValue:z.boolean(),segments:z.number().int().min(2).max(40)}).strict(),
]);
export const achievementComponentSchema=z.object({id,name:z.string().trim().min(1).max(120),width:z.number().int().min(32).max(4096),height:z.number().int().min(32).max(4096),layers:z.array(achievementLayerSchema).max(100)}).strict().superRefine((c,ctx)=>{
  if(new Set(c.layers.map(l=>l.id)).size!==c.layers.length)ctx.addIssue({code:'custom',message:'图层身份重复。'});
  if(c.layers.some(l=>l.x+l.width>c.width+0.01||l.y+l.height>c.height+0.01))ctx.addIssue({code:'custom',message:'图层需位于组件画布内。'});
});
export const achievementSystemSchema=z.object({version:z.literal(1),definitions:z.array(achievementDefinitionSchema).max(100),components:z.array(achievementComponentSchema).max(100)}).strict();
export type AchievementDefinition=z.infer<typeof achievementDefinitionSchema>;
export type AchievementEffect=z.infer<typeof achievementEffectSchema>;
export type AchievementActions=z.infer<typeof achievementActionsSchema>;
export type AchievementComponent=z.infer<typeof achievementComponentSchema>;
export type AchievementLayer=z.infer<typeof achievementLayerSchema>;
export type AchievementTextToken=z.infer<typeof textTokenSchema>;
export type AchievementSystem=z.infer<typeof achievementSystemSchema> & {assetUrls?:Record<string,string>};
export type AchievementState={values:Record<string,number>;achieved:Record<string,boolean>;settled:Record<string,boolean>;diagnostics:Array<{eventKey:string;message:string}>};
export const emptyAchievements=():AchievementSystem=>({version:1,definitions:[],components:[]});
export function componentAchievementIds(component:AchievementComponent){return [...new Set(component.layers.flatMap(layer=>layer.type==='progress'?[layer.achievementId]:layer.type==='text'?layer.tokens.flatMap(token=>token.type==='binding'?[token.achievementId]:[]):[]))];}
export function componentAssetIds(component:AchievementComponent){return component.layers.flatMap(layer=>layer.type==='svg'?[layer.assetId]:[]);}
export function formatAchievementValue(value:number){return Number(value.toFixed(4)).toString();}
export function achievementText(tokens:AchievementTextToken[],system:AchievementSystem,state:Pick<AchievementState,'values'|'achieved'>){return tokens.map(token=>{
  if(token.type==='text')return token.text;
  const definition=system.definitions.find(d=>d.id===token.achievementId);if(!definition)return '—';const value=state.values[definition.id]??definition.initial;
  if(token.field==='name')return definition.name;
  if(token.field==='status')return state.achieved[definition.id]?'已达成':'未达成';
  if(token.field==='percent')return `${Number((100*Math.max(0,Math.min(1,(value-definition.min)/(definition.max-definition.min)))).toFixed(1))}%`;
  return formatAchievementValue(token.field==='value'?value:definition[token.field]);
}).join('');}
export function achievementReferences(system:AchievementSystem,graph:OpenFMVGraph,kind:'definition'|'component',id:string){
  const uses:Array<{label:string;nodeId?:string;clipId?:string;componentId?:string;trackId?:string;startTime?:number;duration?:number;rect?:{x:number;y:number;width:number;height:number}}>=[];
  if(kind==='definition')for(const component of system.components)if(componentAchievementIds(component).includes(id))uses.push({label:`组件 · ${component.name}`,componentId:component.id});
  for(const node of graph.nodes)for(const track of node.data.timeline?.tracks??[])for(const clip of track.clips){
    if(kind==='component'?clip.type==='achievement'&&clip.componentId===id:[...(clip.type==='button'?interactionEffects(clip.activity):[]),...((clip.type==='button'?clip.achievementActions?.success:[])??[]),...((clip.type==='button'?clip.achievementActions?.timeout:[])??[])].some(effect=>effect.achievementId===id))uses.push({label:`${node.data.title||node.id} · ${(clip.type==='achievement'?system.components.find(component=>component.id===clip.componentId)?.name:clip.type==='button'?clip.label:clip.name)||clip.id}`,nodeId:node.id,clipId:clip.id,trackId:track.id,startTime:clip.startTime,duration:clip.duration,...(clip.type==='achievement'||clip.type==='button'?{rect:clip.rect}:{})});
  }
  return uses;
}

export function interactionEffects(a?: import('./activity').Activity): AchievementEffect[] {
 if (!a) return [];
 const effects = [...(a.effects ?? [])];
 if(a.version===1) {
   for(const t of a.targets)for(const o of t.options??[])effects.push(...(o.effects??[]));
 } else if(a.kind==='native'){
   for(const t of a.targets)effects.push(...(t.effects??[]));
 }
 return effects;
}

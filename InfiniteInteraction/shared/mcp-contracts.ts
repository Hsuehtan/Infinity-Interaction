import {checkpointPolicySchema} from './checkpoint-policy';
import {temporalActions} from './temporal';
import {achievementEffectsSchema as timeoutEffects} from './achievements';
import {actions,activitySchema} from './activity';
import {achievementDefinitionSchema,achievementComponentSchema,achievementEffectsSchema} from './achievements';
import { z } from 'zod';

export const MCP_API_VERSION = '1';
export const MCP_TOOL_NAMES = [
  'mcp_get_account','mcp_list_projects','mcp_get_project','mcp_get_scene','mcp_list_assets','mcp_get_asset','mcp_list_references',
  'mcp_create_upload','mcp_get_upload','mcp_inspect_asset','mcp_create_project_proposal','mcp_create_edit_proposal','mcp_create_asset_proposal',
  'mcp_create_history_proposal','mcp_get_proposal','mcp_list_proposals','mcp_apply_proposal','mcp_cancel_proposal','mcp_list_generation_models',
  'mcp_estimate_generation','mcp_prepare_generation','mcp_get_generation','mcp_list_generations','mcp_cancel_generation','mcp_retry_generation_ingest',
  'mcp_validate_project','mcp_simulate_playthrough','mcp_get_preview','mcp_freeze_version','mcp_list_versions','mcp_get_version',
  'mcp_create_publication_proposal','mcp_export_project',
] as const;
export type McpToolName = typeof MCP_TOOL_NAMES[number];

const uuid = z.uuid();
const objectId = z.string().min(1).max(100).regex(/^[a-zA-Z0-9:_-]+$/);
const newId = z.string().min(5).max(84).regex(/^new:[a-zA-Z0-9:_-]{1,80}$/);
const revision = z.number().int().nonnegative();
const page = { limit:z.number().int().min(1).max(100).optional(), cursor:z.string().min(1).max(2000).optional() };
const rect = z.object({x:z.number().min(0).max(1),y:z.number().min(0).max(1),width:z.number().positive().max(1),height:z.number().positive().max(1)}).strict().refine(v=>v.x+v.width<=1&&v.y+v.height<=1);
const position = z.object({x:z.number().finite().min(-1e7).max(1e7),y:z.number().finite().min(-1e7).max(1e7)}).strict();
const millisecondPrecision=(value:number)=>Number.isInteger(value*1000);
const time = z.number().finite().min(0).max(86400).refine(millisecondPrecision,'时间最多保留 3 位小数。');
const duration = z.number().finite().positive().max(86400).refine(millisecondPrecision,'时间最多保留 3 位小数。');
const cleanName = z.string().trim().min(1).max(255).refine(v=>!/[/\\\x00-\x1f\x7f]/.test(v));
const idempotencyKey = uuid;

const projectUpdate = z.object({type:z.literal('project.update'),title:z.string().trim().min(1).max(120).optional(),ratio:z.enum(['16:9','9:16','1:1']).optional(),language:z.string().min(1).max(20).optional()}).strict().refine(v=>v.title!==undefined||v.ratio!==undefined||v.language!==undefined);
const exitSelector = z.discriminatedUnion('kind',[
  z.object({kind:z.literal('default')}).strict(),
  z.object({kind:z.literal('success'),interactionId:objectId,optionId:objectId.optional()}).strict(),
  z.object({kind:z.literal('timeout'),interactionId:objectId}).strict(),
]);
const commonMediaPatch={name:z.string().min(1).max(120).optional(),startTime:time.optional(),duration:duration.optional(),sourceStart:time.optional(),volume:z.number().min(0).max(1).optional(),muted:z.boolean().optional(),enabled:z.boolean().optional(),hidden:z.boolean().optional(),rect:rect.optional()};
const styleColor=z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const interactionStylePatchSchema=z.object({
  fontSize:z.number().min(8).max(120).nullable().optional(),fontWeight:z.number().int().min(100).max(900).nullable().optional(),textAlign:z.enum(['left','center','right']).nullable().optional(),lineHeight:z.number().min(0.8).max(3).nullable().optional(),textWrap:z.enum(['nowrap','wrap']).nullable().optional(),
  counterFontSize:z.number().min(8).max(80).nullable().optional(),counterColor:z.string().regex(/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/).nullable().optional(),
  cueFontSize:z.number().min(8).max(80).nullable().optional(),cueColor:z.string().regex(/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/).nullable().optional(),countdownColor:z.string().regex(/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/).nullable().optional(),countdownTrackColor:z.string().regex(/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/).nullable().optional(),
  preset:z.enum(['solid','outline','glass','ghost']).nullable().optional(),shape:z.enum(['rounded','pill','square','oval','diamond','hexagon']).nullable().optional(),
  fillColor:styleColor.nullable().optional(),textColor:styleColor.nullable().optional(),borderColor:styleColor.nullable().optional(),
  fillOpacity:z.number().min(0).max(1).nullable().optional(),borderOpacity:z.number().min(0).max(1).nullable().optional(),borderWidth:z.number().int().min(0).max(4).nullable().optional(),shadow:z.enum(['none','soft','strong']).nullable().optional(),
  backgroundImageAssetId:uuid.nullable().optional(),backgroundImageFit:z.enum(['cover','contain','stretch']).nullable().optional(),
}).strict();
const interactionConfig={style:interactionStylePatchSchema.nullable().optional(),achievementActions:z.object({success:achievementEffectsSchema.optional(),timeout:achievementEffectsSchema.optional()}).strict().optional(),qte:z.object({prompt:z.string().max(500).nullable().optional(),showCountdown:z.boolean().nullable().optional(),showCueLabel:z.boolean().nullable().optional()}).strict().optional()};
const choiceOption=z.object({...interactionConfig,optionId:z.union([objectId,newId]),label:z.string().min(1).max(120),rect,targetSceneId:objectId.nullable()}).strict();
const interactionBase={...interactionConfig,sceneId:objectId,interactionId:z.union([objectId,newId]),startTime:time,duration,relatedMediaClipId:objectId.nullable().optional()};
export const editOperationSchema = z.union([
  projectUpdate,
  z.object({type:z.literal('achievement.upsert'),definition:achievementDefinitionSchema}).strict(),
  z.object({type:z.literal('achievement.remove'),id:objectId}).strict(),
  z.object({type:z.literal('achievement-component.upsert'),component:achievementComponentSchema}).strict(),
  z.object({type:z.literal('achievement-component.remove'),id:objectId}).strict(),
  z.object({type:z.literal('achievement-clip.insert'),sceneId:objectId,clipId:newId,componentId:objectId,trackId:objectId.optional(),startTime:time,duration,rect,rotation:z.number().min(-360).max(360).optional(),opacity:z.number().min(0).max(1).optional(),enabled:z.boolean().optional(),hidden:z.boolean().optional()}).strict(),
  z.object({type:z.literal('achievement-clip.update'),sceneId:objectId,clipId:objectId,patch:z.object({startTime:time.optional(),duration:duration.optional(),rect:rect.optional(),rotation:z.number().min(-360).max(360).optional(),opacity:z.number().min(0).max(1).optional(),enabled:z.boolean().optional(),hidden:z.boolean().optional()}).strict()}).strict(),
  z.object({type:z.literal('achievement-clip.remove'),sceneId:objectId,clipId:objectId}).strict(),
  z.object({type:z.literal('scene.create'),sceneId:newId,kind:z.enum(['start','scene','end']),title:z.string().trim().min(1).max(120),position,bodyText:z.string().max(100000).optional()}).strict(),
  z.object({type:z.literal('scene.update'),sceneId:objectId,patch:z.object({title:z.string().trim().min(1).max(120).optional(),bodyText:z.string().max(100000).optional(),kind:z.enum(['start','scene','end']).optional()}).strict().refine(v=>Object.keys(v).length>0)}).strict(),
  z.object({type:z.literal('scene.edit_text'),sceneId:objectId,offset:z.number().int().nonnegative(),deleteCount:z.number().int().nonnegative(),text:z.string()}).strict(),
  z.object({type:z.literal('scene.copy'),sourceSceneId:objectId,sceneId:newId,title:z.string().trim().min(1).max(120),position,kind:z.enum(['start','scene','end']).optional()}).strict(),
  z.object({type:z.literal('scene.move'),sceneId:objectId,position}).strict(),
  z.object({type:z.literal('scene.set_duration'),sceneId:objectId,duration:time}).strict(),
  z.object({type:z.literal('scene.remove'),sceneId:objectId}).strict(),
  z.object({type:z.literal('exit.set'),sourceSceneId:objectId,exit:exitSelector,targetSceneId:objectId.nullable()}).strict(),
  z.object({type:z.literal('track.create'),sceneId:objectId,trackId:newId,role:z.enum(['main','overlay','audio','interaction','achievement']),name:z.string().min(1).max(120),afterTrackId:objectId.optional()}).strict(),
  z.object({type:z.literal('track.update'),sceneId:objectId,trackId:objectId,patch:z.object({name:z.string().min(1).max(120).optional(),hidden:z.boolean().optional(),muted:z.boolean().optional()}).strict().refine(v=>Object.keys(v).length>0)}).strict(),
  z.object({type:z.literal('track.reorder'),sceneId:objectId,trackId:objectId,targetIndex:z.number().int().nonnegative()}).strict(),
  z.object({type:z.literal('track.remove'),sceneId:objectId,trackId:objectId}).strict(),
  z.object({type:z.literal('media.insert'),sceneId:objectId,clipId:newId,assetId:uuid,startTime:time,duration,role:z.enum(['main','overlay','audio']),sourceStart:time.optional(),trackId:objectId.optional(),rect:rect.optional()}).strict(),
  z.object({type:z.literal('media.update'),sceneId:objectId,clipId:objectId,patch:z.object(commonMediaPatch).strict().refine(v=>Object.keys(v).length>0)}).strict(),
  z.object({type:z.literal('media.move'),sceneId:objectId,clipId:objectId,startTime:time,trackId:objectId.optional()}).strict(),
  z.object({type:z.literal('media.trim'),sceneId:objectId,clipId:objectId,sourceStart:time,duration}).strict(),
  z.object({type:z.literal('media.split'),sceneId:objectId,clipId:objectId,atTime:time,rightClipId:newId}).strict(),
  z.object({type:z.literal('media.duplicate'),sceneId:objectId,clipId:objectId,newClipId:newId,startTime:time,trackId:objectId.optional()}).strict(),
  z.object({type:z.literal('media.replace'),sceneId:objectId,clipId:objectId,assetId:uuid,shorterPolicy:z.enum(['reject','shorten']).optional()}).strict(),
  z.object({type:z.literal('media.remove'),sceneId:objectId,clipId:objectId}).strict(),
  z.object({type:z.literal('audio.separate'),sceneId:objectId,videoClipId:objectId,audioClipId:newId}).strict(),
  z.object({type:z.literal('audio.restore'),sceneId:objectId,videoClipId:objectId}).strict(),
  z.object({type:z.literal('generated_video.insert'),sceneId:objectId,jobId:uuid,clipId:newId,startTime:time}).strict(),
  z.object({type:z.literal('generated_video.replace'),sceneId:objectId,clipId:objectId,jobId:uuid,shorterPolicy:z.enum(['reject','shorten']).optional()}).strict(),
  z.object({type:z.literal('interaction.upsert'),...interactionBase,template:z.literal('choice'),options:z.array(choiceOption).min(2).max(6)}).strict(),
  z.object({type:z.literal('interaction.upsert'),...interactionBase,template:z.literal('timed_click'),label:z.string().min(1).max(120),rect,successTargetSceneId:objectId.nullable(),timeoutTargetSceneId:objectId.nullable()}).strict(),
  z.object({type:z.literal('interaction.upsert'),...interactionBase,template:z.literal('rapid_click'),label:z.string().min(1).max(120),rect,clickCount:z.number().int().min(2).max(20).optional(),successTargetSceneId:objectId.nullable(),timeoutTargetSceneId:objectId.nullable()}).strict(),
  z.object({type:z.literal('interaction.upsert'),...interactionBase,template:z.literal('region'),label:z.string().min(1).max(120),rect,successTargetSceneId:objectId.nullable(),timeoutTargetSceneId:objectId.nullable()}).strict(),
  z.strictObject({type:z.literal('checkpoints.set'),policy:checkpointPolicySchema}),
  z.strictObject({type:z.literal('component.patch'),sceneId:objectId,interactionId:objectId,params:z.record(objectId,z.union([z.string(),z.number()])).optional(),resources:z.record(objectId,z.strictObject({assetId:uuid}).nullable()).optional(),rect:rect.optional()}),
  z.object({type:z.literal('activity.upsert'),rect:rect.optional(),timeoutEffects:timeoutEffects.optional(),sceneId:objectId,interactionId:objectId,trackId:objectId.optional(),startTime:time,duration:z.number().positive().max(86400),label:z.string().trim().min(1).max(120),activity:activitySchema,relatedMediaClipId:objectId.nullable().optional(),connections:z.array(z.object({exitId:objectId,targetSceneId:objectId.nullable()}).strict()).max(12).optional()}).strict(),
  z.object({type:z.literal('activity.target.patch'),sceneId:objectId,interactionId:objectId,targetId:objectId,feedback:z.string().max(500).optional(),name:z.string().trim().min(1).max(120).optional(),rect:rect.optional()}).strict(),
  z.object({type:z.literal('interaction.remove'),sceneId:objectId,interactionId:objectId}).strict(),
  z.object({type:z.literal('interaction.review'),sceneId:objectId,interactionId:objectId,expectedReviewFingerprint:z.string().length(64),note:z.string().min(1).max(500)}).strict(),
  z.object({type:z.literal('reference.upsert'),referenceId:z.union([objectId,newId]),category:z.enum(['person','scene','voice','prop']),name:z.string().min(1).max(120),description:z.string().min(1).max(10000),assetIds:z.array(uuid).min(1).max(20)}).strict(),
  z.object({type:z.literal('reference.remove'),referenceId:objectId}).strict(),
]);

const generationInput={projectId:uuid,modelId:uuid,modelVersion:z.number().int().positive(),providerVersion:z.number().int().positive(),outputKind:z.enum(['image','video']),mode:z.string().min(1).max(80),prompt:z.string().min(1).max(20000),parameters:z.record(z.string(),z.unknown()),media:z.array(z.object({assetId:uuid,role:z.string().min(1).max(80)}).strict()).max(20).default([]),referenceSelections:z.array(z.object({referenceId:objectId,assetId:uuid}).strict()).max(20).default([])};
export const activityTraceSchema=z.object({
  available:z.array(objectId),fields:z.array(objectId),changed:z.array(objectId),feedback:z.string(),rejected:z.boolean(),
  historyLength:z.number().int(),exit:objectId.nullable(),record:objectId.nullable(),submissions:z.number().int(),review:z.boolean(),
}).strict();
const gesture=z.strictObject({action:z.enum(temporalActions),targetId:objectId.optional(),pointer:objectId.optional(),x:z.number().optional(),y:z.number().optional(),repeat:z.boolean().optional()});
const simulationStep=z.discriminatedUnion('type',[
  z.strictObject({type:z.enum(['save','restore']),sceneId:objectId}),
  z.strictObject({type:z.literal('temporal'),sceneId:objectId,interactionId:objectId,time:z.number().min(0).max(86400),...gesture.shape,inputs:z.array(gesture).max(32).optional(),eventId:objectId.optional(),expect:activityTraceSchema.partial().optional()}),
  z.strictObject({type:z.literal('component'),sceneId:objectId,interactionId:objectId,digest:z.string().length(64),seq:z.number().int().positive(),outputs:z.record(objectId,z.union([z.string(),z.number(),z.boolean()])),review:z.array(z.union([z.number(),z.strictObject({x:z.number(),y:z.number()})])).max(1024).optional(),eventId:objectId.optional(),expect:activityTraceSchema.partial().optional()}),
  z.object({type:z.literal('activity'),sceneId:objectId,interactionId:objectId,action:z.enum(actions),eventId:objectId.optional(),targetId:objectId.optional(),
    value:z.union([z.number(),z.string().max(256),z.object({x:z.number(),y:z.number()}).strict()]).optional(),
    expect:activityTraceSchema.partial().optional()}).strict(),
  z.object({type:z.literal('advance'),sceneId:objectId,toTime:time}).strict(),
  z.object({type:z.literal('choose'),sceneId:objectId,interactionId:objectId,optionId:objectId,atTime:time}).strict(),
  z.object({type:z.literal('resolve_interaction'),sceneId:objectId,interactionId:objectId,outcome:z.enum(['success','timeout']),atTime:time}).strict(),
  z.object({type:z.literal('finish_scene'),sceneId:objectId}).strict(),
]);

export const mcpInputSchemas:Record<McpToolName,z.ZodType> = {
  mcp_get_account:z.object({}).strict(),
  mcp_list_projects:z.object({query:z.string().max(200).optional(),...page}).strict(),
  mcp_get_project:z.object({projectId:uuid,view:z.enum(['summary','scenes','edges','history']).optional(),expectedRevision:revision.optional(),...page}).strict(),
  mcp_get_scene:z.object({projectId:uuid,sceneId:objectId,view:z.enum(['summary','story','clips']).optional(),expectedRevision:revision.optional(),offset:z.number().int().nonnegative().optional(),length:z.number().int().min(1).max(20000).optional(),...page}).strict(),
  mcp_list_assets:z.object({projectId:uuid,query:z.string().max(200).optional(),type:z.enum(['image','video','audio']).optional(),status:z.enum(['pending','processing','ready','failed']).optional(),...page}).strict(),
  mcp_get_asset:z.object({projectId:uuid,assetId:uuid,includeAccess:z.boolean().optional()}).strict(),
  mcp_list_references:z.object({projectId:uuid,query:z.string().max(200).optional(),category:z.enum(['person','scene','voice','prop','other']).optional(),expectedRevision:revision.optional(),...page}).strict(),
  mcp_create_upload:z.object({idempotencyKey,projectId:uuid,name:cleanName,mime:z.string().min(1).max(100),bytes:z.number().int().positive(),sha256:z.string().regex(/^[a-fA-F0-9]{64}$/)}).strict(),
  mcp_get_upload:z.object({projectId:uuid,uploadId:uuid}).strict(),
  mcp_inspect_asset:z.discriminatedUnion('kind',[
    z.object({projectId:uuid,assetId:uuid,kind:z.literal('image'),maxDimension:z.number().int().min(128).max(1536).optional()}).strict(),
    z.object({projectId:uuid,assetId:uuid,kind:z.literal('video_frames'),times:z.array(time).min(1).max(4),maxDimension:z.number().int().min(128).max(1536).optional()}).strict(),
    z.object({projectId:uuid,assetId:uuid,kind:z.literal('audio_excerpt'),startTime:time,duration:z.number().positive().max(15)}).strict(),
  ]),
  mcp_create_project_proposal:z.object({idempotencyKey,title:z.string().trim().min(1).max(120),ratio:z.enum(['16:9','9:16','1:1']).optional(),language:z.string().min(1).max(20).optional()}).strict(),
  mcp_create_edit_proposal:z.object({idempotencyKey,projectId:uuid,baseRevision:revision,summary:z.string().min(1).max(500),operations:z.array(editOperationSchema).min(1).max(50)}).strict(),
  mcp_create_asset_proposal:z.discriminatedUnion('action',[
    z.object({idempotencyKey,projectId:uuid,assetId:uuid,expectedAssetVersion:z.string().min(1),action:z.literal('rename'),name:cleanName}).strict(),
    z.object({idempotencyKey,projectId:uuid,assetId:uuid,expectedAssetVersion:z.string().min(1),action:z.literal('archive')}).strict(),
  ]),
  mcp_create_history_proposal:z.object({idempotencyKey,projectId:uuid,baseRevision:revision,direction:z.enum(['undo','redo']),expectedCommandId:uuid}).strict(),
  mcp_get_proposal:z.object({proposalId:uuid}).strict(),
  mcp_list_proposals:z.object({projectId:uuid.optional(),status:z.enum(['pending','approved','applied','rejected','cancelled','expired','stale','invalidated']).optional(),kind:z.enum(['create_project','edit_project','asset_edit','history','generation_submit','publish_version']).optional(),...page}).strict(),
  mcp_apply_proposal:z.object({proposalId:uuid,expectedPayloadHash:z.string().length(64)}).strict(),
  mcp_cancel_proposal:z.object({proposalId:uuid,expectedPayloadHash:z.string().length(64)}).strict(),
  mcp_list_generation_models:z.object({projectId:uuid,outputKind:z.enum(['image','video']).optional()}).strict(),
  mcp_estimate_generation:z.object(generationInput).strict(),
  mcp_prepare_generation:z.object({...generationInput,idempotencyKey,expectedInputHash:z.string().length(64).optional(),retryOfJobId:uuid.optional()}).strict(),
  mcp_get_generation:z.union([z.object({projectId:uuid,requestId:uuid,version:z.number().int().positive()}).strict(),z.object({projectId:uuid,jobId:uuid}).strict()]),
  mcp_list_generations:z.object({projectId:uuid,outputKind:z.enum(['image','video']).optional(),state:z.enum(['pending_confirmation','active','succeeded','failed','cancelled','needs_attention']).optional(),...page}).strict(),
  mcp_cancel_generation:z.object({idempotencyKey,projectId:uuid,target:z.union([z.object({kind:z.literal('request'),requestId:uuid,version:z.number().int().positive()}).strict(),z.object({kind:z.literal('job'),jobId:uuid}).strict()])}).strict(),
  mcp_retry_generation_ingest:z.object({idempotencyKey,projectId:uuid,jobId:uuid}).strict(),
  mcp_validate_project:z.object({projectId:uuid,expectedRevision:revision,level:z.enum(['structure','publish']).optional()}).strict(),
  mcp_simulate_playthrough:z.object({projectId:uuid,expectedRevision:revision,startSceneId:objectId.optional(),steps:z.array(simulationStep).min(1).max(100),expectedEndSceneId:objectId.optional(),expectedAchievements:z.array(z.object({achievementId:objectId,value:z.number().finite().optional(),achieved:z.boolean().optional()}).strict().refine(v=>v.value!==undefined||v.achieved!==undefined)).max(100).optional()}).strict(),
  mcp_get_preview:z.object({projectId:uuid,expectedRevision:revision,sceneId:objectId.optional(),interactionId:objectId.optional()}).strict().refine(value=>!value.interactionId||!!value.sceneId,{message:'interactionId 必须与 sceneId 一起提供。',path:['sceneId']}),
  mcp_freeze_version:z.object({idempotencyKey,projectId:uuid,sourceRevision:revision}).strict(),
  mcp_list_versions:z.object({projectId:uuid,...page}).strict(),
  mcp_get_version:z.object({projectId:uuid,versionId:uuid}).strict(),
  mcp_create_publication_proposal:z.object({idempotencyKey,projectId:uuid,versionId:uuid,expectedBuildGeneration:z.number().int().nonnegative(),shareScope:z.literal('unlisted')}).strict(),
  mcp_export_project:z.object({idempotencyKey,projectId:uuid,expectedRevision:revision}).strict(),
};

export const readOnlyTools = new Set<McpToolName>(['mcp_get_account','mcp_list_projects','mcp_get_project','mcp_get_scene','mcp_list_assets','mcp_get_asset','mcp_list_references','mcp_get_upload','mcp_list_generation_models','mcp_estimate_generation','mcp_get_generation','mcp_list_generations','mcp_validate_project','mcp_simulate_playthrough','mcp_get_preview','mcp_list_versions','mcp_get_version']);
export const mcpOutputSchema=z.object({ok:z.literal(true),data:z.unknown(),warnings:z.array(z.object({code:z.string(),message:z.string(),sceneId:z.string().optional(),objectId:z.string().optional()}).strict()),meta:z.object({apiVersion:z.literal(MCP_API_VERSION),traceId:z.uuid()}).strict()}).strict();

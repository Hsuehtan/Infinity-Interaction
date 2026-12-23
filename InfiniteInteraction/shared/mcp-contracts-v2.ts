import {projectArchiveFormat} from './project-archive';
import {componentManifestSchema,componentPackageSchema,componentLimits} from './component';
import {checkpointPolicySchema} from './checkpoint-policy';
import {temporalCapabilities} from './temporal';
export const advancedCapabilities={temporal:temporalCapabilities,components:{sdkMajor:2,sceneModes:['native','external'],switchOperation:'scene.gameplay',transfer:{method:'PUT',path:'/api/mcp/files/gameplay/{projectId}',sha256Header:'X-Content-SHA256',maxBytes:8388608,formats:['application/zip','application/json','text/html']},presentations:['overlay','region','fullscreen'],submit:'ii.submit({exit,outputs})',modes:['component/paused','component/playing'],limits:{...componentLimits,resourceBytes:25165824,messageBytes:32768,messagesPerSecond:60,loadMs:15000,heartbeatMs:4000},simulation:'host-only'},checkpoints:{version:1,storage:'local',simulation:'temporary'}} as const;
import {authorActivitySchema,actions} from './activity';
import {activityTraceSchema} from './mcp-contracts';
import {achievementDefinitionSchema,achievementComponentSchema,achievementActionsSchema} from './achievements';
import {z} from 'zod';
import {MCP_TOOL_NAMES,mcpInputSchemas} from './mcp-contracts';

export const MCP_API_VERSION_V2='2' as const;
export const GAME_CREATION_CAPABILITIES={achievements:{read:true,write:true,components:true,timelineClips:true,maxDefinitions:100,maxComponents:100,maxLayers:100,formulaMaxCharacters:256},interaction:{styleFields:['normal','hover','pressed','done','disabled','focus'],temporalFields:['hint','key','keyLabel','clickCount','showCueLabel','showCountdown'],achievementEvents:['success','timeout','option','target'],styleNullResets:true,omittedFieldsPreserved:true},simulation:{achievementAssertions:true,stepChanges:true,settlementDiagnostics:true,visualValidation:false}} as const;

export const MCP_V2_TOOL_NAMES=[
  ...MCP_TOOL_NAMES,'mcp_put_interaction_package',
  'mcp_get_checkpoint_policy','mcp_list_interaction_packages','mcp_get_interaction_package','mcp_list_achievements',
  'mcp_list_achievement_components',
  'mcp_get_achievement_component',
  'mcp_get_workshop',
  'mcp_get_generation_model',
  'mcp_revise_generation',
] as const;
export type McpV2ToolName=typeof MCP_V2_TOOL_NAMES[number];

const uuid=z.uuid();
const version=z.number().int().positive();
const revision=z.number().int().nonnegative();
const objectId=z.string().min(1).max(100).regex(/^[a-zA-Z0-9:_-]+$/);
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const instant=z.string().datetime({offset:true});
const page={limit:z.number().int().min(1).max(100).optional(),cursor:z.string().min(1).max(2000).optional()};
const scalar=z.union([z.string(),z.number().finite(),z.boolean()]);
const safeParameterKey=z.string().min(1).max(100).regex(/^[A-Za-z][A-Za-z0-9_.-]*$/).refine(key=>!['__proto__','constructor','prototype'].includes(key));
const mediaRole=z.enum(['first_frame','last_frame','reference_image','reference_video','reference_audio']);

export const generationInputSchemaV2=z.object({
  projectId:uuid,
  modelId:uuid,
  modelVersion:version,
  providerVersion:version,
  outputKind:z.enum(['image','video']),
  mode:z.string().trim().min(1).max(80),
  prompt:z.string().trim().min(1).max(7000),
  parameters:z.record(safeParameterKey,scalar),
  media:z.array(z.object({assetId:uuid,role:mediaRole,refKey:uuid,alias:z.string().max(30).optional()}).strict()).max(12),
  referenceSelections:z.array(z.object({referenceId:objectId,assetId:uuid,refKey:uuid}).strict()).max(12),
}).strict().superRefine((input,ctx)=>{
  const keys=new Set<string>();
  for(const [index,item] of input.media.entries()){
    if(keys.has(item.refKey))ctx.addIssue({code:'custom',path:['media',index,'refKey'],message:'refKey 在 media 内必须唯一。'});
    keys.add(item.refKey);
  }
  const selections=new Set<string>();
  for(const [index,item] of input.referenceSelections.entries()){
    const identity=`${item.referenceId}:${item.assetId}:${item.refKey}`;
    if(selections.has(identity))ctx.addIssue({code:'custom',path:['referenceSelections',index],message:'设定选择不能重复。'});
    selections.add(identity);
    if(!input.media.some(media=>media.assetId===item.assetId&&media.refKey===item.refKey)){
      ctx.addIssue({code:'custom',path:['referenceSelections',index,'refKey'],message:'设定选择必须对应 media 中相同的 assetId 与 refKey。'});
    }
  }
});

export const preflightSchemaV2=z.object({
  inputHash:hash,
  dependencyHash:hash,
  estimateHash:hash,
  validUntil:instant,
  proof:z.string().min(1).max(2048),
}).strict();

const generationLookup=z.union([
  z.object({projectId:uuid,requestId:uuid,version}).strict(),
  z.object({projectId:uuid,jobId:uuid}).strict(),
]);
const generationState=z.enum(['pending_confirmation','active','succeeded','failed','cancelled','needs_attention','inactive']);

export const mcpInputSchemasV2:Record<McpV2ToolName,z.ZodType>={
  ...mcpInputSchemas,
  mcp_get_checkpoint_policy:z.strictObject({projectId:uuid,expectedRevision:revision.optional()}),
  mcp_put_interaction_package:z.strictObject({projectId:uuid,package:componentPackageSchema}),
  mcp_list_interaction_packages:z.strictObject({projectId:uuid,offset:z.number().int().nonnegative().optional(),limit:z.number().int().min(1).max(50).optional()}),
  mcp_get_interaction_package:z.strictObject({projectId:uuid,digest:hash}),
  mcp_list_achievements:z.object({projectId:uuid,expectedRevision:revision.optional(),...page}).strict(),
  mcp_list_achievement_components:z.object({projectId:uuid,expectedRevision:revision.optional(),...page}).strict(),
  mcp_get_achievement_component:z.object({projectId:uuid,componentId:objectId,expectedRevision:revision.optional()}).strict(),
  mcp_get_account:z.object({}).strict(),
  mcp_list_proposals:z.object({projectId:uuid.optional(),status:z.enum(['pending','approved','applied','rejected','cancelled','expired','stale','invalidated']).optional(),kind:z.enum(['create_project','edit_project','asset_edit','history','generation_submit','publish_version']).optional(),contractVersion:z.union([z.literal(1),z.literal(2)]).optional(),...page}).strict(),
  mcp_list_generation_models:z.object({projectId:uuid,outputKind:z.enum(['image','video']).optional(),source:z.enum(['builtin','personal']).optional(),availableOnly:z.boolean().optional(),...page}).strict(),
  mcp_estimate_generation:generationInputSchemaV2,
  mcp_prepare_generation:z.object({idempotencyKey:uuid,input:generationInputSchemaV2,expectedPreflight:preflightSchemaV2,retryOfJobId:uuid.optional()}).strict(),
  mcp_get_generation:generationLookup,
  mcp_list_generations:z.object({projectId:uuid,outputKind:z.enum(['image','video']).optional(),source:z.enum(['web','mcp','unknown']).optional(),state:generationState.optional(),requestId:uuid.optional(),...page}).strict(),
  mcp_cancel_generation:mcpInputSchemas.mcp_cancel_generation,
  mcp_retry_generation_ingest:mcpInputSchemas.mcp_retry_generation_ingest,
  mcp_get_workshop:z.object({projectId:uuid}).strict(),
  mcp_get_generation_model:z.object({projectId:uuid,modelId:uuid,expectedModelVersion:version.optional(),expectedProviderVersion:version.optional()}).strict(),
  mcp_revise_generation:z.object({idempotencyKey:uuid,projectId:uuid,requestId:uuid,baseVersion:version,input:generationInputSchemaV2,expectedPreflight:preflightSchemaV2}).strict(),
};

const warningSchema=z.object({code:z.string(),message:z.string(),sceneId:objectId.optional(),objectId:z.string().optional()}).strict();
const fieldIssueSchema=z.object({code:z.string(),severity:z.enum(['error','warning']),path:z.string(),message:z.string(),assetId:uuid.optional(),referenceId:objectId.optional()}).strict();
const metaSchema=z.object({apiVersion:z.literal(MCP_API_VERSION_V2),traceId:uuid}).strict();
const errorDetailIssue=z.union([fieldIssueSchema,z.object({proposalId:uuid,code:z.string(),message:z.string()}).strict()]);
const errorDetailsSchema=z.object({
  uses:z.array(z.object({label:z.string(),nodeId:objectId.optional(),clipId:objectId.optional(),componentId:objectId.optional(),trackId:objectId.optional(),startTime:z.number().nonnegative().optional(),duration:z.number().positive().optional(),rect:z.object({x:z.number(),y:z.number(),width:z.number(),height:z.number()}).strict().optional()}).strict()).optional(),
  issues:z.array(errorDetailIssue).optional(),
  projectId:uuid.optional(),modelId:uuid.optional(),assetId:uuid.optional(),requestId:uuid.optional(),jobId:uuid.optional(),proposalId:uuid.optional(),
  currentVersion:z.number().int().nonnegative().optional(),expectedVersion:z.number().int().nonnegative().optional(),
  reviewUrl:z.string().max(2048).optional(),historyUrl:z.string().max(2048).optional(),requiredApiVersion:z.literal('2').optional(),
}).strict();
export const mcpFailureSchemaV2=z.object({
  ok:z.literal(false),
  error:z.object({
    code:z.string().min(1).max(100),message:z.string().min(1).max(2000),retryable:z.boolean(),retryAfterMs:z.number().int().positive().optional(),
    nextAction:z.enum(['correct_input','refresh_model','reestimate','open_review','poll','retry_same_request','retry_ingest','open_workshop','reconnect','use_v2']).optional(),
    details:errorDetailsSchema.optional(),
  }).strict(),
  meta:metaSchema,
}).strict();

const success=<T extends z.ZodType>(data:T)=>z.object({ok:z.literal(true),data,warnings:z.array(warningSchema),meta:metaSchema}).strict();
const url=z.string().min(1).max(2048);
const nullableNumber=z.number().finite().nullable();
const point=z.object({x:z.number().finite(),y:z.number().finite()}).strict();
const rectView=z.object({x:z.number().finite(),y:z.number().finite(),width:z.number().finite(),height:z.number().finite()}).strict();
const projectSummary=z.object({id:uuid,title:z.string(),revision,ratio:z.enum(['16:9','9:16','1:1']),language:z.string(),sceneCount:z.number().int().nonnegative(),assetCount:z.number().int().nonnegative(),createdAt:instant,updatedAt:instant,webUrl:url}).strict();
const sceneSummary=z.object({gameplayMode:z.enum(['native','external']),id:objectId,title:z.string(),kind:z.enum(['start','scene','end']),position:point,duration:z.number().nonnegative(),mediaCount:z.number().int().nonnegative(),interactionCount:z.number().int().nonnegative()}).strict();
const assetSummary=z.object({id:uuid,name:z.string(),type:z.enum(['image','video','audio']),status:z.enum(['pending','processing','ready','failed']),origin:z.enum(['upload','generated','imported','unknown']),generation:z.object({jobId:uuid,requestId:uuid,requestVersion:version}).strict().nullable(),duration:nullableNumber,width:nullableNumber,height:nullableNumber,mime:z.string().nullable(),hasAudio:z.boolean().nullable(),assetVersion:hash,contentHash:hash.nullable(),webUrl:url}).strict();
const referenceSummary=z.object({id:objectId,category:z.enum(['person','scene','voice','prop','other']),name:z.string(),description:z.string(),assetIds:z.array(uuid),schemaVersion:z.number().int().positive(),legacy:z.boolean(),editable:z.boolean()}).strict();
const fileAccess=z.object({url,method:z.literal('GET'),auth:z.literal('mcp_bearer'),expiresAt:instant.nullable(),mime:z.string(),bytes:z.number().int().nonnegative(),sha256:hash,rangeSupported:z.boolean()}).strict();
const projectIssue=z.object({code:z.string(),severity:z.enum(['error','warning']),message:z.string(),nodeId:objectId.optional(),clipId:objectId.optional(),sceneId:objectId.optional(),objectId:z.string().optional(),webUrl:url.optional()}).strict();
const change=z.object({kind:z.string(),objectType:z.string(),objectId:z.string().optional(),description:z.string()}).strict();
const proposalStatus=z.enum(['pending','approved','applied','rejected','cancelled','expired','stale','invalidated']);
const generationApplyResult=z.object({kind:z.literal('generation_submit'),projectId:uuid,requestId:uuid,requestVersion:version,jobId:uuid,jobStatus:z.string(),historyUrl:url}).strict();
const createProjectResult=z.object({kind:z.literal('create_project'),projectId:uuid,revision,webUrl:url}).strict();
const editResult=z.object({kind:z.enum(['edit_project','history']),projectId:uuid,commandId:uuid,revision,affectedSceneIds:z.array(objectId),idMap:z.record(z.string(),z.string())}).strict();
const assetEditResult=z.object({kind:z.literal('asset_edit'),projectId:uuid,assetId:uuid,assetVersion:hash,archived:z.boolean()}).strict();
const publishResult=z.object({kind:z.literal('publish_version'),projectId:uuid,versionId:uuid,buildGeneration:z.number().int().nonnegative(),status:z.literal('building')}).strict();
const applyResult=z.union([createProjectResult,editResult,assetEditResult,generationApplyResult,publishResult]);
const genericProposal=z.object({id:uuid,contractVersion:z.union([z.literal(1),z.literal(2)]),kind:z.enum(['create_project','edit_project','asset_edit','history','generation_submit','publish_version']),projectId:uuid.nullable(),status:proposalStatus,baseRevision:revision.nullable(),payloadHash:hash,summary:z.string(),changes:z.array(change),idMap:z.record(z.string(),z.string()),validation:z.object({canApprove:z.boolean(),canApply:z.boolean(),issues:z.array(projectIssue)}).strict(),approval:z.object({approvedAt:instant,payloadHash:hash}).strict().nullable(),reviewUrl:url,expiresAt:instant,result:applyResult.nullable(),reason:z.object({code:z.string(),message:z.string()}).strict().nullable(),createdAt:instant}).strict();
const resultIdentity=z.union([
  createProjectResult,editResult,assetEditResult,publishResult,
  z.object({kind:z.literal('generation_submit'),projectId:uuid,requestId:uuid,requestVersion:version,jobId:uuid,jobStatus:z.string()}).strict(),
]);
const proposalSummary=z.object({id:uuid,contractVersion:z.union([z.literal(1),z.literal(2)]),kind:z.enum(['create_project','edit_project','asset_edit','history','generation_submit','publish_version']),projectId:uuid.nullable(),status:proposalStatus,summary:z.string(),createdAt:instant,expiresAt:instant,reviewUrl:url,generation:z.object({requestId:uuid,version}).strict().nullable(),result:resultIdentity.nullable()}).strict();
const versionSummary=z.object({id:uuid,number:z.number().int().positive(),sourceRevision:revision,status:z.enum(['pending','building','ready','failed']),buildGeneration:z.number().int().nonnegative(),createdAt:instant,errorCode:z.string().nullable(),publicUrl:url.nullable()}).strict();

const runtimeSchema=z.object({imageEnabled:z.boolean(),videoEnabled:z.boolean(),workerOnline:z.boolean(),emergencyStopped:z.boolean(),maxConcurrent:z.number().int().nonnegative(),activeJobCount:z.number().int().nonnegative(),availableSlots:z.number().int().nonnegative()}).strict();
const workshopData=z.object({
  projectId:uuid,projectRevision:revision,observedAt:instant,runtime:runtimeSchema,
  modelSummary:z.object({image:z.object({availableCount:z.number().int().nonnegative(),defaultModelId:uuid.nullable()}).strict(),video:z.object({availableCount:z.number().int().nonnegative(),defaultModelId:uuid.nullable()}).strict()}).strict(),
  counts:z.record(generationState,z.number().int().nonnegative()),
  links:z.object({workshop:z.string().max(2048),history:z.string().max(2048),assets:z.string().max(2048),models:z.string().max(2048)}).strict(),
}).strict();
const modelStatus=z.object({available:z.boolean(),code:z.string(),reason:z.string()}).strict();
const modelSummary=z.object({modelId:uuid,name:z.string(),modelVersion:version,providerVersion:version,outputKind:z.enum(['image','video']),source:z.enum(['builtin','personal']),consumptionMode:z.enum(['estimate_only','none']),isDefault:z.boolean(),status:modelStatus}).strict();
const condition=z.object({field:z.string().regex(/^(mode|params\.[A-Za-z][A-Za-z0-9_.-]*)$/),equals:scalar}).strict();
const parameterDefinition=z.object({key:safeParameterKey,label:z.string(),type:z.enum(['text','boolean','integer','number','enum']),default:scalar.optional(),required:z.boolean(),options:z.array(scalar).optional(),min:z.number().finite().optional(),max:z.number().finite().optional(),visibleWhen:condition.optional(),requiredWhen:condition.optional(),fixedWhen:z.object({when:condition,value:scalar}).strict().optional()}).strict();
const roleLimit=z.object({role:mediaRole,min:z.number().int().nonnegative(),max:z.number().int().nonnegative(),maxBytes:z.number().int().nonnegative(),mimeTypes:z.array(z.string()),minSeconds:z.number().nonnegative().optional(),maxSeconds:z.number().nonnegative().optional(),totalSeconds:z.number().nonnegative().optional(),minDimension:z.number().int().nonnegative().optional(),maxDimension:z.number().int().nonnegative().optional(),minRatio:z.number().positive().optional(),maxRatio:z.number().positive().optional(),minFps:z.number().positive().optional(),maxFps:z.number().positive().optional(),videoCodecs:z.array(z.string()).optional(),audioCodecs:z.array(z.string()).optional()}).strict();
const capability=z.object({version:z.union([z.literal(1),z.literal(2)]),outputKind:z.enum(['image','video']),modes:z.array(z.object({id:z.string(),label:z.string(),minMedia:z.number().int().nonnegative(),roles:z.array(roleLimit)}).strict()),parameters:z.array(parameterDefinition),constraints:z.array(z.object({all:z.array(condition),message:z.string()}).strict()),limits:z.object({promptCharacters:z.literal(7000),mediaInputs:z.literal(12),referenceSelections:z.literal(12),totalMediaBytes:z.literal(45000000),maxResultAssets:z.literal(1)}).strict()}).strict();
const consumption=z.union([
  z.object({mode:z.literal('estimate_only'),status:z.literal('ready'),currency:z.literal('CNY'),exactMicroYuan:z.number().int().nonnegative(),breakdown:z.record(z.string(),z.number().int().nonnegative()),ruleVersion:z.string(),basis:z.record(z.string(),z.union([z.string(),z.number().finite()])),expiresAt:instant,notice:z.string()}).strict(),
  z.object({mode:z.literal('none'),status:z.literal('not_applicable'),notice:z.literal('个人供应商可能收费，本产品不提供费用预估或扣费。')}).strict(),
]);
const generationProposal=z.object({id:uuid,contractVersion:z.literal(2),kind:z.literal('generation_submit'),projectId:uuid,status:proposalStatus,payloadHash:hash,summary:z.string(),generation:z.object({requestId:uuid,version,inputHash:hash,dependencyHash:hash,estimateHash:hash}).strict(),validation:z.object({canApprove:z.boolean(),canApply:z.boolean(),issues:z.array(fieldIssueSchema)}).strict(),approval:z.object({approvedAt:instant,payloadHash:hash}).strict().nullable(),expiresAt:instant,reviewUrl:z.string().max(2048),result:generationApplyResult.nullable()}).strict();
const prepared=z.object({projectId:uuid,requestId:uuid,version,messageId:uuid,requestStatus:z.literal('pending'),inputHash:hash,dependencyHash:hash,consumption,proposal:generationProposal,providerCallStarted:z.literal(false),historyUrl:z.string().max(2048)}).strict();
const estimate=z.object({projectId:uuid,normalizedInput:generationInputSchemaV2.nullable(),canPrepare:z.boolean(),preflight:preflightSchemaV2.nullable(),consumption:consumption.nullable(),issues:z.array(fieldIssueSchema),providerCallStarted:z.literal(false)}).strict();
const requestStatus=z.enum(['pending','submitted','cancelled','superseded','expired']);
const jobStatus=z.enum(['queued','preparing','submitting','submit_unknown','running','ingesting','succeeded','failed','cancel_requested','cancelled','unknown']);
const allowedAction=z.object({allowed:z.boolean(),reasonCode:z.string().nullable(),reason:z.string().nullable()}).strict().superRefine((value,ctx)=>{if((value.reasonCode===null)!==(value.reason===null))ctx.addIssue({code:'custom',message:'reasonCode 与 reason 必须同时为空或同时存在。'});});
const resultAsset=z.object({assetId:uuid,type:z.enum(['image','video']),name:z.string(),status:z.literal('ready'),contentHash:hash,assetVersion:hash,mime:z.string(),bytes:z.number().int().nonnegative(),duration:z.number().nonnegative().nullable(),width:z.number().int().nonnegative(),height:z.number().int().nonnegative(),hasAudio:z.boolean().nullable()}).strict();
const generationView=z.object({
  projectId:uuid,requestId:uuid,version,latestVersion:version,messageId:uuid,requestStatus,state:generationState,source:z.enum(['web','mcp','unknown']),originTool:z.string().nullable(),retryOfJobId:uuid.nullable(),
  input:generationInputSchemaV2.nullable(),legacy:z.boolean(),inputHash:hash.nullable(),consumption:consumption.nullable(),proposalId:uuid.nullable(),proposalStatus:proposalStatus.nullable(),
  job:z.object({id:uuid,status:jobStatus,error:z.object({code:z.string(),message:z.string()}).strict().nullable(),createdAt:instant,updatedAt:instant,completedAt:instant.nullable()}).strict().nullable(),
  actions:z.object({revise:allowedAction,cancelRequest:allowedAction,cancelJob:allowedAction,retryIngest:allowedAction,regenerate:allowedAction,adopt:allowedAction}).strict(),
  results:z.array(resultAsset).max(1),issues:z.array(fieldIssueSchema),nextAction:z.enum(['open_review','apply_proposal','poll','retry_ingest','prepare_regeneration','inspect_result','open_workshop','none']),reviewUrl:z.string().max(2048).nullable(),historyUrl:z.string().max(2048),pollAfterMs:z.number().int().positive().nullable(),
}).strict();
const generationSummary=z.object({requestId:uuid,version,latestVersion:version,outputKind:z.enum(['image','video']),source:z.enum(['web','mcp','unknown']),requestStatus,state:generationState,jobId:uuid.nullable(),jobStatus:jobStatus.nullable(),proposalId:uuid.nullable(),proposalStatus:proposalStatus.nullable(),summary:z.string().max(500),createdAt:instant,resultAssetIds:z.array(uuid).max(1),historyUrl:z.string().max(2048)}).strict();
const cancelGeneration=z.object({projectId:uuid,requestId:uuid,version,jobId:uuid.nullable(),status:z.literal('cancelled'),providerCancellationRequested:z.literal(false),newProviderCallStarted:z.literal(false)}).strict();
const retryGeneration=z.object({projectId:uuid,jobId:uuid,status:z.literal('ingesting'),reusedResult:z.literal(true),newProviderCallStarted:z.literal(false)}).strict();

const accountData=z.object({
  user:z.object({id:uuid,displayName:z.string()}).strict(),
  authorization:z.object({scope:z.literal('user'),projectAccess:z.literal('all_owned'),canCreateProject:z.boolean()}).strict(),
  capabilities:z.object({advanced:z.strictObject({temporal:z.object({version:z.literal(2),actions:z.array(z.string()),modes:z.array(z.string())}).passthrough(),components:z.strictObject({sdkMajor:z.literal(2),sceneModes:z.array(z.string()),switchOperation:z.string(),transfer:z.strictObject({method:z.literal('PUT'),path:z.string(),sha256Header:z.string(),maxBytes:z.number(),formats:z.array(z.string())}),presentations:z.array(z.string()),submit:z.string(),modes:z.array(z.string()),limits:z.record(z.string(),z.number()),simulation:z.literal('host-only')}),checkpoints:z.strictObject({version:z.literal(1),storage:z.literal('local'),simulation:z.literal('temporary')})}),activities:z.object({primitives:z.strictObject({version:z.literal(2),targets:z.array(z.string()),shapes:z.array(z.string()),states:z.array(z.string()),completion:z.array(z.string()),maxPoints:z.number()}).optional(),version:z.literal(1),actions:z.array(z.enum(actions)),maxTargets:z.number(),maxOptions:z.number(),maxText:z.number(),maxExits:z.number(),timeStep:z.number(),maxClicks:z.number()}).strict().optional(),enabledTools:z.array(z.enum(MCP_V2_TOOL_NAMES)),mediaInspectionKinds:z.array(z.enum(['image','video_frames','audio_excerpt'])),imageGeneration:z.boolean(),videoGeneration:z.boolean(),publish:z.boolean(),export:z.boolean(),apiVersions:z.array(z.enum(['1','2'])),activeApiVersion:z.literal('2'),gameCreation:z.object({achievements:z.object({read:z.boolean(),write:z.boolean(),components:z.boolean(),timelineClips:z.boolean(),maxDefinitions:z.number(),maxComponents:z.number(),maxLayers:z.number(),formulaMaxCharacters:z.number()}).strict(),interaction:z.object({styleFields:z.array(z.string()),temporalFields:z.array(z.string()),achievementEvents:z.array(z.string()),styleNullResets:z.boolean(),omittedFieldsPreserved:z.boolean()}).strict(),simulation:z.object({achievementAssertions:z.boolean(),stepChanges:z.boolean(),settlementDiagnostics:z.boolean(),visualValidation:z.boolean()}).strict()}).strict(),workshop:z.object({read:z.boolean(),reviseRequest:z.boolean(),explicitReferences:z.boolean(),batchWebApproval:z.boolean()}).strict()}).strict(),
  confirmationPolicy:z.object({projectCreation:z.literal('agent_managed'),projectEdit:z.literal('agent_managed'),assetEdit:z.literal('agent_managed'),history:z.literal('agent_managed'),generation:z.literal('agent_managed'),publish:z.literal('agent_managed'),generationBatchApproval:z.object({enabled:z.boolean(),maxItems:z.number().int().positive()}).strict()}).strict(),
  limits:z.object({jsonBytes:z.number().int().positive(),editOperations:z.number().int().positive(),compiledCommands:z.number().int().positive(),upload:z.object({maxBytes:z.number().int().positive(),maxSeconds:z.number().positive(),mimeTypes:z.array(z.string())}).strict(),inspection:z.object({maxFrames:z.number().int().positive(),maxDimension:z.number().int().positive(),maxBytes:z.number().int().positive()}).strict(),exportBytes:z.number().int().positive(),promptCharacters:z.number().int().positive(),mediaInputs:z.number().int().positive(),referenceSelections:z.number().int().positive(),referenceBytes:z.number().int().positive(),rateLimits:z.object({readPerMinute:z.number().int().positive(),writePerMinute:z.number().int().positive(),mediaPerMinute:z.number().int().positive(),mediaConcurrent:z.number().int().positive()}).strict()}).strict(),
}).strict();
const historySummary=z.object({canUndo:z.boolean(),canRedo:z.boolean(),undoCommandId:uuid.nullable(),redoCommandId:uuid.nullable()}).strict();
const projectData=z.union([
  z.object({project:projectSummary,achievements:z.object({version:z.literal(1),definitions:z.array(z.object({id:objectId,name:z.string(),min:z.number(),max:z.number(),initial:z.number(),target:z.number()}).strict()),components:z.array(z.object({id:objectId,name:z.string(),width:z.number(),height:z.number()}).strict())}).strict().nullable(),documentSchemaVersion:z.number().int().positive(),timelineSchemaVersion:z.number().int().positive(),history:historySummary,links:z.object({canvas:url,preview:url,workshop:url}).strict()}).strict(),
  z.object({projectId:uuid,revision,items:z.array(sceneSummary),nextCursor:z.string().nullable()}).strict(),
  z.object({projectId:uuid,revision,items:z.array(z.object({id:objectId,sourceSceneId:objectId,outputId:objectId,targetSceneId:objectId}).strict()),nextCursor:z.string().nullable()}).strict(),
  z.object({projectId:uuid,revision,items:z.array(z.object({commandId:uuid,action:z.string(),summary:z.string(),source:z.string(),createdAt:instant,revision}).strict()),nextCursor:z.string().nullable()}).strict(),
]);
const trackSummary=z.object({id:objectId,type:z.enum(['media','interaction','achievement']),mediaRole:z.enum(['main','overlay','audio']).optional(),name:z.string(),locked:z.boolean(),hidden:z.boolean(),muted:z.boolean()}).strict();
const outputSummary=z.object({id:objectId,label:z.string(),kind:z.enum(['default','activity','timeout']),clipId:objectId.optional(),targetSceneId:objectId.nullable()}).strict();
const mediaClip=z.object({id:objectId,trackId:objectId,type:z.enum(['video','image','audio']),assetId:uuid,startTime:z.number().nonnegative(),duration:z.number().nonnegative(),sourceStart:z.number().nonnegative(),playbackRate:z.number().positive(),volume:z.number().min(0).max(1),muted:z.boolean(),enabled:z.boolean(),hidden:z.boolean(),linkGroupId:z.string().optional(),unsupportedFieldsPresent:z.boolean()}).strict();
const achievementClip=z.object({id:objectId,trackId:objectId,type:z.literal('achievement'),componentId:objectId,startTime:z.number(),duration:z.number(),rect:rectView,rotation:z.number(),opacity:z.number(),enabled:z.boolean(),hidden:z.boolean()}).strict();
const interactionClip=z.object({activity:authorActivitySchema,authorAlias:z.string().optional(),timeoutEffects:achievementActionsSchema.shape.timeout.optional(),id:objectId,trackId:objectId,type:z.literal('interaction'),interactionId:objectId,label:z.string(),startTime:z.number().nonnegative(),duration:z.number().nonnegative(),rect:rectView,pauseOnShow:z.boolean().optional(),relatedMediaClipId:objectId.optional(),reviewRequired:z.boolean(),reviewFingerprint:hash,editable:z.boolean(),unsupportedFieldsPresent:z.boolean()}).strict();
const sceneData=z.union([
  z.object({projectId:uuid,revision,scene:sceneSummary,bodyTextExcerpt:z.string(),bodyTextLength:z.number().int().nonnegative(),tracks:z.array(trackSummary),outputs:z.array(outputSummary),webUrl:url}).strict(),
  z.object({projectId:uuid,revision,text:z.string(),offset:z.number().int().nonnegative(),nextOffset:z.number().int().nonnegative().nullable(),totalCharacters:z.number().int().nonnegative()}).strict(),
  z.object({projectId:uuid,revision,items:z.array(z.union([mediaClip,interactionClip,achievementClip])),nextCursor:z.string().nullable()}).strict(),
]);
const uploadData=z.object({uploadId:uuid,assetId:uuid,projectId:uuid,status:z.literal('pending'),upload:z.object({url,method:z.literal('PUT'),auth:z.literal('mcp_bearer'),contentType:z.string(),bytes:z.number().int().positive()}).strict(),statusTool:z.literal('mcp_get_upload')}).strict();
const uploadStatusData=z.object({uploadId:uuid,assetId:uuid,status:z.enum(['pending','processing','ready','failed']),bytesReceived:z.number().int().nonnegative(),canRetryUpload:z.boolean(),error:z.object({code:z.string(),message:z.string()}).strict().nullable(),asset:assetSummary,pollAfterMs:z.number().int().positive().nullable()}).strict();
const inspectionItem=z.object({kind:z.enum(['image','video_frame','audio_excerpt']),mime:z.string(),contentHash:hash,contentIndex:z.number().int().positive(),sourceTime:z.number().nonnegative().optional(),duration:z.number().positive().optional()}).strict();
const inspectionData=z.object({assetId:uuid,sourceContentHash:hash,items:z.array(inspectionItem),limitations:z.array(z.string())}).strict();
const proposalApplyData=z.object({proposalId:uuid,status:z.literal('applied'),result:applyResult}).strict();
const proposalCancelData=z.object({id:uuid,status:z.literal('cancelled')}).strict();
const validationData=z.object({projectId:uuid,revision,level:z.enum(['structure','publish']),passesRequestedCheck:z.boolean(),canPublish:z.boolean().nullable(),issues:z.array(projectIssue),coverage:z.object({kind:z.enum(['structure','publish']),qualityNotEvaluated:z.literal(true)}).strict(),previewUrl:url}).strict();
const simulationAchievementState=z.object({values:z.record(z.string(),z.number()),achieved:z.record(z.string(),z.boolean()),diagnostics:z.array(z.object({eventKey:z.string(),message:z.string()}).strict())}).strict();
const simulationData=z.object({projectId:uuid,revision,passed:z.boolean(),initialAchievements:simulationAchievementState,trace:z.array(z.object({index:z.number().int().nonnegative(),sceneId:objectId.nullable(),time:z.number().nonnegative(),activity:activityTraceSchema.optional(),event:z.enum(['activity','component','temporal','save','restore','advance','finish_scene']),nextSceneId:objectId.nullable(),achievements:z.object({before:simulationAchievementState,after:simulationAchievementState,changes:z.array(z.object({achievementId:objectId,before:z.number(),after:z.number(),achieved:z.boolean()}).strict())}).strict()}).strict()),final:z.object({sceneId:objectId.nullable(),status:z.enum(['playing','waiting','ended']),achievements:simulationAchievementState}).strict(),issues:z.array(projectIssue),coverage:z.object({testedOutputs:z.array(z.string()),untestedOutputs:z.array(z.string())}).strict(),limitations:z.array(z.string())}).strict();
const previewData=z.object({projectId:uuid,revision,mode:z.enum(['project','scene','interaction']),url,authentication:z.literal('web_session'),snapshot:z.literal(false)}).strict();
const freezeData=z.object({projectId:uuid,version:versionSummary}).strict();
const versionData=z.object({projectId:uuid,version:versionSummary,snapshotHash:hash,assetCount:z.number().int().nonnegative(),build:z.object({generation:z.number().int().positive(),status:z.string(),errorCode:z.string().nullable(),canRetry:z.boolean()}).strict().nullable(),readiness:z.object({ready:z.boolean(),issues:z.array(projectIssue)}).strict(),pollAfterMs:z.number().int().positive().nullable(),delivery:z.object({deliveryState:z.enum(['frozen_private','build_queued','building','ready','failed']),nextAction:z.enum(['poll','review_build_failure','none'])}).strict()}).strict();
const exportData=z.object({exportId:uuid,projectId:uuid,sourceRevision:revision,format:z.literal(projectArchiveFormat),download:fileAccess,expiresAt:instant,bytes:z.number().int().nonnegative(),sha256:hash}).strict();

const schemas:Partial<Record<McpV2ToolName,z.ZodType>>={};
const achievementUse=z.object({label:z.string(),nodeId:objectId.optional(),clipId:objectId.optional(),componentId:objectId.optional(),trackId:objectId.optional(),startTime:z.number().nonnegative().optional(),duration:z.number().positive().optional(),rect:z.object({x:z.number(),y:z.number(),width:z.number(),height:z.number()}).strict().optional()}).strict();
const packageInfo=z.strictObject({digest:hash,manifest:componentManifestSchema});
schemas.mcp_put_interaction_package=success(packageInfo);
schemas.mcp_list_interaction_packages=success(z.strictObject({items:z.array(packageInfo),nextOffset:z.number().int().nullable()}));
schemas.mcp_get_interaction_package=success(componentPackageSchema);
schemas.mcp_get_checkpoint_policy=success(z.strictObject({projectId:uuid,revision,policy:checkpointPolicySchema}));
schemas.mcp_list_achievements=success(z.object({projectId:uuid,revision,items:z.array(z.object({definition:achievementDefinitionSchema,referenceCount:z.number().int().nonnegative(),uses:z.array(achievementUse)}).strict()),nextCursor:z.string().nullable()}).strict());
schemas.mcp_list_achievement_components=success(z.object({projectId:uuid,revision,items:z.array(z.object({id:objectId,name:z.string(),width:z.number(),height:z.number(),achievementIds:z.array(objectId),referenceCount:z.number().int().nonnegative()}).strict()),nextCursor:z.string().nullable()}).strict());
schemas.mcp_get_achievement_component=success(z.object({projectId:uuid,revision,component:achievementComponentSchema,achievementIds:z.array(objectId),assetIds:z.array(uuid),uses:z.array(achievementUse)}).strict());
schemas.mcp_get_account=success(accountData);
schemas.mcp_list_projects=success(z.object({items:z.array(projectSummary),nextCursor:z.string().nullable()}).strict());
schemas.mcp_get_project=success(projectData);
schemas.mcp_get_scene=success(sceneData);
schemas.mcp_list_assets=success(z.object({projectId:uuid,items:z.array(assetSummary),nextCursor:z.string().nullable()}).strict());
schemas.mcp_get_asset=success(z.object({asset:assetSummary,usage:z.object({draft:z.array(z.object({kind:z.enum(['clip','interaction-background','reference']),nodeId:objectId.optional(),clipId:objectId.optional(),referenceId:objectId.optional(),label:z.string()}).strict()),publishedVersions:z.number().int().nonnegative(),generatedJobs:z.number().int().nonnegative(),generationReferences:z.number().int().nonnegative(),historyCommands:z.number().int().nonnegative()}).strict(),download:fileAccess.nullable()}).strict());
schemas.mcp_list_references=success(z.object({projectId:uuid,revision,items:z.array(referenceSummary),nextCursor:z.string().nullable()}).strict());
schemas.mcp_create_upload=success(uploadData);
schemas.mcp_get_upload=success(uploadStatusData);
schemas.mcp_inspect_asset=success(inspectionData);
schemas.mcp_create_project_proposal=success(genericProposal);
schemas.mcp_create_edit_proposal=success(genericProposal);
schemas.mcp_create_asset_proposal=success(genericProposal);
schemas.mcp_create_history_proposal=success(genericProposal);
schemas.mcp_get_proposal=success(z.union([genericProposal,generationProposal]));
schemas.mcp_list_proposals=success(z.object({items:z.array(proposalSummary),nextCursor:z.string().nullable()}).strict());
schemas.mcp_apply_proposal=success(proposalApplyData);
schemas.mcp_cancel_proposal=success(proposalCancelData);
schemas.mcp_get_workshop=success(workshopData);
schemas.mcp_list_generation_models=success(z.object({projectId:uuid,catalogFingerprint:hash,items:z.array(modelSummary),nextCursor:z.string().nullable()}).strict());
schemas.mcp_get_generation_model=success(z.object({projectId:uuid,model:modelSummary,capability}).strict());
schemas.mcp_estimate_generation=success(estimate);
schemas.mcp_prepare_generation=success(prepared);
schemas.mcp_revise_generation=success(prepared.extend({supersededVersion:version,supersededProposalId:uuid.nullable()}).strict());
schemas.mcp_get_generation=success(generationView);
schemas.mcp_list_generations=success(z.object({projectId:uuid,items:z.array(generationSummary),nextCursor:z.string().nullable()}).strict());
schemas.mcp_cancel_generation=success(cancelGeneration);
schemas.mcp_retry_generation_ingest=success(retryGeneration);
schemas.mcp_validate_project=success(validationData);
schemas.mcp_simulate_playthrough=success(simulationData);
schemas.mcp_get_preview=success(previewData);
schemas.mcp_freeze_version=success(freezeData);
schemas.mcp_list_versions=success(z.object({projectId:uuid,items:z.array(versionSummary),nextCursor:z.string().nullable()}).strict());
schemas.mcp_get_version=success(versionData);
schemas.mcp_create_publication_proposal=success(genericProposal);
schemas.mcp_export_project=success(exportData);

export const mcpOutputSchemasV2=schemas as Record<McpV2ToolName,z.ZodType>;
export const readOnlyToolsV2=new Set<McpV2ToolName>([
  'mcp_get_checkpoint_policy','mcp_list_interaction_packages','mcp_get_interaction_package','mcp_list_achievements','mcp_list_achievement_components','mcp_get_achievement_component','mcp_get_account','mcp_list_projects','mcp_get_project','mcp_get_scene','mcp_list_assets','mcp_get_asset','mcp_list_references','mcp_get_upload','mcp_list_generation_models','mcp_estimate_generation','mcp_get_generation','mcp_list_generations','mcp_validate_project','mcp_simulate_playthrough','mcp_get_preview','mcp_list_versions','mcp_get_version','mcp_get_workshop','mcp_get_generation_model',
]);

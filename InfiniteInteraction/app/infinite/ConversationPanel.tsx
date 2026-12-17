'use client';
import { Notice } from '@/app/_components/ui/surface';
import { StatusBadge } from '@/app/_components/ui/surface';
import { Button } from '@/app/_components/ui/button';
import { FormField } from '@/app/_components/ui/surface';
import { Select, Input, Checkbox } from '@/app/_components/ui/input';
import {consumptionNote,type ConsumptionMode} from '../../shared/generic/consumption';
import {genericErrorMessages} from '../../shared/generic/errors';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Film,ImageIcon,Sparkles,FilterX,WandSparkles,Focus,Sun} from 'lucide-react';
import {needsReplacementReview} from '../../shared/replacement-impact';
import {defaultVideoComposerDraft,type VideoComposerDraft,type VideoInput,type VideoMedia} from '../../shared/video-generation';
import type {ImageSnapshot} from '../../shared/image-generation';
import type {ReferenceSnapshotItem} from '../../shared/generation-reference-snapshot';
import type {Reference} from '../../shared/references';
import {api} from './client';
import WorkshopDetail from './WorkshopDetail';
import WorkshopGallery,{type GalleryItem} from './WorkshopGallery';
import {requestedRatio} from './workshop-layout';
import {composerInput,type ComposerValue} from './VideoComposer';
import {imageComposerInput} from './ImageComposer';
import GenericComposer,{genericComposerInput} from './GenericComposer';
import type {GenericInput} from '../../shared/generic/contracts';

type Message={id:string;clientMessageId:string;sequence:number;role:'user'|'assistant';text:string;createdAt:string};
type Conversation={projectId:string;messages:Message[]};
type VideoCardInput={prompt:string;duration:number;resolution:'768P'|'2K';ratio:string;referenceAssetId?:string|null;schemaVersion?:2;mode?:VideoInput['mode'];media?:VideoMedia[];referenceSnapshot?:ReferenceSnapshotItem[];outputKind?:never};
type GenericCard=GenericInput&{referenceSnapshot?:ReferenceSnapshotItem[]};
type CardInput=VideoCardInput|ImageSnapshot|GenericCard;
const isGenericCard=(input:CardInput):input is GenericCard=>input.schemaVersion===3;
const editableGeneric=(input:GenericCard):GenericInput=>({schemaVersion:3,modelId:input.modelId,outputKind:input.outputKind,mode:input.mode,prompt:input.prompt,parameters:input.parameters,media:input.media.map(({assetId,role,refKey,alias})=>({assetId,role,refKey,...(alias?{alias}:{})})),referenceSelections:input.referenceSelections});
const inputSummary=(input:CardInput)=>isGenericCard(input)?`${input.outputKind==='image'?'图片':'视频'} · ${input.mode} · ${Object.entries(input.parameters).map(([k,v])=>`${k}: ${v}`).join(' / ')}`:isImage(input)?`图片 · ${input.mode} · ${input.resolution}`:`${input.duration} 秒 · ${input.resolution} · ${effectiveRatioLabel(input)} · MiniMax-H3 · 视频配置`;
type RequestCard={id:string;version:number;messageId:string;status:string;input:CardInput;context:{sourceRevision:number;target:{kind:string;sceneId?:string;clipId?:string};retryOfJobId?:string};estimate:{mode?:ConsumptionMode;status:string;reason?:string;maxChargeCents?:number;exactMilliYuan?:number;exactMicroYuan?:number;currency?:string;expiresAt?:string;breakdown?:{outputCents:number;inputVideoCents:number;extraImageCents:number}};connectionId:string;connectionVersion:number};
type GenerationJob={estimate?:{mode?:ConsumptionMode;exactMicroYuan?:number};id:string;requestId:string;requestVersion:number;status:string;reservedCents:number;settledCents?:number;releasedCents?:number;accountingBasis?:'provider_receipt'|'approved_ceiling'|null;connectionId:string;connectionVersion?:number;resultAssetId:string|null;resultDuration?:number|null;input?:CardInput;context?:{target:{kind:string;sceneId?:string;clipId?:string};retryOfJobId?:string};reportedUsageSeconds?:number|null;reportedDuration?:number|null;lastErrorCode?:string|null;accountingFinalized?:boolean;createdAt:string};
type AdoptionScene={id:string;title:string;endTime:number};
type SourceScene={id:string;title:string;clipIds:string[];media?:Array<{id:string;name:string;assetId?:string}>};
type ReplacementTarget={sceneId:string;sceneTitle:string;clipId:string;clipName:string;duration:number;startTime:number;expectedClip:Record<string,unknown>;expectedTimeline:Record<string,unknown>;interactionWindows?:Array<{id:string;label:string;startTime:number;duration:number;activity?:import('../../shared/replacement-impact').ReplacementInteractionSpan['activity'];relatedMediaClipId?:string}>};
const isImage=(input:CardInput):input is ImageSnapshot=>input.outputKind==='image';
const referenceMedia=(input:CardInput):Array<{assetId:string;role:string;refKey:string;alias?:string}>=>isGenericCard(input)?input.media:isImage(input)?input.imageReferences.map((item,i)=>({assetId:item.assetId,role:'reference_image',refKey:String(i)})):input.media??(input.referenceAssetId?[{assetId:input.referenceAssetId,role:'first_frame',refKey:'first'}]:[]);
const generationInput=(value:ComposerValue)=>value.composer.generic?genericComposerInput(value):value.composer.outputKind==='image'?{outputKind:'image',...imageComposerInput(value),referenceSelections:value.composer.image.mode==='reference'?value.composer.image.referenceSelections.filter(item=>value.composer.image.referenceAssetIds.includes(item.assetId)):[]}: {...composerInput(value),referenceSelections:value.composer.inputs[value.composer.mode].referenceSelections.filter(item=>value.composer.inputs[value.composer.mode].media.some(media=>media.assetId===item.assetId&&media.refKey===item.refKey))};
const clearSubmittedMedia=(composer:VideoComposerDraft):VideoComposerDraft=>{
  if(composer.generic)return {...composer,generic:{...composer.generic,media:[],referenceSelections:[]}};
  if(composer.outputKind==='image')return {...composer,image:{...composer.image,referenceAssetIds:[],referenceSelections:[]}};
  const active=composer.inputs[composer.mode];
  return {...composer,inputs:{...composer.inputs,[composer.mode]:{...active,media:[],referenceSelections:[]}}};
};
const estimateNote=(card:RequestCard)=>{
 if(card.estimate.mode==='none')return '确认后才创建任务。';
 if(card.estimate.mode==='estimate_only')return new Date(card.estimate.expiresAt??0).getTime()<=Date.now()?'此请求卡的估价已过期；请修改并保存请求卡，取得新估价后再确认。':consumptionNote(card.estimate);
 return '请修改并保存旧请求卡，再按新的费用规则确认。';
};
const requestStatusNote=(card:RequestCard)=>card.status==='pending'?estimateNote(card):card.status==='submitted'&&card.estimate.mode==='none'?'任务已创建。':card.status==='submitted'&&card.estimate.mode==='estimate_only'?`任务已创建；${consumptionNote(card.estimate)}`:card.status==='submitted'?`任务已创建；内部额度上限 ¥${((card.estimate.maxChargeCents??0)/100).toFixed(2)}，实际结算见任务历史。`:card.status==='cancelled'?'此旧版请求已取消，没有创建新任务。':card.status==='superseded'?'此旧版请求已被新请求替代。':'此旧版请求已失效，请从输入框重新生成。';
const jobStatus=(status:string)=>({queued:'排队中',preparing:'提交前检查',submitting:'提交中',submit_unknown:'提交结果待核实',running:'生成中',ingesting:'结果入库中',succeeded:'可预览',failed:'失败',cancel_requested:'取消待确认',cancelled:'已取消'} as Record<string,string>)[status]??status;
const accountingNote=(job:GenerationJob)=>job.estimate?.mode==='none'?'':job.estimate?.mode==='estimate_only'?consumptionNote(job.estimate):job.accountingFinalized?`内部额度已结算 ¥${((job.settledCents??0)/100).toFixed(2)}、已释放 ¥${((job.releasedCents??0)/100).toFixed(2)}；${job.accountingBasis==='approved_ceiling'?'按已批准报价上限记账，非供应商实际扣费。':job.accountingBasis==='provider_receipt'?'已录入供应商账单证据。':'未提交任务的额度已处理。'}`:job.status==='submit_unknown'?'额度仍预留待核对提交状态':job.status==='succeeded'?'额度仍预留待部署维护者处理':['failed','cancelled'].includes(job.status)?'额度仍预留待核对供应商账单':'额度仍预留，任务尚未结算';
const effectiveRatioLabel=(input:VideoCardInput)=>input.mode==='frames'||input.referenceAssetId?'自适应画幅（由首帧决定）':input.ratio;
const jobProgressNote=(status:string)=>status==='ingesting'
  ?'供应商已返回生成结果，正在核验并保存到项目素材库；入库重试不会再次生成。'
  :status==='cancel_requested'
    ?'取消请求已发出，仍需等待供应商确认最终结果。'
    :['submitting','running'].includes(status)
      ?'当前协议未提供运行中取消；提交后不能承诺停止，请等待最终结果。'
      :null;

export function ResultUsage({assetId,scenes,references}:{assetId:string;scenes:SourceScene[];references:Reference[]}){
  const uses=[...scenes.flatMap(scene=>(scene.media??[]).filter(clip=>clip.assetId===assetId).map(clip=>`${scene.title} / ${clip.name}`)),...references.filter(reference=>reference.assetIds.includes(assetId)).map(reference=>`设定：${reference.name}`)];
  return <p className="conversation-result-usage">{uses.length?`当前使用：${uses.join('；')}`:'当前未用于场景或设定，结果仍保留在素材库。'}</p>;
}

function statusTone(status:string){return status==='succeeded'?'success':status==='failed'?'danger':status==='submit_unknown'?'warning':['queued','preparing','running','ingesting','submitting'].includes(status)?'accent':'neutral';}

export default function ConversationPanel({projectId,mode,onError,focusJob,adoptionScenes=[],sourceScenes=[],replacementTargets=[],referenceImages=[],references=[],onAdopt,onReplace,onOpenResultAsset,onSaveAsReference,onOpenSourceScene,onSwitchToGenerate}:{projectId:string;mode:'generate'|'history';onError:(message:string)=>void;focusJob?:{id:string;nonce:number}|null;adoptionScenes?:AdoptionScene[];sourceScenes?:SourceScene[];replacementTargets?:ReplacementTarget[];referenceImages?:Array<{id:string;name:string}>;references?:Reference[];onAdopt?:(jobId:string,sceneId:string,startTime:number)=>Promise<boolean>;onReplace?:(jobId:string,target:ReplacementTarget,shorterPolicy:'reject'|'shorten')=>Promise<boolean>;onOpenResultAsset?:(assetId:string)=>void;onSaveAsReference?:(assetId:string)=>Promise<void>;onOpenSourceScene?:(sceneId:string)=>void;onSwitchToGenerate?:()=>void}){
  const [conversation,setConversation]=useState<Conversation|null>(null),[cards,setCards]=useState<RequestCard[]>([]),[jobs,setJobs]=useState<GenerationJob[]>([]),[historyFilter,setHistoryFilter]=useState<'all'|'active'|'failed'|'succeeded'|'cancelled'>('all'),[kindFilter,setKindFilter]=useState<'all'|'image'|'video'>('all'),[adoption,setAdoption]=useState<{jobId:string;sceneId:string;startTime:number}|null>(null),[replacement,setReplacement]=useState<{jobId:string;target:ReplacementTarget;shorterPolicy:'reject'|'shorten'}|null>(null),[text,setText]=useState(''),[composer,setComposer]=useState<VideoComposerDraft>(defaultVideoComposerDraft),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
  const sendRequest=useRef<{id:string;hash:string;startCommandId:string;generation:Record<string,unknown>}|null>(null),cancelJobCommand=useRef<{key:string;commandId:string}|null>(null),retryIngestCommand=useRef<{key:string;commandId:string}|null>(null),retryCommand=useRef<{jobId:string;clientMessageId:string;requestId:string;requestCommandId:string;startCommandId:string}|null>(null);
  const submitting=useRef(false);
  const contentRef=useRef<HTMLDivElement>(null),focusedJob=useRef<number|null>(null);
  const [selectedId,setSelectedId]=useState<string|null>(null),[sizes,setSizes]=useState<Record<string,{width:number;height:number}>>({});
  const detailTrigger=useRef<HTMLButtonElement|null>(null),activeProject=useRef(projectId),attemptedAssets=useRef('');
  useEffect(()=>{activeProject.current=projectId;return()=>{activeProject.current='';};},[projectId]);
  const rememberSize=useCallback((id:string,width:number,height:number)=>{if(width>0&&height>0)setSizes(current=>current[id]?.width===width&&current[id]?.height===height?current:{...current,[id]:{width,height}});},[]);
  const resultIds=jobs.map(job=>job.resultAssetId).filter(Boolean).sort().join(',');
  useEffect(()=>{const key=`${projectId}:${resultIds}`;if(attemptedAssets.current===key)return;attemptedAssets.current=key;let current=true;void api<{assets:Array<{id:string;metadata?:{width?:number;height?:number}}> }>(`/api/projects/${projectId}/assets`).then(data=>{if(current)for(const asset of data.assets??[])if(asset.metadata?.width&&asset.metadata.height)rememberSize(asset.id,asset.metadata.width,asset.metadata.height);}).catch(()=>{});return()=>{current=false;};},[projectId,resultIds,rememberSize]);
  const ratioFor=(assetId:string|null|undefined,input:CardInput|undefined)=>{const size=assetId?sizes[assetId]:undefined;if(size)return size.width/size.height;const requested=requestedRatio(input);if(requested!==1)return requested;const first=input&&isGenericCard(input)?input.media.find(m=>m.role==='first_frame'):undefined;const frame=first?sizes[first.assetId]:undefined;return frame?frame.width/frame.height:requested;};
  const changeDraft=(value:ComposerValue)=>{
    setText(value.prompt);setComposer(value.composer);sendRequest.current=null;
  };
  const loadJobs=useCallback(async()=>{const data=await api<GenerationJob[]>(`/api/projects/${projectId}/generation-jobs`);if(activeProject.current===projectId)setJobs(data);},[projectId]);
  const [historyError,setHistoryError]=useState('');
  const load=useCallback(async()=>{setLoading(true);try{
    const [data,requests,loadedJobs]=await Promise.all([api<Conversation>(`/api/projects/${projectId}/conversation`),api<RequestCard[]>(`/api/projects/${projectId}/generation-requests`),api<GenerationJob[]>(`/api/projects/${projectId}/generation-jobs`)]);
    if(activeProject.current!==projectId)return;setHistoryError('');setConversation(data);setCards(requests);setJobs(loadedJobs);
  }catch(error){if(activeProject.current===projectId){const message=error instanceof Error?error.message:'对话载入失败。';setHistoryError(message);onError(message);}}finally{if(activeProject.current===projectId)setLoading(false);}},[projectId,onError]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>{const timer=window.setInterval(()=>{void loadJobs().catch(()=>{});},5000);return()=>window.clearInterval(timer);},[loadJobs]);
  const send=async()=>{
    const value=text.trim();if(!value||busy||submitting.current)return;
    const generation=generationInput({prompt:value,composer}),connectionId=composer.generic?null:composer.outputKind==='image'?composer.image.connectionId:composer.connectionId,target={kind:'project'} as const,hash=JSON.stringify({generation,connectionId,target});
    if(!sendRequest.current||sendRequest.current.hash!==hash)sendRequest.current={id:crypto.randomUUID(),hash,startCommandId:crypto.randomUUID(),generation:{commandId:crypto.randomUUID(),requestId:crypto.randomUUID(),baseVersion:0,...generation,...(connectionId?{connectionId}:{}),target}};
    submitting.current=true;setBusy(true);onError('');
    try{
      const pending=sendRequest.current;
      const submittedComposer=composer;
      await api(`/api/projects/${projectId}/conversation/messages`,{method:'POST',body:JSON.stringify({clientMessageId:pending.id,text:value,startCommandId:pending.startCommandId,generation:pending.generation})});
      sendRequest.current=null;
      setText(current=>current===text?'':current);
      setComposer(current=>JSON.stringify(current)===JSON.stringify(submittedComposer)?clearSubmittedMedia(current):current);
      await load();if(contentRef.current)contentRef.current.scrollTop=0;setHistoryFilter('all');setKindFilter('all');
    }
    catch(error){onError(error instanceof Error?error.message:'任务创建失败，输入与操作标识已保留，可直接重试。');}finally{submitting.current=false;setBusy(false);}
  };
  const cancelJob=async(job:GenerationJob)=>{
    if(busy||!['queued','preparing'].includes(job.status))return;
    if(cancelJobCommand.current?.key!==job.id)cancelJobCommand.current={key:job.id,commandId:crypto.randomUUID()};
    setBusy(true);onError('');
    try{await api(`/api/projects/${projectId}/generation-jobs/cancel`,{method:'POST',body:JSON.stringify({jobId:job.id,commandId:cancelJobCommand.current.commandId})});await loadJobs();cancelJobCommand.current=null;}
    catch(error){onError(error instanceof Error?error.message:'任务取消失败，请刷新状态后重试。');}finally{setBusy(false);}
  };
  const retryJob=async(job:GenerationJob)=>{
    if(busy||job.status!=='failed'||['RESULT_INGEST_FAILED','IMAGE_RESULT_INGEST_FAILED','GENERIC_INGEST_FAILED'].includes(job.lastErrorCode??'')||!job.input)return;
    if(!isGenericCard(job.input)){onError('旧版任务不能直接重试，请从输入框重新生成。');return;}
    if(retryCommand.current?.jobId!==job.id)retryCommand.current={jobId:job.id,clientMessageId:crypto.randomUUID(),requestId:crypto.randomUUID(),requestCommandId:crypto.randomUUID(),startCommandId:crypto.randomUUID()};
    const command=retryCommand.current;
    const generation={...editableGeneric(job.input),commandId:command.requestCommandId,requestId:command.requestId,baseVersion:0,target:{kind:'project'},retryOfJobId:job.id};
    setBusy(true);onError('');
    try{await api(`/api/projects/${projectId}/conversation/messages`,{method:'POST',body:JSON.stringify({clientMessageId:command.clientMessageId,startCommandId:command.startCommandId,text:job.input.prompt,generation})});
      retryCommand.current=null;await load();
      if(mode==='history')onSwitchToGenerate?.();
    }catch(error){onError(error instanceof Error?error.message:'重新生成失败；操作标识已保留，可直接重试。');}
    finally{setBusy(false);}
  };
  const retryIngest=async(job:GenerationJob)=>{
    if(busy||job.status!=='failed'||!['RESULT_INGEST_FAILED','IMAGE_RESULT_INGEST_FAILED','GENERIC_INGEST_FAILED'].includes(job.lastErrorCode??''))return;
    if(retryIngestCommand.current?.key!==job.id)retryIngestCommand.current={key:job.id,commandId:crypto.randomUUID()};
    setBusy(true);onError('');
    try{await api(`/api/projects/${projectId}/generation-jobs/retry-ingest`,{method:'POST',body:JSON.stringify({jobId:job.id,commandId:retryIngestCommand.current.commandId})});await loadJobs();retryIngestCommand.current=null;}
    catch(error){onError(error instanceof Error?error.message:'入库重试失败；不会重新向供应商提交生成。');}finally{setBusy(false);}
  };
  const beginAdoption=(job:GenerationJob)=>{
    const chosen=adoptionScenes[0];
    if(!chosen){onError('请先在故事画布创建一个目标场景。');return;}
    setAdoption({jobId:job.id,sceneId:chosen.id,startTime:chosen.endTime});
  };
  const adopt=async()=>{
    if(!adoption||!onAdopt||busy)return;
    setBusy(true);onError('');
    try{if(await onAdopt(adoption.jobId,adoption.sceneId,adoption.startTime))setAdoption(null);}
    catch(error){onError(error instanceof Error?error.message:'插入失败，请保留当前选择后重试。');}
    finally{setBusy(false);}
  };
  const beginReplacement=(job:GenerationJob)=>{
    const chosen=replacementTargets[0];
    if(!chosen){onError('当前项目没有可替换的视频片段。');return;}
    setReplacement({jobId:job.id,target:structuredClone(chosen),shorterPolicy:'reject'});
  };
  const replace=async()=>{
    if(!replacement||!onReplace||busy)return;
    const target=replacement.target;
    setBusy(true);onError('');
    try{if(await onReplace(replacement.jobId,target,replacement.shorterPolicy))setReplacement(null);}
    catch(error){onError(error instanceof Error?error.message:'替换失败，请检查目标片段后重试。');}
    finally{setBusy(false);}
  };
  useEffect(()=>{if(!loading&&focusJob&&focusedJob.current!==focusJob.nonce&&jobs.some(job=>job.id===focusJob.id)){focusedJob.current=focusJob.nonce;setSelectedId(focusJob.id);}},[loading,focusJob,jobs]);
  useEffect(()=>{if(focusJob){setHistoryFilter('all');setKindFilter('all');}},[focusJob]);
  if(loading&&!conversation)return <div className="workshop-loading" role="status"><Sparkles size={24}/><p>正在载入创作记录…</p></div>;
  const messages=conversation?.messages??[];
  const filteredJobs=jobs.filter(job=>(kindFilter==='all'||(job.input&&isImage(job.input)?'image':'video')===kindFilter)&&(historyFilter==='all'||(historyFilter==='active'?['queued','preparing','submitting','submit_unknown','running','ingesting','cancel_requested'].includes(job.status):job.status===historyFilter)));
  const requestTarget=(card:RequestCard)=>{
    const target=card.context.target;
    if(target.kind==='project')return '当前项目；结果只进入素材库';
    const scene=sourceScenes.find(item=>item.id===target.sceneId);
    const sceneIdentity=`${scene?.title??'原场景当前不可定位'}（场景 ID ${target.sceneId}）`;
    if(target.kind==='scene')return sceneIdentity;
    const clip=replacementTargets.find(item=>item.sceneId===target.sceneId&&item.clipId===target.clipId);
    return `${sceneIdentity} · ${clip?.clipName??'原片段'}（片段 ID ${target.clipId}）`;
  };
  const requestReference=(card:RequestCard)=>{
    const input=card.input;
    if(isGenericCard(input))return input.media.length?`上方描述及 ${input.media.map(m=>`${m.alias??m.role}（素材 ID ${m.assetId}）`).join('、')}`:'仅上方描述';
    if(isImage(input))return input.imageReferences.length?`上方完整描述及参考图（素材 ID ${input.imageReferences[0].assetId}${input.referenceSnapshot?.length?`，来自设定 ${input.referenceSnapshot[0].displayName}`:''}）；不含项目其他资料`:'仅上方完整描述；不含参考素材';
    if(input.schemaVersion===2){
      if(!input.media?.length)return '仅上方完整描述；不含参考素材';
      return `上方完整描述及 ${input.media.map(item=>`${item.role==='first_frame'?'首帧':item.role==='last_frame'?'尾帧':item.role==='reference_image'?'图片':item.role==='reference_video'?'视频':'音频'} ${item.alias??''}（素材 ID ${item.assetId}${input.referenceSnapshot?.find(ref=>ref.refKey===item.refKey)?`，来自设定 ${input.referenceSnapshot.find(ref=>ref.refKey===item.refKey)?.displayName}`:''}）`).join('、')}；不含项目其他资料`;
    }
    const id=input.referenceAssetId;
    if(!id)return '上方完整描述；不含参考图或项目其他资料';
    const image=referenceImages.find(item=>item.id===id);
    return `上方完整描述及首帧参考图 ${image?.name??'当前不可选择的原图片'}（素材 ID ${id}）；不含项目其他资料`;
  };
  const replacementJob=replacement?jobs.find(job=>job.id===replacement.jobId):undefined;
  const replacementTarget=replacement?.target;
  const currentReplacementTarget=replacementTarget?replacementTargets.find(item=>item.sceneId===replacementTarget.sceneId&&item.clipId===replacementTarget.clipId):undefined;
  const replacementTargetChanged=!!replacementTarget&&(!currentReplacementTarget||JSON.stringify(currentReplacementTarget.expectedClip)!==JSON.stringify(replacementTarget.expectedClip)||JSON.stringify(currentReplacementTarget.expectedTimeline)!==JSON.stringify(replacementTarget.expectedTimeline));
  const newResultDuration=replacementJob?.resultDuration;
  const replacementRate=Number(replacementTarget?.expectedClip.playbackRate??1);
  const availablePlaybackDuration=typeof newResultDuration==='number'&&Number.isFinite(replacementRate)&&replacementRate>0?newResultDuration/replacementRate:null;
  const replacementIsShort=!!replacementTarget&&availablePlaybackDuration!==null&&availablePlaybackDuration+0.05<replacementTarget.duration;
  const reviewInteractions=replacementTarget?(replacementTarget.interactionWindows??[]).filter(window=>needsReplacementReview(window,{id:replacementTarget.clipId,startTime:replacementTarget.startTime,duration:replacementTarget.duration})):[];
  const shortenedOverflow=replacementIsShort&&replacementTarget&&availablePlaybackDuration!==null?(replacementTarget.interactionWindows??[]).filter(window=>window.relatedMediaClipId===replacementTarget.clipId&&window.startTime+window.duration>replacementTarget.startTime+availablePlaybackDuration+0.001):[];
  const failedJobAction=(job:GenerationJob)=>{
    if(job.status!=='failed')return null;
    if(['RESULT_INGEST_FAILED','IMAGE_RESULT_INGEST_FAILED','GENERIC_INGEST_FAILED'].includes(job.lastErrorCode??''))return <><p>供应商已生成成功，仅结果入库失败。重试会沿用原任务和结果，不会重新生成。</p><Button type="button" disabled={busy} onClick={()=>void retryIngest(job)}>重试入库（不再次生成）</Button></>;
    if(job.input&&isImage(job.input)&&job.lastErrorCode==='IMAGE_PREFLIGHT_FAILED')return <p>提交前检查失败；请检查图片连接与参考图后重新生成。</p>;
    if(!job.input||!isGenericCard(job.input))return <p>旧版任务请从输入框重新生成。</p>;
    return <Button type="button" disabled={busy||cards.some(item=>item.context.retryOfJobId===job.id&&['pending','submitted'].includes(item.status))} onClick={()=>void retryJob(job)}>重新生成</Button>;
  };
  const selectedJob=jobs.find(job=>job.id===selectedId);
  const selectedRequest=selectedJob?cards.find(card=>card.id===selectedJob.requestId&&card.version===selectedJob.requestVersion):cards.find(card=>`request:${card.id}:${card.version}`===selectedId);
  const detail=selectedJob?(()=>{const job=selectedJob;const sourceTarget=job.context?.target;const sourceScene=sourceTarget?.sceneId?sourceScenes.find(scene=>scene.id===sourceTarget.sceneId):undefined;const sourceClipDeleted=sourceTarget?.kind==='clip'&&sourceScene&&!sourceScene.clipIds.includes(sourceTarget.clipId??'');return <article className="workshop-detail-info"><div className="workshop-request-heading"><span>{job.input&&isImage(job.input)?<ImageIcon size={16}/>:<Film size={16}/>} {job.input&&isImage(job.input)?'图片':'视频'}<small>· {job.id.slice(0,8)}</small></span><StatusBadge className="workshop-job-status" tone={statusTone(job.status)} data-status={job.status}>{jobStatus(job.status)}</StatusBadge></div><h3>提示词</h3><p className="workshop-full-prompt">{job.input?.prompt??'历史提示词缺失'}</p><p>连接：{job.connectionId||'历史连接信息缺失'} · 版本：{job.connectionVersion??selectedRequest?.connectionVersion??'历史版本缺失'} · 模型：{job.input&&isGenericCard(job.input)?job.input.modelId:'历史模型标识缺失'}</p>{job.input&&<div className="workshop-detail-references">{referenceMedia(job.input).map(media=><figure key={media.refKey}>{media.role==='reference_video'?<video controls preload="none" src={`/api/projects/${projectId}/assets/${media.assetId}/content`}/>:media.role==='reference_audio'?<a href={`/api/projects/${projectId}/assets/${media.assetId}/content`}>参考音频</a>:<img loading="lazy" src={`/api/projects/${projectId}/assets/${media.assetId}/content`} alt={media.alias??media.role}/>}<figcaption>{media.alias??media.role}</figcaption></figure>)}</div>}{selectedRequest&&<><p>参考素材：{requestReference(selectedRequest)}</p><p>{requestTarget(selectedRequest)}</p></>}<p>{job.input?inputSummary(job.input):'未知参数'} · 来源：{sourceTarget?.kind==='scene'?`场景 ${sourceScene?.title??sourceTarget.sceneId}`:sourceTarget?.kind==='clip'?`片段 ${sourceTarget.clipId}（场景 ${sourceScene?.title??sourceTarget.sceneId}）`:'项目'} · {new Date(job.createdAt).toLocaleString('zh-CN')}</p>{sourceTarget?.sceneId&&(sourceScene?<p>{sourceClipDeleted?'原片段已删除；生成结果仍保留。':''}{onOpenSourceScene&&<Button type="button" onClick={()=>onOpenSourceScene(sourceScene.id)}>定位来源场景</Button>}</p>:<p>来源场景已删除；任务与生成结果仍保留在项目中。</p>)}{job.estimate?.mode==='none'?null:job.estimate?.mode==='estimate_only'?<p>{accountingNote(job)}</p>:<p>内部额度上限 ¥{(job.reservedCents/100).toFixed(2)} · {accountingNote(job)}{job.reportedUsageSeconds!==null&&job.reportedUsageSeconds!==undefined?` · 供应商回报 ${job.reportedUsageSeconds} 秒`:''}</p>}{job.lastErrorCode&&<p>{genericErrorMessages[job.lastErrorCode]??`状态代码：${job.lastErrorCode}`}</p>}{job.status==='submit_unknown'&&<p>提交结果待部署维护者核实，不会自动重复提交。</p>}{jobProgressNote(job.status)&&<p>{jobProgressNote(job.status)}</p>}{job.status==='succeeded'&&job.resultAssetId&&<><ResultUsage assetId={job.resultAssetId} scenes={sourceScenes} references={references}/>{job.input&&isImage(job.input)?<><a href={`/api/projects/${projectId}/assets/${job.resultAssetId}/content?download=1`}>下载图片</a>{onSaveAsReference&&<Button type="button" onClick={()=>void onSaveAsReference(job.resultAssetId!)}>存为新设定</Button>}</>:<a href={`/api/projects/${projectId}/assets/${job.resultAssetId}/content?download=1`}>下载视频</a>}{onOpenResultAsset&&<Button type="button" onClick={()=>onOpenResultAsset(job.resultAssetId!)}>在素材库查看名称与使用位置</Button>}{!(job.input&&isImage(job.input))&&onAdopt&&<Button type="button" disabled={busy||!adoptionScenes.length} onClick={()=>beginAdoption(job)}>选择场景插入</Button>}{!(job.input&&isImage(job.input))&&onReplace&&<Button type="button" disabled={busy||!replacementTargets.length} onClick={()=>beginReplacement(job)}>选择片段替换</Button>}</>}{failedJobAction(job)}{['queued','preparing'].includes(job.status)&&<Button type="button" disabled={busy} onClick={()=>void cancelJob(job)}>取消排队任务</Button>}</article>;})():selectedRequest?<article className="workshop-detail-info"><h3>历史请求</h3><p className="workshop-full-prompt">{selectedRequest.input.prompt}</p><p>{inputSummary(selectedRequest.input)}</p><p>{requestReference(selectedRequest)}</p><p>{requestTarget(selectedRequest)}</p><p>{requestStatusNote(selectedRequest)}</p></article>:null;
  const galleryItems:GalleryItem[]=[...filteredJobs.map(job=>({id:job.id,kind:job.input&&isImage(job.input)?'image' as const:'video' as const,status:job.status,label:jobStatus(job.status),prompt:job.input?.prompt??'',assetId:job.resultAssetId,ratio:ratioFor(job.resultAssetId,job.input),duration:job.resultDuration,createdAt:job.createdAt})),...cards.filter(card=>!jobs.some(job=>job.requestId===card.id&&job.requestVersion===card.version)&&(kindFilter==='all'||(isImage(card.input)?'image':'video')===kindFilter)&&(historyFilter==='all'||card.status===historyFilter)).map(card=>({id:`request:${card.id}:${card.version}`,kind:isImage(card.input)?'image' as const:'video' as const,status:card.status,label:({pending:'待确认',submitted:'已提交',cancelled:'已取消',superseded:'已替代'} as Record<string,string>)[card.status]??card.status,prompt:card.input.prompt,ratio:ratioFor(null,card.input),createdAt:messages.find(m=>m.id===card.messageId)?.createdAt??'',legacy:true}))].sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  const filtered=historyFilter!=='all'||kindFilter!=='all';
  const firstVisit=!historyError&&!loading&&!filtered&&!galleryItems.length;
  const addIdea=(example:string)=>{
    const prompt=text.trim()?text+'\n'+example:example;
    if(prompt.length<=7000)changeDraft({prompt,composer});
    document.getElementById('generic-composer')?.focus();
  };
  return <div className={`conversation-panel workshop-wall${firstVisit?' workshop-start':''}`}>
    {!firstVisit&&<div className="workshop-wall-filters"><h1>AI 工坊</h1><Select aria-label="输出类型筛选" value={kindFilter} onChange={e=>setKindFilter(e.target.value as typeof kindFilter)}><option value="all">全部类型</option><option value="image">图片</option><option value="video">视频</option></Select><Select aria-label="任务状态筛选" value={historyFilter} onChange={e=>setHistoryFilter(e.target.value as typeof historyFilter)}>{[['all','全部状态'],['active','进行中'],['succeeded','完成'],['failed','失败'],['cancelled','取消']].map(([value,label])=><option key={value} value={value}>{label}</option>)}</Select><span>{galleryItems.length} 项</span></div>}
    <div className="conversation-content" ref={contentRef}>
      {historyError&&<Notice>{historyError} <Button size="sm" disabled={loading} onClick={()=>void load()}>重试</Button></Notice>}
      {firstVisit?<div className="workshop-intro"><WandSparkles size={40}/><h1>从一个想法开始</h1></div>:
       filtered&&!galleryItems.length&&!historyError?<div className="workshop-filter-empty">
         <FilterX size={32}/>
         <h2>{historyFilter==='failed'?'没有失败任务':'没有符合筛选条件的任务'}</h2>
         <Button onClick={()=>{setHistoryFilter('all');setKindFilter('all');}}>清除筛选</Button>
       </div>:<WorkshopGallery items={galleryItems} projectId={projectId} focusId={focusJob?.id} onSize={rememberSize} onOpen={(id,element)=>{detailTrigger.current=element;setSelectedId(id);}}/>}
    </div>
    <WorkshopDetail open={!!selectedId&&!!detail} onClose={()=>setSelectedId(null)} onRestoreFocus={()=>{const trigger=detailTrigger.current?.isConnected?detailTrigger.current:contentRef.current?.querySelector<HTMLButtonElement>('.workshop-tile');trigger?.focus({preventScroll:true});}} preview={selectedJob?.resultAssetId?(selectedJob.input&&isImage(selectedJob.input)?<img src={`/api/projects/${projectId}/assets/${selectedJob.resultAssetId}/content`} alt="生成图片大图"/>:<video key={selectedJob.id} controls autoPlay={false} preload="metadata" src={`/api/projects/${projectId}/assets/${selectedJob.resultAssetId}/content`} aria-label="生成视频预览"/>):<div><Sparkles size={36}/><p>{selectedJob?jobStatus(selectedJob.status):'历史请求'}</p></div>}>{detail}

    {adoption&&adoption.jobId===selectedId&&<form className="conversation-request-card adoption-form" onSubmit={event=>{event.preventDefault();void adopt();}}><strong>插入已生成的视频</strong><p>只修改选定场景的时间线；视频任务和素材不会因撤销插入而删除。</p><FormField>目标场景<Select value={adoption.sceneId} onChange={event=>{const scene=adoptionScenes.find(item=>item.id===event.target.value);if(scene)setAdoption({...adoption,sceneId:scene.id,startTime:scene.endTime});}}>{adoptionScenes.map(scene=><option key={scene.id} value={scene.id}>{scene.title}</option>)}</Select></FormField><FormField>插入时间（秒）<Input type="number" min={0} max={86400} step={0.01} value={adoption.startTime} onChange={event=>setAdoption({...adoption,startTime:Number(event.target.value)})}/></FormField><div className="tabs"><Button type="button" onClick={()=>setAdoption(null)}>取消</Button><Button variant="primary" className="primary" disabled={busy||!Number.isFinite(adoption.startTime)||adoption.startTime<0||adoption.startTime>86400}>确认插入</Button></div></form>}
    {replacement&&replacement.jobId===selectedId&&replacementTarget&&<form className="conversation-request-card adoption-form" onSubmit={event=>{event.preventDefault();if(!replacementTargetChanged)void replace();}}><strong>替换已有视频片段</strong><FormField>目标片段<Select value={`${replacementTarget.sceneId}:${replacementTarget.clipId}`} onChange={event=>{const target=replacementTargets.find(item=>`${item.sceneId}:${item.clipId}`===event.target.value);if(target)setReplacement({...replacement,target:structuredClone(target),shorterPolicy:'reject'});}}>{!currentReplacementTarget&&<option value={`${replacementTarget.sceneId}:${replacementTarget.clipId}`} disabled>原目标已删除，请重新选择</option>}{replacementTargets.map(target=><option key={`${target.sceneId}:${target.clipId}`} value={`${target.sceneId}:${target.clipId}`}>{target.sceneTitle} · {target.clipName}</option>)}</Select></FormField>{replacementTargetChanged&&<div role="alert" className="error-text"><p>{currentReplacementTarget?'此片段已在另一页面改变。请重新选择当前目标并检查时长；旧目标不会自动替换。':'原目标已删除。请选择其他片段，或仅保留生成素材。'}</p>{currentReplacementTarget&&<Button type="button" disabled={busy} onClick={()=>setReplacement({...replacement,target:structuredClone(currentReplacementTarget),shorterPolicy:'reject'})}>重新选择当前目标</Button>}</div>}<p>原片段起点 {replacementTarget.startTime.toFixed(2)} 秒、占用 {replacementTarget.duration.toFixed(2)} 秒；新文件实际 {replacementJob?.resultDuration?.toFixed(2)??'未知'} 秒，按原播放速度 {replacementRate.toFixed(2)}× 可覆盖 {availablePlaybackDuration?.toFixed(2)??'未知'} 秒。新片从源文件 0 秒开始，原片段的源入点和定格位置不沿用；片段身份和故事出口保留。</p>{replacementIsShort&&<FormField><Checkbox  checked={replacement.shorterPolicy==='shorten'} onChange={event=>setReplacement({...replacement,shorterPolicy:event.target.checked?'shorten':'reject'})}/>我确认把这个片段缩短到新文件可覆盖时长；后续片段不会自动移动。</FormField>}<p>{reviewInteractions.length?`替换后需核对 ${reviewInteractions.length} 个相关互动的位置与时机：${reviewInteractions.map(item=>item.label).join('、')}。`:'替换后没有相关互动需要位置核对。'}</p>{shortenedOverflow.length>0&&<Notice tone="danger" className="error-text">缩短后有 {shortenedOverflow.length} 个关联互动越过视频终点：{shortenedOverflow.map(item=>item.label).join('、')}。试玩和发布检查会阻止继续，请调整互动时间。</Notice>}<p>若目标片段在此期间被修改，服务端会拒绝替换并保留生成素材。</p><div className="tabs"><Button type="button" onClick={()=>setReplacement(null)}>仅保留为素材</Button><Button variant="primary" className="primary" disabled={busy||replacementTargetChanged||replacementJob?.resultDuration===null||replacementJob?.resultDuration===undefined||replacementIsShort&&replacement.shorterPolicy!=='shorten'}>确认替换</Button></div></form>}
    </WorkshopDetail>
    <div className="conversation-composer"><GenericComposer references={references} projectId={projectId} value={{prompt:text,composer}} onChange={changeDraft} onSubmit={()=>void send()} disabled={busy} submitLabel={busy?'创建任务中…':'生成'}/>
      {firstVisit&&<div className="workshop-ideas">
        {([[Focus,'镜头推进','镜头缓慢推进，将视线从远景引向画面中央的主体。'],[Sun,'光线变化','暖色的光从窗外斜照进来，墙上的光影缓慢移动。']] as const).map(([Icon,label,example])=>
          <Button type="button" size="sm" key={label} disabled={busy||text.length+example.length+1>7000} onClick={()=>addIdea(example)}><Icon size={15}/>{label}</Button>)}
      </div>}
    </div>
  </div>;
}

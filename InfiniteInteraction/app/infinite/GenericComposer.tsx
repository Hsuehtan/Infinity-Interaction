'use client';
import { PopoverRoot, PopoverAnchor, PopoverContent } from '@/app/_components/ui/overlays';
import { Button } from '@/app/_components/ui/button';
import { FormField } from '@/app/_components/ui/surface';
import { Textarea, Select, Input, Checkbox } from '@/app/_components/ui/input';
import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowRight,ChevronDown,Film,ImageIcon,Check,Paperclip,Upload,Sparkles,Music,SlidersHorizontal,X} from 'lucide-react';
import {conditionMatches,parameterErrors,type CatalogModel,type GenericDraft,type GenericInput} from '../../shared/generic/contracts';
import {formatCny,type ConsumptionEstimate} from '../../shared/generic/consumption';
import {composerParameters,composerMedia,composerParameterOptions} from '../../shared/generic/composer-parameters';
import {isCompleteReference,type Reference} from '../../shared/references';
import {api} from './client';
import {uploadAndWait,type MediaAsset,type MediaListing} from './media-client';
import type {ComposerValue} from './VideoComposer';
import './workshop-compose.css';

type Selection = Pick<GenericDraft,'media'|'referenceSelections'>;
function withoutMedia(selection:Selection,item:Selection['media'][number]):Selection {
 const media=selection.media.filter(m=>m.refKey!==item.refKey);
 const referenceSelections=selection.referenceSelections.filter(r=>r.refKey?r.refKey!==item.refKey:r.assetId!==item.assetId||media.some(m=>m.assetId===r.assetId));
 return {media,referenceSelections};
}
const roleNames={first_frame:'首帧',last_frame:'尾帧',reference_image:'参考图',reference_video:'参考视频',reference_audio:'参考音频'};
export function genericComposerInput(value:ComposerValue):GenericInput {return {...value.composer.generic!,prompt:value.prompt.trim()};}
export function legacyToGeneric(value:ComposerValue,models:CatalogModel[]):GenericDraft {
 const old=value.composer,kind=old.outputKind??'video',id=kind==='image'?old.image.connectionId:old.connectionId;
 const model=models.find(m=>m.id===id&&m.outputKind===kind)??(!id?models.find(m=>m.isDefault&&m.outputKind===kind):undefined);
 const params:GenericDraft['parameters']=kind==='image'?{resolution:old.image.resolution}:{resolution:old.inputs[old.mode].resolution,duration:old.inputs[old.mode].duration,ratio:old.inputs[old.mode].ratio};
 return {schemaVersion:3,modelId:id??model?.id??'',outputKind:kind,mode:kind==='image'?old.image.mode:old.mode,parameters:params,media:kind==='image'?old.image.referenceAssetIds.map(id=>({assetId:id,role:'reference_image',refKey:id})):old.inputs[old.mode].media,referenceSelections:kind==='image'?old.image.referenceSelections.map(x=>({...x,refKey:x.assetId})):old.inputs[old.mode].referenceSelections};
}
export default function GenericComposer({projectId,value,onChange,onSubmit,onBlur,submitBlockedReason,disabled=false,lockOutputKind=false,submitLabel='生成',references=[],id='generic-composer'}:{projectId:string;value:ComposerValue;onChange:(v:ComposerValue)=>void;onSubmit:()=>void;onBlur?:()=>void;submitBlockedReason?:string;disabled?:boolean;lockOutputKind?:boolean;submitLabel?:string;references?:Reference[];id?:string}){
 const [models,setModels]=useState<CatalogModel[]>([]),[loaded,setLoaded]=useState(false),[error,setError]=useState(''),[assets,setAssets]=useState<MediaAsset[]>([]),[picker,setPicker]=useState(false),[paramsOpen,setParamsOpen]=useState(false),[upload,setUpload]=useState(''),[uploading,setUploading]=useState(false),[role,setRole]=useState<GenericInput['media'][number]['role']>('reference_image'),[quote,setQuote]=useState<ConsumptionEstimate|null>(null),[quoteError,setQuoteError]=useState(''),[quoteRetry,setQuoteRetry]=useState(0);
 const file=useRef<HTMLInputElement>(null),uploadAbort=useRef<AbortController|null>(null),latestAdd=useRef<((asset:MediaAsset)=>void)|null>(null);
 const [pending,setPending]=useState<Selection>({media:[],referenceSelections:[]});
 const [assetFailure,setAssetFailure]=useState('');
 const popoverTrigger=useRef<HTMLElement|null>(null);
 const activePopover=useRef<string|null>(null);activePopover.current=picker?'picker':paramsOpen?'parameters':null;
 const dismissPicker=()=>{
   uploadAbort.current?.abort();
   setPicker(false);
   setUpload('');
 };
 const closePopovers=()=>{dismissPicker();setParamsOpen(false);popoverTrigger.current?.focus();};
 const load=useCallback(async()=>{try{const data=await api<{models:CatalogModel[]}>(`/api/projects/${projectId}/models`);if(!Array.isArray(data.models))throw new Error('模型目录响应格式不正确');setModels(data.models);setError('');setLoaded(true);}catch(e){setError(e instanceof Error?e.message:'模型目录加载失败');}},[projectId]);
 const loadAssets=useCallback(async()=>{const result=await api<MediaListing>(`/api/projects/${projectId}/assets`);setAssets(result.assets);setAssetFailure('');},[projectId]);
 useEffect(()=>{void load();void loadAssets().catch(e=>setAssetFailure(e.message));const timer=setInterval(()=>void load(),10000);return()=>clearInterval(timer);},[load,loadAssets]);
 const draft=value.composer.generic??legacyToGeneric(value,models),model=models.find(m=>m.id===draft.modelId),mode=model?.definition.modes.find(m=>m.id===draft.mode);
 const change=(next:GenericDraft)=>onChange({...value,composer:{...value.composer,outputKind:next.outputKind,generic:next}});
 // Repair editable drafts after loading a catalog (including drafts from older adapters).
 useEffect(()=>{if(!loaded)return;const parameters=model?composerParameters(model.definition,draft.mode,draft.parameters):draft.parameters;const media=model?composerMedia(model.definition,draft.mode,draft.media):draft.media;if(!value.composer.generic||JSON.stringify(parameters)!==JSON.stringify(draft.parameters)||JSON.stringify(media)!==JSON.stringify(draft.media))change({...draft,parameters,media});});
 const update=(patch:Partial<GenericDraft>)=>{setUpload('');change({...draft,...patch});};
 const selectionKey=JSON.stringify([projectId,draft.modelId,draft.mode,draft.media,role]);
 useEffect(()=>{setUpload('');return()=>uploadAbort.current?.abort();},[selectionKey]);
 const missing=mode?.roles.find(r=>draft.media.filter(m=>m.role===r.role).length<r.min);
 const required=!!missing||!!mode&&draft.media.length<mode.minMedia;
 const preferred=missing??(mode?.roles.length===1?mode.roles[0]:undefined);
 const chooseLabel=preferred?'选择'+roleNames[preferred.role]:required?'选择参考素材':'参考素材';
 const errors=model?parameterErrors(model.definition,draft).map(message=>{
   const limit=mode?.roles.find(r=>message.startsWith(r.role+' 数量应为'));
   if(limit)return draft.media.filter(m=>m.role===limit.role).length<limit.min?'请选择'+roleNames[limit.role]:'请移除多余的'+roleNames[limit.role];
   return message==='请添加参考素材'?'请'+chooseLabel:message;
 }):['请选择模型'];
 if(draft.media.some(m=>!assets.some(a=>a.id===m.assetId&&a.status==='ready')))errors.push('部分素材尚未就绪或已不可用，请重新选择');
 const notices=[...new Set(errors)].filter(message=>message!=='请'+chooseLabel);
 const priced=model?.consumptionMode==='estimate_only'||model?.source==='builtin';
 const inputKey=JSON.stringify({...draft,prompt:value.prompt.trim()});
 useEffect(()=>{setQuote(null);setQuoteError('');if(!loaded||!priced||model?.status.code==='PRICE_UNAVAILABLE'||errors.length||error)return;const controller=new AbortController(),timer=setTimeout(()=>{void api<ConsumptionEstimate>(`/api/projects/${projectId}/generation-estimate`,{method:'POST',body:inputKey,signal:controller.signal}).then(q=>{if(!controller.signal.aborted)setQuote(q);}).catch(e=>{if(!controller.signal.aborted)setQuoteError(e.message);});},400);return()=>{clearTimeout(timer);controller.abort();};},[loaded,inputKey,errors.length,error,projectId,value.prompt,model?.version,model?.providerVersion,model?.status.code,priced,quoteRetry]);
 const canSend=!picker&&!submitBlockedReason&&!disabled&&!uploading&&!error&&!errors.length&&(!priced||!!quote)&&!!value.prompt.trim()&&!!model?.status.available;
 const selectModel=(next:CatalogModel)=>{setPicker(false);const mode=next.definition.modes.some(m=>m.id===draft.mode)?draft.mode:(draft.media.length&&next.outputKind==='image'?next.definition.modes.find(m=>m.roles.some(r=>r.role==='reference_image')):undefined)?.id??next.definition.modes[0].id;update({modelId:next.id,outputKind:next.outputKind,mode,parameters:composerParameters(next.definition,mode,draft.modelId?draft.parameters:{})});};
 const activeRole=mode?.roles.find(r=>r.role===role)??mode?.roles[0];
 const available=picker?assets.filter(a=>activeRole?.mimeTypes.some(mime=>mime===a.metadata?.mime)):[];
 const availableById=new Map(available.map(asset=>[asset.id,asset]));
 const sources=picker?references.filter(isCompleteReference).map(reference=>({
   ...reference,files:reference.assetIds.flatMap(id=>availableById.get(id)??[])
 })).filter(source=>source.files.length):[];
 const openPicker=(trigger:HTMLElement)=>{
   popoverTrigger.current=trigger;
   setParamsOpen(false);
   setPending({media:draft.media,referenceSelections:draft.referenceSelections});
   if(missing)setRole(missing.role);
   setUpload('');
   setPicker(true);
   void loadAssets().catch(e=>setAssetFailure(e.message));
 };
 // The same asset can be selected directly, through a setting, or for a different role.
 // Only a matching source should toggle off the corresponding reference snapshot.
 const selectedFile=(asset:MediaAsset,referenceId?:string)=>pending.media.find(item=>{
   if(item.assetId!==asset.id||item.role!==activeRole?.role)return false;
   const source=pending.referenceSelections.find(r=>r.assetId===asset.id&&(!r.refKey||r.refKey===item.refKey));
   return source?.referenceId===referenceId;
 });
 const toggle=(asset:MediaAsset,referenceId?:string,fromUpload=false)=>{
   if(!activeRole)return;
   setUpload('');
   const match=selectedFile(asset,referenceId);
   if(match){
     if(!fromUpload)setPending(withoutMedia(pending,match));
     return;
   }
   if(!activeRole.mimeTypes.some(mime=>mime===asset.metadata?.mime)){setUpload('该素材格式不适用于当前模型，请选择其他素材');return;}
   if(pending.media.length>=12||pending.media.filter(m=>m.role===activeRole.role).length>=activeRole.max){setUpload('当前模型的此类素材已选满，请先取消已有选择');return;}
   const refKey=crypto.randomUUID();
   setPending({
     media:[...pending.media,{assetId:asset.id,refKey,role:activeRole.role}],
     referenceSelections:[...pending.referenceSelections,...(referenceId?[{referenceId,assetId:asset.id,refKey}]:[])],
   });
 };
 latestAdd.current=asset=>toggle(asset,undefined,true);
 const tile=(asset:MediaAsset,referenceId?:string)=><AssetTile key={asset.id} asset={asset} disabled={disabled||uploading}
   selected={!!selectedFile(asset,referenceId)}
   onSelect={()=>toggle(asset,referenceId)}/>;
 const uploadFile=async(f:File|undefined)=>{
   if(!f||disabled||uploading)return;
   const controller=new AbortController();
   uploadAbort.current=controller;
   setUploading(true);
   setUpload('');
   try{
     const asset=await uploadAndWait(projectId,f,message=>{if(!controller.signal.aborted)setUpload(message);},controller.signal);
     if(controller.signal.aborted)return;
     await loadAssets();
     if(!controller.signal.aborted)latestAdd.current?.(asset);
   }catch(error){
     if(!controller.signal.aborted)setUpload(error instanceof Error?error.message:'上传失败，请重试');
   }finally{
     if(uploadAbort.current===controller){
       uploadAbort.current=null;
       setUploading(false);
       if(file.current)file.current.value='';
     }
   }
 };
 const changeMode=(id:string)=>{setPicker(false);update({mode:id,parameters:model?composerParameters(model.definition,id,draft.parameters):draft.parameters});};
 const sendReason=submitBlockedReason||(picker?'请先确认或取消素材选择':'')||(!value.prompt.trim()?'请先填写创作描述':errors[0]??(!model?.status.available?model?.status.reason:priced?(quoteError||(!quote?'正在估价':'')):''));
 return <PopoverRoot open={picker} onOpenChange={open=>{if(!open)dismissPicker();}}><div className="video-composer workshop-composer" onKeyDown={e=>{if(e.key==='Escape'&&(picker||paramsOpen)){e.preventDefault();e.stopPropagation();closePopovers();}}}>

  <PopoverAnchor asChild><div className="video-composer-surface">
   {draft.media.length>0&&<div className="video-composer-media">{draft.media.map(m=>{const a=assets.find(a=>a.id===m.assetId);return <div className="video-composer-chip" key={m.refKey}>{a?.type==='image'&&<img src={a.path} alt="参考素材"/>}<span>{roleNames[m.role]}<small>{a?.name??'素材不可用'}</small></span><Button type="button" disabled={disabled} aria-label={`移除 ${a?.name??roleNames[m.role]}`} onClick={()=>update(withoutMedia(draft,m))}><X size={16}/></Button></div>;})}</div>}
   <div className="video-composer-writing"><div className="workshop-reference-tools"><div className="video-composer-add"><Button type="button" data-required={required} title={mode&&!mode.roles.length?'当前模式只接受文字，请先切换生成模式。':chooseLabel} disabled={disabled||!mode?.roles.length} aria-expanded={picker} aria-controls={`${id}-assets`} onClick={e=>openPicker(e.currentTarget)}><Paperclip/><span>{chooseLabel}</span></Button></div>  <div className="video-composer-kind" role="group" aria-label="创作类型">{(['image','video'] as const).map(kind=><Button type="button" key={kind} disabled={disabled||lockOutputKind&&kind!==draft.outputKind} className={draft.outputKind===kind?'is-active':''} aria-pressed={draft.outputKind===kind} onClick={()=>{if(kind===draft.outputKind)return;const m=models.find(m=>m.outputKind===kind&&m.isDefault)??models.find(m=>m.outputKind===kind);if(m)selectModel(m);else update({modelId:'',outputKind:kind});}}>{kind==='image'?<ImageIcon size={20}/>:<Film size={20}/>}<span>{kind==='image'?'图片':'视频'}</span></Button>)}</div></div><FormField className="sr-only" htmlFor={id}>创作描述</FormField><Textarea id={id} value={value.prompt} rows={2} maxLength={7000} disabled={disabled} placeholder={draft.outputKind==='image'?'描述想象中的画面：主体、场景、光线与风格…':'描述故事的这一幕：场景、人物动作、镜头运动…'} onBlur={onBlur} onChange={e=>{e.target.style.height='auto';e.target.style.height=`${Math.min(144,e.target.scrollHeight)}px`;onChange({...value,prompt:e.target.value});}} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){e.preventDefault();if(canSend)onSubmit();}}}/></div>
   {picker&&<PopoverContent portalled={false} id={`${id}-assets`} className="video-composer-picker" side="top" align="center" collisionPadding={12}
    aria-label={`选择${activeRole?roleNames[activeRole.role]:'参考素材'}`}
    onCloseAutoFocus={event=>{event.preventDefault();if(!activePopover.current)popoverTrigger.current?.focus();}}>
    <header>
      <strong>{activeRole?'选择'+roleNames[activeRole.role]:'选择参考素材'}</strong>
      <span>当前项目素材</span>
      <Button size="sm" type="button" disabled={disabled||uploading} onClick={()=>file.current?.click()}><Upload size={15}/>上传素材</Button>
      <Button size="sm" variant="ghost" type="button" aria-label="关闭素材选择" onClick={closePopovers}><X size={16}/></Button>
    </header>
    {(mode?.roles.length??0)>1&&<FormField className="video-composer-picker-actions">素材角色<Select disabled={uploading} value={activeRole?.role??''} onChange={e=>{setUpload('');setRole(e.target.value as typeof role);}}>
      {mode?.roles.map(r=><option key={r.role} value={r.role}>{roleNames[r.role]}</option>)}
    </Select></FormField>}
    <Input ref={file} type="file" hidden aria-label="上传参考素材" accept={activeRole?.mimeTypes.join(',')} onChange={e=>void uploadFile(e.target.files?.[0])}/>
    <div className="composer-asset-library">
      {assetFailure&&<p className="composer-notice" role="alert">{assetFailure} <Button type="button" size="sm" onClick={()=>void loadAssets().catch(e=>setAssetFailure(e.message))}>重试</Button></p>}
      {available.length?<div className="composer-asset-grid">{available.map(a=>tile(a))}</div>:!assetFailure&&<p className="composer-notice">暂无适用素材，请上传素材。</p>}
      {sources.length>0&&<><strong>从设定选择文件</strong>{sources.map(r=><details key={r.id}><summary>{r.name}{r.files.some(a=>selectedFile(a,r.id))&&<Check size={15} aria-label="已选入"/>}</summary><div className="composer-asset-grid">{r.files.map(a=>tile(a,r.id))}</div></details>)}</>}
    </div>
    <footer>
      <div className="composer-notices" role="status">{upload&&<p className="composer-notice">{upload}</p>}</div>
      <Button type="button" onClick={closePopovers}>取消</Button>
      <Button type="button" variant="primary" disabled={disabled||uploading} onClick={()=>{update(pending);closePopovers();}}>确认选入</Button>
    </footer>
   </PopoverContent>}
   <div className="composer-notices" aria-live="polite" aria-atomic="true">
    {error?<p className="composer-notice">模型目录加载失败：{error} <Button type="button" onClick={()=>void load()}>重试</Button></p>:model&&!model.status.available?<p className="composer-notice">{model.status.reason}</p>:null}
    {loaded&&!error&&notices.length>0&&<p className="composer-notice">{notices.join('；')}</p>}
    {priced&&quoteError&&<p className="composer-notice">{quoteError} <Button type="button" onClick={()=>setQuoteRetry(n=>n+1)}>重试预估</Button></p>}
   </div>
   <div className="video-composer-toolbar"><FormField className="video-composer-select video-composer-model"><Sparkles size={17}/><span className="sr-only">模型</span><Select title={model?`${model.name} · ${model.model}`:undefined} value={draft.modelId} disabled={disabled} onChange={e=>{const m=models.find(m=>m.id===e.target.value);if(m)selectModel(m);}}><option value="">选择模型</option>{draft.modelId&&!model&&<option value={draft.modelId}>原模型不可用，请重新选择</option>}{models.filter(m=>m.outputKind===draft.outputKind).map(m=><option key={m.id} value={m.id}>{m.name}{m.name.toLowerCase().includes(m.model.toLowerCase())?'':` · ${m.model}`}{m.status.available?'':`（${m.status.reason}）`}</option>)}</Select><ChevronDown size={14}/></FormField>
   <FormField className="video-composer-select video-composer-mode"><span className="sr-only">生成模式</span><Select value={draft.mode} disabled={disabled} onChange={e=>changeMode(e.target.value)}>{!mode&&<option value={draft.mode}>原模式不可用</option>}{model?.definition.modes.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</Select></FormField>
   <PopoverRoot open={paramsOpen} onOpenChange={setParamsOpen}><div className="video-composer-parameter"><PopoverAnchor asChild><Button type="button" disabled={!model||disabled} aria-expanded={paramsOpen} aria-controls={`${id}-parameters`} onClick={e=>{popoverTrigger.current=e.currentTarget;setPicker(false);setParamsOpen(!paramsOpen);}}><SlidersHorizontal size={14}/><span>参数 · {(model?.definition.parameters.filter(p=>conditionMatches(p.visibleWhen,draft)).map(p=>{
     const v=draft.parameters[p.key];
     if(p.key==='duration'&&v!==''&&Number.isFinite(Number(v)))return `${v} 秒`;
     return v==='adaptive'&&draft.mode==='frames'?'跟随首帧':v;
   })??[]).join(' / ')}</span><ChevronDown size={14}/></Button></PopoverAnchor>{paramsOpen&&model&&<PopoverContent portalled={false} id={`${id}-parameters`} className="video-composer-parameter-popover" side="top" align="start" aria-label="生成参数" onCloseAutoFocus={event=>{event.preventDefault();if(!activePopover.current)popoverTrigger.current?.focus();}}><strong>生成参数</strong>{model.definition.parameters.filter(p=>conditionMatches(p.visibleWhen,draft)).map(p=>{const val=draft.parameters[p.key]??'',fixed=!!p.fixedWhen&&conditionMatches(p.fixedWhen.when,draft),set=(v:string|number|boolean)=>update({parameters:{...draft.parameters,[p.key]:v}});return <FormField key={p.key}>{p.label}{p.key==='duration'&&!p.label.includes('秒')?'（秒）':''}{p.type==='enum'?<Select value={JSON.stringify(val)} disabled={disabled||fixed} onChange={e=>set(JSON.parse(e.target.value))}>{!p.options?.includes(val)&&<option value={JSON.stringify(val)}>请选择有效值</option>}{composerParameterOptions(model.definition,draft,p).map(o=><option key={JSON.stringify(o)} value={JSON.stringify(o)}>{o==='auto'&&p.key==='ratio'?'Auto':o==='adaptive'&&draft.mode==='frames'?'跟随首帧':String(o)}</option>)}</Select>:p.type==='boolean'?<Checkbox  checked={val===true} disabled={disabled||fixed} onChange={e=>set(e.target.checked)}/>:<Input type={p.type==='text'?'text':'number'} value={String(val)} min={p.min} max={p.max} step={p.type==='integer'?1:'any'} disabled={disabled||fixed} onChange={e=>set(p.type==='text'||e.target.value===''?e.target.value:Number(e.target.value))}/>}</FormField>;})}</PopoverContent>}</div></PopoverRoot>
   <div className="video-composer-submit" title={canSend?submitLabel:sendReason} tabIndex={canSend?undefined:0} aria-label={canSend?undefined:sendReason}>{priced&&<details className="video-composer-cost"><summary>{quote?formatCny(quote.exactMicroYuan):'待估价'}</summary><div className="video-composer-cost-popover"><strong>预估费用</strong>{quote&&<><span>预估 {formatCny(quote.exactMicroYuan)}</span>{Object.entries(quote.breakdown).map(([k,v])=><span key={k}>{{baseMicroYuan:'按次',outputMicroYuan:'输出时长',inputVideoMicroYuan:'输入视频',extraImageMicroYuan:'超额图片'}[k]} {formatCny(v)}</span>)}</>}<small>仅作消耗预估，本版本不扣减余额。</small></div></details>}<Button type="button" className="video-composer-send" title={canSend?submitLabel:sendReason} disabled={!canSend} onClick={onSubmit}><ArrowRight size={17}/><span>{submitLabel}</span></Button></div></div>
  </div></PopoverAnchor>

 </div></PopoverRoot>;
}

function AssetTile({asset,disabled,selected,onSelect}:{asset:MediaAsset;disabled:boolean;selected:boolean;onSelect:()=>void}){
 const [failed,setFailed]=useState(false);
 return <Button variant="surface" type="button" className="composer-asset-tile" aria-pressed={selected} aria-label={`选择素材 ${asset.name}`} title={asset.name} disabled={disabled||asset.status!=='ready'} onClick={onSelect}>
  {asset.type==='image'&&!failed?<img src={asset.path} alt={asset.name} loading="lazy" onError={()=>setFailed(true)}/>:asset.type==='video'&&!failed?<video src={asset.path} muted playsInline preload="metadata" aria-label={asset.name} onError={()=>setFailed(true)}/>:<span className="composer-asset-fallback">{asset.type==='audio'?<Music/>:asset.type==='video'?<Film/>:<ImageIcon/>}</span>}
  {asset.status==='ready'&&<span className="composer-asset-check">{selected&&<Check size={15}/>}</span>}
  <span className="composer-asset-caption">{asset.name}</span>{asset.status!=='ready'&&<span className="composer-asset-state">{asset.status==='failed'?'处理失败':'处理中'}</span>}
 </Button>;
}

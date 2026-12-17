'use client';
import AgentConnections from './AgentConnections';
import { Notice } from '@/app/_components/ui/surface';
import { FormField, Toolbar } from '@/app/_components/ui/surface';
import { Checkbox, Input } from '@/app/_components/ui/input';
import { Button } from '@/app/_components/ui/button';
import {useCallback,useEffect,useState} from 'react';
import * as Dialog from '@/app/_components/ui/dialog';
import {api} from './client';

type Proposal={id:string;kind:string;projectId:string|null;status:string;payloadHash:string;summary:string;changes:Array<{kind:string;objectType:string;objectId?:string;description:string}>;validation:{canApprove:boolean;canApply:boolean;issues:Array<{code:string;message:string}>};reviewUrl:string;expiresAt:string;payload:unknown;dependencies:unknown;result:unknown};
type BatchItem={proposalId:string;expectedPayloadHash:string;status:string;summary:string;expiresAt:string;generation:{requestId:string;version:number;modelId:string;modelVersion:number;providerVersion:number;outputKind:'image'|'video';prompt:string;parameters:Record<string,string|number|boolean>;media:Array<{assetId:string;role:string;alias?:string}>;consumption:{mode:'estimate_only';exactMicroYuan:number}|{mode:'none'}}};
type Props = {open:boolean;onOpenChange(value:boolean):void;proposalId:string|null;onApplied():void};
export default function ExternalAgentDialog(props:Props) {
  if(!props.open)return null;
  return props.proposalId
    ? <ProposalReview key={props.proposalId} {...props} proposalId={props.proposalId}/>
    : <AgentConnections onOpenChange={props.onOpenChange}/>;
}

function ProposalReview({open,onOpenChange,proposalId,onApplied}:Props & {proposalId:string}){
 const [proposal,setProposal]=useState<Proposal|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[confirmedReviews,setConfirmedReviews]=useState<string[]>([]),[batchItems,setBatchItems]=useState<BatchItem[]>([]),[batchSelected,setBatchSelected]=useState<string[]>([]);
 const refresh=useCallback(async()=>{
   setError('');
   try{
     const loaded=await api<Proposal>(`/api/agent-proposals/${proposalId}`);
     setProposal(loaded);
     if(loaded.kind==='generation_submit'&&loaded.projectId){
       const batch=await api<{items:BatchItem[]}>(`/api/agent-proposals/pending-generation?projectId=${encodeURIComponent(loaded.projectId)}`);
       setBatchItems(batch.items);
       setBatchSelected(current=>current.filter(id=>batch.items.some(item=>item.proposalId===id)));
     }else{setBatchItems([]);setBatchSelected([]);}
   }catch(e){setError(e instanceof Error?e.message:'载入失败。');}
 },[proposalId]);
 useEffect(()=>{if(open)void refresh();},[open,refresh]);
 useEffect(()=>{setConfirmedReviews([]);},[proposal?.id]);
 const reviews=((proposal?.payload as any)?.externalOperations??[]).filter((op:any)=>op.type==='interaction.review') as Array<{interactionId:string;note:string}>;
 const reviewsConfirmed=reviews.every(item=>confirmedReviews.includes(item.interactionId));
 const selectedBatch=batchItems.filter(item=>batchSelected.includes(item.proposalId)),pricedTotal=selectedBatch.reduce((sum,item)=>sum+(item.generation.consumption.mode==='estimate_only'?item.generation.consumption.exactMicroYuan:0),0),unpricedCount=selectedBatch.filter(item=>item.generation.consumption.mode==='none').length;
 const act=async(action:'approve'|'apply'|'reject')=>{if(!proposal)return;setBusy(true);setError('');try{await api(`/api/agent-proposals/${proposal.id}/${action}`,{method:'POST',body:JSON.stringify({expectedPayloadHash:proposal.payloadHash,confirmedInteractionIds:confirmedReviews})});await refresh();if(action==='apply')onApplied();}catch(e){setError(e instanceof Error?e.message:'操作失败。');}finally{setBusy(false);}};
 const approveBatch=async()=>{if(!proposal?.projectId||!selectedBatch.length)return;setBusy(true);setError('');try{await api('/api/agent-proposals/approve-batch',{method:'POST',body:JSON.stringify({commandId:crypto.randomUUID(),projectId:proposal.projectId,proposals:selectedBatch.map(item=>({proposalId:item.proposalId,expectedPayloadHash:item.expectedPayloadHash}))})});setBatchSelected([]);await refresh();}catch(e){setError(e instanceof Error?e.message:'批量批准失败。');}finally{setBusy(false);}};
 return <Dialog.Root open={open} onOpenChange={onOpenChange}><Dialog.Portal><Dialog.Overlay /><Dialog.Content className="agent-dialog"><Dialog.Title>外部 Agent 提案审阅</Dialog.Title>
 <Dialog.Description>这里可选审阅。Agent 可直接执行提案，是否征求确认由其运行策略决定。</Dialog.Description>{error&&<Notice tone="danger" className="error-text" role="alert">{error}</Notice>}
 {proposal?<div className="agent-review"><div className="agent-status"><strong>{proposal.summary}</strong><span>{proposal.kind} · {proposal.status}</span></div><ul>{proposal.changes.map((change,index)=><li key={`${change.kind}-${index}`}><b>{change.kind}</b> {change.description}{change.objectId&&<code>{change.objectId}</code>}</li>)}</ul>{proposal.validation.issues.map(issue=><Notice tone="danger" className="error-text" key={issue.code}>{issue.message}</Notice>)}{reviews.length>0&&<fieldset><legend>逐项确认互动复核</legend>{reviews.map(item=><FormField key={item.interactionId}><Checkbox  checked={confirmedReviews.includes(item.interactionId)} onChange={event=>setConfirmedReviews(current=>event.target.checked?[...current,item.interactionId]:current.filter(id=>id!==item.interactionId))}/>{item.interactionId}：{item.note}</FormField>)}</fieldset>}<details><summary>查看冻结请求与依赖</summary><pre>{JSON.stringify({payload:proposal.payload,dependencies:proposal.dependencies},null,2)}</pre></details>{batchItems.length>1&&<section><h3>同项目生成批量批准</h3><p>批准只记录这些精确请求，不会提交供应商任务。</p>{batchItems.map(item=><FormField key={item.proposalId}><Checkbox  disabled={busy} checked={batchSelected.includes(item.proposalId)} onChange={event=>setBatchSelected(current=>event.target.checked?[...current,item.proposalId]:current.filter(id=>id!==item.proposalId))}/><span><strong>{item.generation.outputKind==='image'?'图片':'视频'} v{item.generation.version}</strong> · 模型 {item.generation.modelVersion}/{item.generation.providerVersion}<br/>{item.generation.prompt}<br/>参数 {JSON.stringify(item.generation.parameters)} · 参考 {item.generation.media.map(media=>media.alias??media.assetId.slice(0,8)).join('、')||'无'}</span></FormField>)}<p>已选 {selectedBatch.length} 项；产品预估合计 ¥{(pricedTotal/1_000_000).toFixed(6)}{unpricedCount?`；另有 ${unpricedCount} 项个人供应商费用未计价`:''}。</p><Button variant="primary" className="primary" disabled={busy||!selectedBatch.length} onClick={()=>void approveBatch()}>批准所选生成请求</Button></section>}<Toolbar as="div" className="page-actions">{proposal.status==='pending'&&<><Button disabled={busy} onClick={()=>void act('reject')}>拒绝</Button><Button variant="primary" className="primary" disabled={busy||!proposal.validation.canApprove||!reviewsConfirmed} onClick={()=>void act('approve')}>批准</Button><Button variant="primary" className="primary" disabled={busy||!proposal.validation.canApprove||!reviewsConfirmed} onClick={()=>void act('apply')}>批准并执行</Button></>}{proposal.status==='approved'&&<Button variant="primary" className="primary" disabled={busy} onClick={()=>void act('apply')}>执行已批准提案</Button>}</Toolbar></div>:!error&&<p role="status">正在载入提案…</p>}
 <footer><Dialog.Close asChild><Button>关闭</Button></Dialog.Close></footer></Dialog.Content></Dialog.Portal></Dialog.Root>;
}

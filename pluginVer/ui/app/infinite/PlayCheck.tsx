'use client';

import { Play, Plus, RefreshCw } from 'lucide-react';
import { useMemo,useState } from 'react';
import { Button } from '@/app/_components/ui/button';
import { Card, PageHeader, StatusBadge } from '@/app/_components/ui/surface';
import type { AppNode } from '../_types';
import type { ProjectIssue } from '../../shared/validate-project';
import { nodeTitle,type CloudProject } from './model';
import { inspectPreview } from './preview-scope';
import ProjectCover from './ProjectCover';
import './review-pages.css';

type Props={
  project:CloudProject; current?:AppNode; codes?:Map<string,string>; busy:boolean;
  onStart:(entry?:string)=>void; onLocate:(issue:ProjectIssue)=>void;
  onCreateStart:()=>void; onStory:()=>void;
};

export default function PlayCheck({project,current,codes,busy,onStart,onLocate,onCreateStart,onStory}:Props) {
  const [pass,recheck]=useState(0);
  const {graph}=project;
  const start=graph.nodes.find(n=>n.type==='start');
  const checks=useMemo(()=>({
    pass,local:current?inspectPreview(project,graph,current.id):null,full:inspectPreview(project,graph),
  }),[project,graph,current,pass]);
  const issues=new Map<string,ProjectIssue>();
  for(const issue of [...(checks.local?.issues??[]),...checks.full.issues]){
    issues.set(JSON.stringify([issue.nodeId,issue.clipId,issue.code,issue.message]),issue);
  }
  function panel(node:AppNode|undefined,local:boolean) {
    const result=local?checks.local:checks.full;
    const count=result?.blocking.length??0;
    const ready=!!node&&!count;
    return <Card as="article" className="preview-choice">
      <div>
        <div><span>{local?'当前场景':'故事起点'}</span><h2>{node?<>{codes?.get(node.id)} {nodeTitle(node)}</>:'尚未创建起点'}</h2></div>
        <StatusBadge tone={ready?'success':'warning'}>{ready?'可以试玩':count?count+' 项需要修复':'未就绪'}</StatusBadge>
      </div>
      {node && <ProjectCover project={{...project,graph:{...graph,nodes:[node]}}}/>}
      <Button disabled={!ready||busy} variant={local?'primary':'secondary'} onClick={()=>onStart(local?node?.id:undefined)}>
        <Play size={16}/>{local?'测试当前场景':'从头试玩'}
      </Button>
    </Card>;
  }
  return <section className="page-content review-page">
    <PageHeader><div><h1>试玩检查</h1>
      <p>试玩不会修改工程。{checks.local?.stops.size?'测试当前场景时，遇到未完成的分支会暂停并提示修复。':''}</p>
    </div><Button disabled={busy} onClick={()=>recheck(pass+1)}><RefreshCw size={16}/>重新检查</Button></PageHeader>
    {checks.pass>0&&<span role="status" className="sr-only">已重新检查 {checks.pass} 次，共 {issues.size} 项提示</span>}
    {!graph.nodes.length?<Card className="review-empty"><h2>先创建故事起点</h2><p>添加开始场景后，在画布上连接后续场景。</p>
      <Button variant="primary" disabled={busy} onClick={onCreateStart}><Plus size={16}/>创建开始场景并前往画布</Button>
    </Card>:<>
      <div className="preview-options">{current&&panel(current,true)}{panel(start,false)}</div>
      <div className="review-issues">{[...issues].sort(([,a],[,b])=>Number(a.severity==='warning')-Number(b.severity==='warning')).map(([key,issue])=>{
        const localStop=issue.nodeId&&checks.local?.stops.get(issue.nodeId);
        return <article key={key}>
          <StatusBadge tone={issue.severity==='warning'||localStop?'warning':'danger'}>{issue.severity==='warning'?'提醒':localStop?'下游待修复':'需要修复'}</StatusBadge>
          <span>{issue.nodeId&&codes?.get(issue.nodeId)} {issue.message}</span>
          <Button size="sm" onClick={()=>issue.nodeId?onLocate(issue):onStory()}>{issue.nodeId?'定位问题':'返回故事画布'}</Button>
        </article>;
      })}</div>
    </>}
  </section>;
}

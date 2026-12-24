// Adapted from the reference workspace in InfiniteInteraction/app/infinite/Workbench.tsx.
import {useState} from 'react';
import {Plus, BookOpen} from 'lucide-react';
import {PageHeader, Card, EmptyState} from './app/_components/ui/surface';
import {Button} from './app/_components/ui/button';
import {useConfirmation} from './app/_components/ui/confirmation';
import ReferenceDialog from './app/infinite/ReferenceDialog';
import type {MediaAsset} from './app/infinite/media-client';
import type {CloudProject,Operation,ReferenceEditorInput} from './app/infinite/model';
import {assetUses} from '../core/references.mjs';

export function localLibrary(project:CloudProject):MediaAsset[]{
  const uses=assetUses(project);
  return project.assets.map(a=>({...a,status:a.metadata?.missing?'failed':'ready',
    error:a.metadata?.missing?'本地素材不可用，请检查 '+String(a.metadata.localPath||a.id):null,
    usage:{draft:uses.get(a.id)??[],publishedVersions:0,generatedJobs:0,generationReferences:0}}));
}

type Props={project:CloudProject;saving:boolean;run:(ops:Operation[])=>Promise<boolean>;
  trackDraft:(ops:Operation[])=>void;focusId?:string};
export default function References({project,saving,run,trackDraft,focusId}:Props){
  const focus=project.references.find(r=>r.id===focusId);
  const [category,setCategory]=useState(focus?.category??'person');
  const [edit,setEdit]=useState<ReferenceEditorInput|null>(focus??null);
  const {confirm,confirmation}=useConfirmation(project.id);
  const rows=project.references.filter(r=>r.category===category);
  return <section className="page-content">
    <PageHeader as="div" className="page-title">
      <div><p className="eyebrow">故事中的人与世界</p><h1>设定</h1></div>
      <Button variant="primary" className="primary" disabled={saving} onClick={()=>setEdit({
        id:crypto.randomUUID(),category,name:'',description:'',assetIds:[]})}><Plus aria-hidden="true"/>新建设定</Button>
    </PageHeader>
    <div className="tabs">{(['person','scene','voice','prop'] as const).map((kind,i)=>
      <Button key={kind} className={category===kind?'active':''} aria-pressed={category===kind}
        onClick={()=>setCategory(kind)}>{['人物','场景','音色','道具'][i]}</Button>)}</div>
    <div className="reference-grid">{rows.map(ref=>{
      const primary=project.assets.find(a=>a.id===ref.assetIds[0]);
      const missing=ref.assetIds.filter(id=>!project.assets.find(a=>a.id===id)?.path);
      return <Card as="article" className="reference-card" key={ref.id}>
        <h2>{ref.name}</h2><p>{ref.description}</p>
        <p>{ref.assetIds.length} 个文件 · 首选 {primary?.name}（{primary?.id}）</p>
        {!!missing.length&&<p role="alert">文件缺失 · {missing.join('、')}</p>}
        {primary?.path&&primary.type==='image'&&<img className="reference-cover" src={primary.path} alt={ref.name+'首选参考图'} loading="lazy"/>}
        {primary?.path&&primary.type==='audio'&&<audio controls preload="none" src={primary.path} aria-label={primary.name}/>}
        <Button disabled={saving} onClick={()=>setEdit(ref)}>编辑</Button>
        <Button disabled={saving} onClick={async()=>{
          if(await confirm({title:'移除设定',description:'移除「'+ref.name+'」？素材文件将保留，可以通过撤销恢复。',
            confirmLabel:'移除',destructive:true}))await run([{type:'reference.remove',id:ref.id}]);
        }}>移除</Button>
      </Card>
    })}</div>
    {!rows.length&&<EmptyState as="div" className="empty-state"><BookOpen size={32}/><h2>记录创作参考</h2>
      <p>{category==='voice'?'保存音色说明及音频文件，作为创作参考。':'填写名称与简介，选择图片文件后保存。'}</p></EmptyState>}
    {edit&&<ReferenceDialog project={project} reference={edit} saving={saving} trackDraft={trackDraft}
      onClose={()=>setEdit(null)} onRun={async ops=>{
        if(!await run(ops))return false;
        if(ops[0].type==='reference.upsert')setCategory(ops[0].reference.category);
        return true;
      }}/>}
    {confirmation}
  </section>
}

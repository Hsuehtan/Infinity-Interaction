// Project-wide references shared by the editor, agent and local write guard.
const list = value => Array.isArray(value) ? value : [];
const validText = (value,max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
export function referenceIssues(project) {
  const issues = [], seen = new Set();
  const assets = new Map(list(project?.assets).filter(Boolean).map(a=>[a.id,a]));
  list(project?.references).forEach((r,i)=>{
    const path='references['+i+']';
    const error=message=>issues.push({path,message,severity:'error'});
    if (!r || r.schemaVersion!==2 || !['person','scene','voice','prop'].includes(r.category) ||
        !validText(r.id,100) || !/^[a-zA-Z0-9:_-]+$/.test(r.id) || seen.has(r.id) ||
        !validText(r.name,120) || !validText(r.description,10000) ||
        !r.details || typeof r.details!=='object' || Array.isArray(r.details) || Object.keys(r.details).length ||
        Object.keys(r).some(k=>!['schemaVersion','category','id','name','description','details','assetIds'].includes(k))) {
      error('请检查设定 ID、类别、名称、简介及字段'); return;
    }
    seen.add(r.id);
    const type=r.category==='voice'?'audio':'image';
    if (!list(r.assetIds).length || new Set(r.assetIds).size!==r.assetIds.length)
      error('请为「'+r.name+'」选择至少一个文件，且不要重复');
    for (const id of list(r.assetIds)) if (typeof id!=='string' || assets.get(id)?.type!==type)
      error('「'+r.name+'」只能绑定已登记的'+(type==='audio'?'音频':'图片'));
  });
  for (const [id,a] of assets) {
    const s=a.metadata?.frameSource;
    if (s===undefined) continue;
    if (a.type!=='image'|| !s || assets.get(s.assetId)?.type!=='video' ||
        !['first','last'].includes(s.edge) || !validText(s.nodeId,160) || !validText(s.clipId,160) ||
        !Number.isFinite(s.sourceTime) || s.sourceTime<0 || !Number.isInteger(s.frameIndex) || s.frameIndex<0 ||
        !/^[\da-f]{64}$/.test(s.digest)) {
      issues.push({path:'assets['+list(project.assets).indexOf(a)+'].metadata.frameSource',message:'抽帧来源无效 '+id,severity:'error'});
    }
  }
  return issues;
}

export function assetUses(project) {
  const uses=new Map();
  function add(id,location){
    if(typeof id!=='string'||!id)return;
    if(!uses.has(id)) uses.set(id,[]);
    uses.get(id).push(location);
  }
  function visit(value, location){
    if(!value || typeof value!=='object')return;
    for (const [key,v] of Object.entries(value)) {
      if (key==='assetId'||key.endsWith('AssetId')) add(v,location);
      else if(key==='assetIds'||key.endsWith('AssetIds'))for(const id of list(v))add(id,location);
      // Resource slot names are author-defined, even heroAssetId can hold an object.
      if (v && typeof v==='object') visit(v,location);
    }
  }
  for(const ref of list(project.references)) for(const [i,id] of list(ref.assetIds).entries())
    add(id,{kind:'reference',referenceId:ref.id,label:'设定 · '+ref.name+(i===0?'（首选）':'')});
  for(const node of list(project.graph?.nodes)){
    for(const track of list(node.data?.timeline?.tracks))for(const clip of list(track.clips)){
      const label=(node.data.title||node.id)+' · '+(clip.authorAlias||clip.name||clip.id);
      visit(clip,{kind:'timeline',nodeId:node.id,clipId:clip.id,label});
    }
  }
  for(const c of list(project.achievements?.components))visit(c,{kind:'achievement',label:'成就组件 · '+c.name});
  for(const a of list(project.assets)){
    const source=a.metadata?.frameSource;
    if(source)add(source.assetId,{kind:'frame',label:(source.edge==='first'?'首帧':'尾帧')+' · '+(a.name||a.id)});
    visit(a.metadata?.generationSource,{kind:'generation',label:'生成素材 · '+(a.name||a.id)});
  }
  return uses;
}

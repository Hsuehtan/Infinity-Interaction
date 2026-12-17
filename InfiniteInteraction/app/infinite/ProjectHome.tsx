'use client';
import { ArrowRight, Film, Import, Layers, Plus, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/app/_components/ui/button';
import { Input, Select } from '@/app/_components/ui/input';
import { Card, EmptyState, PageHeader, Toolbar } from '@/app/_components/ui/surface';
import { nodeTitle, type CloudProject } from './model';
import { readView, shortCodes, viewKey } from './story-layout';
import ProjectCover from './ProjectCover';

const sceneKey = (actorId:string) => 'infinite:last-scene:' + actorId;
export function rememberProjectScene(actorId:string, projectId:string, sceneId:string) {
  try {
    localStorage.setItem(sceneKey(actorId), JSON.stringify({projectId, sceneId}));
  } catch { /* Navigation works without persistent browser settings. */ }
}

function lastEdit(actorId:string, projects:CloudProject[]) {
  try {
    const last = JSON.parse(localStorage.getItem(sceneKey(actorId)) ?? 'null');
    const project = projects.find(item => item.id === last?.projectId);
    if (project) {
      const scene = project.graph.nodes.find(node => node.id === last.sceneId);
      const order = readView(viewKey(project.id,actorId),project.graph).order;
      const code = scene && shortCodes(project.graph.nodes,order).get(scene.id);
      return {project, scene, code};
    }
  } catch { /* Ignore corrupted and inaccessible preferences. */ }
  return {project:projects[0], scene:undefined, code:undefined};
}

function ProjectName({title}:{title:string}) {
  const suffix = title.match(/(?:\s*[-·_]?\s*(?:v\d+(?:\.\d+)*|第\d+版|[（(]\d+[)）]))$/i)?.[0];
  const base = suffix ? title.slice(0, -suffix.length) : title;
  return <span className="project-name" title={title}>
    <strong>{base || title}</strong>
    {base && suffix && <span className="project-version">{suffix}</span>}
  </span>;
}

type Props = {
  projects:CloudProject[];
  actorId:string;
  onCreate:()=>void;
  onImport:()=>void;
  onOpen:(projectId:string, sceneId?:string)=>void;
};

export default function ProjectHome({projects,actorId,onCreate,onImport,onOpen}:Props) {
  const [query,setQuery] = useState('');
  const [sort,setSort] = useState('updated');
  const filter = query.trim().toLowerCase();
  const matches = projects.filter(project => project.title.toLowerCase().includes(filter)).sort((a,b) =>
    sort === 'name' ? a.title.localeCompare(b.title,'zh-CN',{numeric:true}) : Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
  );
  const {project:recent, scene, code} = useMemo(()=>lastEdit(actorId,projects),[actorId,projects]);

  return <section className="page-content project-home">
    <PageHeader className="page-title">
      <h1>项目首页</h1>
      <Toolbar className="page-actions">
        {!!projects.length && <div className="home-search"><Search size={16} aria-hidden="true"/>
          <Input aria-label="搜索项目" placeholder="搜索项目" value={query} onChange={e=>setQuery(e.target.value)}/>
          {query && <Button variant="ghost" size="icon" aria-label="清空搜索" onClick={()=>setQuery('')}><X size={16}/></Button>}
        </div>}
        <Button onClick={onImport}><Import size={16} aria-hidden="true"/>导入旧工程</Button>
        <Button variant="primary" className="primary" onClick={onCreate}><Plus size={16} aria-hidden="true"/>新建项目</Button>
      </Toolbar>
    </PageHeader>
    {recent && !filter && <Card className="home-recent">
      <ProjectCover project={recent}/>
      <div><span>{scene ? '最近编辑' : '最近更新'}</span><ProjectName title={recent.title}/></div>
      <div><span>{scene?'上次停留':'打开位置'}</span><strong>{scene ? code + ' ' + nodeTitle(scene) : '故事画布'}</strong></div>
      <Button onClick={()=>onOpen(recent.id,scene?.id)}>{scene ? '继续编辑' : '打开画布'}<ArrowRight size={16} aria-hidden="true"/></Button>
    </Card>}
    {!!projects.length && <div className="home-list-heading">
      <h2 aria-live="polite">{filter ? '搜索结果' : '全部项目'} <small>{matches.length}</small></h2>
      <Select aria-label="项目排序" value={sort} onChange={event=>setSort(event.target.value)}>
        <option value="updated">最近更新</option><option value="name">项目名称</option>
      </Select>
    </div>}
    {matches.length ? <div className="project-grid">{matches.map(project =>
      <Button variant="surface" className="project-card" key={project.id} onClick={()=>onOpen(project.id)}>
        <span className="project-cover"><ProjectCover project={project}/><span className="project-count"><Layers size={13} aria-hidden="true"/>{project.graph.nodes.length} 个场景</span></span>
        <ProjectName title={project.title}/>
        <time dateTime={project.updatedAt}>{new Date(project.updatedAt).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})} 更新</time>
      </Button>
    )}</div> : filter
      ? <EmptyState className="empty-state"><Search size={30}/><h2>没有匹配的项目</h2><Button onClick={()=>setQuery('')}>显示全部项目</Button></EmptyState>
      : <EmptyState className="empty-state"><Film size={40}/><h2>让故事有不同的走向</h2><p>创建空白项目，或导入已有 OpenFMV 工程。</p></EmptyState>}
  </section>;
}

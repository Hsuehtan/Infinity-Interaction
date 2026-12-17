'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  AlertCircle, BookOpen, CloudCheck, FileText, FolderOpen, GitBranch, Infinity as InfinityIcon,
  Library, LoaderCircle, LogOut, PanelLeftClose, PanelLeftOpen, Play, Redo2, Scissors, Settings2,
  SlidersHorizontal, Trophy, Undo2, Upload, WandSparkles,
} from 'lucide-react';
import { Button } from '@/app/_components/ui/button';
import type { View } from './navigation';
import type { CloudProject } from './model';
import './workbench-shell.css';

const links = [
  ['project','项目概况',FileText], ['story','故事画布',GitBranch], ['studio','场景剪辑',Scissors],
  ['workshop','AI 工坊',WandSparkles], ['assets','素材库',Library], ['references','设定',BookOpen],
  ['achievements','成就',Trophy], ['play','试玩',Play], ['publish','发布',Upload], ['models','模型 API',Settings2],
] as const;

const query = '(max-width: 1159px)';
const narrowScreen = () => window.matchMedia?.(query).matches ?? false;
function watchScreen(notify:()=>void) {
  const screen = window.matchMedia?.(query);
  screen?.addEventListener('change',notify);
  return () => screen?.removeEventListener('change',notify);
}

type Props = {
  viewerId:string; project:CloudProject|null; view:View; canConfigure:boolean; canEditScene:boolean;
  saving:boolean; dirty:boolean; failed:boolean; settingsDirty:boolean;
  onHome:()=>void; onNavigate:(view:View)=>void; onAgent:()=>void; onLogout:()=>void;
  onHistory:(action:'undo'|'redo')=>void; children:ReactNode;
};

export default function WorkspaceFrame({
  viewerId,project,view,canConfigure,canEditScene,saving,dirty,failed,settingsDirty,
  onHome,onNavigate,onHistory,onAgent,onLogout,children,
}:Props) {
  const narrow = useSyncExternalStore(watchScreen,narrowScreen,()=>false);
  const preference = 'ii.sidebar.v1:' + viewerId;
  const [compact,setCompact] = useState(()=>{
    try {return localStorage.getItem(preference)==='closed';} catch {return false;}
  });
  const [drawer,setDrawer] = useState(false);
  const expanded = narrow ? drawer : !compact;
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const focusToggle = useRef(false);
  useEffect(()=>{if(!narrow)setDrawer(false);},[narrow]);
  useEffect(()=>{
    if (!focusToggle.current) return;
    focusToggle.current=false;
    (expanded?close:trigger).current?.focus();
  },[expanded]);
  function toggle() {
    focusToggle.current=true;
    if(narrow) return setDrawer(!drawer);
    setCompact(!compact);
    try {localStorage.setItem(preference,compact?'open':'closed');} catch { /* Optional layout preference. */ }
  }
  function run(action:()=>void) {
    if(narrow) toggle();
    action();
  }
  const status = saving ? '保存中…' : failed ? '保存失败，请重试' : dirty ? '尚未保存' : settingsDirty ? '设置未保存' : '云端已保存';
  const attention = failed || dirty || settingsDirty;
  const StateIcon = saving ? LoaderCircle : attention ? AlertCircle : CloudCheck;
  const workspace = project && (view==='studio'||view==='story');
  return <div className={'workbench ii-frame'+(expanded&&!narrow?'':' collapsed')+(drawer&&narrow?' drawer-open':'')}>
    {!expanded && <div className="ii-ui sidebar-trigger">
      <Button size="sm" ref={trigger} aria-expanded={false} aria-label="展开侧栏" title={'展开侧栏'+(project?' · '+status:'')} onClick={toggle}>
        <PanelLeftOpen size={18}/>{project && (saving||attention) && <i className={failed?'failed':''}/>}
      </Button>
      {project && <span role="status" className="sr-only">{status}</span>}
    </div>}
    {expanded && <>
      {narrow && <div className="sidebar-backdrop" aria-hidden onClick={toggle}/>}
      <aside className="project-nav ii-ui" data-ui-scope aria-label="工作台导航" role={narrow?'dialog':undefined} aria-modal={narrow||undefined}
        onKeyDown={e=>{
          if(!narrow) return;
          if(e.key==='Escape'){e.preventDefault();toggle();}
          if(e.key==='Tab'){
            const buttons=e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled');
            const first=buttons[0],last=buttons[buttons.length-1];
            if(e.shiftKey && e.target===first){e.preventDefault();last.focus();}
            if(!e.shiftKey && e.target===last){e.preventDefault();first.focus();}
          }
        }}>
        <div className="sidebar-brand">
          <Button variant="ghost" aria-label="Infinite Interaction 项目首页" onClick={()=>run(onHome)}>
            <InfinityIcon size={24}/><span>Infinite<br/>Interaction</span>
          </Button>
          <Button size="sm" ref={close} variant="ghost" aria-expanded aria-label="收起侧栏" onClick={toggle}><PanelLeftClose size={17}/></Button>
        </div>
        <nav aria-label="项目导航">
          <Button variant="ghost" className={'nav-item'+(!project&&view!=='models'?' active':'')} aria-current={!project&&view!=='models'?'page':undefined} onClick={()=>run(onHome)}>
            <FolderOpen/><span>项目首页</span>
          </Button>
          {project && <div className="project-label" title={project.title}>{project.title}</div>}
          {links.map(([id,label,Icon])=>{
            if(id==='models'?!canConfigure:!project) return null;
            const disabled=id==='studio'&&!canEditScene;
            return <Button key={id} className={'nav-item'+(view===id?' active':'')} variant="ghost"
              disabled={disabled} title={disabled?'在故事画布中选择场景后剪辑':label}
              aria-current={view===id?'page':undefined} onClick={()=>run(()=>onNavigate(id))}>
              <Icon/><span>{label}</span>
            </Button>;
          })}
        </nav>
        <div className="nav-footer">
          {project && <div className="save-summary">
            <span role="status" data-tone={failed?'danger':attention?'pending':'ready'} title={status+' · r'+project.revision}>
              <StateIcon size={15}/>{status}<small className="sr-only">r{project.revision}</small>
            </span>
            <Button variant="ghost" size="icon" aria-label="撤销" disabled={saving || (!project.canUndo&&!dirty)} onClick={()=>onHistory('undo')}><Undo2 size={16}/></Button>
            <Button variant="ghost" size="icon" aria-label="重做" disabled={saving||dirty||!project.canRedo} onClick={()=>onHistory('redo')}><Redo2 size={16}/></Button>
          </div>}
          <Button variant="ghost" className="nav-item" onClick={()=>run(onAgent)}><SlidersHorizontal/><span>外部 Agent</span></Button>
          <Button variant="ghost" className="nav-item" onClick={()=>run(onLogout)}><LogOut/><span>退出</span></Button>
        </div>
      </aside>
    </>}
    <main className={'work-area'+(workspace?'':' ii-ui')} data-ui-scope={workspace?undefined:''} inert={narrow&&drawer}>{children}</main>
  </div>;
}

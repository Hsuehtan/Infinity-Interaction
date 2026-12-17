import React, {act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import ProjectHome,{rememberProjectScene} from '../../app/infinite/ProjectHome';
import ProjectSettings from '../../app/infinite/ProjectSettings';
import ImportProjectDialog from '../../app/infinite/ImportProjectDialog';
import AchievementsPage from '../../app/infinite/achievements/AchievementsPage';
import {CloudSaveController} from '../../app/_features/project-session/cloud-save-controller';
import type {PendingSave} from '../../app/_features/project-session/cloud-recovery';
import {viewKey} from '../../app/infinite/story-layout';
import {apiForm} from '../../app/infinite/client';
import {blankDocument,blankTimeline,type CloudProject,type Operation} from '../../app/infinite/model';
import {initialCheckpoints} from '../../shared/checkpoint-policy';
import {emptyAchievements} from '../../shared/achievements';
import type {TimelineMediaClip} from '../../app/_types';

vi.mock('../../app/infinite/client',()=>({apiForm:vi.fn()}));
(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
let root:Root,host:HTMLDivElement;
beforeEach(()=>{
  const data = new Map<string,string>();
  vi.stubGlobal('localStorage',{
    setItem:(key:string,value:string)=>data.set(key,value),
    getItem:(key:string)=>data.get(key) ?? null,
    get length(){return data.size;}
  });
  host=document.createElement('div');
  document.body.append(host);
  root=createRoot(host);
});
afterEach(()=>{
  act(()=>root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const project:CloudProject={
  ...blankDocument('小街画展 v2.3'),id:'project',revision:1,createdAt:'',updatedAt:'2026-01-01T00:00:00Z',
  assets:[],canUndo:false,canRedo:false,
  graph:{edges:[],nodes:[
    {id:'s',type:'scene',position:{x:0,y:0},data:{type:'scene',title:'给天空配色'}},
    {id:'start',type:'start',position:{x:0,y:0},data:{type:'start',title:'入口',timeline:{...blankTimeline(),tracks:[
      {id:'t',type:'media',name:'主轨',clips:[{id:'c',type:'image',assetId:'photo',startTime:0,src:'https://example.org/ignored'} as TimelineMediaClip]}
    ]}}}
  ]}
};
const render=(element:React.ReactNode)=>act(async()=>{root.render(element);});
const button=(name:string)=>[...document.querySelectorAll('button')].find(item=>item.textContent===name)!;
const click=(name:string)=>act(async()=>{button(name).click();});
const input=(selector:string,value:string)=>act(async()=>{
  const element=document.querySelector<HTMLInputElement>(selector)!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(element,value);
  element.dispatchEvent(new Event('input',{bubbles:true}));
});
const pickFile=(index=0)=>act(async()=>{
  const file=document.querySelectorAll<HTMLInputElement>('input[type=file]')[index];
  Object.defineProperty(file,'files',{configurable:true,value:[new File(['bytes'],index?'x.png':'p.zip')]});
  file.dispatchEvent(new Event('change',{bubbles:true}));
});

describe('workbench home and project settings',()=>{
  it('uses authenticated start media, filters projects and opens the scene from the current account only',async()=>{
    const onOpen=vi.fn();
    const projects=[project,{...project,id:'other',title:'短片'}];
    const props={projects,onCreate:vi.fn(),onImport:vi.fn(),onOpen};
    localStorage.setItem(viewKey(project.id,'author'), JSON.stringify({
      order:['start','removed','s'],groups:[],overrides:[],picture:false
    }));
    rememberProjectScene('author',project.id,'s');
    await render(<ProjectHome {...props} actorId="author"/>);
    expect(host.querySelector('.project-card img')?.getAttribute('src')).toBe('/api/projects/project/assets/photo/content');
    expect(host.querySelector('.project-version')?.textContent?.trim()).toBe('v2.3');
    expect(host.querySelector('.home-recent')?.textContent).toContain('#003 给天空配色');
    await click('继续编辑');
    expect(onOpen).toHaveBeenCalledWith('project','s');
    await render(<ProjectHome {...props} actorId="another"/>);
    expect(button('继续编辑')).toBeUndefined();
    await input('.home-search input','短片');
    expect(host.querySelectorAll('.project-card')).toHaveLength(1);
    expect(host.querySelector('.project-card')?.textContent).toContain('短片');
  });

  it('falls back to the project canvas if the last scene is missing',async()=>{
    rememberProjectScene('author','project','deleted');
    const onOpen=vi.fn();
    await render(<ProjectHome projects={[project]} actorId="author" onOpen={onOpen} onCreate={vi.fn()} onImport={vi.fn()}/>);
    await click('打开画布');
    expect(onOpen).toHaveBeenCalledWith('project',undefined);
  });

  it('guards navigation, preserves failed saves and allows explicit discard',async()=>{
    const onRun=vi.fn(async()=>false);
    let guard:(()=>Promise<boolean>)|null=null;
    const dirty=vi.fn();
    await render(<ProjectSettings project={project} saving={false} onRun={onRun} onDirtyChange={dirty} registerLeaveGuard={fn=>{guard=fn;}}/>);
    await input('[name=title]','未保存');
    expect(dirty).toHaveBeenLastCalledWith(true);
    let pending!:Promise<boolean>;
    await act(async()=>{pending=guard!();});
    await click('保存并离开');
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('保存未完成');
    await click('继续编辑');
    expect(await pending).toBe(false);
    expect(host.querySelector<HTMLInputElement>('[name=title]')!.value).toBe('未保存');
    await act(async()=>{pending=guard!();});
    await click('放弃修改');
    expect(await pending).toBe(true);
    expect(dirty).toHaveBeenLastCalledWith(false);
    expect(host.querySelector<HTMLInputElement>('[name=title]')!.value).toBe(project.title);
    expect(localStorage.length).toEqual(0);
  });

  it('saves each form independently and prompts for remaining checkpoint edits',async()=>{
    const onRun=vi.fn(async()=>true);
    let guard:(()=>Promise<boolean>)|null=null;
    const changed=vi.fn();
    await render(<ProjectSettings project={project} saving={false} onRun={onRun} onDirtyChange={changed} registerLeaveGuard={fn=>{guard=fn;}}/>);
    await input('[name=title]','项目名修改');
    await act(async()=>host.querySelector<HTMLInputElement>('.checkpoint-settings input[type=checkbox]')!.click());
    await click('保存设置');
    expect(onRun).toHaveBeenCalledWith([{type:'project.rename',title:'项目名修改'},{type:'project.settings',...project.settings}]);
    expect(changed).toHaveBeenLastCalledWith(true);
    let pending!:Promise<boolean>;
    await act(async()=>{pending=guard!();});
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('保存本机存档策略？');
    await click('继续编辑');
    expect(await pending).toBe(false);
    await click('保存存档策略');
    expect(onRun).toHaveBeenLastCalledWith([{type:'checkpoints.set',policy:{...initialCheckpoints,enabled:!initialCheckpoints.enabled}}]);
    expect(changed).toHaveBeenLastCalledWith(false);
  });

  it('saves settings and checkpoint drafts together only on confirmed leave and preserves both on error',async()=>{
    const onRun=vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    let guard:(()=>Promise<boolean>)|null=null;
    await render(<ProjectSettings project={project} saving={false} onRun={onRun} registerLeaveGuard={fn=>{guard=fn;}}/>);
    await input('[name=title]','项目修改');
    await act(async()=>host.querySelector<HTMLInputElement>('.checkpoint-settings input[type=checkbox]')!.click());
    let pending!:Promise<boolean>;
    await act(async()=>{pending=guard!();});
    expect(onRun).not.toHaveBeenCalled();
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('保存项目设置和本机存档策略？');
    await click('保存并离开');
    expect(onRun).toHaveBeenCalledWith([
      {type:'project.rename',title:'项目修改'},{type:'project.settings',...project.settings},
      {type:'checkpoints.set',policy:{...initialCheckpoints,enabled:!initialCheckpoints.enabled}}
    ]);
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('保存未完成');
    expect(host.querySelector<HTMLInputElement>('[name=title]')!.value).toBe('项目修改');
    expect(host.querySelector<HTMLInputElement>('.checkpoint-settings input[type=checkbox]')!.checked).toBe(!initialCheckpoints.enabled);
    await click('保存并离开');
    expect(await pending).toBe(true);
    expect(await guard!()).toBe(true);
  });

  it('holds failed save-and-leave until global recovery replays the original request',async()=>{
    const changed=vi.fn();
    const sent:string[]=[];
    let current=project;
    let guard:(()=>Promise<boolean>)|null=null;
    const pending={current:null as PendingSave|null};
    const controller=new CloudSaveController({
      base:()=>current,draft:()=>({dirty:false,graph:current.graph}),pending,paused:{current:false},busy:{current:false},
      accept:value=>{current=value;},markClean:vi.fn(),persist:()=>true,saving:vi.fn(),error:vi.fn(),
      send:async(_id,body)=>{
        sent.push(body);
        if(sent.length===1)throw new Error('请求超时');
        const [rename,settings,checkpoints]=JSON.parse(body).operations;
        return {...project,revision:2,title:rename.title,settings:{ratio:settings.ratio,language:settings.language},
          checkpoints:Object.fromEntries(Object.entries(checkpoints.policy).reverse()) as typeof initialCheckpoints};
      }
    });
    const view=()=>render(<ProjectSettings project={current} saving={false} hasPendingSave={!!pending.current}
      onRun={operations=>controller.run(operations)} onDirtyChange={changed} registerLeaveGuard={fn=>{guard=fn;}}/>);
    await view();
    await input('[name=title]','  画展续集  ');
    await act(async()=>host.querySelector<HTMLInputElement>('.checkpoint-settings input[type=checkbox]')!.click());
    let leaving!:Promise<boolean>;
    await act(async()=>{leaving=guard!();});
    await click('保存并离开');
    await view();
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('页面顶部重试保存');
    expect(button('保存并离开').disabled).toBe(true);
    expect(button('放弃修改').disabled).toBe(true);
    await click('继续编辑');
    expect(await leaving).toBe(false);
    expect(button('保存设置').disabled).toBe(true);
    expect(button('保存存档策略').disabled).toBe(true);
    expect(await controller.flush()).toBe(false);
    expect(sent).toHaveLength(1);
    expect(await controller.retry()).toBe(true);
    await view();
    expect(sent[1]).toEqual(sent[0]);
    expect(changed).toHaveBeenLastCalledWith(false);
    expect(host.querySelector<HTMLInputElement>('[name=title]')!.value).toBe('画展续集');
    expect(host.textContent).not.toContain('保存未完成');
    expect(host.textContent).not.toContain('其他操作中变化');
    expect(await guard!()).toBe(true);
  });

  it('keeps text entered after a failure even when it matches the pre-retry baseline',async()=>{
    const changed=vi.fn(),onRun=vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const view=(p:CloudProject,pending=false)=>render(<ProjectSettings project={p} saving={false} hasPendingSave={pending}
      onRun={onRun} onDirtyChange={changed}/>);
    await view(project);
    await input('[name=title]','上次提交');
    await click('保存设置');
    await view(project,true);
    await input('[name=title]',project.title);
    await view({...project,revision:2,title:'上次提交'});
    expect(changed).toHaveBeenLastCalledWith(true);
    expect(host.querySelector<HTMLInputElement>('[name=title]')!.value).toBe(project.title);
    expect(host.textContent).not.toContain('其他操作中变化');
    expect(button('保存设置').disabled).toBe(false);
    await click('保存设置');
    expect(onRun).toHaveBeenLastCalledWith([{type:'project.rename',title:project.title},{type:'project.settings',...project.settings}]);
  });

  it('retains later policy edits and does not replay the independent settings form',async()=>{
    const onRun=vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const view=(p:CloudProject,pending=false)=>render(<ProjectSettings project={p} saving={false} hasPendingSave={pending} onRun={onRun}/>);
    const toggle=()=>act(async()=>host.querySelector<HTMLInputElement>('.checkpoint-settings input[type=checkbox]')!.click());
    await view(project);
    await toggle();
    await click('保存存档策略');
    await view(project,true);
    await toggle();
    await view({...project,revision:2,checkpoints:{...initialCheckpoints,enabled:true}});
    expect(host.querySelector<HTMLInputElement>('.checkpoint-settings input[type=checkbox]')!.checked).toBe(false);
    expect(host.textContent).not.toContain('其他操作中变化');
    expect(host.textContent).not.toContain('保存未完成');
    await click('保存存档策略');
    expect(onRun).toHaveBeenLastCalledWith([{type:'checkpoints.set',policy:initialCheckpoints}]);
  });

  it('does not silently replace a checkpoint draft if the cloud policy changes',async()=>{
    const onRun=vi.fn(async()=>true);
    const form=(p:CloudProject)=><ProjectSettings project={p} saving={false} onRun={onRun}/>;
    await render(form(project));
    await act(async()=>host.querySelector<HTMLInputElement>('.checkpoint-settings input[type=checkbox]')!.click());
    await render(form({...project,checkpoints:{...initialCheckpoints,entry:'manual'}}));
    expect(host.textContent).toContain('本机存档策略已在其他操作中变化');
    await click('重新载入存档策略');
    expect(host.querySelector<HTMLInputElement>('.checkpoint-settings input[type=checkbox]')!.checked).toBe(initialCheckpoints.enabled);
    expect(onRun).not.toHaveBeenCalled();
  });

  it('warns immediately on external changes, reuses untouched remote settings and checks custom languages',async()=>{
    const onRun=vi.fn(async()=>true);
    const updated={...project,settings:{...project.settings,language:'fr-FR'}};
    let guard:(()=>Promise<boolean>)|null=null;
    const settings=(value:CloudProject)=><ProjectSettings project={value} saving={false} onRun={onRun} registerLeaveGuard={fn=>{guard=fn;}}/>;
    await render(settings(project));
    await input('[name=title]','新项目');
    await render(settings(updated));
    expect(host.textContent).toContain('其他操作中变化');
    expect(button('保存设置').disabled).toBe(true);
    await click('保留输入');
    expect(host.querySelector<HTMLInputElement>('[name=language]')!.value).toBe('fr-FR');
    await input('[name=language]','foo_123');
    expect(host.textContent).toContain('语言标识无效');
    expect(button('保存设置').disabled).toBe(true);
    await input('[name=language]','it-IT');
    await click('9:16');
    expect(host.querySelector('[data-ratio="9:16"]')).not.toBeNull();
    let pending!:Promise<boolean>;
    await act(async()=>{pending=guard!();});
    await click('保存并离开');
    expect(await pending).toBe(true);
    expect(await guard!()).toBe(true);
    expect(onRun).toHaveBeenCalledWith([{type:'project.rename',title:'新项目'},{type:'project.settings',ratio:'9:16',language:'it-IT'}]);
    expect(host.querySelector('a[download]')?.getAttribute('href')).toEqual('/api/projects/project/export');
  });
});

describe('project import',()=>{
  it('keeps a preflight error inside the dialog and forgets it on cancel without disturbing another notice',async()=>{
    const setOpen=vi.fn();
    function dialog(open:boolean) {
      return <><div role="alert">真实恢复提示</div><ImportProjectDialog open={open} onOpenChange={setOpen} onImported={vi.fn()}/></>;
    }
    vi.mocked(apiForm).mockRejectedValueOnce(new Error('损坏文件'));
    await render(dialog(true));
    await pickFile();
    await click('开始预检');
    expect(document.querySelector('[role=dialog] [role=alert]')?.textContent).toContain('损坏文件');
    expect(document.activeElement?.closest('[role=dialog]')).not.toBeNull();
    expect(button('确认导入并新建')).toBeUndefined();
    await click('取消');
    expect(setOpen).toHaveBeenCalledWith(false);
    await render(dialog(false));
    await render(dialog(true));
    expect(document.body.textContent).not.toContain('损坏文件');
    expect(host.textContent).toContain('真实恢复提示');
    expect(document.querySelector('[aria-current=step]')?.textContent).toContain('选择文件');
  });

  it('invalidates confirmation when a replacement changes and reuses the command id on a commit retry',async()=>{
    const report={title:'工程',format:'zip',issues:[],canImport:true,relinks:[{type:'image',assetId:'m',name:'参考图'}]};
    vi.mocked(apiForm).mockResolvedValueOnce(report).mockResolvedValueOnce({...report,relinks:[]}).mockRejectedValueOnce(new Error('稍后重试')).mockResolvedValueOnce(project);
    const imported=vi.fn();
    await render(<ImportProjectDialog open onOpenChange={vi.fn()} onImported={imported}/>);
    await pickFile();
    await click('开始预检');
    expect(button('确认导入并新建').disabled).toBe(true);
    await pickFile(1);
    expect(button('确认导入并新建')).toBeUndefined();
    await click('重新预检');
    await act(async()=>document.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
    await click('确认导入并新建');
    await click('确认导入并新建');
    const commits=vi.mocked(apiForm).mock.calls.filter(([url])=>url.endsWith('/commit'));
    expect(commits).toHaveLength(2);
    expect(commits[0][1].get('commandId')).toBeTruthy();
    expect(commits[0][1].get('commandId')).toEqual(commits[1][1].get('commandId'));
    expect(commits[0][1].get('relink:m')).toBeTruthy();
    expect(imported).toHaveBeenCalledWith(project);
  });
});

describe('achievement entry',()=>{
  it('uses one start action and keeps the saved metric selected',async()=>{
    const run=vi.fn(async(operations:Operation[])=>operations.length>0);
    const view=(value:CloudProject)=><AchievementsPage project={value} registerLeaveGuard={vi.fn()} onRun={run} onLocate={vi.fn()}/>;
    await render(view(project));
    expect(host.querySelectorAll('.ii-button-primary')).toHaveLength(1);
    await click('新建成就');
    expect(host.querySelector('.achievement-start')).toBeNull();
    expect(button('新建成就')).toBeUndefined();
    await click('保存');
    const operation=run.mock.calls[0][0][0];
    if(operation.type!=='achievement.upsert')throw new Error('Expected achievement upsert');
    const {definition}=operation;
    await render(view({...project,achievements:{...emptyAchievements(),definitions:[definition]}}));
    expect(host.querySelector('.achievement-library .selected')?.textContent).toContain(definition.name);
  });

  it('offers a direct path to defining a component metric while retaining standalone components',async()=>{
    await render(<AchievementsPage project={project} registerLeaveGuard={vi.fn()} onRun={vi.fn()} onLocate={vi.fn()}/>);
    await act(async()=>{
      host.querySelectorAll('[role=tab]')[1].dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0}));
    });
    expect(host.querySelectorAll('.ii-button-primary')).toHaveLength(1);
    expect(button('直接创建空白组件')).toBeDefined();
    await click('去定义指标');
    expect(host.querySelector('[role=tab][aria-selected=true]')?.textContent).toContain('成就定义');
    expect(host.querySelector('.achievement-definition-form')).not.toBeNull();
  });
});

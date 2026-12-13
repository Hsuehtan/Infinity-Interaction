import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {NextIntlClientProvider} from 'next-intl';
import {afterEach,describe,expect,it,vi} from 'vitest';
import Editor from '../../app/_features/node-timeline/components/NodeTimelineEditor';
import {useProjectSessionStore} from '../../app/_features/project-session/store';
import {useEditorStore} from '../../app/_store/useEditorStore';
import {ensureNodeTimeline} from '../../app/_features/node-timeline/schema';
import {dashboardPreset} from '../../app/infinite/achievements/presets';
import {emptyAchievements} from '../../shared/achievements';
import messages from '../../messages/zh-CN.json';
import type {AppNode} from '../../app/_types';
vi.mock('next/navigation',()=>({useSearchParams:()=>new URLSearchParams()}));
vi.mock('../../app/_utils/localProjects',async original=>({...await original<object>(),listLocalProjects:()=>[]}));
(globalThis as typeof globalThis&{IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
let root:Root,container:HTMLDivElement;
afterEach(()=>{act(()=>{root?.unmount();useProjectSessionStore.getState().resetSession();});container?.remove();});
describe('achievement timeline library',()=>{
  it('inserts a bound dashboard on its own track and keeps it through normalization',async()=>{
    const definitions=[{id:'love',name:'好感度',description:'',min:0,max:100,initial:0,target:100}],component=dashboardPreset(definitions),system={...emptyAchievements(),definitions,components:[component]};
    useProjectSessionStore.setState({projectId:'project',nodes:[{id:'scene',type:'start',position:{x:0,y:0},data:{type:'start',title:'场景',timeline:ensureNodeTimeline()}} as AppNode],edges:[],dirty:false,status:'ready'});useEditorStore.setState({selectedNodeId:'scene'});
    container=document.createElement('div');document.body.appendChild(container);root=createRoot(container);await act(async()=>root.render(<NextIntlClientProvider locale="zh-CN" messages={messages}><Editor onRequestMediaClip={()=>{}} achievementSystem={system}/></NextIntlClientProvider>));
    await act(async()=>{(container.querySelector('button[aria-label="成就组件"]') as HTMLButtonElement).click();});
    const add=[...container.querySelectorAll('button')].find(b=>b.textContent?.includes('组合成就面板'));expect(add).toBeTruthy();await act(async()=>add!.click());
    const timeline=useProjectSessionStore.getState().nodes[0].data.timeline!;const track=timeline.tracks.find(t=>t.type==='achievement');expect(track?.clips).toHaveLength(1);expect(track?.clips[0]).toMatchObject({type:'achievement',componentId:component.id,duration:5});
    expect(ensureNodeTimeline(timeline).tracks.find(t=>t.type==='achievement')?.clips[0].id).toBe(track?.clips[0].id);expect(container.querySelector('[data-achievement-component]')).toBeTruthy();
  });
});

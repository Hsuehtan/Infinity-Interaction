import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {NextIntlClientProvider} from 'next-intl';
import {afterEach,describe,expect,it,vi} from 'vitest';
import Editor from '../../app/_features/node-timeline/components/NodeTimelineEditor';
import {useProjectSessionStore} from '../../app/_features/project-session/store';
import {useEditorSession} from '../../app/_features/editor-session/store';
import {useEditorStore} from '../../app/_store/useEditorStore';
import {ensureNodeTimeline,insertTimelineClip} from '../../app/_features/node-timeline';
import {createInteractionTemplate} from '../../app/_features/node-timeline/interaction-templates';
import messages from '../../messages/zh-CN.json';
import type {AppNode,TimelineInteractionClip} from '../../app/_types';
vi.mock('next/navigation',()=>({useSearchParams:()=>new URLSearchParams()}));
vi.mock('../../app/_utils/localProjects',async original=>({...await original<object>(),listLocalProjects:()=>[]}));
(globalThis as typeof globalThis&{IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
let root:Root,container:HTMLDivElement;
afterEach(()=>{act(()=>{root?.unmount();useProjectSessionStore.getState().resetSession();});container?.remove();});
const current=()=>useProjectSessionStore.getState().nodes[0].data.timeline!.tracks.flatMap(t=>t.clips).filter((c):c is TimelineInteractionClip=>c.type==='button');
async function render(){
 let timeline=ensureNodeTimeline();const clips=createInteractionTemplate('choice',0,10);
 for(const clip of clips)timeline=insertTimelineClip({timeline,clip});
 useProjectSessionStore.setState({projectId:'chrome-project',nodes:[{id:'chrome-scene',type:'start',position:{x:0,y:0},data:{type:'start',title:'场景',timeline}} as AppNode],edges:[],dirty:false,status:'ready'});
 useEditorStore.setState({selectedNodeId:'chrome-scene'});
 useEditorSession.getState().remember('chrome-project','chrome-scene',{selectedClipId:clips[0].id});
 container=document.createElement('div');document.body.appendChild(container);root=createRoot(container);
 await act(async()=>root.render(<NextIntlClientProvider locale="zh-CN" messages={messages}><Editor onRequestMediaClip={()=>{}}/></NextIntlClientProvider>));
 await act(async()=>container.querySelector<HTMLElement>(`[data-node-timeline-clip-id="${clips[0].id}"]`)!.click());
}
const click=async(name:string)=>{const b=container.querySelector<HTMLButtonElement>(`.ii-editor-inspector button[aria-label="${name}"]`);expect(b).toBeTruthy();await act(async()=>b!.click());};
describe('editor chrome keeps timeline behavior',()=>{
 it('changes the shared pause switch for the choice group without changing authored rectangles',async()=>{
  await render();const before=current().map(c=>c.rect);const toggle=container.querySelector<HTMLButtonElement>('[role=switch]')!;
  expect(toggle.getAttribute('aria-label')).toBe('交互结束后暂停');expect(toggle.getAttribute('aria-checked')).toBe('true');
  await act(async()=>toggle.click());expect(current().every(c=>c.pauseOnShow===false)).toBe(true);expect(current().map(c=>c.rect)).toEqual(before);
  expect(container.querySelector('[data-node-preview-frame]')?.closest('.ii-ui')).toBeNull();
 });
 it('changes gameplay mode and ignores IME keys while capturing a keyboard cue',async()=>{
  await render();await click('QTE');await click('按键');
  const capture=container.querySelector<HTMLButtonElement>('.ii-editor-inspector button[aria-label="更改按键"]')!;
  expect(capture).toBeTruthy();await act(async()=>capture.click());const before=current()[0].qte;
  await act(async()=>capture.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true})));expect(current()[0].qte).toEqual(before);
  await act(async()=>capture.dispatchEvent(new KeyboardEvent('keydown',{key:'a',code:'KeyA',bubbles:true})));expect(current()[0].qte?.keyLabel).toBe('A');
 });
 it('opens a themed style popover and restores toolbar focus on Escape without changing the clip',async()=>{
  await render();const before=JSON.stringify(current());const trigger=container.querySelector<HTMLButtonElement>('button[aria-label="形状"]')!;
  await act(async()=>{trigger.focus();trigger.click();});
  const panel=document.querySelector<HTMLElement>('.ii-editor-floating-panel')!;expect(panel).toBeTruthy();expect(panel.classList.contains('ii-ui')).toBe(true);
  await act(async()=>panel.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
  expect(document.querySelector('.ii-editor-floating-panel')).toBeNull();await vi.waitFor(()=>expect(document.activeElement).toBe(trigger));expect(JSON.stringify(current())).toBe(before);
 });

});

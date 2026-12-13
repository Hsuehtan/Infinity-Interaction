import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import NodeTimelineEditor from '../../app/_features/node-timeline/components/NodeTimelineEditor';
import { useProjectSessionStore } from '../../app/_features/project-session/store';
import { useEditorStore } from '../../app/_store/useEditorStore';
import { createMediaClipFromTimelineAsset, ensureNodeTimeline, insertTimelineClip } from '../../app/_features/node-timeline';
import { addAssetsToLocalProject } from '../../app/_utils/localProjects';
import type { FrameExtractionOperation } from '../../app/infinite/frame-extraction-client';
import type { AppNode } from '../../app/_types';
import messages from '../../messages/zh-CN.json';
vi.mock('next/navigation',()=>({useSearchParams:()=>new URLSearchParams()}));
vi.mock('../../app/_utils/localProjects',async original=>({...await original<object>(),listLocalProjects:()=>[],addAssetsToLocalProject:vi.fn(async()=>null)}));
vi.mock('../../app/_components/video/OpenFMVVideo',()=>({default:()=>null}));
(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
let root:Root|undefined,container:HTMLDivElement;
afterEach(()=>{act(()=>{root?.unmount();useProjectSessionStore.getState().resetSession();});container?.remove();vi.clearAllMocks();});
async function render(onExtractVideoFrame=vi.fn()){
  let timeline=ensureNodeTimeline();
  for(const type of ['video','image','audio'] as const)timeline=insertTimelineClip({timeline,clip:{...createMediaClipFromTimelineAsset({type,src:`/media/${type}`,name:type,assetId:type,startTime:0,metadata:{duration:3}}),id:type,linkGroupId:type==='video'||type==='audio'?'linked':undefined}});
  useProjectSessionStore.setState({projectId:'project',nodes:[{id:'scene',type:'start',position:{x:0,y:0},data:{title:'场景',timeline}} as AppNode],edges:[],dirty:false,status:'ready'});
  useEditorStore.setState({selectedNodeId:'scene'});
  container=document.createElement('div');document.body.appendChild(container);root=createRoot(container);
  await act(async()=>root!.render(<NextIntlClientProvider locale="zh-CN" messages={messages}><NodeTimelineEditor onRequestMediaClip={()=>{}} onExtractVideoFrame={onExtractVideoFrame}/></NextIntlClientProvider>));
}
async function open(id:string){await act(async()=>{container.querySelector(`[data-node-timeline-clip-id="${id}"]`)!.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:100,clientY:100}));});}
async function click(label:string){const button=[...container.querySelectorAll('button')].find(b=>b.textContent===label);expect(button).toBeTruthy();await act(async()=>button!.click());}
describe('timeline frame context actions',()=>{
  it('only offers frame actions on the right-clicked video',async()=>{
    await render();await open('image');expect(container.textContent).not.toContain('抽取首帧图片');
    await open('audio');expect(container.textContent).not.toContain('抽取尾帧图片');
    await open('video');expect(container.textContent).toContain('抽取首帧图片');expect(container.textContent).toContain('抽取尾帧图片');
  });
  it('prevents duplicate requests, adds the result and preserves the timeline',async()=>{
    let finish!:(value:{asset:{id:string;type:'image';name:string}})=>void;
    const extract=vi.fn((_input: FrameExtractionOperation)=>new Promise<{asset:{id:string;type:'image';name:string}}>(resolve=>{finish=resolve;}));
    await render(extract);const before=JSON.stringify(useProjectSessionStore.getState().nodes);
    await open('video');await click('抽取尾帧图片');expect(extract).toHaveBeenCalledTimes(1);
    expect(extract.mock.calls[0][0]).toMatchObject({projectId:'project',nodeId:'scene',clipId:'video',edge:'last'});
    expect(container.textContent).toContain('正在抽取图片');await open('video');
    expect([...container.querySelectorAll('button')].find(b=>b.textContent==='抽取首帧图片')?.disabled).toBe(true);
    await act(async()=>finish({asset:{id:'frame-image',type:'image',name:'尾帧.png'}}));
    expect(addAssetsToLocalProject).toHaveBeenCalledWith('project',[expect.objectContaining({id:'frame-image'})]);
    expect(container.textContent).toContain('图片已加入素材');expect(JSON.stringify(useProjectSessionStore.getState().nodes)).toBe(before);
  });
  it('does not refresh a different project when the result returns late',async()=>{
    let finish!:(value:{asset:{id:string;type:'image';name:string}})=>void;
    const extract=vi.fn((_input:FrameExtractionOperation)=>new Promise<{asset:{id:string;type:'image';name:string}}>(resolve=>{finish=resolve;}));
    await render(extract);await open('video');await click('抽取首帧图片');
    await act(async()=>useProjectSessionStore.setState({projectId:'other-project'}));
    await act(async()=>finish({asset:{id:'old-project-image',type:'image',name:'首帧.png'}}));
    expect(addAssetsToLocalProject).not.toHaveBeenCalled();expect(container.textContent).not.toContain('图片已加入素材');
  });
  it('reuses the same submission identifier after a failure',async()=>{
    const extract=vi.fn().mockRejectedValueOnce(new Error('请重试')).mockResolvedValueOnce({asset:{id:'image',type:'image',name:'首帧.png'}});
    await render(extract);await open('video');await click('抽取首帧图片');expect(container.textContent).toContain('请重试');
    await open('video');await click('抽取首帧图片');expect(extract.mock.calls[0][0].commandId).toBe(extract.mock.calls[1][0].commandId);
  });
});

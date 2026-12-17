import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,describe,it,expect,vi} from 'vitest';
import {NextIntlClientProvider} from 'next-intl';
import messages from '../../messages/zh-CN.json';
import PublishedPlayer from '../../app/p/[versionId]/PublishedPlayer';
import {useRuntimeSessionStore} from '../../app/_features/runtime-session/store';
import {usePlayerStore} from '../../app/_store/usePlayerStore';
import type {PlaybackSnapshot} from '../../shared/publishing';
(globalThis as typeof globalThis&{IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
let root:Root|undefined,container:HTMLDivElement|undefined;
afterEach(()=>{act(()=>root?.unmount());container?.remove();useRuntimeSessionStore.getState().stop();usePlayerStore.getState().reset();vi.restoreAllMocks();});
const snapshot:PlaybackSnapshot={schemaVersion:1,title:'公开作品',ratio:'16:9',language:'zh-CN',graph:{nodes:[{id:'start',type:'start',position:{x:0,y:0},data:{type:'start',title:'开始',timeline:{version:2,duration:3,bookmarks:[],tracks:[{id:'media',type:'media',name:'Media',clips:[{id:'v',type:'video',assetId:'asset',src:'/api/published/version/assets/asset',enabled:true,startTime:0,duration:3}]}]}}},{id:'end',type:'end',position:{x:0,y:0},data:{type:'end',title:'结局'}}],edges:[{id:'e',source:'start',sourceHandle:'node:default',target:'end'}]}};
const button=(label:string)=>[...document.querySelectorAll('button')].find(button=>button.textContent===label)!;
describe('独立玩家播放入口',()=>{
  it.each([3,20,21,100])('renders QTE and settles on the effective final click for legacy count %i',async(clickCount)=>{
    // Freeze the paused countdown while exercising taps; async act otherwise drains the entire frame loop.
    vi.spyOn(window,'requestAnimationFrame').mockImplementation(()=>0);
    vi.spyOn(HTMLMediaElement.prototype,'play').mockResolvedValue();vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(()=>{});
    const playable=structuredClone(snapshot);playable.schemaVersion=2;
    playable.achievements={version:1,definitions:[{id:'score',name:'Score',description:'',min:0,max:10,initial:0,target:5}],components:[{id:'hud',name:'Score HUD',width:200,height:50,layers:[{id:'bar',name:'Score',type:'progress',x:0,y:0,width:200,height:50,rotation:0,opacity:1,visible:true,achievementId:'score',style:'bar',color:'#ffffff',background:'#000000',borderColor:'#ffffff',borderWidth:0,showValue:true,segments:5}]}]};
    playable.graph.nodes[0].data.timeline!.tracks.push({id:'hud-track',name:'HUD',type:'achievement',clips:[{id:'mount',type:'achievement',componentId:'hud',enabled:true,startTime:0,duration:3,rect:{x:0,y:0,width:0.5,height:0.2}}]},{id:'interaction',name:'QTE',type:'interaction',clips:[{id:'qte',type:'button',mode:'qte',template:'rapid_click',label:'点亮信标',enabled:true,pauseOnShow:true,startTime:0,duration:3,rect:{x:0.2,y:0.4,width:0.6,height:0.5},qte:{input:'click',clickCount,prompt:'连续点击',showCueLabel:true,showCountdown:true},style:{fontSize:22,textWrap:'wrap',cueFontSize:12,counterFontSize:15,counterColor:'#abcdef',countdownColor:'#123456'},achievementActions:{success:[{achievementId:'score',formula:'X+5'}],timeout:[]}}]});
    playable.graph.edges=[{id:'success',source:'start',sourceHandle:'button:qte:click',target:'end'}];
    container=document.createElement('div');document.body.appendChild(container);root=createRoot(container);
    await act(async()=>root!.render(<NextIntlClientProvider locale="zh-CN" messages={messages}><PublishedPlayer snapshot={playable}/></NextIntlClientProvider>));await act(async()=>button('开始体验').click());
    const label=[...document.querySelectorAll('.tp-zone span')].find(el=>el.textContent==='点亮信标' && (el as HTMLElement).style.fontSize) as HTMLElement;
    expect(label.style.fontSize).toBe('22px');expect(label.style.whiteSpace).toBe('normal');
    expect(document.querySelector('[aria-label="Score HUD"]')).not.toBeNull();
    const qte=label.closest('button')!;
    await act(async()=>qte.click());expect(useRuntimeSessionStore.getState().snapshot?.achievements?.values.score).toBe(0);const count=Math.min(20,clickCount);
    expect(qte.textContent).toContain('1/'+count);
    for(let i=2;i<count-1;i++)await act(async()=>qte.click());
    await act(async()=>qte.click());expect(useRuntimeSessionStore.getState().snapshot?.achievements?.values.score).toBe(0);
    expect(qte.textContent).toContain((count-1)+'/'+count);
    await act(async()=>qte.click());expect(useRuntimeSessionStore.getState().snapshot?.achievements?.values.score).toBe(5);expect(useRuntimeSessionStore.getState().snapshot?.currentNodeId).toBe('end');
  });

  it('keeps a failed media retry actionable until the network recovers',async()=>{
    const play=vi.spyOn(HTMLMediaElement.prototype,'play').mockResolvedValue();
    const load=vi.spyOn(HTMLMediaElement.prototype,'load').mockImplementation(()=>{});
    vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(()=>{});
    container=document.createElement('div');document.body.appendChild(container);root=createRoot(container);
    await act(async()=>root!.render(<NextIntlClientProvider locale="zh-CN" messages={messages}><PublishedPlayer snapshot={snapshot}/></NextIntlClientProvider>));
    await act(async()=>button('开始体验').click());
    const video=document.querySelector('video')!;
    Object.defineProperty(video,'error',{configurable:true,value:{code:2,message:'synthetic network failure'}});
    await act(async()=>video.dispatchEvent(new Event('error')));
    expect(document.body.textContent).toContain('播放未启动或媒体暂不可用');
    play.mockRejectedValue(new DOMException('network unavailable','NetworkError'));
    await act(async()=>button('重试播放与声音').click());
    expect(load).toHaveBeenCalled();expect(document.body.textContent).toContain('播放未启动或媒体暂不可用');
    expect(document.body.textContent).not.toContain('synthetic network failure');
    play.mockResolvedValue();
    await act(async()=>button('重试播放与声音').click());
    expect(document.body.textContent).not.toContain('播放未启动或媒体暂不可用');
    expect(useRuntimeSessionStore.getState().snapshot?.currentNodeId).toBe('start');
  });
  it('waits for a user gesture, offers media retry and returns to the landing page',async()=>{
    const play=vi.spyOn(HTMLMediaElement.prototype,'play').mockRejectedValue(new DOMException('gesture','NotAllowedError'));
    vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(()=>{});
    container=document.createElement('div');document.body.appendChild(container);root=createRoot(container);
    await act(async()=>root!.render(<NextIntlClientProvider locale="zh-CN" messages={messages}><PublishedPlayer snapshot={snapshot}/></NextIntlClientProvider>));
    expect(play).not.toHaveBeenCalled();expect(useRuntimeSessionStore.getState().isActive).toBe(false);
    await act(async()=>button('开始体验').click());expect(document.body.textContent).toContain('播放未启动或媒体暂不可用');expect(useRuntimeSessionStore.getState().snapshot?.currentNodeId).toBe('start');
    play.mockResolvedValue();await act(async()=>button('重试播放与声音').click());expect(document.body.textContent).not.toContain('播放未启动或媒体暂不可用');
    await act(async()=>button(messages.player.exit).click());expect(useRuntimeSessionStore.getState().isActive).toBe(false);expect(button('开始体验').disabled).toBe(false);
  });
});

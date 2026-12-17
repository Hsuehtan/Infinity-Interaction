import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import MediaLibrary from '../../app/infinite/MediaLibrary';
import {api} from '../../app/infinite/client';
vi.mock('../../app/infinite/client',()=>({api:vi.fn()}));
(globalThis as typeof globalThis&{IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
let root:Root,container:HTMLDivElement;
afterEach(()=>{act(()=>root?.unmount());container?.remove();vi.resetAllMocks();});
const asset={id:'image',name:'参考图',type:'image',status:'ready',path:'/example.png',metadata:{width:640,height:360},usage:{draft:[],publishedVersions:0}};
const listing={assets:[asset],limits:{mimeTypes:['image/png'],maxBytes:10000,maxSeconds:30}};
async function render(props:Partial<React.ComponentProps<typeof MediaLibrary>>={}){container=document.createElement('div');document.body.appendChild(container);root=createRoot(container);await act(async()=>root.render(<MediaLibrary projectId="project" onReady={vi.fn()} onAdopt={vi.fn()} canAdopt {...props}/>));}
function button(name:string){return [...document.querySelectorAll('button')].find(b=>b.textContent===name)!;}
async function change(input:HTMLInputElement,value:string){await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});}
it('keeps rename input after failure and sends one request per confirmation',async()=>{
 let fail=true;vi.mocked(api).mockImplementation(async(_url,options)=>{if(options?.method==='PATCH'){if(fail)throw new Error('网络不可用');return{} as never;}return listing as never;});
 await render();await act(async()=>button('重命名').click());const input=document.querySelector<HTMLInputElement>('[role="alertdialog"] input')!;await change(input,'新素材名称');
 const save=button('保存名称');await act(async()=>{save.click();save.click();});
 expect(vi.mocked(api).mock.calls.filter(([,options])=>options?.method==='PATCH')).toHaveLength(1);expect(input.value).toBe('新素材名称');expect(document.querySelector('[role="alert"]')?.textContent).toContain('网络不可用');
 fail=false;await act(async()=>button('保存名称').click());expect(document.querySelector('[role="alertdialog"]')).toBeNull();
 const calls=vi.mocked(api).mock.calls.filter(([,options])=>options?.method==='PATCH');expect(calls).toHaveLength(2);expect(JSON.parse(String(calls[1][1]?.body))).toMatchObject({action:'rename',name:'新素材名称'});
});
it('cancels archive without a request and keeps adoption available',async()=>{
 vi.mocked(api).mockResolvedValue(listing as never);await render();await act(async()=>button('移除').click());expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('不会被永久删除');await act(async()=>button('取消').click());expect(vi.mocked(api).mock.calls.some(([,options])=>options?.method==='PATCH')).toBe(false);expect(button('添加到当前场景').disabled).toBe(false);
});
it('closes the media preview with Escape and returns focus to its trigger',async()=>{
 vi.mocked(api).mockResolvedValue(listing as never);await render();const trigger=container.querySelector<HTMLButtonElement>('button[aria-label="预览 参考图"]')!;
 await act(async()=>{trigger.focus();trigger.click();});expect(document.querySelector('[role="dialog"] img')?.getAttribute('src')).toBe('/example.png');
 await act(async()=>{document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));});
 await act(async()=>{await new Promise(r=>setTimeout(r,20));});
 expect(document.querySelector('[role="dialog"]')).toBeNull();expect(document.activeElement).toBe(trigger);
});

const video={...asset,type:'video',id:'video',name:'镜头 1',path:'/video.mp4',metadata:{duration:5.1,width:1280,height:720}};
const alt={...video,id:'alt',name:'镜头 2',path:'/alt.mp4'};
async function labelled(label:string){
  await act(async()=>document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click());
}
it('keeps the video filter after a failed search and exposes a separate audio upload empty state',async()=>{
  vi.mocked(api).mockResolvedValue({...listing,assets:[asset,video]} as never);
  await render();
  await act(async()=>button('视频').click());
  await change(container.querySelector('input[aria-label="搜索素材"]')!,'no-match');
  expect(container.textContent).toContain('没有匹配的素材');
  await act(async()=>button('清除关键词').click());
  expect(button('视频').getAttribute('aria-pressed')).toBe('true');
  expect(container.querySelectorAll('.media-card')).toHaveLength(1);
  expect(container.querySelector('.media-cover video')?.getAttribute('src')).toBe(video.path);
  expect(container.querySelector('.media-duration')?.textContent).toBe('00:05');
  await act(async()=>button('音频').click());
  expect(container.textContent).toContain('还没有音频素材');
  expect(button('上传音频').disabled).toBe(false);
});
it('skips unready previews, preserves search, and switches candidates without writing before adoption',async()=>{
  const onAdopt=vi.fn();
  vi.mocked(api).mockResolvedValue({...listing,assets:[asset,video,{...video,id:'pending',name:'镜头 待核验',status:'pending'},alt]} as never);
  await render({onAdopt,targetName:'远山',targetTime:4.2});
  const search=container.querySelector<HTMLInputElement>('input[aria-label="搜索素材"]')!;
  await change(search,'镜头');
  await labelled('预览 镜头 1');await labelled('下一个素材');
  expect(document.querySelector('[role=dialog] video')?.getAttribute('src')).toBe(alt.path);
  await labelled('关闭预览');
  expect(search.value).toBe('镜头');
  expect(container.querySelector('.media-card[data-current=true] h2')?.textContent).toBe(alt.name);
  await labelled('加入候选 镜头 2');await labelled('加入候选 镜头 1');
  await act(async()=>button('对比候选').click());
  const drawer=document.querySelector('[role=dialog]')!;
  expect(drawer.querySelector('.media-screen video')?.getAttribute('src')).toBe(alt.path);
  expect(drawer.textContent).toContain('远山');expect(drawer.textContent).toContain('4.20 秒');
  await labelled('下一个素材');expect(onAdopt).not.toHaveBeenCalled();
  await act(async()=>drawer.querySelector<HTMLButtonElement>('button.ii-button-primary')!.click());
  expect(onAdopt).toHaveBeenCalledOnce();expect(onAdopt).toHaveBeenCalledWith(video);
});
it('identifies editable uses separately from fixed versions and reports an adoption error inside the drawer',async()=>{
  const usage={kind:'clip',label:'场景一',nodeId:'scene',clipId:'clip'},onLocate=vi.fn();
  vi.mocked(api).mockResolvedValue({...listing,assets:[{...asset,usage:{draft:[usage],publishedVersions:2}}]} as never);
  await render({onLocate,onAdopt:vi.fn().mockRejectedValue(new Error('请先保存修改'))});
  expect(button('移除').disabled).toBe(true);expect(container.querySelector('summary')?.textContent).toContain('无法移除');
  expect(container.querySelector('details')?.textContent).toContain('2 个固定发布版本');
  await act(async()=>button('定位').click());expect(onLocate).toHaveBeenCalledWith(usage);
  await labelled('预览 参考图');
  await act(async()=>document.querySelector<HTMLButtonElement>('[role=dialog] button.ii-button-primary')!.click());
  expect(document.querySelector('[role=dialog] [role=alert]')?.textContent).toContain('请先保存修改');
});

it('requires a fresh explicit confirmation for each candidate, rejects stale slots and never appends on replacement',async()=>{
  const onAdopt=vi.fn(),onReplace=vi.fn();
  const timeline={version:2 as const,duration:4,bookmarks:[],tracks:[{type:'media' as const,id:'t',name:'画面',clips:[
    {type:'image' as const,id:'target',name:'原片段',assetId:'old',startTime:1,duration:3,enabled:true,src:'/original.png'},
  ]}]};
  const other={...asset,id:'other',name:'另一张',path:'/another.png'};
  vi.mocked(api).mockResolvedValue({...listing,assets:[asset,other]} as never);
  const props={onAdopt,onReplace,targetId:'scene',targetName:'小街',targetTime:4,targetTimeline:timeline};
  await render(props);
  await labelled('加入候选 参考图');await labelled('加入候选 另一张');
  await act(async()=>button('对比候选').click());
  const select=document.querySelector<HTMLSelectElement>('select[aria-label="采用位置"]')!;
  await act(async()=>{select.value='target';select.dispatchEvent(new Event('change',{bubbles:true}));});
  expect(button('采用此版本').disabled).toBe(true);
  const confirm=()=>act(async()=>document.querySelector<HTMLInputElement>('.candidate-confirm input')!.click());
  await confirm();expect(button('采用此版本').disabled).toBe(false);
  await labelled('下一个素材');expect(button('采用此版本').disabled).toBe(true);
  await confirm();await act(async()=>button('采用此版本').click());
  expect(onAdopt).not.toHaveBeenCalled();expect(onReplace).toHaveBeenCalledOnce();
  const change=onReplace.mock.calls[0][0];
  expect(change).toMatchObject({sceneId:'scene',clipId:'target',startTime:1,expectedTimeline:timeline});
  expect(change.timeline.tracks[0].clips).toEqual([{...timeline.tracks[0].clips[0],assetId:'other',src:'/another.png'}]);
  await act(async()=>root.render(<MediaLibrary projectId="project" onReady={vi.fn()} canAdopt {...props} targetTimeline={{...timeline,duration:6}}/>));
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('目标时间线已变化');
  expect(button('采用此版本')).toBeUndefined();
});

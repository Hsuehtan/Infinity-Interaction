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
async function render(){container=document.createElement('div');document.body.appendChild(container);root=createRoot(container);await act(async()=>root.render(<MediaLibrary projectId="project" onReady={vi.fn()} onAdopt={vi.fn()} canAdopt/>));}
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

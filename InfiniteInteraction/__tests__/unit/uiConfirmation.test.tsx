import React, {act} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {afterEach, expect, it, vi} from 'vitest';
import {useConfirmation} from '../../app/_components/ui/confirmation';
import {Button} from '../../app/_components/ui/button';
import {Input, Select, Checkbox} from '../../app/_components/ui/input';

(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
let root:Root,container:HTMLDivElement;
afterEach(()=>{act(()=>root?.unmount());container?.remove();vi.restoreAllMocks();});
async function render(node:React.ReactNode){if(!container?.isConnected){container=document.createElement('div');document.body.append(container);root=createRoot(container);}await act(async()=>root.render(node));}
function button(text:string){return [...document.querySelectorAll('button')].find(b=>b.textContent===text)!;}
function Harness({scope='project-a',submit,rename=false}:{scope?:string;submit:(name?:string)=>void;rename?:boolean}){
 const {confirm,prompt,confirmation}=useConfirmation(scope);
 return <><Button onClick={async()=>{if(rename){const name=await prompt({title:'重命名素材',description:'保留引用',input:{label:'素材名称',defaultValue:'原名称'},confirmLabel:'保存名称'});if(name)submit(name);}else if(await confirm({title:'移除素材',description:'文件不会被永久删除。',confirmLabel:'移除',destructive:true}))submit();}}>打开</Button>{confirmation}</>;
}
it('cancels without submitting and resolves a double click only once',async()=>{
 const submit=vi.fn();await render(<Harness submit={submit}/>);
 await act(async()=>{button('打开').click();button('打开').click();});
 expect(document.querySelectorAll('[role="alertdialog"]')).toHaveLength(1);
 await act(async()=>button('取消').click());expect(submit).not.toHaveBeenCalled();
 await act(async()=>button('打开').click());
 const accept=button('移除');await act(async()=>{accept.click();accept.click();});expect(submit).toHaveBeenCalledTimes(1);
});
it('cancels a pending decision when the project changes or the owner unmounts',async()=>{
 const submit=vi.fn();await render(<Harness submit={submit}/>);await act(async()=>button('打开').click());
 await render(<Harness scope="project-b" submit={submit}/>);expect(document.querySelector('[role="alertdialog"]')).toBeNull();expect(submit).not.toHaveBeenCalled();
 await act(async()=>button('打开').click());await render(<div/>);expect(submit).not.toHaveBeenCalled();
});
it('preserves the rename value, trims only on submit, and prevents IME Enter submission',async()=>{
 const submit=vi.fn();await render(<Harness submit={submit} rename/>);await act(async()=>button('打开').click());
 const input=document.querySelector<HTMLInputElement>('[role="alertdialog"] input')!;expect(input.value).toBe('原名称');
 const ime=new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true,cancelable:true});await act(async()=>input.dispatchEvent(ime));expect(ime.defaultPrevented).toBe(true);expect(submit).not.toHaveBeenCalled();
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'  新名称  ');input.dispatchEvent(new Event('input',{bubbles:true}));});
 await act(async()=>button('保存名称').click());expect(submit).toHaveBeenCalledWith('新名称');
});
it('preserves native form serialization, submit defaults and explicit non-submit buttons',async()=>{
 const submit=vi.fn();await render(<form onSubmit={e=>{e.preventDefault();submit(Object.fromEntries(new FormData(e.currentTarget)));}}><Input name="title" defaultValue="保留标题" required/><Select name="ratio" defaultValue="16:9"><option>16:9</option><option>9:16</option></Select><Checkbox name="enabled" defaultChecked/><Button type="button">预览</Button><Button>保存</Button></form>);
 await act(async()=>button('预览').click());expect(submit).not.toHaveBeenCalled();await act(async()=>button('保存').click());expect(submit).toHaveBeenCalledWith({title:'保留标题',ratio:'16:9',enabled:'on'});
});

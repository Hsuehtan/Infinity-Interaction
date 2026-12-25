'use client';
import { useLayoutEffect, useRef, type ReactNode } from 'react';

export interface AuthorTools {
  title?:string;
  codes?:Map<string,string>;
  stops:Map<string,{message:string;clipId?:string}>;
  edit:(nodeId:string,clipId?:string)=>void;
}

// Isolate author shortcuts and focus without changing the published player or
// competing with the nested native save dialog and individual activity menus.
export default function AuthorPreview({children,close}:{children:ReactNode;close:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const panel=ref.current!;
    const previous=document.activeElement;
    panel.showModal();
    return ()=>{
      panel.close();
      if(previous instanceof HTMLElement && previous.isConnected)previous.focus({preventScroll:true});
    };
  },[]);
  return <dialog ref={ref} aria-label="试玩" aria-modal="true" className="author-preview"
    onCancel={e=>{
      if(e.currentTarget!==e.target)return;
      e.preventDefault();
      if(!document.fullscreenElement)close();
    }}
    onKeyDown={e=>{
      const target=e.target as HTMLElement;
      e.stopPropagation();
      if(target.closest('dialog')!==e.currentTarget)return;
      if(e.key==='Escape' && target.closest('[role=dialog]'))e.preventDefault();
      if(e.key!=='Tab'||e.defaultPrevented)return;
      const elements=Array.from(e.currentTarget.querySelectorAll<HTMLElement>(
        'button:enabled, a[href], input:enabled, textarea:enabled, select:enabled, [tabindex], iframe'
      )).filter(item=>item.tabIndex>=0&&!item.closest('[inert]')&&item.getClientRects().length&&getComputedStyle(item).visibility!=='hidden');
      const first=elements[0],last=elements[elements.length-1];
      if(!first)return;
      if(!elements.includes(target)||(e.shiftKey?target===first:target===last)){
        e.preventDefault();(e.shiftKey?last:first).focus();
      }
    }}>{children}</dialog>;
}

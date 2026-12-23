import type { ComponentPackage } from '@/shared/component';
import { webDocument, encodeBinary } from '@/shared/web-assets';

// A separate, non-author outer frame restricts the destination of navigations
// by the inner frame. srcdoc documents inherit their embedder's CSP.
const boot = String.raw`
(()=>{
'use strict';
const now=performance.now.bind(performance), portPair=new MessageChannel(),send=portPair.port1.postMessage.bind(portPair.port1);
const subscriptions=new Map(),pending=new Map();
let next=0,ready,ctx,blocked=true,composing=false,live=true;
const emit=(name,value)=>subscriptions.get(name)?.forEach(fn=>fn(value));
const start=new Promise(resolve=>{ready=resolve});
function report(){if(live){live=false;send('error')}}
let deadline=now()+1200,check=0;
setInterval(()=>{deadline=now()+1200;send('alive')},300);
Object.defineProperty(globalThis,'__iiBudget',{value:()=>{
 if((++check%256)===0&&now()>deadline){report();throw Error('SDK_TIME_LIMIT')}
}});
function ask(action,value){
 if(blocked||!live||!ctx||ctx.readOnly||composing)return Promise.reject(Error('操作暂不可用'));
 const seq=next+1;
 return new Promise((resolve,reject)=>{
   const text=JSON.stringify({seq,action,value});
   if(text.length>32768||pending.size>32)return reject(Error('请求超限'));
   next=seq;pending.set(seq,{resolve,reject});send(text)
 });
}
const api=Object.freeze({
 ready:start,
 on:(name,fn)=>{
   if(!subscriptions.has(name))subscriptions.set(name,new Set());
   const listeners=subscriptions.get(name);listeners.add(fn);
   return ()=>listeners.delete(fn);
 },
 submit:value=>ask('submit',value),cancel:()=>ask('cancel'),
 media:Object.freeze({pause:()=>ask('pause'),resume:()=>ask('resume'),seek:t=>ask('seek',t)})
});
Object.defineProperty(window,'ii',{value:api});
function freeze(v){
 if(v===blocked)return; blocked=v;
 document.documentElement.inert=v;
 if(v)document.querySelectorAll('audio,video').forEach(m=>m.pause());
 emit(v?'pause':'resume');
}
function init(value){
 ctx=value;
 document.documentElement.inert=blocked=value.paused;
 for(const [selector,exit] of Object.entries(value.bindings)) {
   const el=document.querySelector(selector);
   if(!el)return report();
   el.addEventListener('click',e=>{e.preventDefault();if(!blocked&&!composing)api.submit({exit,outputs:{}}).catch(()=>{})});
 }
 ready(value);send('ready');
}
portPair.port1.onmessage=e=>{
 const m=e.data;
 if(m.seq){const p=pending.get(m.seq);pending.delete(m.seq);if(p)m.error?p.reject(Error(m.error)):p.resolve(m.value);return;}
 if(m.name==='init'){
   if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>init(m.value),{once:true});else init(m.value);
 }else if(m.name==='pause')freeze(true);
 else if(m.name==='resume')freeze(false);
 else {if(m.name==='dispose')live=false;emit(m.name,m.value)}
};
addEventListener('focusin',e=>{
 const target=e.target;
 if(target.matches?.('input,textarea,[contenteditable=true]')){
   const reveal=()=>{if(document.activeElement===target)target.scrollIntoView({block:'nearest'})};
   requestAnimationFrame(reveal);setTimeout(reveal,350);
 }
});
addEventListener('compositionstart',()=>{composing=true},true);
addEventListener('compositionend',()=>{composing=false},true);
addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!e.isComposing&&!composing)send('escape');
 if(e.key==='Enter'&&(composing||e.isComposing||e.keyCode===229||e.repeat)){e.stopImmediatePropagation();if(e.repeat)e.preventDefault()}
},true);
// Dispatch a local submit without granting the sandbox form navigation.
addEventListener('click',e=>{
 const button=e.target.closest?.('button,input');
 if(e.defaultPrevented||button?.type!=='submit'||!button.form)return;
 e.preventDefault();
 if(!blocked&&!composing&&(button.formNoValidate||button.form.noValidate||button.form.reportValidity()))
   button.form.dispatchEvent(new SubmitEvent('submit',{bubbles:true,cancelable:true,submitter:button}));
});
addEventListener('keydown',e=>{
 if(e.defaultPrevented||e.key!=='Enter'||!(e.target instanceof HTMLInputElement)||!e.target.form||blocked||composing)return;
 const form=e.target.form,button=Array.from(form.elements).find(el=>el.type==='submit');
 e.preventDefault();
 if(button)button.click();
 else if(form.noValidate||form.reportValidity())form.dispatchEvent(new SubmitEvent('submit',{bubbles:true,cancelable:true}));
});
addEventListener('submit',e=>e.preventDefault(),true);
addEventListener('error',report,true);
addEventListener('securitypolicyviolation',report,true);
addEventListener('pagehide',()=>{emit('dispose');live=false});
document.currentScript.remove();
parent.postMessage('channel','*',[portPair.port2]);
})();
`;
export function webFrame(pkg: ComponentPackage, secret: string) {
  const nonce =
    document.querySelector<HTMLScriptElement>('script[nonce][src="./player.js"]')?.nonce ||
    crypto.randomUUID().replaceAll('-', '');
  const policy =
    "default-src 'none'; base-uri 'none'; connect-src 'none'; script-src 'nonce-" +
    nonce +
    "'; style-src 'unsafe-inline' data:; img-src data:; media-src data:; font-src data:; frame-src 'none'; worker-src 'none'; form-action 'none'; object-src 'none'";
  const html = webDocument(pkg, nonce).replace(/^<!doctype html>/i, '');
  const head =
    '<!doctype html><meta charset="UTF-8"><meta name="referrer" content="no-referrer"><meta http-equiv="x-dns-prefetch-control" content="off">';
  const doc =
    head +
    '<style>html,body{margin:0;width:100%;height:100%;background:transparent} :focus-visible{outline:2px solid Highlight;outline-offset:2px}</style><script nonce="' +
    nonce +
    '">' +
    boot +
    '</script>' +
    html;
  const payload = encodeBinary(new TextEncoder().encode(doc));
  return (
    head +
    '<meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '"><style>body{margin:0}iframe{position:fixed;inset:0;border:0;width:100%;height:100%}</style>' +
    '<iframe sandbox="allow-scripts" title="外部玩法" referrerpolicy="no-referrer"></iframe><script nonce="' +
    nonce +
    '">' +
    'const frame=document.querySelector("iframe");addEventListener("message",e=>{if(e.source===frame.contentWindow&&e.data==="channel"&&e.ports.length===1)parent.postMessage(' +
    JSON.stringify(secret) +
    ',"*",[e.ports[0]])},{once:true});' +
    'frame.srcdoc=new TextDecoder().decode(Uint8Array.from(atob("' +
    payload +
    '"),c=>c.charCodeAt(0)))</script>'
  );
}

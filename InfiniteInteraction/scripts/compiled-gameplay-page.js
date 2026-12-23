// Bundled at migration time. Only structured data enters the bounded interpreter.
import {machine} from '../component-sdk/src/vm';
import {draw,loadAssets} from '../component-sdk/src/drawing';
async function start(){
 const {program,manifest,view,routes}=JSON.parse(document.getElementById('source').textContent);
 const ctx=await window.ii.ready, surface=document.querySelector('canvas'), assets=new Map();
 const footer=document.querySelector('footer'), status=document.querySelector('output');
 const controller=new AbortController();
 await loadAssets({manifest},ctx.resources,view.svg,assets,controller.signal);
 for(const h of view.html){
  const el=document.createElement(h.tag);el.textContent=h.text;
  Object.assign(el.style,h.style,{fontSize:h.style?.fontSize?h.style.fontSize+'px':''});
  document.querySelector('header').append(el);
 }
 const update=machine(program,{params:ctx.params,inputs:ctx.inputs,review:ctx.review,readOnly:ctx.readOnly});
 let paused=false,pending=false,pressed,frame=0,time=ctx.time,start=performance.now(),lastButtons='';
 function send(type,values={}){
  if(paused||pending)return;
  const commands=update({type,...values,time:(performance.now()-start)/1000,width:surface.clientWidth,height:surface.clientHeight,mediaTime:manifest.modes.includes('playing')?time.sceneTime:undefined});
  const v=draw(surface,commands,{manifest},assets);
  if(v.hint!==undefined)status.textContent=v.hint;
  if(v.sound)assets.get(v.sound)?.play()?.catch(()=>{});
  if(v.frame&&!frame)frame=requestAnimationFrame(()=>{frame=0;send('frame')});
  if(ctx.readOnly)return;
  const signature=JSON.stringify(v.buttons);
  if(signature!==lastButtons){
   lastButtons=signature;footer.replaceChildren();
   for(const [id,label] of v.buttons){const button=document.createElement('button');button.textContent=label;button.onclick=()=>send('action',{id});footer.append(button)}
  }
  if(['mount','cancel','pause','resume','resize','reject'].includes(type))return;
  if(v.cancel){window.ii.cancel();return}
  if(v.submit){
   const [outputs,review]=v.submit;
   const exit=routes.find(r=>!r.when||outputs[r.when.field]===r.when.equals).id;
   pending=true;window.ii.submit({exit,outputs,review}).catch(()=>{pending=false;send('reject')});
  }
 }
 for(const type of ['down','up','move','cancel'])surface.addEventListener('pointer'+type,e=>{
  if(type==='down'&&!pressed&&e.button===0){surface.setPointerCapture(e.pointerId);pressed={id:e.pointerId,at:performance.now()}}
  if(e.pointerId!==pressed?.id)return;
  const box=surface.getBoundingClientRect();
  const x=(e.clientX-box.x)/box.width,y=(e.clientY-box.y)/box.height;
  Object.assign(pressed,{x,y});
  send(type,{x,y,duration:(performance.now()-pressed.at)/1000});
  if(type==='up'||type==='cancel')pressed=null;
 });
 surface.onkeydown=e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Enter',' ','Backspace'].includes(e.key)){e.preventDefault();send('key',{key:e.key})}};
 window.ii.on('time',t=>{time=t;send('tick')});
 window.ii.on('layout',()=>send('resize'));
 let since=0;
 window.ii.on('pause',()=>{pressed=null;send('cancel');send('pause');paused=true;since=performance.now()});
 window.ii.on('resume',()=>{if(paused)start+=performance.now()-since;paused=false;send('resume')});
 window.ii.on('dispose',()=>{paused=true;controller.abort()});
 setInterval(()=>{if(pressed)send('hold',{x:pressed.x,y:pressed.y,duration:(performance.now()-pressed.at)/1000})},50);
 surface.focus();send('mount');
}
start();

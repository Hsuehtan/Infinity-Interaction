// Two project frames, delivered by the player as read-only data URLs. No file or network access.
export function examplePackage(){
  return {
    manifest:{
      sdkMajor:2,packageKey:'align-film',packageVersion:'1.0.0',entry:'index.html',
      modes:['paused'],presentation:'fullscreen',capabilities:[],input:['pointer','keyboard','step'],
      params:{},resources:{left:{type:'image',label:'定位帧',required:true},right:{type:'image',label:'待核对帧',required:true}},
      outputs:{aligned:{type:'boolean'}},exits:['match','unknown']
    },
    files:[{path:'index.html',content:`<!doctype html>
<html lang="zh-CN"><meta charset="UTF-8"><title>核对编号</title>
<style>
*{box-sizing:border-box} body{font:clamp(12px,2.45vmin,18px)/1.45 system-ui,sans-serif;color:#fff3d1;background:linear-gradient(0deg,#120c07e8,#120c077a);display:grid;place-items:center}
main{display:grid;gap:1.6vh;width:min(88vw,95vh);margin-top:5vh}
header,footer{display:flex;align-items:center;justify-content:space-between;gap:8px}
header{font-weight:600}small{font:inherit;font-size:.85em;color:#ffd496}
section{position:relative;height:44vh;overflow:hidden;border:1px solid #ffd28caa;border-radius:.6em;background:#130d09;touch-action:none;cursor:ew-resize}
img{position:absolute;width:100%;height:100%;object-fit:contain;pointer-events:none}
#move{opacity:.58;transform:translateX(-36%)}
section:before,#move:after{content:'';position:absolute;inset:0}
i{position:absolute;top:5%;bottom:5%;left:50%;border-left:2px dashed #f8c474;pointer-events:none}
#marker{left:14%;border-left:2px solid #fff}
input{width:100%;accent-color:#ffbc70;margin:0;min-height:24px;cursor:ew-resize}
button{font:inherit;border-radius:3em;padding:.52em 1.3em;color:inherit;border:1px solid #fbd19d8a;background:#1c160fce;cursor:pointer}
#match{background:#ffd190;color:#352006;font-weight:650}button:disabled{opacity:.45;cursor:default}
@media(max-height:360px){section{height:36vh}main{width:min(90vw,125vh);margin-top:8vh}button{padding:.25em 1em}}
</style><body><main>
<header>核对编号<small id="status" aria-live="polite">向右拖动，让白线与虚线重合</small></header>
<section><img id="fixed" alt="定位帧"><img id="move" alt="待核对帧"><i></i><i id="marker"></i></section>
<input id="offset" type="range" min="0" max="100" value="0" aria-label="向右拖动对齐两帧">
<footer><button id="unknown">无法确认</button><button id="match" disabled>匹配</button></footer>
</main>
<script>
const get=id=>document.getElementById(id),slider=get('offset'),panel=document.querySelector('section');
let busy=false;
function render(){
 const offset=Math.max(0,100-Number(slider.value));
 get('move').style.transform='translateX(-'+offset*.36+'%)';
 get('marker').style.left=(50-offset*.36)+'%';
 get('match').disabled=offset!==0||busy;
 get('status').textContent=offset?'向右拖动，让白线与虚线重合':'已对齐，请核对两帧';
}
let start=null;
panel.addEventListener('pointerdown',e=>{panel.setPointerCapture(e.pointerId);start={x:e.clientX,value:Number(slider.value),id:e.pointerId}});
panel.addEventListener('pointermove',e=>{
 if(start&&start.id===e.pointerId){slider.value=start.value+(e.clientX-start.x)*100/(panel.clientWidth*.36); render()}
});
panel.addEventListener('lostpointercapture',()=>{start=null});
slider.addEventListener('input',render);
ii.ready.then(ctx=>{
 get('fixed').src=ctx.resources.left;
 get('move').src=ctx.resources.right;
 for(const exit of ['match','unknown']) get(exit).addEventListener('click',async()=>{
  if(busy||exit==='match'&&Number(slider.value)!==100)return;
  busy=true;
  try{await ii.submit({exit,outputs:{aligned:exit==='match'}})}
  catch{busy=false;get('status').textContent='未提交，请重试'}
 });
});
</script></body></html>`}]
  };
}

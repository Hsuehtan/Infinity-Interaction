let path = readOnly && review ? review : []
let cursor = {x:0.1, y:0.5}
let dragging = false
let start = -1
let band = ''
let hint = params.hint
function near(p,x,y) { return Math.hypot(p.x-x,p.y-y)<0.04 }
function add(p) {
  if(path.length >= params.maxPoints) { hint = "已达点数上限，撤回一点再试"; return }
  if(!path.length) {
    if(!near(p,0.1,0.5)){ hint="请从左侧水源开始"; return }
    p = {x:0.1,y:0.5}
  }
  if(near(p,0.9,0.5)) p = {x:0.9,y:0.5}
  if(path.length && near(p,path[path.length-1].x,path[path.length-1].y)) return
  path.push(p)
  hint = params.hint
}
// Closed box test, including tangencies. Distances use the normalised coordinate system.
function crosses(a,b) {
  let lo=0
  let hi=1
  for(let i=0;i<2;i++) {
    let s = i===0 ? a.x : a.y
    let d = (i===0 ? b.x : b.y)-s
    if(Math.abs(d)<0.000000001) { if(s<0.4 || s>0.6) return false }
    else {
      let u=(0.4-s)/d
      let v=(0.6-s)/d
      lo=Math.max(lo,Math.min(u,v))
      hi=Math.min(hi,Math.max(u,v))
    }
  }
  return lo<=hi+0.000000001
}
function update(e) {
  let action = e.id
  if(!readOnly && start<0) {
    if(e.type==="down"||e.type==="move"||e.type==="up"){
      if(e.type==="down") dragging=true
      if(dragging && e.x>=0 && e.y>=0 && e.x<=1 && e.y<=1) {
        cursor={x:e.x,y:e.y}
        add(cursor)
      }
      if(e.type==="up") dragging=false
    }
    if(e.type==="cancel") dragging=false
    if(e.type==="key") {
      let dx=e.key==="ArrowLeft"?-1:e.key==="ArrowRight"?1:0
      let dy=e.key==="ArrowUp"?-1:e.key==="ArrowDown"?1:0
      cursor = {x:Math.min(1,Math.max(0,Math.round(cursor.x*20+dx)/20)),y:Math.min(1,Math.max(0,Math.round(cursor.y*20+dy)/20))}
      if(e.key==="Enter"||e.key===" ") add(cursor)
      if(e.key==="Backspace") action="undo"
    }
    if(action==="undo"){path.pop();hint=params.hint}
    if(action==="reset"){path=[];hint=params.hint;cursor={x:0.1,y:0.5}}
    sdk.button("undo","撤回一点")
    sdk.button("reset","重画")
    sdk.button("send","试水")
  }
  if(e.type==="reject") { start=-1; hint="未接通，请调整后再试" }
  sdk.clear()
  sdk.image("map",0,0,1,1)
  sdk.rect(0.4,0.4,0.2,0.2,"#6a3027")
  sdk.text(0.5,0.5,"保护区","#fff",13)
  sdk.circle(0.1,0.5,0.035,"#78edff")
  sdk.circle(0.9,0.5,0.035,"#cbff80")
  sdk.text(0.1,0.36,"水源","#fff",14)
  sdk.text(0.9,0.36,"苗圃","#fff",14)
  let blocked=false
  let length=0
  for(let i=1;i<path.length;i++){
    let a=path[i-1]
    let b=path[i]
    let bad=crosses(a,b)
    if(bad) blocked=true
    length+=Math.hypot(a.x-b.x,a.y-b.y)
    sdk.line(a.x,a.y,b.x,b.y,bad?"#ff5151":"#fff6c5",5)
  }
  if(blocked) hint="红色线段碰到了保护区，撤回后从外侧绕开"
  if(action==="send" && !blocked && !readOnly && start<0) {
    if(path.length<2 || !near(path[path.length-1],0.9,0.5)) hint="请把水渠连到右侧苗圃"
    else start=e.time
  }
  if(start>=0 || readOnly) {
    band=length<=1.2?"short":"long"
    let flow=readOnly?1:Math.min(1,(e.time-start)/1.2)
    let left=flow*length
    for(let i=1;i<path.length && left>0;i++){
      let a=path[i-1]
      let b=path[i]
      let d=Math.hypot(a.x-b.x,a.y-b.y)
      let f=d>0?Math.min(1,left/d):1
      sdk.line(a.x,a.y,a.x+(b.x-a.x)*f,a.y+(b.y-a.y)*f,"#00bfff",5)
      left-=d
    }
    hint=path.length?(band==="short"?"短渠 · 溪水直达苗圃":"长渠 · 绕行后抵达苗圃"):"尚未修渠"
    if(flow<1) sdk.frame()
    else if(!readOnly) sdk.submit({status:band==="short"?"connected":"detour",lengthBand:band},path)
  } else sdk.circle(cursor.x,cursor.y,0.017,"#ffb331")
  sdk.hint(hint)
}

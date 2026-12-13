let positions=readOnly && review?review:[-3,1]
let index=0
let dragging=false
let old=0
let history=[]
let hint=params.hint
function snap(x) {return Math.round((x-0.5)*125)/10}
function move(value) {positions[index]=Math.max(-5,Math.min(5,Math.round(value*10)/10))}
function save() {
  if(history.length<100) history.push([positions[0],positions[1]])
}
function update(e){
  let action=e.id
  if(!readOnly) {
    if(e.type==="down"){
      let target=snap(e.x)
      if(Math.abs(target-positions[0])<=0.55) index=0
      else if(Math.abs(target-positions[1])<=0.55) index=1
      old=positions[index]
      dragging=true
    }
    if(dragging && (e.type==="down"||e.type==="move"||e.type==="up"||e.type==="cancel")){
      let target=snap(e.x)
      if(e.type==="cancel"||e.x<0.1||e.x>0.9||e.y<0||e.y>1){
        positions[index]=old
        hint="已移出刻度，松开将返回原位"
      } else {
        if(e.type==="up" && target!==old){
          positions[index]=old
          save()
        }
        move(target)
        hint=params.hint
      }
      if(e.type==="up"||e.type==="cancel") dragging=false
    }
    if(e.type==="key"){
      if(e.key==="ArrowLeft") action="left"
      if(e.key==="ArrowRight") action="right"
      if(e.key==="ArrowUp") action="more"
      if(e.key==="ArrowDown") action="less"
      if(e.key===" ") action="switch"
      if(e.key==="Enter") action="send"
      if(e.key==="Backspace") action="undo"
    }
    if(!dragging){
      if(action==="switch") index=1-index
      if(action==="undo" && history.length) positions=history.pop()
      if(action==="left"||action==="right"||action==="more"||action==="less"){
        save()
        move(positions[index]+(action==="left"?-1:action==="right"?1:action==="less"?-0.1:0.1))
      }
    }
    sdk.button("switch",index===0?"切换至乙":"切换至甲")
    sdk.button("left","−1")
    sdk.button("right","+1")
    sdk.button("less","−0.1")
    sdk.button("more","+0.1")
    sdk.button("undo","撤回")
    sdk.button("send","确认")
  }
  let torque=Math.round((positions[0]+positions[1])*10)/10
  let status=Math.abs(torque)<=params.tolerance?"balanced":torque<0?"left":"right"
  let tilt=torque*0.021
  sdk.clear()
  sdk.line(0.5,0.625,0.5,0.9,"#7999bb",12)
  sdk.line(0.4,0.9,0.6,0.9,"#7999bb",6)
  sdk.line(0.06,0.625-tilt*1.1,0.94,0.625+tilt*1.1,"#ffd992",9)
  for(let i=-5;i<=5;i++){
    let x=0.5+i*0.08
    let y=0.625+tilt*i/5
    sdk.line(x,y,x,y+0.035,"#fff",2)
    sdk.text(x,y+0.095,""+i,"#fff",13)
  }
  for(let i=0;i<2;i++){
    let x=0.5+positions[i]*0.08
    let y=0.625+tilt*positions[i]/5
    sdk.image("weight",x-0.041,y-0.2,0.082,0.18)
    sdk.text(x,y-0.27,(i===0?"甲 ":"乙 ")+positions[i],index===i?"#ffca63":"#fff",15)
  }
  sdk.hint((status==="balanced"?params.success:status==="left"?"偏左":"偏右")+" · 力矩 "+torque+" · "+hint)
  if(action==="send" && !dragging && !readOnly) sdk.submit({status:status},positions)
}

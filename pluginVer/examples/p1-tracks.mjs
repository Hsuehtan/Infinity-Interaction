export function achievements() {
  const base = {visible:true,opacity:1,rotation:0,x:0,width:360};
  return {
    version:1,
    definitions:[{id:'progress',name:'放映进度',description:'核对胶片、启动放映，各得一分。',min:0,max:2,initial:0,target:2}],
    components:[{id:'meter',name:'放映进度',width:360,height:90,layers:[
      {...base,id:'label',type:'text',name:'当前进度',y:0,height:52,fontSize:29,fontFamily:'sans-serif',align:'center',bold:true,color:'#ffffff',
        tokens:[{type:'text',text:'放映进度  '},{type:'binding',achievementId:'progress',field:'value'},{type:'text',text:' / 2   '},{type:'binding',achievementId:'progress',field:'status'}]},
      {...base,id:'bar',type:'progress',name:'进度条',y:60,height:20,achievementId:'progress',style:'segments',segments:2,showValue:false,color:'#efb261',background:'#292624',borderColor:'#ffce94',borderWidth:1},
    ]}],
  };
}
export function hudTrack(sceneId,duration){
  return {type:'achievement',id:'hud-'+sceneId,name:'放映进度',clips:[{type:'achievement',componentId:'meter',id:'meter-'+sceneId,enabled:true,name:'放映进度',startTime:0,duration,rect:{x:.24,y:.08,width:.52,height:.17}}]};
}
export function holdTrack(startTime,duration=4,holdSeconds=1){
  const rect={x:.34,y:.40,width:.32,height:.23};
  return {id:'switches',type:'interaction',name:'放映开关',clips:[{
    id:'switch-hold',type:'button',enabled:true,name:'启动放映',label:'长按开关',startTime,duration,pauseOnShow:false,rect,
    activity:{version:2,kind:'native',mode:'playing',record:'switchHold',targets:[
      {kind:'inspect',id:'hold',action:'hold',trigger:'threshold',holdSec:holdSeconds,name:'长按开关',feedback:'已启动',rect,progress:'ring',showCueLabel:true,showCountdown:true}
    ],completion:{any:true},exits:[{id:'ok',name:'启动放映'}],timeout:{id:'timeout',name:'超时'},effects:[{achievementId:'progress',formula:'X+1'}]}
  }]};
}

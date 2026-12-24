import {examplePackage} from '../examples/p1-gameplay.mjs';
import {packWeb} from '../launcher/gameplay.mjs';
export function fixture() {
  const {digest,pkg,activity} = packWeb(examplePackage(),'decision');
  activity.resources={left:{assetId:'frame-1'},right:{assetId:'frame-2'}};
  activity.exits.forEach(r=>r.resume=false);
  activity.effects=[{achievementId:'audit',formula:'X+1'}];
  activity.effectExit='match';
  const clip={id:'board',type:'button',enabled:true,startTime:.3,duration:2,pauseOnShow:true,
    rect:{x:0,y:0,width:1,height:1},activity};
  const node=(id,kind,clip)=>({id,type:kind,data:{title:id,type:kind,gameplayMode:'external',
    timeline:{version:2,duration:4,tracks:[{id:'t'+id,type:'interaction',clips:[clip]}]}}});
  const second=structuredClone(clip);
  second.id='second';
  second.activity.record='another';
  second.activity.effects=[];
  const graph={nodes:[node('B','start',clip),node('C','scene',second),{id:'D',type:'end',data:{title:'D',type:'end',gameplayMode:'native'}}],
    edges:[{source:'B',target:'C',sourceHandle:'activity:board:match'},
      {source:'B',target:'D',sourceHandle:'activity:board:unknown'},
      {source:'C',target:'D',sourceHandle:'activity:second:unknown'},
      {source:'C',target:'D',sourceHandle:'activity:second:match'}]};
  const project={id:'sdk-test',title:'SDK Test',revision:1,localVersion:'r1',graph,
    checkpoints:{version:1,enabled:true,entry:'auto',before:'auto',after:'auto',completed:'auto'},
    assets:['frame-1','frame-2'].map(id=>({id,type:'image',path:'./'+id+'.png'})),
    achievements:{version:1,definitions:[{id:'audit',name:'核对',description:'',min:0,max:2,initial:0,target:2}],components:[]}};
  return {digest,pkg,project,graph,clip};
}

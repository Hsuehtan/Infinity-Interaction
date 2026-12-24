import fs from 'node:fs';
import path from 'node:path';
import {read,save,state} from '../launcher/files.mjs';
import {extractFrame} from '../launcher/references.mjs';
import {packWeb,storeWeb} from '../launcher/gameplay.mjs';
import {examplePackage} from '../examples/p1-gameplay.mjs';
import {achievements,hudTrack,holdTrack} from '../examples/p1-tracks.mjs';
const root=path.resolve(process.argv[2]);
fs.mkdirSync(root);fs.mkdirSync(root+'/assets');
const story=JSON.parse(fs.readFileSync('examples/story/project.json'));
const choice=story.graph.nodes[0].data.timeline.tracks[1];
const c=choice.clips[0];c.startTime=1.2;c.duration=1.8;
const t=c.activity.targets[0];c.name=t.name='收到一卷没有登记的胶片';
for(const [i,label] of ['检查编号','暂存'].entries())t.options[i].label=c.activity.exits[i].name=label;
const p={...story,title:'夜班放映员',id:'night-projection',assets:[],achievements:achievements(),checkpoints:{version:1,enabled:true,entry:'auto',before:'off',after:'auto',completed:'auto'},graph:{nodes:[],edges:[]}};
for(const [i,title] of ['收到胶片','核对编号','启动放映','银幕亮起','归档待查'].entries()){
 const id='ABCDE'[i],type=i===0?'start':i<3?'scene':'end',duration=i===2?5:3;
 const tracks=[];
 if(i!==4){
  fs.copyFileSync('.local/p1/'+id+'.mp4',root+'/assets/'+id+'.mp4');
  p.assets.push({id,type:'video',name:title,relativePath:'assets/'+id+'.mp4',duration:6,metadata:{source:'本地放映室测试片 · '+id}});
  tracks.push({id:'picture-'+id,type:'media',mediaRole:'main',name:'画面',clips:[{id:'shot-'+id,name:title,type:'video',assetId:id,startTime:0,duration,enabled:true,sourceStart:0,sourceDuration:6}]});
 }
 if(i===0)tracks.push(choice);
 if(i===2)tracks.push(holdTrack(0.5));
 if(i!==1)tracks.push(hudTrack(id,duration));
 if(i>=2)tracks.push({id:'subtitle-'+id,type:'subtitle',name:'字幕',clips:[{id:'line-'+id,type:'subtitle',enabled:true,text:['按住开关，让光穿过胶片。','今夜，放映如期开始。','胶片已暂存，留给下一班核查。'][i-2],startTime:0,duration,position:'bottom'}]});
 p.graph.nodes.push({id,type,position:{x:i===4?700:i*360,y:i===4?380:80},data:{title,type,bodyText:'',gameplayMode:'native',timeline:{version:2,duration,tracks,bookmarks:[]}}});
}
function edge(source,clip,exit,target){
 p.graph.edges.push({id:source+'-'+target,source,sourceHandle:'activity:'+clip+':'+exit,target});
}
edge('A','signal','light','B');edge('A','signal','wait','E');
edge('C','switch-hold','ok','D');edge('C','switch-hold','timeout','E');
fs.writeFileSync(root+'/project.json',JSON.stringify(p,null,2)+'\n');
async function frame(nodeId,edge){
 return (await extractFrame(root,{nodeId,clipId:'shot-'+nodeId,edge,digest:read(root).digest})).frameId;
}
const last=await frame('A','last'),left=await frame('B','first'),right=await frame('B','last');
const before=read(root),doc=storeWeb(root,before.project,examplePackage()),{activity}=packWeb(examplePackage());
Object.assign(activity,{effectExit:'match',effects:[{achievementId:'progress',formula:'X+1'}],resources:{left:{assetId:left},right:{assetId:right}},exits:[{id:'match',name:'匹配'},{id:'unknown',name:'无法确认'}]});
const b=doc.graph.nodes[1].data;b.gameplayMode='external';
b.timeline.tracks.push({id:'alignment',name:'编号对齐',type:'interaction',clips:[{id:'compare',type:'button',enabled:true,startTime:.45,duration:2.55,label:'核对编号',name:'核对编号',activity,rect:{x:0,y:0,width:1,height:1},pauseOnShow:true}]});
doc.graph.edges.push(...activity.exits.map((e,i)=>({id:'B-'+i,source:'B',sourceHandle:'activity:compare:'+e.id,target:i?'E':'C'})));
doc.graph.nodes[4].data.timeline.tracks.unshift({id:'picture-E',type:'media',mediaRole:'main',clips:[{id:'shot-E',type:'image',name:'全景尾帧',enabled:true,assetId:last,startTime:0,duration:3}]});
doc.references=[{schemaVersion:2,id:'reel',category:'prop',name:'胶片 07-241',description:'存档编号与通孔位置相同。首选定位帧。',details:{},assetIds:[left,right]},{schemaVersion:2,id:'booth',category:'scene',name:'放映室',description:'夜班放映室，开场全景复用为待查结局。',details:{},assetIds:[last]}];
const result=save(root,before.digest,doc);
console.log(result.revision,result.issues);

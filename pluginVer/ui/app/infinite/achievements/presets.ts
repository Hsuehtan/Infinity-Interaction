import type { AchievementComponent, AchievementDefinition, AchievementLayer } from '../../../shared/achievements';
export const defaultDefinition=():AchievementDefinition=>({id:crypto.randomUUID(),name:'新成就',description:'',min:0,max:100,initial:0,target:100});
export function createLayer(type:AchievementLayer['type'],achievementId='',assetId=''):AchievementLayer{
  const base={id:crypto.randomUUID(),name:type==='text'?'文字':type==='svg'?'矢量图':'进度条',x:16,y:16,width:280,height:type==='text'?36:32,rotation:0,opacity:1,visible:true};
  if(type==='svg')return {...base,type,assetId,width:400,height:180};
  if(type==='text')return {...base,type,tokens:achievementId?[{type:'binding',achievementId,field:'name'},{type:'text',text:'  '},{type:'binding',achievementId,field:'value'}]:[{type:'text',text:'成就文字'}],fontSize:22,fontFamily:'sans-serif',color:'#ffffff',align:'left',bold:false};
  return {...base,type,achievementId,style:'bar',color:'#ff914d',background:'#34343b',borderColor:'#62626b',borderWidth:0,showValue:true,segments:10};
}
export function dashboardPreset(definitions:AchievementDefinition[]):AchievementComponent{
  return {id:crypto.randomUUID(),name:'组合成就面板',width:480,height:Math.max(180,definitions.slice(0,3).length*86+24),layers:definitions.slice(0,3).flatMap((d,index)=>[{...createLayer('text',d.id),x:20,y:16+index*86,width:440},{...createLayer('progress',d.id),x:20,y:54+index*86,width:440,height:26}])};
}

import {achievementSystemSchema,achievementActionsSchema,achievementEffectsSchema,componentAchievementIds,componentAssetIds,emptyAchievements} from './achievements';
export {subtitleRows} from './subtitles';
type Issue={path:string;message:string;severity:'error'};
const list=(v:unknown):any[]=>Array.isArray(v)?v:[];

/** Side-effect-free disk validation. Names are not identities. */
export function trackIssues(project:any){
  const issues:Issue[]=[];
  const error=(path:string,message:string)=>issues.push({severity:'error',path,message});
  const result=achievementSystemSchema.safeParse(project?.achievements===undefined ? emptyAchievements() : project.achievements);
  if(!result.success)return result.error.issues.map(i=>({severity:'error',path:'achievements.'+i.path.join('.'),message:i.message}));
  const {definitions,components}=result.data;
  const metrics=new Set(definitions.map(d=>d.id)),widgets=new Set(components.map(d=>d.id));
  if(metrics.size!==definitions.length || widgets.size!==components.length)error('achievements','成就或组件 ID 重复');
  components.forEach((component,i)=>{
    const path='achievements.components['+i+']';
    if(componentAchievementIds(component).some(id=>!metrics.has(id)))error(path,'成就绑定不存在');
    if(componentAssetIds(component).some(id=>!list(project.assets).some(a=>a?.id===id && a.type==='image' && /\.svg$/i.test(a.relativePath))))error(path,'请绑定项目中的静态 SVG');
  });
  const check=(effects:unknown,path:string)=>{
    if(effects===undefined)return;
    const parsed=achievementEffectsSchema.safeParse(effects);
    if(!parsed.success)error(path,'请检查成就公式与重复计分');
    else if(parsed.data.some(e=>!metrics.has(e.achievementId)))error(path,'计分引用了不存在的成就');
  };
  list(project?.graph?.nodes).forEach((node,i)=>{
    const tracks=list(node?.data?.timeline?.tracks);
    const media=new Set(tracks.flatMap(track=>list(track?.clips).filter(c=>c?.type==='video'||c?.type==='audio').map(c=>c.id)));
    tracks.forEach((track,j)=>list(track?.clips).forEach((c,k)=>{
      if(!c)return;
      const path='graph.nodes['+i+'].data.timeline.tracks['+j+'].clips['+k+']';
      for(const type of ['subtitle','achievement'])if((track.type===type)!==(c.type===type))error(path,'轨道与片段类型不匹配');
      if(c.type==='subtitle'){
        if(typeof c.text!=='string'||!c.text.trim()||c.text.length>2000)error(path+'.text','字幕须为 1–2000 字的非空文本');
        if(c.position!==undefined&&!['top','bottom'].includes(c.position))error(path+'.position','字幕位置须为 top 或 bottom');
        if(c.mediaClipId!==undefined&&!media.has(c.mediaClipId))error(path+'.mediaClipId','请绑定本幕视频或音频片段');
      }
      if(c.type==='achievement'){
        if(!widgets.has(c.componentId))error(path+'.componentId','成就组件不存在');
        const r=c.rect;
        if(!r||![r.x,r.y,r.width,r.height].every(Number.isFinite)||r.width<=0||r.height<=0||r.x<0||r.y<0||r.x+r.width>1.000001||r.y+r.height>1.000001)error(path+'.rect','成就组件须位于画面内');
      }
      if(c.type!=='button')return;
      const a=c.activity;
      check(a?.effects,path+'.activity.effects');
      if(a?.effectExit!==undefined && (a.kind!=='component'||!list(a.exits).some(e=>e?.id===a.effectExit)))error(path+'.activity.effectExit','计分条件须对应玩法的可提交结果');
      if(c.achievementActions!==undefined){
        if(!achievementActionsSchema.safeParse(c.achievementActions).success)error(path+'.achievementActions','请检查计分规则');
        if(list(c.achievementActions?.success).length)error(path+'.achievementActions.success','请将成功计分写入 activity.effects，移除 achievementActions.success，避免重复计分');
        if(list(c.achievementActions?.timeout).length && a?.kind!=='native')error(path+'.achievementActions.timeout','仅限时原生操作支持超时计分');
        check(c.achievementActions?.timeout,path+'.achievementActions.timeout');
      }
      list(a?.targets).forEach((t,n)=>{
        check(t?.effects,path+'.activity.targets['+n+'].effects');
        list(t?.options).forEach((option,m)=>check(option?.effects,path+'.activity.targets['+n+'].options['+m+'].effects'));
      });
    }));
  });
  return issues;
}

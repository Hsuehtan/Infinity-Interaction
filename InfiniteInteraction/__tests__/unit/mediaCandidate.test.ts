import { describe,expect,it } from 'vitest';
import type { NodeTimeline, TimelineMediaClip, TimelineInteractionClip } from '@/app/_types';
import type { MediaAsset } from '@/app/infinite/media-client';
import { reviewCandidate } from '@/app/infinite/media-candidate';

const original:MediaAsset={id:'original',type:'video',name:'素材 A',path:'/a',relativePath:'a',importedAt:'',status:'ready',error:null,metadata:{duration:8,hasAudio:true}};
const candidate:MediaAsset={...original,id:'candidate',name:'素材 B',path:'/b',metadata:{duration:7,hasAudio:true}};
const media:TimelineMediaClip={
  type:'video',id:'target',enabled:true,startTime:1,duration:3,playbackRate:2,sourceStart:1,sourceDuration:6,
  name:'作者命名',assetId:'original',src:'/a',poster:'/poster',playbackId:'old',volume:.5,muted:true,
  rect:{x:0,y:0,width:.7,height:.5},keyframes:[{id:'k',time:1,property:'opacity',value:.6}],
};
const interaction:TimelineInteractionClip={
  type:'button',relatedMediaClipId:'target',id:'button',enabled:true,startTime:2,duration:1,
  label:'选择',pauseOnShow:true,rect:{x:0,y:0,width:.2,height:.1},
};
const base:NodeTimeline={
  version:2,duration:8,bookmarks:[{id:'marker',time:2}],
  tracks:[
    {id:'media',name:'媒体',type:'media',clips:[media,{...media,id:'other',startTime:4}]},
    {id:'actions',name:'互动',type:'interaction',clips:[interaction,{...interaction,id:'unlinked',relatedMediaClipId:'other'}]},
  ],
};
const check=(timeline=base,asset=candidate)=>reviewCandidate(timeline,'target',asset,[original,candidate]);

describe('media candidate safety',()=>{
  it('changes only the chosen source and flags linked interaction positions without mutating the snapshot',()=>{
    const before=structuredClone(base);
    const result=check();
    if('reason' in result)throw new Error(result.reason);
    const changed=result.timeline.tracks[0].clips[0];
    expect(changed).toEqual({...media,assetId:candidate.id,src:candidate.path,poster:undefined,playbackId:undefined});
    expect(result.reviews).toBe(1);
    expect(result.timeline.tracks[1].clips[0]).toEqual({...interaction,reviewRequired:'position'});
    expect(result.timeline.tracks[1].clips[1]).toEqual(base.tracks[1].clips[1]);
    expect(result.timeline.tracks[0].clips[1]).toEqual(base.tracks[0].clips[1]);
    expect(result.timeline.bookmarks).toEqual(base.bookmarks);
    expect(base).toEqual(before);
  });
  it('checks the actual source in/out range and reserves the full span when playback is faster than normal',()=>{
    const short={...candidate,metadata:{duration:6.5,hasAudio:true}};
    expect(check(base,short)).toMatchObject({reason:expect.stringContaining('7.00 秒')});
    const extended=structuredClone(base);
    extended.tracks[0].clips[0].sourceDuration=6.9;
    expect(check(extended)).toMatchObject({reason:expect.stringContaining('7.90 秒')});
    expect(check(base,{...candidate,metadata:{duration:8,hasAudio:false}})).toMatchObject({reason:expect.stringContaining('原声')});
    expect(check(base,{...candidate,type:'image'})).toMatchObject({reason:expect.stringContaining('同类型')});
    expect(check(base,{...candidate,status:'failed'})).toHaveProperty('reason');
  });
  it.each([
    [{linkGroupId:'group'},'链接'],
    [{sourceVideoClipId:'src'},'原声'],
    [{sourceAudioEnabled:false},'原声'],
    [{freezeFrameTime:2},'定格'],
    [{playbackRate:0},'速度'],
  ] as const)('blocks unsafe replacement for %o',(patch,message)=>{
    const timeline=structuredClone(base);
    Object.assign(timeline.tracks[0].clips[0],patch);
    expect(check(timeline)).toMatchObject({reason:expect.stringContaining(message)});
  });
  it('does not write across a locked track or orphan an audio extraction',()=>{
    const timeline=structuredClone(base);
    timeline.tracks[0].locked=true;
    expect(check(timeline)).toMatchObject({reason:expect.stringContaining('锁定')});
    timeline.tracks[0].locked=false;
    timeline.tracks[1].locked=true;
    expect(check(timeline)).toMatchObject({reason:expect.stringContaining('锁定')});
    timeline.tracks[1].locked=false;
    timeline.tracks[0].clips.push({...media,id:'voice',type:'audio',sourceVideoClipId:'target'});
    expect(check(timeline)).toMatchObject({reason:expect.stringContaining('原声')});
  });
  it('allows ordinary audio when duration fits and images without duration metadata',()=>{
    const timeline=structuredClone(base);
    timeline.tracks[0].clips[0]={...media,type:'audio'};
    expect(check(timeline,{...candidate,type:'audio'})).toHaveProperty('timeline');
    timeline.tracks[0].clips[0]={...media,type:'image'};
    expect(check(timeline,{...candidate,type:'image',metadata:{}})).toHaveProperty('timeline');
  });
});

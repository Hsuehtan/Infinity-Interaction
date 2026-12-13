// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import type { TimelineMediaClip } from '../../app/_types';
import { clipFrameRange, extractVideoFrame, selectFrame } from '../../server/video-frames';

const exec=promisify(execFile), requireModule=createRequire(import.meta.url);
const ffmpeg=requireModule('ffmpeg-static') as string;
const clip=(patch:Partial<TimelineMediaClip>={}):TimelineMediaClip=>({id:'clip',name:'视频',type:'video',src:'',enabled:true,startTime:0,duration:1,sourceStart:0,sourceDuration:1,...patch});
let dir:string,source:string;
beforeAll(async()=>{
  dir=await mkdtemp(join(tmpdir(),'ii-frames-test-'));source=join(dir,'source.mp4');
  for(const [i,color] of ['#ff0000','#00ff00','#0000ff','#ffff00'].entries())await writeFile(join(dir,`${i}.png`),await sharp({create:{width:64,height:48,channels:3,background:color}}).png().toBuffer());
  await exec(ffmpeg,['-v','error','-framerate','4','-i',join(dir,'%d.png'),'-c:v','libx264','-pix_fmt','yuv420p','-y',source]);
});
afterAll(async()=>{if(dir)await rm(dir,{recursive:true,force:true});});
async function check(file:string,patch:Partial<TimelineMediaClip>,edge:'first'|'last',color:number[],duration=1){
  const output=join(dir,`${crypto.randomUUID()}.png`),result=await extractVideoFrame(file,output,clip(patch),duration,edge);
  const {data,info}=await sharp(output).raw().toBuffer({resolveWithObject:true});
  expect([info.width,info.height]).toEqual([64,48]);
  color.forEach((value,index)=>expect(Math.abs(data[index]-value)).toBeLessThan(8));return result;
}
describe('source clip frame boundaries',()=>{
  it('uses trim, speed and source duration together',()=>{
    expect(clipFrameRange(clip({sourceStart:2,duration:3,playbackRate:2,sourceDuration:4}),10)).toEqual({start:2,end:6,frozen:false});
    expect(()=>clipFrameRange(clip({sourceStart:10}),10)).toThrow();
  });
  it('uses the displayed frame at fractional in points and excludes the out boundary',()=>{
    expect(selectFrame([0,0.12,0.4,0.72],{start:0.3,end:0.72,frozen:false},'first')).toEqual({index:1,time:0.12});
    expect(selectFrame([0,0.12,0.4,0.72],{start:0.3,end:0.72,frozen:false},'last')).toEqual({index:2,time:0.4});
    expect(selectFrame([0,0.12],{start:0.01,end:0.02,frozen:false},'last').index).toBe(0);
  });
  it('extracts the first and final source frames as full resolution PNG',async()=>{
    await check(source,{},'first',[255,0,0]);await check(source,{},'last',[255,255,0]);
  });
  it('extracts split and trimmed segment boundaries instead of file boundaries',async()=>{
    await check(source,{sourceStart:0.25,duration:0.5,sourceDuration:0.5},'first',[0,255,0]);
    await check(source,{sourceStart:0.25,duration:0.5,sourceDuration:0.5},'last',[0,0,255]);
  });
  it('handles speed, frozen and subframe-length clips',async()=>{
    await check(source,{duration:0.25,playbackRate:2},'last',[0,255,0]);
    for(const edge of ['first','last'] as const)await check(source,{freezeFrameTime:0.51},edge,[0,0,255]);
    await check(source,{sourceStart:0.26,duration:0.01},'last',[0,255,0]);
  });
  it('normalizes nonzero stream timestamps',async()=>{
    const offset=join(dir,'offset.mp4');await exec(ffmpeg,['-v','error','-i',source,'-c','copy','-output_ts_offset','5','-y',offset]);
    const result=await check(offset,{sourceStart:0.25,duration:0.5},'last',[0,0,255]);expect(result.sourceTime).toBe(0.5);
  });
  it('selects variable frame rate boundaries from real timestamps',async()=>{
    const vfr=join(dir,'vfr.mp4');
    await exec(ffmpeg,['-v','error','-i',source,'-vf',"settb=1/100,setpts='if(eq(N,0),0,if(eq(N,1),12,if(eq(N,2),40,72)))'",'-fps_mode','vfr','-enc_time_base','1/100','-c:v','libx264','-y',vfr]);
    const first=await check(vfr,{sourceStart:0.3,duration:0.42},'first',[0,255,0]);expect(first.sourceTime).toBeCloseTo(0.12);
    const last=await check(vfr,{sourceStart:0.3,duration:0.42},'last',[0,0,255]);expect(last.sourceTime).toBeCloseTo(0.4);
  });
  it('preserves non-square pixel display dimensions',async()=>{
    const anamorphic=join(dir,'anamorphic.mp4'),output=join(dir,'anamorphic.png');
    await exec(ffmpeg,['-v','error','-i',source,'-vf','setsar=2','-c:v','libx264','-y',anamorphic]);
    await extractVideoFrame(anamorphic,output,clip(),1,'first');
    expect(await sharp(output).metadata()).toMatchObject({width:128,height:48,format:'png'});
  });
  it('preserves display orientation',async()=>{
    const rotated=join(dir,'rotated.mp4'),output=join(dir,'rotated.png');
    await exec(ffmpeg,['-v','error','-i',source,'-c','copy','-metadata:s:v:0','rotate=90','-y',rotated]);
    await extractVideoFrame(rotated,output,clip(),1,'first');
    expect(await sharp(output).metadata()).toMatchObject({width:48,height:64,format:'png'});
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {state,save} from '../launcher/files.mjs';
import {referenceIssues,assetUses,extractFrame,unregisterAsset} from '../launcher/references.mjs';

function temporary(t){
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'ii-ref-')));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.cpSync(new URL('../examples/story/',import.meta.url),root,{recursive:true});
  return root;
}
test('四类设定，首选单图，按身份和内容确认重复，保护所有引用与误删定位',t=>{
  const root=temporary(t);
  const {project,digest}=state(root);
  fs.copyFileSync(new URL('media/tone.wav',import.meta.url),root+'/assets/sound.wav');
  fs.copyFileSync(root+'/assets/1.png',root+'/assets/copy.png');
  project.assets.push({id:'sample',name:'音色',type:'audio',relativePath:'assets/sound.wav'},
    {id:'copy',name:'另一个名字',type:'image',relativePath:'assets/copy.png'});
  for(const a of project.assets)if(['shine','dark'].includes(a.id))a.name='同名';
  const current=save(root,digest,project);
  const refs=['person','scene','prop','voice'].map(category=>({category,id:category,schemaVersion:2,
    name:'夜航 '+category,description:'取用本地参考',details:{},assetIds:category==='voice'?['sample']:['dark','shine']}));
  const s=save(root,current.digest,{...project,references:refs},true);
  assert.equal(s.playable,true);
  assert.equal(s.project.references[0].assetIds[0],'dark');
  assert.notEqual(s.media.shine.digest,s.media.dark.digest);
  assert.equal(s.media.copy.digest,s.media.shine.digest);
  assert.equal(assetUses(s.project).get('shine').filter(x=>x.kind==='reference').length,3);
  assert.throws(()=>unregisterAsset(root,s.digest,'sample'),/仍被使用/);
  assert.throws(()=>unregisterAsset(root,s.digest,'sea'),/仍被使用/);
  for(const ref of [{assetIds:['sample']},{assetIds:['gone']},{assetIds:['dark','dark']},{category:'x'},{description:''}]){
    assert.ok(referenceIssues({...s.project,references:[{...refs[0],...ref}]}).length);
  }
  const result=unregisterAsset(root,s.digest,'copy');
  assert.equal(result.project.assets.some(a=>a.id==='copy'),false);
  assert.ok(fs.existsSync(root+'/assets/copy.png'));
  fs.unlinkSync(root+'/assets/sound.wav');
  const missing=state(root);
  assert.equal(missing.playable,false);
  assert.ok(missing.issues.some(i=>i.message.includes('assets/sound.wav')));
  assert.equal(assetUses(missing.project).get('sample')[0].referenceId,'voice');
});
test('实际 MP4 首尾帧，剪裁、变速、定格、重复和从 A 复用至 E',async t=>{
  const root=temporary(t);
  const initial=state(root);
  const input={nodeId:'A',clipId:'shot-A',edge:'last',digest:initial.digest};
  await assert.rejects(extractFrame(root,{...input,clipId:'signal'}),/视频片段/);
  await assert.rejects(extractFrame(root,{...input,sourceDigest:'stale'}),/原视频/);
  const first=await extractFrame(root,{...input,edge:'first'});
  const frame=s=>s.project.assets.find(a=>a.id===s.frameId).metadata.frameSource;
  assert.equal(frame(first).sourceTime,12);
  assert.equal(frame(first).frameIndex,300);
  await assert.rejects(extractFrame(root,input),/工程已更新/);
  const tail=await extractFrame(root,{...input,digest:first.digest});
  assert.ok(frame(tail).sourceTime<15 && frame(tail).sourceTime>14.9);
  assert.equal(frame(tail).frameIndex,374);
  assert.notEqual(first.media[first.frameId].digest,tail.media[tail.frameId].digest);
  const repeat=await extractFrame(root,{...input,digest:tail.digest});
  assert.equal(repeat.frameId,tail.frameId);
  assert.equal(repeat.digest,tail.digest);
  assert.deepEqual(repeat.project.graph,initial.project.graph);
  const s=repeat.project;
  const clip=id=>s.graph.nodes.find(n=>n.id===id).data.timeline.tracks.flatMap(t=>t.clips).find(c=>c.id==='shot-'+id);
  clip('E').assetId=tail.frameId;
  clip('A').playbackRate=2;
  const edit=save(root,repeat.digest,s,true);
  assert.ok(assetUses(edit.project).get(tail.frameId).some(u=>u.nodeId==='E'));
  assert.throws(()=>unregisterAsset(root,edit.digest,tail.frameId),/仍被使用/);
  const fast=await extractFrame(root,{...input,digest:edit.digest});
  assert.ok(frame(fast).sourceTime<18 && frame(fast).sourceTime>17.9);
  const frozen=fast.project;
  frozen.graph.nodes[0].data.timeline.tracks[0].clips[0].freezeFrameTime=13;
  const freeze=save(root,fast.digest,frozen);
  const a=await extractFrame(root,{...input,digest:freeze.digest});
  const b=await extractFrame(root,{...input,digest:a.digest,edge:'first'});
  assert.equal(frame(b).sourceTime,13);
  assert.equal(b.media[a.frameId].digest,b.media[b.frameId].digest);
  t.diagnostic(JSON.stringify({first:frame(first),tail:frame(tail),fast:frame(fast),frozen:frame(b)}));
});

test('Agent 只读指定用途与顺序，默认单图，拒绝不属于该设定和同内容的文件',async t=>{
  const root=temporary(t);
  const {spawnSync}=await import('node:child_process');
  const {fileURLToPath}=await import('node:url');
  const {project,digest}=state(root);
  fs.copyFileSync(root+'/assets/1.png',root+'/assets/copy.png');
  project.assets.push({id:'copy',name:'重名副本',type:'image',relativePath:'assets/copy.png'});
  project.references=[{id:'face',schemaVersion:2,name:'人物',description:'仅摘取指定参考',category:'person',details:{},assetIds:['dark','shine','copy']}];
  const before=save(root,digest,project);
  const pick=(...ids)=>spawnSync(process.execPath,[fileURLToPath(new URL('../launcher/select-reference.mjs',import.meta.url)),root,'face','检查镜头一致性',...ids],{encoding:'utf8'});
  assert.deepEqual(JSON.parse(pick().stdout).selection.map(x=>x.id),['dark']);
  const selected=JSON.parse(pick('shine').stdout);
  assert.deepEqual(selected.selection.map(x=>x.id),['shine']);
  assert.equal(selected.selection[0].sha256,before.media.shine.digest);
  assert.ok(selected.selection[0].uses.some(u=>u.kind==='timeline'));
  assert.deepEqual(JSON.parse(pick('shine','dark').stdout).selection.map(x=>x.id),['shine','dark']);
  assert.equal(pick('arrival').status,1);
  assert.equal(pick('shine','copy').status,1);
  assert.deepEqual(state(root),before);
});

test('MP4 编辑列表中的第一个有效展示帧从 0 秒开始，不偏至编码时间',async t=>{
  const root=temporary(t);
  const s=state(root);
  s.project.graph.nodes[0].data.timeline.tracks[0].clips[0].sourceStart=0;
  const updated=save(root,s.digest,s.project);
  const r=await extractFrame(root,{digest:updated.digest,nodeId:'A',clipId:'shot-A',edge:'first'});
  const source=r.project.assets.find(a=>a.id===r.frameId).metadata.frameSource;
  assert.equal(source.sourceTime,0);assert.equal(source.frameIndex,0);
});

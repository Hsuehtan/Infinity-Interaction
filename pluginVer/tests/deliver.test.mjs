// Run from pluginVer after building local runtime bundles. Fixtures stay under tmp.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {deliver} from '../launcher/deliver.mjs';
import {state,save} from '../launcher/files.mjs';
const kit=fileURLToPath(new URL('../',import.meta.url));
const fixture=t=>{
  const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'ii-deliver-')));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const root=dir+'/original', target=dir+'/moved';
  fs.cpSync(kit+'examples/story',root,{recursive:true});
  return {dir,root,target};
};
const clean=({dir,target})=>{
  assert.ok(!fs.existsSync(target));
  assert.ok(!fs.readdirSync(dir).some(f=>f.startsWith('.ii-export-')));
};

test('大于 50 MiB 完整可编辑工程移机，断开原目录后独立检查、修改、复读',t=>{
  const {root,target,dir}=fixture(t);
  // Extend a PCM fixture with silence, preserving valid RIFF and data lengths.
  const bytes=fs.readFileSync(kit+'tests/media/tone.wav');
  assert.equal(bytes.toString('ascii',36,40),'data');
  const dataBytes=52*1024*1024;
  bytes.writeUInt32LE(dataBytes+36,4);bytes.writeUInt32LE(dataBytes,40);
  const file=root+'/assets/long.wav';
  fs.writeFileSync(file,bytes);
  fs.truncateSync(file,dataBytes+44);
  const p=state(root);
  p.project.assets.push({id:'audio',type:'audio',relativePath:'assets/long.wav'});
  p.project.references=[{id:'sound',schemaVersion:2,name:'录音',description:'音色参考',details:{},category:'voice',assetIds:['audio']}];
  const before=save(root,p.digest,p.project);
  const result=deliver(root,target,false);
  assert.equal(result.revision,before.revision);
  assert.equal(result.assets,p.project.assets.length);
  assert.deepEqual(fs.readdirSync(target).sort(),['assets','project.json']);
  fs.renameSync(root,dir+'/disconnected');
  const after=state(target);
  assert.ok(after.playable);
  assert.deepEqual(after.project,before.project);
  assert.deepEqual(after.media,before.media);
  assert.ok(after.media.audio.size>50*1024*1024);
  const edited=save(target,after.digest,{...after.project,title:'移机复编'},true);
  assert.equal(state(target).project.title,'移机复编');
  assert.notEqual(edited.revision,before.revision);
  t.diagnostic(JSON.stringify({revision:result.revision,bytes:after.media.audio.size,sha256:after.media.audio.digest}));
});

test('定版期间有真实改稿或替换文件时拒绝交付，保留新稿且不留半成品',t=>{
  for(const change of ['project','media']){
    const f=fixture(t),{root,target}=f;
    const original=fs.copyFileSync;
    let edited=false;
    const inject=t.mock.method(fs,'copyFileSync',function(...args){
      const result=original(...args);
      if(!edited){
        edited=true;
        if(change==='project'){
          const s=state(root);save(root,s.digest,{...s.project,title:'另一个编辑器保存'});
        }else fs.copyFileSync(root+'/assets/1.png',root+'/assets/2.png');
      }
      return result;
    });
    assert.throws(()=>deliver(root,target,false),/改变|变化|更新/);
    inject.mock.restore();
    assert.equal(edited,true);clean(f);
    if(change==='project')assert.equal(state(root).project.title,'另一个编辑器保存');
  }
});

test('磁盘写满时不覆盖源、无残缺目录，释放后可重试',t=>{
  const f=fixture(t),{root,target}=f;
  const before=state(root);
  const inject=t.mock.method(fs,'copyFileSync',()=>{throw Object.assign(Error(),{code:'ENOSPC'})});
  assert.throws(()=>deliver(root,target,false),/空间不足/);
  inject.mock.restore();
  clean(f);
  assert.deepEqual(state(root),before);
  assert.equal(deliver(root,target,false).revision,before.revision);
});

test('拒绝覆盖、嵌套目录、目录链接、越界素材与缺片',t=>{
  const f=fixture(t),{root,dir,target}=f;
  const link=dir+'/link';
  fs.symlinkSync(root,link);
  for(const dest of [root,root+'/copy',link+'/copy']) assert.throws(()=>deliver(root,dest,false),/请选择工程外/);
  assert.equal(fs.existsSync(root+'/copy'),false);
  const img=root+'/assets/1.png';
  fs.renameSync(img,dir+'/elsewhere.png');
  for(const mode of [true,false])assert.throws(()=>deliver(root,target,mode),/补齐/);
  fs.symlinkSync(dir+'/elsewhere.png',img);
  for(const mode of [true,false])assert.throws(()=>deliver(root,target,mode),/补齐/);
  clean(f);
});

test('独立玩家包只带所用资源，去除设定、别名、源路径、私密数据和历史，校验文件篡改',async t=>{
  const {dir,root,target}=fixture(t);
  const runtime=dir+'/runtime';
  for(const src of ['launcher','core','viewer'])fs.cpSync(kit+src,runtime+'/'+src,{recursive:true});
  const payload=process.env.KIT || kit+'dist/II-Local/payload';
  for(const name of ['bin/node','NODE-LICENSE.txt'])fs.cpSync(path.join(payload,name),runtime+'/'+name);
  const {deliver:installDeliver}=await import(pathToFileURL(runtime+'/launcher/deliver.mjs'));
  const s=state(root);
  const secret='private-editor-only';
  s.project.assets[0].metadata={source:secret};
  s.project.graph.nodes[0].data.timeline.tracks[0].clips[0].authorAlias=secret;
  s.project.graph.nodes[0].data.bodyText=secret;
  s.project.graph.nodes[0].data.timeline.tracks[0].name=secret;
  fs.copyFileSync(kit+'tests/media/tone.wav',root+'/assets/unused.wav');
  s.project.assets.push({id:'private',type:'audio',relativePath:'assets/unused.wav'});
  s.project.references=[{id:'sound',schemaVersion:2,name:secret,description:secret,details:{},category:'voice',assetIds:['private']}];
  const x=save(root,s.digest,s.project);
  const result=installDeliver(root,target,true);
  assert.equal(result.assets,s.project.assets.length-1);
  assert.equal(result.revision,x.revision);
  fs.renameSync(root,dir+'/disconnected');
  assert.ok(!fs.existsSync(target+'/assets/'+x.media.private.digest));
  assert.ok(!fs.existsSync(target+'/project.json'));
  assert.ok(!fs.existsSync(target+'/.ii'));
  const json=fs.readFileSync(target+'/film.json','utf8');
  for(const forbidden of [secret,'assets/sea.mp4',x.media.private.digest,root,'references','authorAlias','bodyText'])assert.ok(!json.includes(forbidden),forbidden);
  const frozen=JSON.parse(json);
  assert.equal(frozen.revision,x.revision);
  for(const a of frozen.project.assets)assert.ok(fs.existsSync(path.join(target,a.relativePath)));
  fs.appendFileSync(target+'/film.json',' ');
  assert.throws(()=>execFileSync(target+'/node',['serve.mjs'],{cwd:target,stdio:'pipe',env:{II_NO_OPEN:'1'},timeout:6000}),e=>e.status===1&&e.stderr.toString().includes('播放器文件已改变'));
});

test('玩家目录剔除隐藏图层、禁用选项、无效字幕、不可达场景与专属文件，保留共享资源',async t=>{
  const {dir,target}=fixture(t),root=dir+'/night',runtime=dir+'/runtime';
  fs.cpSync(kit+'examples/night',root,{recursive:true});
  for(const src of ['launcher','core','viewer'])fs.cpSync(kit+src,runtime+'/'+src,{recursive:true});
  for(const name of ['bin/node','NODE-LICENSE.txt'])fs.cpSync(path.join(process.env.KIT||kit+'dist/II-Local/payload',name),runtime+'/'+name);
  const {deliver:exportFilm}=await import(pathToFileURL(runtime+'/launcher/deliver.mjs'));
  const orig=state(root),p=orig.project;
  fs.copyFileSync(kit+'examples/story/assets/1.png',root+'/assets/private.png');
  fs.writeFileSync(root+'/assets/private.svg','<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle r="3"/></svg>');
  for(const ext of ['png','svg'])p.assets.push({id:'hidden'+ext,type:'image',relativePath:'assets/private.'+ext});
  const layers=p.achievements.components[0].layers;
  layers.push({...layers[0],visible:false,id:'off',tokens:[{type:'text',text:'PRIVATE-LAYER'}]},
    {id:'deco',type:'svg',assetId:'hiddensvg',name:'PRIVATE-SVG',x:0,y:0,width:10,height:10,opacity:1,rotation:0,visible:false});
  p.achievements.definitions.push({...p.achievements.definitions[0],id:'secret',name:'PRIVATE-DEF'});
  const [a,,c]=p.graph.nodes;
  const choice=a.data.timeline.tracks.flatMap(t=>t.clips).find(c=>c.type==='button');
  choice.activity.targets[0].options.push({id:'off',disabled:true,label:'PRIVATE-OPTION',backgroundImageAssetId:'hiddenpng'},
    {id:'shared',disabled:true,label:'PRIVATE-DUP',backgroundImageAssetId:p.assets[4].id});
  const tracks=c.data.timeline.tracks;
  const copy=structuredClone(tracks.find(t=>t.clips.some(c=>c.id==='shot-C')));
  copy.id='hidden';copy.hidden=true;copy.clips[0].id='hidden-shot';tracks.push(copy);
  tracks.find(t=>t.type==='subtitle').clips.push({id:'hidden-caption',type:'subtitle',mediaClipId:'hidden-shot',text:'PRIVATE-CAPTION',startTime:1,duration:1});
  choice.activity.exits.unshift({id:'secret',when:{field:'reply',equals:'off'},name:'PRIVATE-EXIT'});
  p.graph.edges.push({id:'secretRoute',source:'A',sourceHandle:'activity:signal:secret',target:'unusedScene'});
  p.graph.nodes.push({id:'unusedScene',type:'end',position:{x:0,y:0},data:{type:'end',gameplayMode:'native',title:'PRIVATE-SCENE',timeline:{version:2,duration:1,tracks:[{type:'media',id:'unusedTrack',clips:[{id:'unusedImage',type:'image',assetId:'hiddenpng',startTime:0,duration:1}]}]}}});
  fs.writeFileSync(root+'/project.json',JSON.stringify(p));
  const before=state(root);
  exportFilm(root,target,true);
  const json=fs.readFileSync(target+'/film.json','utf8');
  assert.doesNotMatch(json,/PRIVATE-/);
  for(const id of ['hiddenpng','hiddensvg'])assert.ok(!fs.existsSync(target+'/assets/'+before.media[id].digest));
  for(const f of Object.values(orig.media))assert.ok(fs.existsSync(target+'/assets/'+f.digest));
  assert.equal(state(root).revision,before.revision);
  fs.copyFileSync(root+'/'+p.assets[5].relativePath,root+'/'+p.assets[4].relativePath);
  const changed=state(root);
  assert.ok(changed.issues.some(i=>i.message.includes('抽帧图片已被替换')&&i.message.includes('归档待查')));
  assert.ok(!changed.issues.some(i=>i.message.includes('源视频已变更')));
});

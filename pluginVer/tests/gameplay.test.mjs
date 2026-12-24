import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fixture} from './sdk-fixture.mjs';
import {createRuntime} from '../ui/shared/runtimeCore.mjs';
import {packWeb,storeWeb,readPackage,inspectPackages} from '../launcher/gameplay.mjs';

function workspace(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'ii-sdk-test-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return root;
}

test('SDK 2 immutable packages, no execution on listing, checking or loading', t=>{
  const root=workspace(t);
  const {pkg,project,digest,clip}=fixture();
  const doc=storeWeb(root,project,pkg);
  assert.equal(doc.packages.length,1);
  assert.equal(storeWeb(root,doc,pkg),doc);
  assert.deepEqual(readPackage(root,doc,digest),pkg);
  assert.deepEqual(inspectPackages(root,doc).issues,[]);
  const other=structuredClone(pkg);
  other.files[0].content+='<script>throw Error("must never run")</script>';
  assert.doesNotThrow(()=>packWeb(other));
  assert.throws(()=>storeWeb(root,doc,other),/版本/);
  clip.activity.resources.left.assetId='unregistered';
  assert.match(inspectPackages(root,doc).issues[0].message,/本工程/);
  clip.activity.effectExit='missing';
  assert.match(inspectPackages(root,doc).issues[0].message,/effectExit/);
  assert.throws(()=>readPackage(root,doc,'0'.repeat(64)));
  fs.writeFileSync(path.join(root,doc.packages[0].relativePath),JSON.stringify(other));
  assert.throws(()=>readPackage(root,doc,digest),/改变/);
});

test('SDK 2 rejects path escape, links, malformed scripts and remote markup', t=>{
  const root=workspace(t);
  const {pkg,digest,project}=fixture();
  for(const markup of ['<iframe></iframe>','<input onclick="alert()">','<img src="https://example.org/img.png">','<script>const x=</script>']){
    const modified=structuredClone(pkg);
    modified.files[0].content=markup;
    assert.throws(()=>packWeb(modified));
  }
  assert.throws(()=>packWeb({...pkg,files:[{path:'../a.html',content:'x'}]}));
  const doc=storeWeb(root,project,pkg);
  const item=doc.packages[0];
  const dest=path.join(root,item.relativePath);
  fs.renameSync(dest,dest+'.test');
  fs.symlinkSync(dest+'.test',dest);
  assert.throws(()=>readPackage(root,doc,digest));
  item.relativePath='../../project.json';
  assert.throws(()=>readPackage(root,doc,digest));
});

test('hidden native clip is rejected for both validation and runtime',t=>{
  const root=workspace(t);
  const {pkg,project,graph,clip}=fixture();
  const doc=storeWeb(root,project,pkg);
  graph.nodes[0].data.timeline.tracks.push({type:'interaction',hidden:true,clips:[{...clip,id:'hidden',enabled:false,activity:{version:1}}]});
  assert.match(inspectPackages(root,doc).issues[0].message,/原生/);
  const player=createRuntime(graph);
  player.start();
  assert.equal(player.dispatch({type:'timeline.time.update',time:1}).gameplayError,'SCENE_GAMEPLAY_CONFLICT');
});

test('wrong channel and duplicate or delayed SDK results have no effect, matched exit alone scores',()=>{
  for(const exit of ['match','unknown']){
    const {project,graph,digest}=fixture();
    const player=createRuntime(graph,{achievementSystem:project.achievements});
    player.start();
    const start=player.dispatch({type:'timeline.time.update',time:1});
    const channel=start.activity.component.channel;
    const submit=(id,c=channel)=>player.dispatch({type:'activity.action',action:'submit',nodeId:'B',clipId:'board',eventId:id,visit:1,attempt:1,
      value:{digest,channel:c,seq:1,exit,outputs:{aligned:exit==='match'}}});
    assert.equal(submit('bad','stale').currentNodeId,'B');
    const first=submit('ok');
    assert.equal(first.currentNodeId,exit==='match'?'C':'D');
    assert.equal(first.achievements.values.audit,exit==='match'?1:0);
    assert.equal(first.records.decision.values.aligned,exit==='match');
    for(const event of ['ok','late']) {
      const again=submit(event);
      assert.deepEqual(again.achievements,first.achievements);
      assert.deepEqual(again.records,first.records);
    }
  }
});

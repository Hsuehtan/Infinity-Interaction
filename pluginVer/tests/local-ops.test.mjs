import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { state, save } from '../launcher/files.mjs';

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ii-workbench-')));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

function setup(edit = () => {}) {
  const root = fs.mkdtempSync(path.join(dir, 'story-'));
  fs.cpSync(new URL('../examples/story/', import.meta.url), root, {recursive: true});
  const data = state(root).project;
  edit(data, root);
  fs.writeFileSync(path.join(root, 'project.json'), JSON.stringify(data));
  return {root, ...state(root)};
}
function extraVideos(raw, root) {
  for (const id of ['short', 'full']) {
    const relativePath = 'assets/' + id + '.mp4';
    fs.copyFileSync(new URL('media/' + id + '.mp4', import.meta.url), path.join(root, relativePath));
    raw.assets.push({id, type:'video', relativePath});
  }
}
const timeline = p => p.graph.nodes[0].data.timeline;
const picture = p => timeline(p).tracks[0].clips[0];
const button = p => timeline(p).tracks[1].clips[0];
const replacement = (id, timeline) => ({type:'timeline.replace', id, timeline});

test('browser edits retain project identity, asset ownership, and unknown fields', () => {
  const {root, digest, project} = setup(raw => {
    raw.settings.preserved = 1;
    raw.graph.nodes[0].data.other = 'Agent';
    raw.extensions = {version: 2};
  });
  for (const tamper of [
    p => {p.id = 'elsewhere';},
    p => {p.assets[0].relativePath = 'assets/unregistered.mp4';},
    p => {p.assets = [];},
    p => {p.references.push({id:'new'});},
    p => {p.settings.preserved++;},
    p => {p.settings.language = 'invalid!!';},
    p => {p.settings.ratio = '4:3';},
    p => {delete p.extensions;},
    p => {p.graph.nodes[0].data.other = 'hack';},
    p => {p.graph.edges[0].extra = 'hack';},
    p => {p.graph.nodes[0].data.gameplayMode = 'external';},
    p => {picture(p).assetId = 'unregistered';},
    p => {picture(p).src = 'blob:private';},
    p => {picture(p).poster = '/unexpected';},
    p => {button(p).activity.targets[0].options[0].assetId = 'unregistered';},
  ]) {
    const candidate = structuredClone(project);
    tamper(candidate);
    assert.throws(() => save(root, digest, candidate, true), err => err.status === 422, tamper.toString());
    assert.equal(state(root).digest, digest);
  }
  Object.assign(project.settings, {language:'en-US', ratio:'1:1'});
  assert.deepEqual(save(root, digest, project, true).project, project);
});

test('video edits cross-check actual source duration, speed, range, and replacement metadata', () => {
  const {root, project, digest, media} = setup(extraVideos);
  assert.equal(media.sea.hasAudio, false);
  assert.equal(media.full.duration, 13);
  assert.equal(media.short.duration, 1.8);
  for (const change of [
    {assetId:'short', sourceDuration:1.8},
    {assetId:'full', sourceDuration:13, sourceStart:0, sourceSpan:14},
    {assetId:'full', sourceStart:0, sourceDuration:18},
    {assetId:'full', sourceStart:0, sourceDuration:undefined},
    {sourceDuration:9999},
    {playbackRate:2.1},
    {freezeFrameTime:19},
    {type:'audio'},
  ]) {
    const candidate = structuredClone(project);
    Object.assign(picture(candidate), change);
    assert.throws(() => save(root, digest, candidate, true), err => err.status === 422, JSON.stringify(change));
  }
  Object.assign(picture(project), {sourceStart:17.5, freezeFrameTime:17.5});
  assert.equal(save(root, digest, project, true).playable, true);
});

// The shipped launcher has no build-time dependencies. Build this extra set of
// integration tests only when the developer UI toolchain is installed.
const ui = fileURLToPath(new URL('../ui/', import.meta.url));
const require = createRequire(path.join(ui, 'package.json'));
const compiled = path.join(dir, 'adapter.cjs');
const configured = fs.existsSync(path.join(ui, 'node_modules/esbuild'));
if (configured) {
  require('esbuild').buildSync({
    absWorkingDir: ui, bundle: true, platform: 'node', format: 'cjs', outfile: compiled,
    stdin: {loader:'ts', resolveDir: ui, contents: [
      "export * from './localOps';",
      "export {splitTimelineClip,deleteTimelineClips} from './app/_features/node-timeline/commands';",
      "export {subtitleRows} from './shared/subtitles';",
      "export {film} from './film';",
      "export {validateProject} from './shared/validate-project';",
      "export {defaultTemporal} from './shared/temporal';",
      "export {reviewCandidate} from './app/infinite/media-candidate';",
    ].join('\n')},
  });
}
function editor(name, run) {
  test(name, {skip: !configured && 'Install ui development dependencies first'}, () => {
    const ops = require(compiled);
    globalThis.document = {baseURI:'http://127.0.0.1:12345/p/abc/'};
    return run(ops);
  });
}

editor('hydrate real platform timeline, render choice and preserve unknown data through trim', ({applyLocal,toProject,validateProject}) => {
  const s = setup(raw => {
    raw.notes = ['author'];
    timeline(raw).custom = 'timeline';
    timeline(raw).tracks[0].custom = 'track';
    picture(raw).custom = 'clip';
    delete button(raw).enabled;
    delete button(raw).rect;
  });
  const p = toProject(s);
  assert.equal(picture(p).src, p.assets[0].path);
  assert.equal(p.assets[0].path, new URL(s.media.sea.url, document.baseURI).href);
  assert.equal(picture(p).sourceDuration, 3);
  assert.equal(button(p).label, '如何回应');
  assert.ok(button(p).rect.width > 0);
  assert.equal(button(p).enabled, true);
  assert.deepEqual(validateProject(p.graph, p.assets), []);
  assert.deepEqual(applyLocal(s.project, [replacement('A', timeline(p))], s.media), s.project);
  timeline(p).zoom = 9;
  timeline(p).playheadTime = 1;
  Object.assign(picture(p), {sourceStart:12.5, sourceDuration:3.5, poster:'blob:test', playbackId:'ephemeral'});
  const result = applyLocal(s.project, [replacement('A', timeline(p))], s.media);
  const expected = structuredClone(s.project);
  Object.assign(picture(expected), {sourceStart:12.5, sourceSpan:3.5});
  assert.deepEqual(result, expected);
  const saved = save(s.root, s.digest, result, true);
  assert.equal(picture(toProject(saved)).sourceDuration, 3.5);
  assert.equal(picture(saved.project).sourceDuration, 18);
});

editor('missing media stays editable without persisting a URL or dropping the clip', ({applyLocal,toProject}) => {
  const s = setup((_raw, root) => fs.renameSync(root + '/assets/sea.mp4', root + '/assets/old.mp4'));
  const p = toProject(s);
  assert.equal(p.assets[0].path, '');
  assert.equal(p.assets[0].metadata.missing, true);
  assert.equal(picture(p).assetId, 'sea');
  assert.deepEqual(applyLocal(s.project, [replacement('A', timeline(p))], s.media), s.project);
});

editor('scene copy rekeys interactions and routes, delete/undo/redo retain extensions', ({applyLocal}) => {
  const s = setup(raw => {raw.graph.nodes[0].data.author = 'agent';});
  const applied = applyLocal(s.project, [
    {type:'project.rename', title:'另一次夜航'},
    {type:'project.settings', language:'ja-JP', ratio:'9:16'},
    {type:'scene.copy', sourceId:'A', id:'copy', position:{x:110,y:40}},
    {type:'scene.create', id:'new', kind:'scene', title:'新场景', position:{x:130,y:90}},
    {type:'scene.update', id:'new', kind:'end', title:'新结局', bodyText:'已抵达'},
    {type:'scene.move', id:'new', position:{x:130,y:110}},
    {type:'edge.disconnect', source:'B', sourceHandle:'node:default'},
    {type:'edge.connect', source:'B', sourceHandle:'node:default', target:'new', id:'next'},
  ]);
  const copied = applied.graph.nodes.find(n => n.id === 'copy');
  const b = copied.data.timeline.tracks[1].clips[0];
  assert.notEqual(button(s.project).id, b.id);
  assert.notEqual(button(s.project).activity.record, b.activity.record);
  assert.equal(copied.type, 'scene');
  assert.ok(applied.graph.edges.some(e => e.source === 'copy' && e.sourceHandle === 'activity:' + b.id + ':light'));
  assert.equal(applied.graph.nodes.at(-1).position.y, 110);
  const a = save(s.root,s.digest,applied,true);
  const removed = applyLocal(a.project, [{type:'scene.delete', id:'copy'}]);
  assert.ok(!removed.graph.edges.some(e => e.source === 'copy' || e.target === 'copy'));
  const d = save(s.root,a.digest,removed,true);
  const u = save(s.root,d.digest,applied,true);
  assert.deepEqual(u.project, applied);
  assert.deepEqual(save(s.root,u.digest,removed,true).project, removed);
});

editor('platform replacement adopts measured total and keeps selected source range', ({applyLocal,toProject,reviewCandidate}) => {
  const s = setup((raw,root) => {
    extraVideos(raw,root);
    Object.assign(picture(raw), {assetId:'short', sourceStart:0.1, duration:1.6, sourceDuration:1.8});
  });
  const p = toProject(s);
  const reviewed = reviewCandidate(timeline(p), picture(p).id, p.assets.find(a=>a.id === 'full'), p.assets);
  assert.equal(reviewed.reason, undefined);
  const raw = applyLocal(s.project, [replacement('A', reviewed.timeline)], s.media);
  assert.deepEqual(picture(raw), {...picture(s.project), assetId:'full', sourceDuration:13});
  const saved = save(s.root,s.digest,raw,true);
  assert.equal(picture(toProject(saved)).sourceDuration, 1.6);
  assert.equal(picture(toProject(saved)).src, toProject(saved).assets.at(-1).path);
});

editor('temporal interaction saves native success and timeout exits, prunes removed outputs', ({applyLocal,toProject,defaultTemporal,validateProject}) => {
  const s = setup();
  const p = toProject(s);
  const temporal = defaultTemporal('hold', 1.5);
  temporal.exits[0].resume = false;
  temporal.timeout.resume = false;
  button(p).activity = temporal;
  button(p).pauseOnShow = false;
  const raw = applyLocal(s.project, [
    replacement('A', timeline(p)),
    {type:'edge.connect', id:'done', source:'A', sourceHandle:'activity:signal:done', target:'B'},
    {type:'edge.connect', id:'timeout', source:'A', sourceHandle:'activity:signal:timeout', target:'C'},
  ], s.media);
  assert.equal(raw.graph.edges.length, 4);
  const result = save(s.root,s.digest,raw,true);
  assert.deepEqual(result.issues, []);
  const view = toProject(result);
  assert.deepEqual(validateProject(view.graph, view.assets), []);
});

test('P1 mode switching accepts an empty external scene but keeps mixed or locked tracks protected',()=>{
 const s=setup(p=>{p.graph.nodes[0].data.timeline.tracks[1].locked=true});
 const p=structuredClone(s.project);
 p.graph.nodes[1].data.gameplayMode='external';
 const saved=save(s.root,s.digest,p,true);
 assert.equal(saved.project.graph.nodes[1].data.gameplayMode,'external');
 p.graph.nodes[0].data.gameplayMode='external';
 p.graph.nodes[0].data.timeline.tracks.splice(1);
 p.graph.edges=p.graph.edges.filter(e=>e.source!=='A');
 assert.throws(()=>save(s.root,saved.digest,p,true),/解锁互动轨/);
});

editor('绑定字幕跨分割、单侧裁剪、删除、恢复和重开，播放区间与离线一致',({toProject,applyLocal,splitTimelineClip,deleteTimelineClips,subtitleRows,film})=>{
  const s=setup(p=>timeline(p).tracks.push({id:'subs',type:'subtitle',clips:[
    {id:'cue',type:'subtitle',mediaClipId:picture(p).id,text:'渡轮',startTime:12.5,duration:1.5}]}));
  const original=timeline(toProject(s)), clipId=picture(s.project).id;
  const rows=t=>subtitleRows(t).map(({from,to})=>[from,to]);
  const write=t=>save(s.root,state(s.root).digest,applyLocal(s.project,[replacement('A',t)],s.media),true);
  for(const [retainSide,expected] of [['both',[[.5,1],[1,2]]],['right',[[1,2]]],['left',[[.5,1]]]]){
    const {timeline:t}=splitTimelineClip({timeline:original,clipId,time:1,retainSide});
    assert.deepEqual(rows(t),expected);
    write(t);
    const reopened=state(s.root);
    assert.deepEqual(rows(timeline(toProject(reopened))),expected);
    const player=film(reopened);
    assert.deepEqual(player.issues,[]);
    assert.deepEqual(rows(timeline(player.state.project)),expected);
    if(retainSide==='both'){
      const deleted=deleteTimelineClips({timeline:t,clipIds:[clipId]});
      assert.deepEqual(rows(timeline(toProject(write(deleted)))),[[1,2]]);
    }
    assert.deepEqual(rows(timeline(toProject(write(original)))),[[.5,2]]);
  }
  const p=structuredClone(s.project);
  Object.assign(picture(p),{sourceSpan:2,playbackRate:2});
  timeline(p).tracks.at(-1).clips[0].startTime=14.5;
  const fast=save(s.root,state(s.root).digest,p,true);
  assert.deepEqual(rows(timeline(toProject(fast))),[]);
  assert.ok(!JSON.stringify(film(fast).state).includes('渡轮'));
});

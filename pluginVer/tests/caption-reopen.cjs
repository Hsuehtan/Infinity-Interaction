const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),{execFileSync:exec,spawn}=require("node:child_process"),{chromium}=require("playwright-core");
const kit=process.argv[2]||path.resolve('dist/II-Local/payload'),dir=fs.mkdtempSync(path.join(fs.realpathSync(require('node:os').tmpdir()),'clip-'));
const env={HOME:dir,LANG:'en_US.UTF-8',PATH:'/usr/bin:/bin:/usr/sbin:/sbin',CODEX_HOME:dir+'/.codex',II_LOCAL_PORT:'0',II_NO_OPEN:'1'};
const run=(work,...args)=>JSON.parse(exec(kit+'/open.command',[work,...args],{env}));
const records=[];
let p,browser,work,service,phase;
const shot=label=>p.screenshot({path:dir+'/'+phase+'-'+label+'.jpg',quality:83});
const btn=name=>p.getByRole('button',{name,exact:true});
const cue='切点前后都要能读到';
const track={id:'cue-track',type:'subtitle',clips:[{id:'cue-1',type:'subtitle',text:cue,mediaClipId:'shot-A',startTime:12.5,duration:1.5}]};
const marker={id:'mark-track',type:'subtitle',clips:[{id:'cue-2',type:'subtitle',text:'一秒',position:'top',startTime:1,duration:.2}]};
const write=(base,x)=>fs.writeFileSync(path.join(base,'project.json'),JSON.stringify(x,null,2));
const read=base=>JSON.parse(fs.readFileSync(path.join(base,'project.json')));
const enter=async()=>{await p.locator('.react-flow__node[data-id="A"]').click();await btn('场景剪辑').click();await p.getByLabel('定位字幕').waitFor()};
const loc=()=>p.getByLabel('定位字幕');
const intervals=async()=> (await loc().locator('option').allTextContents()).filter(x=>x.includes(cue)).map(x=>x.match(/(\d+\.\d+)–(\d+\.\d+)s/).slice(1).map(Number));
async function checkClip(mode){
  work=dir+'/'+mode;phase=mode;
  fs.cpSync(kit+'/examples/story',work,{recursive:true});
  const source=read(work),timeline=source.graph.nodes[0].data.timeline;timeline.tracks.push(track,marker);write(work,source);
  const record={mode,consoleErrors:[],external:[]};records.push(record);
  const ctx=await browser.newContext({viewport:{width:1440,height:880}});p=await ctx.newPage();p.setDefaultTimeout(5700);
  const launch=run(work);let origin=new URL(launch.url).origin;
  await p.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===origin)return r.continue();record.external.push(u.origin);return r.abort()});
  p.on('pageerror',e=>record.consoleErrors.push(e.message));
  try{
   assert(launch.playable);await p.goto(launch.url);await enter();
   const video=p.locator('[data-node-timeline-clip-id="shot-A"]');await video.click();
   const markerOption=loc().locator('option').filter({hasText:'一秒'});await loc().selectOption(await markerOption.getAttribute('value'));await p.waitForTimeout(160);
   record.before=await intervals();await shot('before');
   const button=p.locator('[title="'+mode+'"], [aria-label="'+mode+'"]').first();
   const result=await Promise.all([p.waitForResponse(r=>r.url().endsWith('/state')&&r.request().method()==='POST',{timeout:4500}),button.click()]);
   const [resp]=result;record.saved=resp.status();
   if(!resp.ok()){record.reason=(await resp.text()).slice(0,175);throw Error('Save failed')}
   await p.waitForTimeout(450);record.after=await intervals();await shot('after');
   for(const [action,field,expected] of [['撤销','undo',record.before],['重做','redo',record.after]]){
     await p.locator('.save-summary').getByRole('button',{name:action,exact:true}).click();
     await p.waitForFunction(n=>document.querySelectorAll('select[aria-label="定位字幕"] option').length===n,expected.length+2);
     await p.waitForTimeout(400);
     record[field]=await intervals();
     assert.deepEqual(record[field],expected);
   }
   record.assets=read(work).graph.nodes[0].data.timeline.tracks.flatMap(t=>t.clips).filter(c=>c.type==='video').map(c=>[c.id,c.startTime,c.sourceStart,c.duration]);
   await p.goto(run(work).url);await enter();record.reopened=await intervals();await shot('reopened');
   assert.deepEqual(record.after,record.reopened);
   const player=work+'-player';
   const exported=run(work,'--export',player);
   assert.ok(exported.assets);await p.goto('about:blank');run(work,'--stop');
   service=spawn(player+'/Play.command',[],{env});service.stderr.pipe(process.stderr);
   const address=await new Promise((resolve,reject)=>{service.stdout.once('data',d=>resolve(d.toString().trim()));service.once('exit',()=>reject(Error('Play.command failed')))});
   origin=new URL(address).origin;await p.goto(address);await btn('开始游戏').click();
   await p.waitForFunction(()=>Array.from(document.querySelectorAll('video')).some(v=>v.videoWidth>0&&v.currentTime>=13.25),null,{timeout:4800});
   const sub=p.locator('[data-subtitles]').getByText(cue,{exact:true});record.at1325=await sub.isVisible();record.clock=await p.locator('video').evaluateAll(vs=>vs.map(v=>v.currentTime));await shot('played');
   assert(record.at1325);assert.deepEqual(record.consoleErrors,[]);assert.deepEqual(record.external,[]);record.ok=true;
  }catch(err){record.failure=err.message.slice(0,200);await shot('failure')}
  finally{if(service?.exitCode===null)service.kill();await ctx.close();try{run(work,'--stop')}catch{}}
  console.log(JSON.stringify(record));fs.writeFileSync(dir+'/record.json',JSON.stringify(records,null,2));
}
(async()=>{console.log('test output',dir);browser=await chromium.launch({channel:'chrome',args:['--disable-background-networking','--mute-audio']});for(const mode of ['分割','切除左侧'])await checkClip(mode);if(records.some(r=>!r.ok))process.exitCode=1})().catch(err=>{console.error(err.message.slice(0,260));process.exitCode=1}).finally(()=>browser?.close());

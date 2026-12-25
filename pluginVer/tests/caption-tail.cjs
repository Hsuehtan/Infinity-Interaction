const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process'),{chromium}=require('playwright-core');
const kit=process.env.KIT||path.resolve('dist/II-Local/payload');
const dir=fs.mkdtempSync(path.join(fs.realpathSync(require('node:os').tmpdir()),'ii-tail-'));
const env={...process.env,HOME:dir,CODEX_HOME:dir+'/.codex',II_LOCAL_PORT:'0',II_NO_OPEN:'1'};
const work=dir+'/project',player=dir+'/player';
const run=(...args)=>JSON.parse(execFileSync(kit+'/open.command',[work,...args],{env}));
fs.cpSync(kit+'/examples/night',work,{recursive:true});
const file=work+'/project.json',project=JSON.parse(fs.readFileSync(file));
const tl=project.graph.nodes.find(n=>n.id==='E').data.timeline;
tl.duration=5;
Object.assign(tl.tracks.find(t=>t.type==='subtitle').clips[0],{startTime:3.5,duration:1.5,text:'画面结束后的字幕'});
fs.writeFileSync(file,JSON.stringify(project));
let browser,service;
(async()=>{
 run('--export',player);
 browser=await chromium.launch({channel:'chrome',args:['--disable-background-networking','--mute-audio']});
 for(const offline of [false,true]){
   const p=await browser.newPage(),errors=[];
   p.setDefaultTimeout(9000);
   const btn=name=>p.getByRole('button',{name,exact:true});
   let address;
   if(offline){
     service=spawn(player+'/Play.command',[],{env});
     address=await new Promise((resolve,reject)=>{service.stdout.once('data',d=>resolve(d.toString().trim()));service.once('exit',()=>reject(Error('player exited')))});
   }else address=run().url;
   await p.route('**/*',r=>{if(new URL(r.request().url()).origin===new URL(address).origin)return r.continue();errors.push('external');return r.abort()});
   p.on('pageerror',e=>errors.push(e.message));
   await p.goto(address);
   if(!offline){await btn('试玩').click();await btn('从头试玩').click()}
   await btn('仅本次游玩').click();
   await p.locator('[data-option=wait]').click();
   const start=Date.now();
   const cue=p.locator('[data-subtitles]').getByText('画面结束后的字幕');
   await cue.waitFor();
   const from=Date.now()-start;
   if(process.env.OUT)await p.screenshot({path:process.env.OUT+'/tail-'+(offline?'offline':'preview')+'.jpg'});
   await p.locator('.native-player').getByRole('button',{name:'重新开始',exact:true}).waitFor();
   await cue.waitFor({state:'hidden'});
   const to=Date.now()-start;
   console.log({offline,from,to,errors});
   assert(from>=3300&&to>=4800);assert.deepEqual(errors,[]);
   await p.close();
 }
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{service?.kill();await browser?.close();run('--stop')});

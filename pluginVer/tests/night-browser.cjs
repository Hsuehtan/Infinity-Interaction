const {chromium}=require('playwright-core'),fs=require('node:fs'),{spawn,execFileSync}=require('node:child_process'),assert=require('node:assert/strict'),net=require('node:net');
const {KIT,WORK,OUT}=process.env,offline=process.argv[2]!=='preview',tag=offline?'offline':'preview',out=OUT+'/'+tag;
fs.mkdirSync(out,{recursive:true});
let port,service,blocker,browser,p;
const launch=(...args)=>JSON.parse(execFileSync(KIT+'/open.command',[WORK,...args],{env:{...process.env,II_LOCAL_PORT:'0'}}));
const report={tag,external:[],errors:[],routes:[],decodes:[],progress:[]};
const shot=async name=>{await p.screenshot({path:out+'/'+name+'.jpg',quality:88})};
const btn=name=>p.getByRole('button',{name,exact:true});
async function start(){
 let address;
 if(offline){
   service=spawn(process.argv[2]+'/Play.command',[],{env:{...process.env,II_NO_OPEN:'1'}});
   service.stderr.pipe(process.stderr);
   address=await new Promise((resolve,reject)=>{service.stdout.once('data',d=>resolve(d.toString().trim()));service.once('exit',()=>reject(Error('no server')))});
 }else address=launch().url;
 port=Number(new URL(address).port);
 await p.goto(address);
 if(!offline){await btn('试玩').click();await btn('从头试玩').click()}
 await btn('仅本次游玩').waitFor();
}
async function stop(){
 if(offline){if(service?.exitCode===null){service.kill();await new Promise(r=>service.once('exit',r))}}
 else launch('--stop');
}
async function decode(id,image=false){
 const handle=await p.waitForFunction(image=>Array.from(document.querySelectorAll('.native-player [data-openfmv-runtime-stage] '+(image?'img':'video'))).map(e=>image?{width:e.naturalWidth,height:e.naturalHeight}:{time:e.currentTime,rate:e.playbackRate,width:e.videoWidth,height:e.videoHeight,ready:e.readyState}).find(d=>d.width===1280&&(image||d.time>.1&&d.ready>=2&&d.rate===1)),image);
 const data=await handle.jsonValue();report.decodes.push({id,...data});
}
async function check(score){
 const meter=p.locator('.native-player [data-achievement-component] [role=progressbar]');
 await meter.waitFor();assert.equal(await meter.getAttribute('aria-valuenow'),String(score));
}
async function align(route){
 const slot=p.locator('[data-web-gameplay] iframe');await slot.waitFor();
 await decode('B');await p.waitForTimeout(580);
 await shot(route+'-before');
 const f=p.frames().find(f=>f.parentFrame()?.parentFrame());
 console.log('iframe',p.frames().length,await slot.boundingBox());
 if(f){
   await f.locator('#offset').waitFor();
   assert.equal(await f.locator('img').evaluateAll(images=>images.filter(i=>i.naturalWidth===1280).length),2);
   if(route==='ABE')return f.locator('#unknown').click();
   const {x,y,width,height}=await f.locator('#offset').boundingBox();
   await p.mouse.move(x+7,y+height/2);await p.mouse.down();await p.mouse.move(x+width-1,y+height/2,{steps:24});await p.mouse.up();
   await shot(route+'-aligned');await f.locator('#match').click();
 }else{
   const rect=await slot.boundingBox();
   const point=(x,y)=>[rect.x+x*rect.width/1280,rect.y+y*rect.height/720];
   if(route==='ABE')return p.mouse.click(...point(351,578));
   await p.mouse.move(...point(446,325));await p.mouse.down();await p.mouse.move(...point(900,325),{steps:30});await p.mouse.up();
   await shot(route+'-aligned');await p.mouse.click(...point(936,578));
 }
}
(async()=>{
 browser=await chromium.launch({channel:'chrome',args:['--disable-background-networking','--mute-audio']});
 report.browser=browser.version();report.revision=offline?JSON.parse(fs.readFileSync(process.argv[2]+'/film.json')).revision:launch('--check').revision;
 p=await browser.newPage({viewport:{width:1280,height:720}});
 p.setDefaultTimeout(8000);
 p.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,230))});
 p.on('pageerror',e=>report.errors.push(e.message));
 p.on('response',r=>{if(!r.ok())report.errors.push(r.status()+' '+r.url().split('/').at(-1));if(r.url().endsWith('/progress'))report.progress.push(r.status())});
 await p.route('**/*',r=>{const u=new URL(r.request().url());if(u.hostname==='127.0.0.1'&&Number(u.port)===port)return r.continue();report.external.push(u.origin);return r.abort()});
 await start();await shot('landing');await btn('仅本次游玩').click();
 for(const [route,score] of [['ABCD',2],['ABCE',1],['ABE',0],['AE',0],['resume',2]]){
   let began=Date.now();console.log(route);
   if(route==='resume'){
     await p.reload();if(!offline){await btn('试玩').click();await btn('从头试玩').click()}
     await btn('在此设备记住进度').click();began=Date.now();
   }
   const option=p.locator('[data-option="'+(route==='AE'?'wait':'light')+'"]');await option.waitFor();
   await decode('A');await check(0);await shot(route+'-choice');await option.click();
   if(route!=='AE')await align(route);
   if(!['AE','ABE'].includes(route)){
     const target=p.locator('[data-target=hold]').first();
     await target.waitFor();await decode('C');await check(1);await shot(route+'-hold');
     if(route==='resume'){
       await p.waitForTimeout(200);await p.goto('about:blank');const prev=port;await stop();
       blocker=net.createServer();await new Promise(r=>blocker.listen(prev,'127.0.0.1',r));
       await start();assert.notEqual(port,prev);report.changedPort=true;
       await btn('继续游戏').waitFor();await shot('resume');await btn('继续游戏').click();
       await target.waitFor();await check(1);await decode('C-restored');await shot('restored');
     }
     if(score===2){
       const {x,y,width,height}=await target.boundingBox();
       await p.mouse.move(x+width/2,y+height/2);await p.mouse.down();await p.waitForTimeout(1220);await p.mouse.up();
     }
   }
   await p.getByText(score===2?'今夜，放映如期开始。':'胶片已暂存，留给下一班核查。',{exact:true}).waitFor();
   await decode(score===2?'D':'E',score!==2);await check(score);await p.waitForTimeout(740);await shot(route+'-score');
   if(score===2)await p.waitForFunction(()=>Array.from(document.querySelectorAll('.native-player video')).some(v=>v.currentTime>2.6&&v.playbackRate===1));
   else await p.waitForTimeout(2300);
   await p.locator('.native-player').getByRole('button',{name:'重新开始',exact:true}).waitFor();
   report.routes.push({route,score,elapsedMs:Date.now()-began});await shot(route+'-end');
   if(route!=='resume')await p.locator('.native-player').getByRole('button',{name:'重新开始',exact:true}).click();
 }
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.external,[]);assert(report.progress.every(status=>status===200));
 fs.writeFileSync(out+'/play.json',JSON.stringify(report,null,2));console.log(report.routes);
})().catch(async e=>{console.error(e,report);if(p){await shot('failure');console.log((await p.locator('body').innerText()).slice(-470))}process.exitCode=1}).finally(async()=>{blocker?.close();await browser?.close();await stop()});

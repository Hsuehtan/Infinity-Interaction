// Dedicated hostile-input/continuation fixture. Run with an external playwright-core and installed Chrome.
const {chromium}=require('playwright-core'),esbuild=require('../ui/node_modules/esbuild'),
  fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const ui=path.resolve(__dirname,'../ui');
const output=path.resolve(process.env.OUT||path.join(__dirname,'../.local/sdk-browser'));
fs.mkdirSync(output,{recursive:true});
const records=[];
function record(result){records.push(result);console.log(result);fs.writeFileSync(path.join(output,'sdk-report.json'),JSON.stringify(records,null,2)+'\n')}
(async()=>{
 const {fixture}=await import('./sdk-fixture.mjs');
 const {project,pkg,digest}=fixture();
 // C cannot submit without B's typed output, also after checkpoint recovery.
 const {packWeb}=await import('../launcher/gameplay.mjs');
 const receipt=structuredClone(pkg);
 receipt.manifest.packageKey='receipt';
 receipt.manifest.inputs={checked:{type:'boolean'}};
 receipt.files[0].content=receipt.files[0].content.replace('ii.ready.then(ctx=>{','ii.ready.then(ctx=>{if(ctx.inputs.checked!==true)return;');
 const reportPack=packWeb(receipt);
 const activity=project.graph.nodes[1].data.timeline.tracks[0].clips[0].activity;
 Object.assign(activity,{digest:reportPack.digest,manifest:receipt.manifest,inputs:{checked:{record:'decision',field:'aligned',empty:false}}});
 const crash=structuredClone(pkg);
 crash.files[0].content='<script>ii.ready.then(()=>setTimeout(()=>{throw Error("fixture exception")},80))</script>';
 const broken=packWeb(crash);
 const code=(await esbuild.build({absWorkingDir:ui,stdin:{resolveDir:ui,contents:`
  import './validation';
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import Providers from './Providers';
  import Standalone from './Standalone';
  import {useRuntimeSessionStore} from './app/_features/runtime-session/store';
  window.snapshot=()=>useRuntimeSessionStore.getState().snapshot;
  const project=${JSON.stringify(project)};
  if(location.search==='?crash'){
    project.localVersion='fault';
    project.graph.nodes[0].data.timeline.tracks[0].clips[0].activity.digest=${JSON.stringify(broken.digest)};
  }
  if(location.search==='?next')project.localVersion='r2';
  if(location.search==='?another')project.id='another';
  createRoot(document.getElementById("root")).render(<Providers><Standalone project={project}/></Providers>);`,loader:'tsx'},
  outfile:'fixture.js',bundle:true,write:false,format:'esm',define:{'process.env.NODE_ENV':'"production"'},loader:{'.css':'empty'}})).outputFiles[0].contents;
 const attempts={};
 const {progress}=await import('../launcher/progress.mjs');
 const testHome=process.env.HOME=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'sdk-fixture-'));
 function handler(req,res){
  const url=req.url.split('?')[0];
  const nonce=crypto.randomUUID().replaceAll('-','');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'nonce-"+nonce+"'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; style-src 'self' 'unsafe-inline' data:; font-src 'self' data:; img-src 'self' data: blob:; media-src 'self' data: blob:");
  res.setHeader('Cache-Control','no-store');
  const send=(t,x)=>{res.setHeader('content-type',t);return res.end(x)};
  if(url==='/components/'+broken.digest)return send('application/json',JSON.stringify(crash));
  if(url==='/components/'+reportPack.digest)return send('application/json',JSON.stringify(receipt));
  if(url==='/favicon.ico'){res.writeHead(204);return res.end()}
  if(url==='/progress')return progress(req,res,'sdk-test');
  if(url==='/app.js')return send('text/javascript',code);
  if(url==='/style.css')return send('text/css',fs.readFileSync(path.join(ui,'../viewer/style.css')));
  if(url==='/components/'+digest)return send('application/json',JSON.stringify(pkg));
  if(/^\/frame-[12]\.png$/.test(url)){
   attempts[url]=(attempts[url]||0)+1;
   if(attempts[url]===1&&url==='/frame-2.png'){res.writeHead(503);return res.end()}
   return send('image/png',fs.readFileSync(path.resolve(ui,'../examples/story/assets/'+(url==='/frame-1.png'?'1':'0')+'.png')))
  }
  if(url==='/')return send('text/html; charset=utf-8','<!doctype html><link rel="stylesheet" href="./style.css"><div id="root"></div><script nonce="'+nonce+'" type="module" src="./app.js"></script>');
  res.writeHead(404);res.end();
 }
 const servers=[http.createServer(handler),http.createServer(handler)];
 for(const server of servers) await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const urls=servers.map(s=>'http://127.0.0.1:'+s.address().port+'/');
 let browser;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true});
  const page=await browser.newPage();
  page.setDefaultTimeout(7500);
  const external=[];
  page.on('pageerror',e=>console.error(e));
  page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,150))});
  page.on('request',req=>{if(!urls.some(s=>req.url().startsWith(s))&&req.url().startsWith('http'))external.push(req.url())});
  try{
   const click=label=>page.getByRole('button',{name:label,exact:true}).click();
   const shot=name=>page.screenshot({path:path.join(output,name+'.png')});
   await page.goto(urls[0]);
   await click('在此设备记住进度');
   await page.getByRole('button',{name:'重试本段'}).waitFor();
   assert.equal(await page.locator('[data-web-gameplay] iframe').count(),0);
   await shot('sdk-retry');
   await click('重试本段');
   await page.waitForSelector('[data-web-gameplay] iframe');
   const ready=async()=>{
     await page.locator('[data-web-gameplay]:not([inert]) iframe').waitFor();
     assert.equal(await page.locator('[data-web-gameplay] iframe').getAttribute('sandbox'),'allow-scripts');
     assert.equal(await page.locator('[data-web-gameplay] iframe').evaluate(el=>el.contentDocument===null),true);
   };
   await ready();
   await page.mouse.click(936,578);
   assert.equal(await page.evaluate(()=>window.snapshot().currentNodeId),'B');
   await page.mouse.move(412,254);await page.mouse.down();
   await page.mouse.move(758,254,{steps:16});await page.mouse.up();
   await shot('sdk-aligned');
   await page.mouse.click(936,578);
   await page.waitForFunction(()=>window.snapshot()?.currentNodeId==='C'&&window.snapshot().activity?.component);
   const score=()=>page.evaluate(()=>({value:window.snapshot().achievements.values.audit,aligned:window.snapshot().records.decision.values.aligned,count:window.snapshot().records.decision.count}));
   assert.deepEqual(await score(),{value:1,aligned:true,count:1});
   await ready();
   await page.waitForFunction(()=>document.body.innerText.includes('已保存'));
   await shot('sdk-score');
   record({test:'missing resource retry, opaque frame, pointer alignment, submit',...await score()});
   await page.goto(urls[1]);
   await click('继续游戏');
   await ready();
   assert.deepEqual(await score(),{value:1,aligned:true,count:1});
   await ready();await page.mouse.click(351,578);
   await page.waitForFunction(()=>window.snapshot()?.currentNodeId==='D');
   record({test:'changed port, resumed in C with bound input from B, completed at D',...await score()});
   for(const query of ['?next','?another']){
     await page.goto(urls[1]+query);
     await page.getByText('在此设备记住进度').waitFor();
     assert.equal(await page.getByText('继续游戏').count(),0);
     assert.equal(await page.getByText('回看结局').count(),0);
   }
   record({test:'another revision and another work on same origin have no save',browser:browser.version()});
   await page.context().clearCookies();
   await page.goto(urls[0]);
   await page.getByText('在此设备记住进度').waitFor();
   assert.equal(await page.getByText('继续游戏').count(),0);
   await click('仅本次游玩');
   await ready();await page.mouse.click(351,578);
   await page.waitForFunction(()=>window.snapshot()?.currentNodeId==='D');
   assert.deepEqual(await score(),{value:0,aligned:false,count:1});
   const isolatedScore=await score();
   await page.goto(urls[1]+'?crash');
   await click('仅本次游玩');
   await page.getByText('玩法运行失败').waitFor();
   assert.equal(await page.locator('[data-web-gameplay] iframe').count(),0);
   await click('重试本段');
   await page.getByText('玩法运行失败').waitFor();
   assert.equal(await page.evaluate(()=>window.snapshot().achievements.values.audit),0);
   assert.equal(await page.evaluate(()=>!!window.snapshot().records?.decision),false);
   await shot('sdk-script-error');
   await click('安全退出');
   await page.getByText('仅本次游玩').waitFor();
   record({test:'SDK exception, repeated retry, no settlement, safe return to start'});
   assert.deepEqual(external,[]);
   record({test:'profile isolation, clean start, no network to non-fixture origins',...isolatedScore,external});
  }catch(error){console.error('frame diagnostics',await Promise.all(page.frames().map(async f=>[f.url().slice(0,30),await f.locator('#offset').count()])));await page.screenshot({path:path.join(output,'failure.png')});console.error((await page.locator('body').innerText()).slice(0,240));throw error}
 }finally{await browser?.close();servers.forEach(s=>s.close());fs.rmSync(testHome,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});

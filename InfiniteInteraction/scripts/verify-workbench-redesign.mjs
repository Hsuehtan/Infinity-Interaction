// Run from InfiniteInteraction with node --require tsx/cjs and playwright-core
// on NODE_PATH. Only the frontend bundle is served by Next. No user session,
// real model, database mutation or publication is used by this check.
import { strict as assert } from 'node:assert';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { resolve, sep } from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const { blankDocument } = require('../app/infinite/model');
const { normalizeInteractions } = require('../shared/normalize-interactions');
const { validateProject } = require('../shared/validate-project');
const { gptImage2V2 } = require('../server/models/adapters/tuzi/gpt-image-2');
const { minimaxH3V1 } = require('../server/models/adapters/tuzi/minimax-h3');
const root = resolve('../evaluations/education-video/v3-product/native-exports/art/r18');
const origin = 'http://127.0.0.1:' + (Number(process.env.II_CHECK_PORT)||3100);
const out=resolve(process.argv[2]||'../tasks/requirements/REQ-030-workbench-redesign/evidence');
mkdirSync(out,{recursive:true});
const source=JSON.parse(readFileSync(resolve(root,'project.openfmv.json'),'utf8'));
const graph=normalizeInteractions(source.graphData);
const id=randomUUID(),base='/api/projects/'+id;
const pathFor=asset=>base+'/assets/'+asset+'/content';
const originals=new Map(source.assets.map(a=>[pathFor(a.id),a]));
const date='2026-12-17T00:00:00.000Z';
const assets=source.assets.map(a=>({...a,importedAt:date,status:'ready',relativePath:pathFor(a.id),path:pathFor(a.id)}));
for(const n of graph.nodes)for(const t of n.data.timeline?.tracks||[])for(const c of t.clips){
  if(c.assetId && c.src)c.src=pathFor(c.assetId);
}
const project={...blankDocument(source.title),graph,id,revision:18,assets,createdAt:date,updatedAt:date,canUndo:false,canRedo:false};
const scene=graph.nodes.find(n=>n.data.timeline?.tracks.some(t=>t.clips.some(c=>c.name==='pick-sky.png')));
const actor={id:randomUUID(),username:'studio',modelSource:'personal',modelConfigurationEnabled:true};
const models=[gptImage2V2,minimaxH3V1].map(a=>({source:'personal',consumptionMode:'none',id:a.modelId,name:a.name,model:a.model,
  version:a.version,providerVersion:1,outputKind:a.capability.outputKind,definition:a.capability,status:{available:true,reason:'可提交'},isDefault:true}));
const versions=[18,17].map((rev,i)=>({id:randomUUID(),number:2-i,sourceRevision:rev,status:'pending',createdAt:date,error:null,url:null}));
const browser=await chromium.launch({channel:'chrome',headless:true});
const desktop={width:1440,height:900};
const context=await browser.newContext({viewport:desktop,serviceWorkers:'block',locale:'zh-CN'});
let loggedIn=false,owner=actor;
const second={...actor,id:randomUUID(),username:'second'};
let expired=false;
const errors=[],events=[];
const tinyId=randomUUID();
const tinyBase='/api/projects/'+tinyId;
const tiny={...project,id:tinyId,title:'未完成的分支',assets:[],graph:{nodes:[
  {id:'entry',type:'start',position:{x:0,y:0},data:{type:'start',title:'打开画展'}},
  {id:'draft',type:'scene',position:{x:350,y:0},data:{type:'scene',title:'展厅入口'}},
  {id:'finish',type:'end',position:{x:700,y:0},data:{type:'end',title:'画展落幕'}},
],edges:[
  {id:'forward',source:'entry',sourceHandle:'node:default',target:'draft'},
  {id:'last',source:'draft',sourceHandle:'node:default',target:'finish'},
]}};
const requests=[];
let emptyCreated=false;
const mediaChanges=[];
const mediaTarget=scene.data.timeline.tracks.flatMap(t=>t.clips).find(c=>c.name==='pick-sky.png');
const candidates=assets.filter(a=>a.type==='image'&&a.id!==mediaTarget.assetId).slice(0,2);

await context.route('**/*',async route=>{
  const request=route.request();
  const {origin:host,pathname}=new URL(request.url());
  if(host!==origin)return route.abort();
  if(!pathname.startsWith('/api/'))return route.continue();
  const ok=json=>route.fulfill({json});
  if(pathname==='/api/auth'){
    if(request.method()==='POST'&&request.postDataJSON().password==='fixture-only'){
      loggedIn=true;
      if(expired&&request.postDataJSON().username==='second')owner=second;
    }
    return loggedIn?ok(owner):route.fulfill({status:401,json:{error:'账号或密码有误，请重试。'}});
  }
  if(pathname===base+'/commands'&&request.method()==='POST'){
    const body=request.postDataJSON();
    const [op]=body.operations;
    if(op.type!=='timeline.replace'||op.id!==scene.id||body.operations.length!==1){
      errors.push('unexpected operation '+op.type);
      return route.fulfill({status:422,json:{error:'校验失败'}});
    }
    mediaChanges.push(op.timeline);
    scene.data.timeline=op.timeline;
    project.revision++;
    return ok(project);
  }
  if(pathname===tinyBase+'/commands'&&request.method()==='POST'){
    const body=request.postDataJSON();
    if(body.operations[0]?.type==='project.rename'){
      assert.equal(body.operations[1].type,'project.settings');
      tiny.title=body.operations[0].title;tiny.revision++;
      return ok(tiny);
    }
    if(emptyCreated){
      expired=true;
      loggedIn=false;
      return route.fulfill({status:401,json:{error:'需要重新登录'}});
    }
    assert.deepEqual(body.operations.map(o=>o.type),['scene.create']);
    const [scene]=body.operations;
    assert.equal(scene.kind,'start');
    requests.push(request.postData());
    if(requests.length===1)return route.fulfill({status:503,json:{error:'保存失败，请重试。'}});
    assert.equal(requests[0],requests[1]);
    tiny.graph.nodes.push({id:scene.id,type:scene.kind,position:scene.position,data:{type:'start',title:scene.title}});
    tiny.revision++;
    emptyCreated=true;
    return ok(tiny);
  }
  if(['GET','HEAD'].includes(request.method())){
    if(pathname==='/api/projects')return ok([project]);
    if(pathname===base)return ok(project);
    if(pathname===tinyBase)return ok(tiny);
    if(pathname===tinyBase+'/components')return ok({items:[],nextOffset:null});
    if(pathname===tinyBase+'/assets')return ok({assets:[],limits:{maxBytes:524288000,maxSeconds:3600,mimeTypes:['image/png']}});
    if(pathname===base+'/components')return ok({items:[],nextOffset:null});
    if(pathname===base+'/assets')return ok({assets,limits:{maxBytes:524288000,maxSeconds:3600,mimeTypes:['image/png','video/mp4']}});
    if(pathname===base+'/conversation')return ok({projectId:id,messages:[]});
    if([base+'/generation-jobs',base+'/generation-requests'].includes(pathname)||pathname.startsWith('/api/model-configuration/'))return ok([]);
    if(pathname===base+'/models')return ok({models});
    if(pathname===base+'/versions')return ok(versions);
    if(pathname===base+'/publish-check'){
      const issues=validateProject(graph,assets);
      return ok({revision:project.revision,issues,assetCount:assets.length,canPublish:!issues.some(i=>i.severity==='error')});
    }
    if(pathname==='/api/account/mcp-tokens')return ok({items:[{id:randomUUID(),name:'本机创作助手',prefix:'demo',expiresAt:new Date(Date.now()+86400000*5).toISOString(),revokedAt:null,lastUsedAt:null}]});
    const asset=originals.get(pathname);
    if(asset){
      const path=resolve(root,asset.path);
      assert(path.startsWith(root+sep+'assets'+sep));
      const range=/^bytes=(\d+)-(\d*)$/.exec(request.headers().range||'');
      if(range&&asset.type==='video'){
        const bytes=readFileSync(path);
        const from=Number(range[1]),to=Math.min(Number(range[2]||bytes.length-1),bytes.length-1);
        return route.fulfill({status:206,headers:{'Accept-Ranges':'bytes','Content-Range':'bytes '+from+'-'+to+'/'+bytes.length},
          contentType:'video/mp4',body:bytes.subarray(from,to+1)});
      }
      return route.fulfill({path,contentType:asset.metadata?.mime});
    }
  }
  errors.push('unexpected '+request.method()+' '+pathname);
  return route.fulfill({status:404,json:{error:'Unmapped fixture request'}});
});
const page=await context.newPage();
page.setDefaultTimeout(8500);
page.on('pageerror',error=>errors.push(error.message.slice(0,200)));
const button=name=>page.getByRole('button',{name,exact:true}).first();
const click=async name=>button(name).click();
async function shot(name){
  await page.locator('.boot-state').waitFor({state:'hidden'});
  await page.mouse.move(700,10);
  await page.waitForTimeout(480);
  const result=await page.evaluate(()=>{
    const main=document.querySelector('.work-area')||document.body;
    return {overflow:main.scrollWidth-main.clientWidth,viewport:[innerWidth,innerHeight]};
  });
  await page.screenshot({path:resolve(out,name+'.jpg'),quality:90,style:'nextjs-portal {display:none}'});
  console.log(name,result);
  events.push({name,...result});
  assert(result.overflow<2);
}
async function navigate(name){
  await page.locator('.project-nav').getByRole('button',{name,exact:true}).click();
  await page.waitForTimeout(250);
}
try {
  await page.goto(origin);
  await page.locator('input[name=username]').fill('studio');
  const password=page.locator('input[name=password]');
  await password.fill('invalid');
  await password.press('Enter');
  await page.locator('#auth-error').waitFor();
  await shot('login-error');
  await click('显示密码');
  assert.equal(await password.getAttribute('type'),'text');
  await password.fill('fixture-only');
  await password.press('Enter');
  await button('新建项目').waitFor();
  await shot('home');
  await page.goto(origin+'/?id='+id+'&scene='+scene.id+'#story');
  await page.locator('.story-stack').first().waitFor();
  assert.equal(await page.locator('.story-stack').count(),10);
  assert.equal(await page.locator('[role=search]').count(),0);
  await shot('story-overview');
  await click('收起侧栏');
  assert.equal(await page.locator('.work-area').evaluate(el=>el.getBoundingClientRect().left),0);
  await click('全貌');
  await shot('story-collapsed');
  await page.locator('.story-group-handle').first().click();
  await shot('story-group');
  await page.keyboard.press('Meta+f');
  const search=page.locator('[role=search] input');
  await search.fill('#002');
  await search.press('Enter');
  await shot('story-node');
  await click('看画面');
  await shot('story-picture');
  await click('全部展开');
  await page.waitForTimeout(650);
  assert.equal(await page.locator('.react-flow__node-scene').count(),144);
  assert.equal(await page.locator('.story-wire').count(),391);
  assert.equal(await page.locator('.story-wire text').count(),0);
  await click('全部收起');
  await click('展开侧栏');
  await navigate('场景剪辑');
  await page.locator('.ii-editor-grid').waitFor();
  await page.locator('[data-node-timeline-clip-id]').last().click();
  await shot('studio');
  await click('原始画面');
  assert.equal(await button('原始画面').getAttribute('aria-pressed'),'true');
  await click('原始画面');
  await click('放大预览');
  await button('恢复布局').waitFor();
  await click('恢复布局');
  await click('收起侧栏');
  await shot('studio-wide');
  await page.setViewportSize({width:1100,height:640});
  await shot('studio-short');
  await click('展开侧栏');
  assert.equal(await page.locator('.work-area').getAttribute('inert'),'');
  await shot('drawer');
  await page.keyboard.press('Escape');
  await page.locator('.sidebar-trigger').waitFor();
  await page.setViewportSize(desktop);
  await click('展开侧栏');
  await click('返回故事画布');
  await page.locator('.story-card.selected').waitFor();
  assert.equal(await page.locator('.story-card').count(),2);
  await shot('return-to-scene');
  await navigate('项目概况');
  await page.locator('.settings-form input').first().fill('尚未提交的标题');
  await navigate('发布');
  await page.locator('[role=dialog]').waitFor();
  await shot('settings-guard');
  await click('继续编辑');
  await navigate('发布');
  await click('放弃修改');
  await button('查看已有版本').waitFor();
  await shot('publish');
  await click('查看已有版本');
  assert(await page.locator('.version-table article:focus').count());
  await click('发布此版本');
  await page.getByRole('alertdialog').waitFor();
  await click('取消');
  await navigate('试玩');
  await button('测试当前场景').waitFor();
  await shot('play-check');
  const launch=button('测试当前场景');
  await launch.click();
  await page.locator('.author-preview').waitFor();
  for(const key of ['Shift+Tab','Tab','Tab','Tab','Tab','Tab','Shift+Tab']){
    await page.keyboard.press(key);
    assert(await page.evaluate(()=>!!document.activeElement?.closest('.native-player')));
  }
  await click('场景信息');
  await shot('player-info');
  await page.keyboard.press('Escape');
  await page.locator('.author-preview').waitFor({state:'hidden'});
  assert(await launch.evaluate(el=>el===document.activeElement));
  for(const [link,name] of [['AI 工坊','workshop'],['素材库','assets'],['设定','references'],['成就','achievements'],['模型 API','models']]){
    await navigate(link);
    await shot(name);
  }
  await navigate('素材库');
  for(const candidate of candidates)await click('加入候选 '+candidate.name);
  await click('对比候选');
  const destination=page.getByLabel('采用位置',{exact:true});
  await destination.selectOption(mediaTarget.id);
  await destination.press('ArrowRight');
  assert.equal(await page.locator('.media-preview-info h3').innerText(),candidates[0].name);
  await page.locator('.candidate-confirm input').check();
  await shot('replace-candidate');
  await click('采用此版本');
  await page.waitForURL(/#studio$/);
  assert.equal(mediaChanges.length,1);
  const clip=mediaChanges[0].tracks.flatMap(t=>t.clips).find(c=>c.id===mediaTarget.id);
  assert.equal(clip.assetId,candidates[0].id);
  assert.equal(clip.duration,mediaTarget.duration);
  assert.equal(clip.startTime,mediaTarget.startTime);
  await page.locator('.ii-editor-grid').waitFor();
  await shot('replaced');
  await navigate('素材库');
  await click('加入候选 '+candidates[1].name);
  await click('对比候选');
  await click('添加到当前场景');
  await page.waitForURL(/#studio$/);
  assert.equal(mediaChanges.length,2);
  const added=mediaChanges[1].tracks.flatMap(t=>t.clips).find(c=>c.assetId===candidates[1].id);
  assert(added);
  assert.equal(added.startTime,4);
  await page.locator('[data-node-timeline-clip-id="'+added.id+'"]').waitFor();
  await shot('appended');
  await navigate('外部 Agent');
  await shot('agent');
  await page.keyboard.press('Escape');
  await navigate('项目概况');
  await shot('project');
  await page.setViewportSize({width:390,height:844});
  await shot('project-phone');
  await click('展开侧栏');
  await navigate('发布');
  await shot('publish-phone');
  await click('展开侧栏');
  await navigate('故事画布');
  await page.locator('.story-stack').first().waitFor();
  await shot('story-phone');
  await page.setViewportSize(desktop);
  await page.goto(origin+'/?id='+tinyId+'&scene=entry#play');
  await button('测试当前场景').waitFor();
  assert.equal(await button('从头试玩').isDisabled(),true);
  await click('测试当前场景');
  await click('继续');
  await page.locator('.author-ending').getByText('定位问题').waitFor();
  await shot('trial-stop');
  await page.locator('.author-ending').getByText('定位问题').click();
  await page.waitForURL(/scene=draft#studio/);
  await page.locator('.ii-editor-grid').waitFor();
  assert.match(await page.locator('.ii-editor-header').innerText(),/展厅入口/);
  await page.goto(origin+'/?id='+tinyId+'&scene=finish#play');
  await click('测试当前场景');
  await button('返回编辑').waitFor();
  assert.match(await page.locator('.author-ending').innerText(),/画展落幕/);
  await shot('trial-end');
  await click('返回编辑');
  await page.waitForURL(/scene=finish#studio/);
  await page.locator('.ii-editor-grid').waitFor();
  assert.match(await page.locator('.ii-editor-header').innerText(),/画展落幕/);
  tiny.graph={nodes:[],edges:[]};
  await page.goto(origin+'/?id='+tinyId+'#play');
  await click('创建开始场景并前往画布');
  await button('重试保存').waitFor();
  await click('关闭提示');
  await click('查看恢复选项');
  await shot('retry');
  await click('重试保存');
  await button('测试当前场景').waitFor();
  assert(emptyCreated);
  assert.equal(requests.length,2);
  assert.equal(requests[0],requests[1]);
  await navigate('故事画布');
  await navigate('项目概况');
  const projectName=page.locator('input[name=title]').first();
  const titleBefore=tiny.title;
  await projectName.fill('保留的修改');
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('interaction:auth-required')));
  await password.waitFor();
  assert.equal(await projectName.isVisible(),false);
  await password.fill('fixture-only');
  await password.press('Enter');
  await projectName.waitFor();
  assert.equal(await projectName.inputValue(),'保留的修改');
  await page.goBack();
  await click('继续编辑');
  await page.waitForURL(/#project$/);
  assert.equal(await projectName.inputValue(),'保留的修改');
  await navigate('故事画布');
  await click('放弃修改');
  await page.waitForURL(/#story$/);
  assert.equal(tiny.title,titleBefore);
  for(const action of ['放弃修改','保存并离开']){
    await navigate('项目概况');
    await projectName.fill('历史导航回归');
    await page.goBack();
    await click(action);
    await page.locator('.story-dock').waitFor();
    assert.equal(tiny.title,action==='放弃修改'?titleBefore:'历史导航回归');
  }
  await click('新增场景');
  await page.locator('input[name=username]').waitFor();
  await page.locator('input[name=username]').fill('second');
  await password.fill('fixture-only');
  await password.press('Enter');
  await button('新建项目').waitFor();
  assert.equal(owner,second);
  assert.equal(await page.locator('.error-banner').count(),0);
  await page.locator('.project-home .project-grid button').first().click();
  await page.locator('.story-stack').first().waitFor();
  assert.equal(await page.locator('.error-banner').count(),0);
  assert.deepEqual(errors,[]);
  writeFileSync(resolve(out,'browser.json'),JSON.stringify({browser:browser.version(),data:'Isolated API fixtures · normalized art r18 and temporary test projects',events,errors,verified:{groups:10,nodes:144,edges:391,history:['cancel','discard','save'],identityRetry:true,accountSwitch:true,formRestored:true,mediaReplaced:true,mediaAppended:true}},null,2)+'\n');
} catch(error) {
  console.error({errors,body:(await page.locator('body').innerText()).slice(0,380)});
  await page.screenshot({path:resolve(out,'failed.jpg')});
  throw error;
} finally {
  await browser.close();
}

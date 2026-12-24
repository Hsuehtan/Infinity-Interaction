// Run in a disposable directory. --edit with WORK allows an external Agent to make the follow-up edit.
const { chromium } = require('playwright-core'), fs=require('node:fs'), path=require('node:path'),
  assert=require('node:assert/strict'), exec=require('node:child_process').execFileSync;
const KIT=path.resolve(process.env.KIT||'.');
fs.mkdirSync('.local',{recursive:true});
const home=fs.mkdtempSync(path.resolve('.local/workbench-'));
const WORK=process.env.WORK||path.join(home,'project'), OUT=process.env.OUT||home;
fs.mkdirSync(OUT,{recursive:true});
const run=(...args)=>JSON.parse(exec(process.execPath,[KIT+'/launcher/main.mjs',WORK,...args],{
  env:{...process.env,HOME:home, II_LOCAL_PORT:'0'}}));
const read=()=>JSON.parse(fs.readFileSync(WORK+'/project.json'));
const write=(tag,data)=>fs.writeFileSync(path.join(OUT,tag+'.json'),JSON.stringify(data,null,2)+'\n');
if(!process.env.WORK)exec(process.execPath,['tests/author.cjs'],{env:{...process.env,KIT,WORK}});
(async()=>{
  const browser=await chromium.launch({channel:'chrome',args:['--disable-background-networking','--mute-audio']});
  const p=await browser.newPage({viewport:{width:1440,height:880}});
  const errors=[],requests=[],launch=run(),url=new URL(launch.url);
  assert.equal(launch.digest,run('--check').digest);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,180))});
  await p.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin===url.origin&&u.pathname.startsWith(url.pathname))return r.continue();
    requests.push(u.pathname);return r.abort();
  });
  p.setDefaultTimeout(7000);
  const node=id=>p.locator('.react-flow__node[data-id="'+id+'"]');
  const button=name=>p.getByRole('button',{name,exact:true});
  const snapshot=async tag=>{await p.waitForTimeout(300);await p.screenshot({path:path.join(OUT,tag+'.jpg'),quality:90})};
  const save=async command=>{
    const response=p.waitForResponse(r=>r.url().endsWith('/state')&&r.request().method()==='POST');
    await command();
    const r=await response;
    assert.ok(r.ok(),r.ok()?'':(await r.text()).slice(0,180));
    await p.locator('.save-summary').filter({hasText:'本地已保存'}).waitFor();
  };
  const details=async id=>node(id).getByRole('button',{name:'编辑场景资料'}).click();
  const shown=async()=>{await node('B').waitFor();await p.waitForTimeout(350)};
  try{
    await p.goto(launch.url);await shown();
    await snapshot('01-canvas');
    if(!process.env.WORK||process.argv.includes('--edit')){
      const first=read();
      write('01-agent',first);
      await save(()=>button('新增场景').click());
      assert.equal(read().graph.nodes.length,6);
      await save(()=>button('撤销').click());
      assert.deepEqual(read(),first);
      await save(()=>button('重做').click());
      assert.equal(read().graph.nodes.length,6);
      await save(()=>button('撤销').click());
      await button('全貌').click();await shown();
      const outlet=await node('B').locator('.react-flow__handle.source').boundingBox();
      const inlet=await node('D').locator('.react-flow__handle.target').boundingBox();
      await save(async()=>{
        await p.mouse.move(outlet.x+outlet.width/2,outlet.y+outlet.height/2);await p.mouse.down();
        await p.mouse.move(inlet.x+inlet.width/2,inlet.y+inlet.height/2,{steps:12});await p.mouse.up();
      });
      assert.equal(read().graph.edges.find(edge=>edge.source==='B').target,'D');
      await save(()=>button('撤销').click());assert.deepEqual(read(),first);
      const box=await node('B').locator('.story-caption').boundingBox();
      await save(async()=>{
        await p.mouse.move(box.x+20,box.y+14);await p.mouse.down();
        await p.mouse.move(box.x+55,box.y+42,{steps:12});await p.mouse.up()
      });
      assert.notDeepEqual(first.graph.nodes[1].position,read().graph.nodes[1].position);
      await p.waitForTimeout(320); // The platform ignores clicks for 250 ms after a drag.
      await details('B');
      await p.getByLabel('场景名称').fill('穿雾的回信');
      await save(()=>p.getByLabel('片尾继续',{exact:true}).selectOption('D'));
      await snapshot('02-scene');
      await save(()=>button('保存资料').click());
      await node('C').getByRole('button',{name:'设置出口：片尾继续'}).click();
      await save(()=>p.getByLabel('片尾继续',{exact:true}).selectOption('E'));
      await p.keyboard.press('Escape');
      await button('剪辑场景 夜航来信').click();
      await p.locator('[data-node-timeline-clip-id="shot-A"]').click();
      await save(async()=>{
        for(const [label,value] of [['源出点','15.5'],['源入点','12.5']]){
          const field=p.getByLabel(label,{exact:true});await field.fill(value);await field.press('Tab');
        }
      });
      await snapshot('03-editor');
      const edited=read();write('02-author',edited);
      assert.equal(edited.graph.nodes[1].data.title,'穿雾的回信');
      assert.deepEqual(['B','C'].map(id=>edited.graph.edges.find(e=>e.source===id).target),['D','E']);
      assert.equal(edited.graph.nodes[0].data.timeline.tracks[0].clips[0].sourceStart,12.5);
      assert.deepEqual(edited.notes,first.notes);
      await button('返回故事画布').click();await details('C');
      if(process.env.WORK)console.log('WAIT_AGENT');
      else {
        const next=structuredClone(edited);
        next.graph.nodes[2].data.bodyText='潮汐表夹在未寄出的信里。';
        write('candidate',next);
        run('--save',run('--check').digest,path.join(OUT,'candidate.json'));
      }
      await p.waitForFunction(()=>document.querySelector('[aria-label="场景原文"]')?.value.includes('潮汐表'),null,{timeout:process.env.WORK?150000:6500});
      const latest=read(),expected=structuredClone(edited);write('03-agent',latest);
      expected.graph.nodes[2].data.bodyText=latest.graph.nodes[2].data.bodyText;
      assert.deepEqual(latest,expected);await snapshot('04-updated');
      await p.keyboard.press('Escape');
      await button('项目概况').click();
      await button('9:16').click();
      await save(()=>button('保存设置').click());
      assert.equal(read().settings.ratio,'9:16');
      await save(()=>button('撤销').click());assert.deepEqual(read(),latest);
      await button('故事画布').click();await shown();
      await node('B').locator('.story-caption').click();
      await button('素材库').click();await snapshot('05-library');
      await button('加入候选 1.png').click();await button('加入候选 2.png').click();
      await button('对比候选').click();
      await button('下一个素材').click();
      await p.getByLabel('采用位置').selectOption('shot-B');
      await p.locator('.candidate-confirm input').check();
      await snapshot('06-compare');
      await save(()=>button('采用此版本').click());
      await p.locator('[data-node-timeline-clip-id="shot-B"]').waitFor();
      assert.equal(read().graph.nodes[1].data.timeline.tracks[0].clips[0].assetId,'arrival');
      await button('返回故事画布').click();await shown();
      await save(()=>button('撤销').click());assert.deepEqual(read(),latest);
      await button('收起侧栏').click();await button('展开侧栏').click();
    }
    await p.reload();await shown();await button('试玩').click();
    await snapshot('07-check');await button('从头试玩').click();
    const player=p.locator('dialog.author-preview');
    for(const [id,ending] of [['light','平安归航'],['wait','未送达']]){
      const choice=player.locator('[data-option="'+id+'"]');
      await choice.waitFor();await snapshot('08-choice');await choice.click();
      await player.locator('.author-ending').getByText(ending).waitFor({timeout:12000});
      await snapshot('09-'+ending);
      if(id==='light')await player.locator('.ending-actions button').first().click();
    }
    await player.getByRole('button',{name:/退出试玩/}).click();await player.waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
    const result={version:browser.version(),routes:['A-B-D','A-C-E'],digest:run('--check').digest,errors,requests};
    write('play',result);console.log(result);
  }catch(e){
    await snapshot('failure');
    console.log((await p.locator('body').innerText()).slice(-380),errors,requests);throw e;
  }finally{await browser.close();run('--stop')}
})().catch(e=>{console.error(e);process.exitCode=1});

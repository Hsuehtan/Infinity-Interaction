const {chromium}=require('playwright-core'),fs=require('node:fs'),assert=require('node:assert/strict'),exec=require('node:child_process').execFileSync;
const {KIT,OUT,WORK}=process.env;
const run=(...args)=>JSON.parse(exec(KIT+'/open.command',[WORK,...args]));
(async()=>{
const browser=await chromium.launch({channel:'chrome'});
const p=await browser.newPage({viewport:{width:1440,height:900}});
p.setDefaultTimeout(6500);
const shot=name=>p.screenshot({path:OUT+'/'+name+'.jpg',quality:85});
const node=id=>p.locator('.react-flow__node[data-id="'+id+'"]');
try{
 const before=run('--check');
 await p.goto(run().url);
 await node('A').waitFor();await p.waitForTimeout(600);
 await shot('handoff-story');
 await node('A').getByRole('button',{name:'编辑场景资料'}).click();
 const exit=p.locator('.scene-output-row select').filter({has:p.locator('option[value="E"]')});
 const n=await exit.count();
 for(let i=0;i<n;i++)if(await exit.nth(i).inputValue()==='E'){
  const saved=p.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/state'));
  await exit.nth(i).selectOption('C');
  const r=await saved;assert.equal(r.status(),200);break;
 }
 const after=run('--check');
 await shot('handoff-author');
 assert.equal(after.project.graph.edges.find(e=>e.source==='A'&&e.sourceHandle.endsWith(':wait')).target,'C');
 assert.equal(after.playable,true);
 for(const [name,x] of Object.entries({before,after}))fs.writeFileSync(OUT+'/handoff-'+name+'.json',JSON.stringify(x.project,null,2));
 console.log('ready',after.revision);
}finally{await browser.close();run('--stop')}
})().catch(e=>{console.error(e);process.exitCode=1})

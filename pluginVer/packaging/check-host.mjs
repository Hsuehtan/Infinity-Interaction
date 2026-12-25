// Run on the development Mac against the installed Codex CLI. No chat or login.
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import {resolve} from 'node:path'
import {mkdtempSync, mkdirSync, rmSync, realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
const home=mkdtempSync(resolve(tmpdir(),'ii-host-'))
const cwd=resolve(home,'empty-workspace')
const kit=resolve(home,'.codex','skills','ii-local-studio')
const env={HOME:home,CODEX_HOME:resolve(home,'.codex'),PATH:'/usr/bin:/bin:/usr/sbin:/sbin',TMPDIR:home,LANG:'en_US.UTF-8'}
const cli=execFileSync('/usr/bin/which',['codex'],{encoding:'utf8'}).trim()
let child
try {
  mkdirSync(cwd)
  execFileSync(resolve('dist/II-Local/Install.command'),[],{env,cwd})
  child=spawn(cli,['app-server','--listen','stdio://'], {env,cwd,stdio:['pipe','pipe','ignore']})
  const lines=createInterface({input:child.stdout})
  const write=data=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',...data})+'\n')
  const timer=setTimeout(()=>child.kill(),15000)
  let found=false
  write({id:1,method:'initialize',params:{clientInfo:{name:'local_studio_check',version:'1.0.0'},capabilities:{experimentalApi:true}}})
  try {
    for await(const line of lines) {
      const {id,result,error}=JSON.parse(line)
      if(error)throw Error(error.message)
      if(id===1){
        write({method:'initialized',params:{}})
        write({id:2,method:'skills/list',params:{cwds:[cwd],forceReload:true}})
      }
      if(id===2){
        const skill=result.data.flatMap(x=>x.skills).find(s=>s.name==='ii-local-studio')
        assert(skill,'Codex did not discover ii-local-studio')
        assert(skill.enabled)
        assert.equal(realpathSync(skill.path),realpathSync(resolve(kit,'SKILL.md')))
        console.log(JSON.stringify({cli:execFileSync(cli,['--version'],{env,cwd,encoding:'utf8'}).trim(),name:skill.name,enabled:skill.enabled,scope:skill.scope,isolated:true}))
        found=true
        break
      }
    }
    assert(found,'No skills/list response')
  }finally{clearTimeout(timer)}
} finally {
  if(child && child.exitCode===null && child.signalCode===null){const closed=once(child,'exit');child.kill();await closed}
  rmSync(home,{recursive:true,force:true})
}

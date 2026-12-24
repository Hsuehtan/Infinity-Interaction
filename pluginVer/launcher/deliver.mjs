import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {state,asset,fail,read} from './files.mjs';
import {readPackage} from './gameplay.mjs';
import {film} from './film.mjs';

const kit=fileURLToPath(new URL('../',import.meta.url));
function digest(file){
  const hash=createHash('sha256'),fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try{
    const buf=Buffer.alloc(256*1024);
    for(let n;(n=fs.readSync(fd,buf));)hash.update(buf.subarray(0,n));
    return hash.digest('hex');
  }finally{fs.closeSync(fd)}
}
export function deliver(root,destination,player){
  const target=path.resolve(destination),parent=fs.realpathSync(path.dirname(target));
  if(fs.existsSync(target)||parent===root||parent.startsWith(root+path.sep)||parent!==path.dirname(target))
    fail('请选择工程外不存在的新目录，父目录需为真实路径');
  const s=state(root),p=s.project;
  if(player&&!s.playable||Object.keys(s.media).length!==p.assets.length||s.issues.some(i=>i.severity==='error'))
    fail('请先补齐文件并处理工程问题',422,s.issues);
  const tmp=fs.mkdtempSync(path.join(parent,'.ii-export-'));
  try{
    const write=(name,data,mode=0o600)=>{
      const dest=path.join(tmp,name);
      fs.mkdirSync(path.dirname(dest),{recursive:true});
      fs.writeFileSync(dest,data,{flag:'wx',mode});
    };
    const copy=(src,name,expected)=>{
      const dest=path.join(tmp,name);
      fs.mkdirSync(path.dirname(dest),{recursive:true});
      if(!fs.existsSync(dest))fs.copyFileSync(src,dest,fs.constants.COPYFILE_EXCL);
      if(digest(dest)!==expected)fail('复制期间文件已改变，请重试',409);
    };
    const plan=player?film(s):null;
    if(plan?.issues.length)fail('请先修复试玩问题',422,plan.issues);
    if(player){
      const types={};
      for(const [id,f] of Object.entries(plan.state.media))types['assets/'+f.digest]=f.mime;
      for(const id of plan.packages){
        write('components/'+id,JSON.stringify(readPackage(root,p,id)));
        types['components/'+id]='application/json';
      }
      write('film.json',JSON.stringify(plan.state));
      write('types.json',JSON.stringify(types));
      for(const [src,dest] of [['launcher/progress.mjs','progress.mjs'],['bin/node','node'],['NODE-LICENSE.txt','NODE-LICENSE.txt'],['launcher/player-server.mjs','serve.mjs'],['viewer/player.js','player.js'],['viewer/player.css','player.css'],['viewer/THIRD-PARTY-NOTICES.txt','THIRD-PARTY-NOTICES.txt']]){
        copy(kit+src,dest,digest(kit+src));
      }
      write('index.html',fs.readFileSync(kit+'viewer/index.html','utf8').replace('app.js','player.js').replace('style.css','player.css').replace('Infinite Interaction · 故事画布','本地放映'));
      write('Play.command','#!/bin/zsh -f\nset -eu\nunset NODE_OPTIONS NODE_PATH\ncd "${0:A:h}"\nexec ./node serve.mjs\n',0o755);
    }else{
      const source=read(root);
      if(source.digest!==s.digest)fail('打包期间工程已更新',409);
      write('project.json',source.bytes);
      for(const item of p.packages??[]){
        readPackage(root,p,item.digest);
        const file=path.join(root,item.relativePath);
        copy(file,item.relativePath,digest(file));
      }
    }
    for(const a of p.assets){
      const f=s.media[a.id];
      if(player&&!plan.state.media[a.id])continue;
      copy(asset(root,a).p,player?'assets/'+f.digest:a.relativePath,f.digest);
    }
    if(!player&&state(tmp).revision!==s.revision)fail('副本与源工程不同');
    if(player){
      const files=fs.readdirSync(tmp,{recursive:true}).filter(n=>fs.lstatSync(path.join(tmp,n)).isFile());
      write('integrity.json',JSON.stringify(Object.fromEntries(files.map(n=>[n,digest(path.join(tmp,n))]))));
    }
    const current=state(root);
    if(current.revision!==s.revision||current.issues.some(i=>i.severity==='error')||fs.existsSync(target))fail('定版期间内容或目标已变化，请重新核对',409);
    fs.renameSync(tmp,target);
    return {revision:s.revision,destination:target,entry:player?'Play.command':'project.json',assets:Object.keys(plan?.state.media??s.media).length};
  }catch(e){
    fs.rmSync(tmp,{recursive:true,force:true});
    if(e.code==='ENOSPC')fail('磁盘空间不足，未生成交付目录');
    throw e;
  }
}

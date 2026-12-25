// A profile cookie survives a change of localhost port. Neither the project nor the delivery contains saves.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomBytes,createHash} from 'node:crypto';
const token=()=>randomBytes(32).toString('hex');
export async function progress(req,res,namespace){
  const reply=(status,row=null)=>{
    res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify({row}));
  };
  try{
    const pieces=[];let length=0;
    for await(const b of req){if((length+=b.length)>1200000)return reply(413);pieces.push(b)}
    const {key,expected,row}=JSON.parse(Buffer.concat(pieces));
    if(!/^[a-f0-9]{64}$/.test(key))return reply(400);
    const cookie='ii_progress_'+namespace.slice(0,24);
    let profile=(req.headers.cookie||'').split(/; */).find(x=>x.startsWith(cookie+'='))?.slice(cookie.length+1);
    if(!profile||!/^[a-f0-9]{64}$/.test(profile)){
      if(row)return reply(409);
      profile=token();
      res.setHeader('Set-Cookie',cookie+'='+profile+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000');
      return reply(200);
    }
    const dir=path.join(os.homedir(),'Library','Application Support','ii-local-studio','progress');
    const file=path.join(dir,createHash('sha256').update(namespace+':'+profile+':'+key).digest('hex')+'.json');
    fs.mkdirSync(dir,{mode:0o700,recursive:true});
    const get=()=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):null;
    if(row===undefined)return reply(200,get());
    if(!row||!Number.isSafeInteger(row.sequence)||row.sequence<0||typeof row.generation!=='string')return reply(400);
    const lock=file+'.lock',tmp=file+'.'+token();
    try{fs.mkdirSync(lock)}catch{return reply(409)}
    try{
      const old=get();
      if((old?.sequence??0)!==expected?.sequence||(old?.generation??'')!==expected?.generation)return reply(409);
      fs.writeFileSync(tmp,JSON.stringify(row),{mode:0o600,flag:'wx',flush:true});
      fs.renameSync(tmp,file);
      return reply(200,row);
    }finally{
      try{fs.unlinkSync(tmp)}catch{}
      fs.rmdirSync(lock);
    }
  }catch{return reply(422)}
}

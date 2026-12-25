import {progress} from './progress.mjs';
// Standalone, read-only. No loader, author API, session or project directory.
import fs from 'node:fs';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {randomBytes,createHash} from 'node:crypto';
const checks=JSON.parse(fs.readFileSync('integrity.json'));
for(const [name,expected] of Object.entries(checks)){
  if(!/^(?:(?:assets|components)\/\w{64}|[A-Za-z0-9_-]+\.\w+|node)$/.test(name)||!fs.lstatSync(name).isFile()||fs.realpathSync(name)!==process.cwd()+'/'+name)throw Error('播放器路径无效');
  const h=createHash('sha256');
  for await(const chunk of fs.createReadStream(name))h.update(chunk);
  if(h.digest('hex')!==expected)throw Error('播放器文件已改变 '+name);
}
const types={...JSON.parse(fs.readFileSync('types.json')),'index.html':'text/html;charset=utf-8','player.js':'text/javascript;charset=utf-8','player.css':'text/css;charset=utf-8','film.json':'application/json'};
const prefix='/'+randomBytes(18).toString('hex')+'/';
let host;
const server=http.createServer((req,res)=>{
  const end=code=>{res.statusCode=code;res.end()};
  if(req.method==='POST'&&req.url===prefix+'progress'&&req.headers.host===host&&req.headers.origin==='http://'+host&&req.headers['x-ii']==='1')return progress(req,res,'offline-'+checks['film.json']);
  if(!['GET','HEAD'].includes(req.method)||req.headers.host!==host||!req.url.startsWith(prefix))return end(403);
  const name=req.url.slice(prefix.length).split('?')[0]||'index.html';
  if(!Object.hasOwn(types,name)||!Object.hasOwn(checks,name))return end(404);
  const nonce=randomBytes(18).toString('hex');
  res.setHeader('Content-Type',types[name]);
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'nonce-"+nonce+"'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; style-src 'self' 'unsafe-inline' data:; font-src 'self' data:; img-src 'self' data: blob:; media-src 'self' data: blob:");
  try{
    if(name==='index.html')return res.end(fs.readFileSync(name,'utf8').replace('<script ','<script nonce="'+nonce+'" '));
    const size=fs.statSync(name).size;
    let start=0,endByte=size-1;
    res.setHeader('Accept-Ranges','bytes');
    if(req.headers.range){
      const parts=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      if(!parts)return end(416);
      start=parts[1]?Number(parts[1]):Math.max(0,size-Number(parts[2]));
      if(parts[1]&&parts[2])endByte=Math.min(endByte,Number(parts[2]));
      if(start>endByte)return end(416);
      res.statusCode=206;
      res.setHeader('Content-Range','bytes '+start+'-'+endByte+'/'+size);
    }
    res.setHeader('Content-Length',endByte-start+1);
    if(req.method==='HEAD')return res.end();
    const stream=fs.createReadStream(name,{start,end:endByte,flags:fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW});
    res.on('close',()=>stream.destroy());stream.on('error',()=>res.destroy());stream.pipe(res);
  }catch{return end(404)}
});
server.on('error',err=>{if(err.code==='EADDRINUSE')server.listen(0,'127.0.0.1');else throw err});
server.on('listening',()=>{
  host='127.0.0.1:'+server.address().port;
  const url='http://'+host+prefix;
  console.log(url);
  if(!process.env.II_NO_OPEN)spawn('/usr/bin/open',[url]);
});
server.listen(40000+parseInt(checks['film.json'].slice(0,4),16)%12000,'127.0.0.1');

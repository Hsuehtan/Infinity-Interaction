import {progress} from './progress.mjs';
import { randomUUID } from 'node:crypto';
import {validateSvg} from './svg.mjs';
import { extractFrame, unregisterAsset } from './references.mjs';
import { inspectPackages, readPackage, storeWeb } from './gameplay.mjs';
import http from 'node:http';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { token, state, asset, save, read, limit, fail } from './files.mjs';

const source = fileURLToPath(new URL('../', import.meta.url));
export async function serve(root, id, port, secret) {
  const base = '/p/' + id + '/',
    tickets = new Map(),
    sessions = new Set();
  const name = 'ii_' + id;
  let host;
  function issue() {
    const now = Date.now();
    for (const [key, until] of tickets) if (until < now) tickets.delete(key);
    const key = token();
    tickets.set(key, now + 30 * 60000);
    const info = state(root);
    return {
      url: 'http://' + host + base + '?enter#' + key,
      id: info.project.id,
      digest: info.digest,
      revision: info.revision,
      playable: info.playable,
      issues: info.issues,
      expiresInMinutes: 30,
    };
  }
  const server = http.createServer(async (req, res) => {
    const json = (data, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json;charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    const nonce=token();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'nonce-"+nonce+"'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; style-src 'self' 'unsafe-inline' data:; font-src 'self' data:; img-src 'self' data: blob:; media-src 'self' data: blob:",
    );
    try {
      const h = req.headers;
      if (h.host !== host || (h.origin && h.origin !== 'http://' + host) || !req.url.startsWith(base))
        fail('仅限本机授权链接', 403);
      const key = req.url.slice(base.length).split('?')[0];
      const post = req.method === 'POST';
      if (post && (h['x-ii'] !== '1' || h.origin !== 'http://' + host)) fail('写操作来源不符', 403);
      if (!post && !['HEAD', 'GET'].includes(req.method)) fail('不支持的请求', 405);
      if (key === 'launch' || key === 'stop') {
        if (h.authorization !== 'Bearer ' + secret || post) fail('未授权', 403);
        if (key === 'stop') {
          json({ stopped: true });
          server.close();
          setTimeout(() => server.closeAllConnections(), 100).unref();
          return;
        }
        return json(issue());
      }
      const session = (h.cookie || '')
        .split(/; */)
        .find((x) => x.startsWith(name + '='))
        ?.slice(name.length + 1);
      if (key === 'enter' && post) {
        const t = h['x-ticket'];
        if (!(tickets.get(t) > Date.now())) {
          if (sessions.has(session)) return json({ ok: true });
          fail('链接已使用或已过期，请重新打开工程获取新链接', 403);
        }
        tickets.delete(t);
        const sid = token();
        sessions.add(sid);
        res.setHeader('Set-Cookie', name + '=' + sid + '; Path=' + base + '; HttpOnly; SameSite=Strict');
        return json({ ok: true });
      }
      if (key === '' && !post && (!sessions.has(session) || req.url.endsWith('?enter'))) {
        res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' });
        return res.end(
          '<!doctype html><meta charset=utf-8><link rel="icon" href="data:,"><title>打开本地作品</title><body style="background:#11151b;color:white;font:16px system-ui;padding:10%">正在打开工程…<script src="./enter.js"></script>',
        );
      }
      if (key === 'enter.js' && !post) {
        res.writeHead(200, { 'Content-Type': 'text/javascript' });
        return res.end(
          `const t=location.hash.slice(1);history.replaceState(null,'',location.pathname);fetch('./enter',{method:'POST',headers:{'X-II':'1','X-Ticket':t}}).then(r=>r.json()).then(r=>{if(r.ok)location.replace(location.pathname);else document.body.textContent=r.error}).catch(()=>document.body.textContent='本机服务不可用，请重新打开工程')`,
        );
      }
      if (!sessions.has(session)) fail('请使用启动器提供的新链接', 403);
      if(post&&key==='progress')return progress(req,res,'preview-'+id);
      if(!post && key==='components')return json(inspectPackages(root,read(root).project).packages);
      if(!post && /^components\/[a-f0-9]{64}$/.test(key))return json(readPackage(root,read(root).project,key.slice(11)));
      if (key === 'state' || post && ['frame','components','svg','unregister'].includes(key)) {
        if (!post) return json(state(root));
        if (!h['content-type']?.startsWith('application/json')) fail('需要 JSON 请求', 415);
        const chunks = [];
        let total = 0;
        for await (const part of req) {
          total += part.length;
          if (total > (key==='components'?32*1024*1024:limit)) fail('文档过大', 413);
          chunks.push(part);
        }
        const data=JSON.parse(Buffer.concat(chunks));
        if(key==='unregister')return json(await unregisterAsset(root,data.digest,data.assetId));
        if(key==='svg'){
          const current=read(root);
          if(current.digest!==data.digest)fail('工程已变化，请重新载入',409);
          const {bytes,metadata}=validateSvg(Buffer.from(data.svg));
          const id=randomUUID(),relativePath='assets/'+id+'.svg';
          const dir=root+'/assets';
          fs.mkdirSync(dir,{recursive:true});
          if(fs.realpathSync(dir)!==dir)fail('素材目录异常');
          fs.writeFileSync(root+'/'+relativePath,bytes,{flag:'wx'});
          current.project.assets.push({id,relativePath,type:'image',name:String(data.name).slice(0,120),metadata});
          return json(save(root,data.digest,current.project));
        }
        if(key==='frame')return json(await extractFrame(root,data));
        if(key==='components'){
          const current=read(root);
          if(h['x-digest']!==current.digest)fail('请重新读取工程后导入',409);
          const next=storeWeb(root,current.project,data);
          return json(save(root,current.digest,next));
        }
        const { digest, project } = data;
        return json(save(root, digest, project, true));
      }
      if (post) fail('没有这个操作', 404);
      if (key.startsWith('media/')) {
        const [, encoded, digest] = key.split('/');
        const a = read(root).project.assets.find((x) => x.id === decodeURIComponent(encoded));
        const { p, size, type, digest: actual } = asset(root, a);
        if (digest !== actual) fail('素材已变更，请重新载入', 409);
        let start = 0,
          end = size - 1;
        if (h.range) {
          const m = /^bytes=(\d*)-(\d*)$/.exec(h.range);
          if (m?.[1]) {
            start = Number(m[1]);
            if (m[2]) end = Math.min(end, Number(m[2]));
          } else start = Math.max(0, size - Number(m?.[2]));
          if (!m || !Number.isSafeInteger(start) || start > end) {
            res.writeHead(416, { 'Content-Range': 'bytes */' + size });
            return res.end();
          }
          res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
        }
        res.writeHead(h.range ? 206 : 200, {
          'Accept-Ranges': 'bytes',
          'Content-Type': type,
          'Content-Length': end - start + 1,
        });
        if (req.method === 'HEAD') return res.end();
        const stream = fs.createReadStream(p, {
          start,
          end,
          flags: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW,
        });
        res.on('close', () => stream.destroy());
        stream.on('error', () => res.destroy());
        return stream.pipe(res);
      }
      if (!/^(?:|[a-zA-Z0-9_-]+\.(?:css|m?js|svg))$/.test(key)) fail('不存在', 404);
      let data = fs.readFileSync(
        source + (key === 'project.mjs' ? 'core/' : 'viewer/') + (key || 'index.html'),
      );
      res.writeHead(200, {
        'Content-Type':
          (!key
            ? 'text/html'
            : key.endsWith('.css')
              ? 'text/css'
              : key.endsWith('.svg')
                ? 'image/svg+xml'
                : 'text/javascript') + ';charset=utf-8',
      });
      res.end(key?data:data.toString().replace('<script ', '<script nonce="'+nonce+'" '));
    } catch (e) {
      if (res.headersSent) return res.destroy();
      json(
        { error: e.status ? e.message : '工程或文件不可读，请核对后重试', issues: e.issues || [] },
        e.status || 422,
      );
    }
  });
  server.requestTimeout = 15000;
  async function listen(p) {
    await new Promise((ok, no) => {
      server.once('error', no);
      server.listen(p, '127.0.0.1', () => {
        server.off('error', no);
        ok();
      });
    });
  }
  try {
    await listen(port);
  } catch (e) {
    if (e.code !== 'EADDRINUSE') throw e;
    await listen(0);
  }
  host = '127.0.0.1:' + server.address().port;
  return { server, host, base, issue };
}

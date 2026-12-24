import {assetUses} from '../core/references.mjs';
import {extractFrame,unregisterAsset} from './references.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { state, read, rootOf, hash, token, save, fail } from './files.mjs';
import { serve } from './server.mjs';
const [dir, mode, arg, file] = process.argv.slice(2);
const wait = (t) => new Promise((r) => setTimeout(r, t));
const print = (x) => console.log(JSON.stringify(x));
async function main() {
  if (!dir) fail('请指定包含 project.json 的工程目录');
  const root = rootOf(dir),
    id = hash(root).slice(0, 24);
  if (mode === '--check') {
    const s=state(root);
    return print({...s,uses:Object.fromEntries(assetUses(s.project))});
  }
  if(mode==='--frame')return print(await extractFrame(root,{...JSON.parse(fs.readFileSync(file)),digest:arg}));
  if(mode==='--unregister')return print(await unregisterAsset(root,arg,file));
  if(mode==='--export'||mode==='--copy'){
    const {deliver}=await import('./deliver.mjs');
    return print(deliver(root,arg,mode==='--export'));
  }
  if (mode === '--save') {
    const draft = JSON.parse(fs.readFileSync(file, 'utf8'));
    const result = save(root, arg, draft);
    return print({ digest: result.digest, playable: result.playable, issues: result.issues });
  }
  const registry = path.join(os.homedir(), 'Library', 'Application Support', 'ii-local-studio', 'sessions');
  fs.mkdirSync(registry, { recursive: true, mode: 0o700 });
  const info = path.join(registry, id + '.json');
  if (mode === '--serve') {
    const secret = token(),
      { server, host, base } = await serve(root, id, Number(process.env.II_LOCAL_PORT ?? 38133), secret);
    const tmp = info + '.' + token();
    fs.writeFileSync(tmp, JSON.stringify({ host, base, secret, pid: process.pid }), {
      flag: 'wx',
      mode: 0o600,
    });
    fs.renameSync(tmp, info);
    server.on('close', () => {
      try {
        if (JSON.parse(fs.readFileSync(info)).secret === secret) fs.unlinkSync(info);
      } catch {}
    });
    return;
  }
  async function probe() {
    try {
      const r = JSON.parse(fs.readFileSync(info));
      if (!/^127\.0\.0\.1:\d+$/.test(r.host) || r.base !== '/p/' + id + '/') return;
      process.kill(r.pid, 0);
      const resp = await fetch('http://' + r.host + r.base + (mode === '--stop' ? 'stop' : 'launch'), {
        redirect: 'error',
        headers: { authorization: 'Bearer ' + r.secret },
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) return;
      return await resp.json();
    } catch {
      return;
    }
  }
  if (mode === '--stop') return print((await probe()) ?? { stopped: false });
  const current = state(root);
  let reply = await probe();
  if (!reply) {
    const lock = info + '.starting';
    let own = false;
    try {
      try {
        fs.mkdirSync(lock);
        own = true;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
      if (own && !(reply = await probe())) {
        const child = spawn(process.execPath, [fileURLToPath(import.meta.url), root, '--serve'], {
          detached: true,
          stdio: 'ignore',
          cwd: os.homedir(),
          env: { HOME: os.homedir(), II_LOCAL_PORT: process.env.II_LOCAL_PORT },
        });
        child.unref();
      }
      for (let i = 0; !reply && i < 80; i++) {
        await wait(100);
        reply = await probe();
      }
    } finally {
      if (own) fs.rmdirSync(lock);
    }
  }
  if (!reply) fail('启动失败，请核对本机启动权限与端口');
  if (reply.digest !== current.digest || reply.revision !== current.revision)
    fail('工程正在变化，请重新读取后打开', 409);
  const page = await fetch(reply.url, { redirect: 'error' });
  if (!page.ok || !(await page.text()).includes('enter.js')) fail('预览页不可用');
  print(reply);
}
main().catch((e) => {
  console.error(
    JSON.stringify({
      error: e.status ? e.message : '无法访问工程，请核对目录权限及文件格式',
      issues: e.issues,
    }),
  );
  process.exitCode = 1;
});

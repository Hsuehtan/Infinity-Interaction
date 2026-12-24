import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { serve } from '../launcher/server.mjs';
import { state, save, asset } from '../launcher/files.mjs';
const tmp = () => {
  const r = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-')));
  fs.cpSync('examples/story', r, { recursive: true });
  return r;
};
test('exclusive ticket, origin, media seek and CAS', async (t) => {
  const root = tmp(),
    v = await serve(root, 'unit', 0, 'test'),
    w = await serve(root, 'unit2', Number(v.host.split(':')[1]), 'test');
  t.after(() => {
    v.server.close();
    w.server.close();
  });
  assert.notEqual(w.host, v.host);
  const link = new URL(v.issue().url),
    origin = link.origin;
  const url = origin + link.pathname;
  const headers = { origin, 'X-II': '1', 'X-Ticket': link.hash.slice(1), 'Content-Type': 'application/json' };
  const enter = () => fetch(url + 'enter', { method: 'POST', headers });
  assert.equal((await fetch(url + 'state')).status, 403);
  const session = await enter();
  assert.equal(session.status, 200);
  assert.equal((await enter()).status, 403);
  headers.cookie = session.headers.get('set-cookie').split(';')[0];
  const get = (rel) => fetch(url + rel, { headers });
  const a = await (await get('state')).json();
  assert(a.playable);
  assert.equal(
    (await fetch(url + 'state', { headers: { ...headers, origin: 'https://untrusted.invalid' } })).status,
    403,
  );
  const video = a.media[a.project.assets.find((x) => x.type === 'video').id];
  const range = await fetch(new URL(video.url, url), { headers: { ...headers, Range: 'bytes=12-64' } });
  assert.equal(range.status, 206);
  assert.equal((await range.arrayBuffer()).byteLength, 53);
  assert.equal(
    (await fetch(new URL(video.url, url), { headers: { ...headers, Range: 'bytes=-0' } })).status,
    416,
  );
  const post = () => fetch(url + 'state', { method: 'POST', headers, body: JSON.stringify(a) });
  a.project.graph.nodes[0].data.title = '作者修改';
  assert.equal((await post()).status, 200);
  a.project.graph.nodes[0].data.title = '旧修改';
  assert.equal((await post()).status, 409);
  assert(fs.readdirSync(root + '/.ii').some((x) => x.startsWith('conflict-')));
  assert.equal(state(root).project.graph.nodes[0].data.title, '作者修改');
  a.digest = state(root).digest;
  a.project.settings.language = 'en-!!';
  assert.equal((await post()).status, 422);
});
test('unknown fields, incomplete JSON, version, stale draft, lock and backup', () => {
  const root = tmp(),
    file = root + '/project.json',
    a = state(root);
  const raw = a.project;
  raw.extensions = { custom: ['x'] };
  fs.writeFileSync(file, JSON.stringify(raw));
  assert.throws(() => save(root, a.digest, raw), /新稿/);
  let b = state(root);
  b.project.title = '局部改稿';
  const c = save(root, b.digest, b.project, true);
  assert.deepEqual(c.project.extensions, raw.extensions);
  const backup = fs.readdirSync(root + '/.ii').find((x) => x.startsWith('backup-'));
  assert.deepEqual(JSON.parse(fs.readFileSync(root + '/.ii/' + backup)), raw);
  fs.mkdirSync(root + '/.ii/save.lock');
  assert.throws(() => save(root, c.digest, c.project), /另一方/);
  fs.rmdirSync(root + '/.ii/save.lock');
  for (const damaged of ['{', JSON.stringify({ ...raw, schemaVersion: 99 })]) {
    fs.writeFileSync(file, damaged);
    assert.throws(() => state(root));
    assert.throws(() => save(root, c.digest, c.project));
    assert.equal(fs.readFileSync(file, 'utf8'), damaged);
  }
});
test('replacement changes URL, lost media is diagnosable, path cannot escape', () => {
  const root = tmp(),
    a = state(root),
    img = a.project.assets.find((x) => x.type === 'image'),
    p = root + '/' + img.relativePath;
  fs.renameSync(p, p + '.moved');
  assert(!state(root).playable);
  fs.copyFileSync(root + '/' + a.project.assets.find((x) => x !== img && x.type === 'image').relativePath, p);
  assert.notEqual(state(root).media[img.id].url, a.media[img.id].url);
  fs.symlinkSync(p, root + '/assets/bad.png');
  for (const relativePath of [
    'assets/bad.png',
    'assets/../project.json',
    '/etc/hosts',
    'https://example.invalid/img.jpg',
  ])
    assert.throws(() => asset(root, { ...img, relativePath }));
});

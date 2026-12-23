const fs = require('node:fs'),
  { createHash } = require('node:crypto'),
  assert = require('node:assert/strict'),
  { unzipSync, strFromU8 } = require('fflate');
const root = '../tasks/requirements/REQ-027-interactive-clips/evidence/v2/',
  dir = root + 'player/';
fs.mkdirSync(dir, { recursive: true });
const playerFiles = Object.fromEntries(['player.js', 'player.css'].map((name) => {
  const bytes = fs.readFileSync('build/playback-v4/' + name);
  fs.writeFileSync(dir + name, bytes);
  return [name, createHash('sha256').update(bytes).digest('hex')];
}));
fs.copyFileSync('LICENSE', dir + 'LICENSE.txt');
const links = [];
for (const key of ['archive', 'lunch', 'letter']) {
  const folder = root + key + '/',
    output = dir + key + '/';
  const { versionId } = JSON.parse(fs.readFileSync(folder + 'entry.json'));
  const zip = unzipSync(fs.readFileSync(folder + 'project.backup.zip'));
  fs.mkdirSync(output + 'assets/', { recursive: true });
  let encoded = fs.readFileSync(folder + 'snapshot.json', 'utf8');
  for (const { id, path } of JSON.parse(strFromU8(zip['project.infinite-interaction.json'])).assets) {
    assert(/^assets\/[0-9a-f-]+\.(png|mp3)$/.test(path));
    fs.writeFileSync(output + path, zip[path]);
    encoded = encoded.replaceAll('/api/published/' + versionId + '/assets/' + id, './' + path);
  }
  assert(!encoded.includes('/api/'));
  const snapshot = JSON.parse(encoded);
  snapshot.playerFiles = playerFiles;
  links.push('<a href="./' + key + '/">' + snapshot.title + '</a>');
  fs.writeFileSync(output + 'play.json', JSON.stringify({ snapshot, versionId, workId: 'local-' + key }));
  fs.writeFileSync(
    output + 'index.html',
    '<!doctype html><html lang="zh-CN" class="dark"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Infinite Interaction · 离线播放</title><link rel="stylesheet" href="../player.css"><main></main><script src="../player.js"></script></html>',
  );
}
fs.writeFileSync(
  dir + 'index.html',
  '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>本地样片</title><style>body{background:#0a1518;color:#fff;font-family:system-ui;padding:7vw;max-width:480px;margin:auto}a{color:#f1cc8c;display:block;border:1px solid #52656a;border-radius:14px;margin:14px 0;padding:23px;font-size:20px;text-decoration:none}a:hover{background:#203941}</style><h1>本地样片</h1>' +
    links.join('') +
    '</html>',
);

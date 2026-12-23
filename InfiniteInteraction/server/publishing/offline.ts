import { playerNames, playerBytes } from './player-files';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { strToU8, zipSync } from 'fflate';
import type { Actor } from '../auth';
import { database } from '../db';
import { requireCondition } from '../errors';
import { getMedia } from '../storage';
import { publishedManifest } from './public-access';
import { publicPackage } from '../interaction-packages';
import { removeRetiredPlayerCredits } from './player-credit';

import { offlineLauncher as start } from './offline-launcher';

export async function offlineArchive(actor: Actor, projectId: string, versionId: string) {
  const db = database();
  const {
    rows: [owned],
  } = await db.query(
    'SELECT 1 FROM projects p JOIN published_versions v ON p.id=v.project_id WHERE p.owner_id=$1 AND p.id=$2 AND v.id=$3',
    [actor.id, projectId, versionId],
  );
  requireCondition(owned, 404, 'NOT_FOUND', '找不到指定版本');
  const { snapshot, workId, assets: expectedAssets } = await publishedManifest(versionId);
  const files: Record<string, Uint8Array> = {
    'index.html': strToU8(
      '<!doctype html><html lang="zh-CN" class="dark"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Infinite Interaction · 离线播放</title><link rel="stylesheet" href="./player.css"><main></main><script src="./player.js"></script></html>',
    ),
    'start.py': strToU8(start),
    'LICENSE.txt': await readFile('LICENSE'),
    'README.txt': strToU8(
      '解压到独立目录，使用 Python 3 运行 python3 start.py，浏览器打开本机 8765 端口。无需账号或外网。按 Ctrl+C 停止。不要在此目录放入其他文件。',
    ),
  };
  // Verify the pinned player's digest before changing its display credit for delivery.
  for (const name of playerNames) {
    const pinned=snapshot.playerFiles && await playerBytes(snapshot.playerFiles[name]);
    if (snapshot.interactionVersion===7 && snapshot.schemaVersion===4)
      requireCondition(pinned,409,'PLAYER_MISSING','缺少固定播放器文件');
    files[name]=snapshot.interactionVersion===7 && pinned ? pinned : await readFile('build/playback-v4/' + name);
  }
  files['player.js']=removeRetiredPlayerCredits(files['player.js']);
  snapshot.playerFiles={'player.js':createHash('sha256').update(files['player.js']).digest('hex'),'player.css':createHash('sha256').update(files['player.css']).digest('hex')};
  const urls = new Map<string, string>();
  const { rows } = await db.query(
    'SELECT asset_id,storage_key,metadata FROM published_version_assets WHERE version_id=$1 ORDER BY asset_id',
    [versionId],
  );
  const expected = new Map(expectedAssets.map((asset) => [asset.id, asset]));
  requireCondition(
    rows.length === expected.size &&
      rows.every((row) => {
        const asset = expected.get(row.asset_id);
        return asset && asset.size === Number(row.metadata.size) && asset.mime === row.metadata.mime;
      }),
    409,
    'ASSET_UNAVAILABLE',
    '固定版本的素材清单不完整',
  );
  const ext: Record<string, string> = {
    'image/png': 'png',
    'image/webp': 'webp',
    'image/jpeg': 'jpg',
    'image/svg+xml': 'svg',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'audio/ogg': 'ogg',
    'audio/wav': 'wav',
    'audio/x-wav': 'wav',
  };
  let size = 0;
  for (const row of rows) {
    const bytes = Number(row.metadata.size);
    size += bytes;
    requireCondition(
      size <= 250 * 1024 * 1024 && bytes > 0 && ext[row.metadata.mime],
      413,
      'OFFLINE_LIMIT',
      '离线包超出限制或格式不支持',
    );
    const res = await getMedia(row.storage_key);
    requireCondition(res.ContentLength === bytes && res.Body, 409, 'ASSET_UNAVAILABLE', '固定素材已损坏');
    const name = 'assets/' + row.asset_id + '.' + ext[row.metadata.mime];
    files[name] = await res.Body.transformToByteArray();
    if (row.metadata.sha256)
      requireCondition(
        createHash('sha256').update(files[name]).digest('hex') === row.metadata.sha256,
        409,
        'ASSET_UNAVAILABLE',
        '固定素材摘要不符',
      );
    urls.set('/api/published/' + versionId + '/assets/' + row.asset_id, './' + name);
  }
  const digests = new Set<string>();
  for (const node of snapshot.graph.nodes)
    for (const track of node.data.timeline?.tracks ?? [])
      for (const clip of track.clips) {
        if (clip.type === 'button' && clip.activity?.version === 2 && clip.activity.kind === 'component')
          digests.add(clip.activity.digest);
      }
  const { rows: packages } = await db.query(
    'SELECT digest FROM published_interaction_packages WHERE version_id=$1 ORDER BY digest',
    [versionId],
  );
  requireCondition(
    packages.length === digests.size && packages.every((row) => digests.has(row.digest)),
    409,
    'COMPONENT_VERSION',
    '固定版本的组件清单不完整',
  );
  for (const { digest } of packages) {
    const raw = strToU8(JSON.stringify(await publicPackage(versionId, digest, 'offline')));
    size += raw.length;
    requireCondition(size <= 250 * 1024 * 1024, 413, 'OFFLINE_LIMIT', '离线包超出限制');
    files['components/' + digest] = raw;
  }
  for (const n of snapshot.graph.nodes)
    for (const t of n.data.timeline?.tracks ?? [])
      for (const c of t.clips) {
        if (c.type === 'button') {
          if (c.style?.backgroundImageSrc) c.style.backgroundImageSrc = urls.get(c.style.backgroundImageSrc);
        } else if (c.type !== 'achievement' && c.src) c.src = urls.get(c.src) ?? '';
      }
  const assets = snapshot.achievements?.assetUrls;
  if (assets) for (const id of Object.keys(assets)) assets[id] = urls.get(assets[id]) ?? '';
  files['play.json'] = strToU8(JSON.stringify({ snapshot, workId, versionId }));
  files['sha256.json'] = strToU8(
    JSON.stringify(
      Object.fromEntries(
        Object.entries(files).map(([k, v]) => [k, createHash('sha256').update(v).digest('hex')]),
      ),
      null,
      2,
    ),
  );
  return zipSync(files, { level: 0, mtime: new Date(2020, 0, 1) });
}

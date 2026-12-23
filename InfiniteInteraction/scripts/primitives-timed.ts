// A separate private temporal fixture. No publication, billing or existing project edits.
import { projectArchiveFormat, projectArchiveManifest, projectArchiveVersion } from '../shared/project-archive';
import { createHash, randomUUID } from 'node:crypto';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';
import sharp from 'sharp';
import ffmpeg from 'ffmpeg-static';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpV2Server } from '../server/mcp/v2/server';
import { provisionUser } from '../server/auth';
import { createMcpToken, revokeMcpToken } from '../server/mcp/auth';
import { database } from '../server/db';
import { commitProjectImport } from '../server/project-import';
import { exportProjectArchive } from '../server/project-export';
import { freezeVersion, checkPublication } from '../server/publishing/service';
import { playerBytes } from '../server/publishing/player-files';
const root = '../tasks/requirements/REQ-027-interactive-clips/evidence/v2/timed/';
const dir = root + 'player/';
const json = (name: string, obj: unknown) =>
  writeFileSync(root + name + '.json', JSON.stringify(obj, null, 2));
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
mkdirSync(dir, { recursive: true });
async function pictures() {
  const text = (x: number, y: number, line: string, size: number, color = '#f5dcac') =>
    '<text font-family="PingFang SC,Heiti SC,sans-serif" font-size="' +
    size +
    '" fill="' +
    color +
    '" text-anchor="middle" x="' +
    x +
    '" y="' +
    y +
    '">' +
    line +
    '</text>';
  const stamps = [
    '守候灯塔，灯光亮起时点击灯芯',
    '现在点亮光处，向海上回信',
    '信号已送达，航船收到回信',
    '错过了这次信号',
  ];
  for (const [i, line] of stamps.entries()) {
    const glow = i === 1 || i === 2;
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#071423"/><stop offset="1" stop-color="#346666"/></linearGradient><radialGradient id="lamp"><stop stop-color="#fffeed"/><stop offset="1" stop-color="#f2ad51"/></radialGradient></defs>' +
      '<rect width="960" height="540" fill="url(#sky)"/>' +
      Array.from(
        { length: 65 },
        (_, j) =>
          '<circle cx="' +
          ((j * 131) % 950) +
          '" cy="' +
          ((j * 189) % 335) +
          '" r="' +
          (1 + (j % 2) * 0.5) +
          '" fill="#f6f1d98c"/>',
      ).join('') +
      '<path d="M0 368Q99 333 231 374T463 360T713 356T960 333V540H0Z" fill="#102c37"/>' +
      '<path d="M0 416Q150 403 291 428T555 418T960 402V540H0Z" fill="#0a1c2b"/>' +
      (glow ? '<path d="M480 210L0 114V314L480 222L960 314V114Z" fill="#ffd38238"/>' : '') +
      '<path d="M366 444L420 260H540L594 444Z" fill="#d2cdb0"/><path d="M396 342L408 301H552L564 342ZM371 425L383 384H577L589 425Z" fill="#a64339"/><path d="M382 457L422 265H539L591 457Z" fill="#1c304429"/><path d="M382 162L480 108L578 162Z M389 271H571V287H389Z" fill="#0c202c"/>' +
      '<ellipse cx="480" cy="216" rx="74" ry="54" fill="#0d2432"/><ellipse cx="480" cy="216" rx="67" ry="47" fill="' +
      (glow ? 'url(#lamp)' : '#39555c') +
      '"/>' +
      '<path d="M311 478Q340 426 426 430T558 424Q634 420 660 478Z" fill="#0a1c2b"/>' +
      text(480, 56, '灯  塔  通  讯    /    1 3 — 1 7', 17) +
      text(480, 485, line, 26) +
      '</svg>';
    await sharp(Buffer.from(svg))
      .png()
      .toFile(root + i + '.png');
  }
  assert(ffmpeg);
  const args = [0, 1, 0].flatMap((k, i) => [
    '-loop',
    '1',
    '-framerate',
    '25',
    '-t',
    String([13, 4, 1][i]),
    '-i',
    root + k + '.png',
  ]);
  execFileSync(ffmpeg, [
    '-y',
    '-v',
    'error',
    ...args,
    '-filter_complex',
    '[0:v][1:v][2:v]concat=n=3:v=1:a=0,format=yuv420p[v]',
    '-map',
    '[v]',
    '-c:v',
    'libx264',
    '-movflags',
    '+faststart',
    root + 'sea.mp4',
  ]);
}
async function main() {
  await pictures();
  const files: Record<string, Uint8Array> = {};
  const assets = ['sea.mp4', '2.png', '3.png'].map((name, i) => {
    const id = randomUUID(),
      path = 'assets/' + name;
    files[path] = readFileSync(root + name);
    return { name, id, type: i ? 'image' : 'video', path, relativePath: path };
  });
  const nodes = ['sea', 'received', 'late'].map((id, i) => {
    const type = i ? 'end' : 'start',
      duration = i ? 8 : 18;
    return {
      id,
      type,
      position: { x: i ? 360 : 0, y: i === 2 ? 360 : 0 },
      data: {
        type,
        title: ['灯塔通讯', '已回信', '错过信号'][i],
        timeline: {
          version: 2,
          duration,
          bookmarks: [],
          tracks: [
            {
              type: 'media',
              id: 'track-' + id,
              name: '主画面',
              mediaRole: 'main',
              clips: [
                {
                  id: id + '-primary',
                  name: id,
                  type: assets[i].type,
                  assetId: assets[i].id,
                  src: '',
                  startTime: 0,
                  duration,
                  enabled: true,
                  fit: 'contain',
                },
              ],
            },
          ],
        },
      },
    };
  });
  files[projectArchiveManifest] = strToU8(
    JSON.stringify({
      title: '灯塔通讯',
      format: projectArchiveFormat,
      schemaVersion: projectArchiveVersion,
      assets,
      graphData: { nodes, edges: [] },
      metadata: { ratio: '16:9', language: 'zh-CN' },
    }),
  );
  const actor = await provisionUser('timed-' + randomUUID(), randomUUID());
  const seed = await commitProjectImport(actor, zipSync(files), 'lighthouse.zip', randomUUID());
  const projectId = seed.id,
    token = await createMcpToken(actor, { name: 'timed', expiresInDays: 1 });
  const server = createMcpV2Server({ ...actor, tokenId: token.id }),
    client = new Client({ name: 'IC27timed', version: '2' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  await client.connect(ct);
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    assert(!result.isError, name + JSON.stringify(result.structuredContent || result.content).slice(0, 1200));
    return (result.structuredContent as any).data;
  };
  try {
    const sceneId = 'sea',
      rect = { x: 413 / 960, y: 169 / 540, width: 134 / 960, height: 94 / 540 };
    const operation = {
      type: 'activity.upsert',
      sceneId,
      interactionId: 'new:lamp',
      label: '灯芯',
      startTime: 13,
      duration: 4,
      relatedMediaClipId: 'sea-primary',
      activity: {
        version: 2,
        kind: 'native',
        mode: 'playing',
        record: 'reply',
        targets: [
          {
            kind: 'inspect',
            id: 'lamp',
            name: '灯芯',
            feedback: '已回信',
            rect,
            hit: { type: 'ellipse' },
            action: 'tap',
            style: { pressed: { fill: '#f1d981', opacity: 0.25 } },
          },
        ],
        completion: { any: true },
        exits: [{ id: 'send', name: '收到回信' }],
        timeout: { id: 'miss', name: '错过信号' },
      },
      connections: [
        { exitId: 'send', targetSceneId: 'received' },
        { exitId: 'miss', targetSceneId: 'late' },
      ],
    };
    const proposal = await call('mcp_create_edit_proposal', {
      projectId,
      baseRevision: 0,
      idempotencyKey: randomUUID(),
      summary: '限时椭圆',
      operations: [operation],
    });
    await call('mcp_apply_proposal', { proposalId: proposal.id, expectedPayloadHash: proposal.payloadHash });
    const read = await call('mcp_get_scene', { projectId, sceneId, expectedRevision: 1, view: 'clips' });
    const interactionId = proposal.idMap['new:lamp'];
    const clip = read.items.find((i: any) => i.id === interactionId);
    assert.equal(clip.activity.targets[0].hit.type, 'ellipse');
    assert(!clip.activity.preset);
    const advance = (toTime: number) => ({ type: 'advance', sceneId, toTime });
    const tap = (time: number, x: number, y: number, expect?: object) => ({
      type: 'temporal',
      sceneId,
      interactionId,
      time,
      action: 'tap',
      targetId: 'lamp',
      x: x / 960,
      y: y / 540,
      expect,
    });
    const traces = [];
    for (const [i, steps] of [
      [
        advance(13),
        tap(13.4, 421, 176, { fields: [], submissions: 0 }),
        tap(14.5, 480, 216, { exit: 'send' }),
      ],
      [advance(17)],
      [advance(13), tap(13, 480, 216, { exit: 'send' })],
      [advance(13), tap(17, 480, 216)],
    ].entries()) {
      const result = await call('mcp_simulate_playthrough', { projectId, expectedRevision: 1, steps });
      traces.push({ steps, result });
      json('mcp', { projectId, operation, read, traces });
      assert.deepEqual(result.issues, []);
      assert.equal(result.final.sceneId, i % 2 ? 'late' : 'received');
    }
    const check = await checkPublication(actor, projectId);
    assert(check.canPublish, JSON.stringify(check.issues));
    const v = await freezeVersion(actor, projectId, { commandId: randomUUID(), sourceRevision: 1 });
    const versionId = v.id,
      snapshot = (await database().query('SELECT snapshot FROM published_versions WHERE id=$1', [versionId]))
        .rows[0].snapshot;
    assert.equal(snapshot.schemaVersion, 4);
    json('snapshot', snapshot);
    for (const name of ['player.js', 'player.css'])
      writeFileSync(dir + name, await playerBytes(snapshot.playerFiles[name]));
    const zip = await exportProjectArchive(actor, projectId);
    writeFileSync(root + 'project.backup.zip', zip);
    const copy = await commitProjectImport(actor, zip, 'timed.zip', randomUUID());
    assert.deepEqual(
      (
        copy.graph.nodes
          .find((n) => n.id === 'sea')!
          .data.timeline!.tracks.flatMap((t) => t.clips)
          .find((c) => c.id === interactionId) as any
      ).activity,
      clip.activity,
    );
    let raw = JSON.stringify(snapshot);
    for (const asset of seed.assets) {
      const data = files['assets/' + asset.name];
      assert(data);
      writeFileSync(dir + asset.name, data);
      raw = raw.replaceAll('/api/published/' + versionId + '/assets/' + asset.id, './' + asset.name);
    }
    assert(!raw.includes('/api/'));
    writeFileSync(
      dir + 'play.json',
      JSON.stringify({ snapshot: JSON.parse(raw), workId: 'timed', versionId }),
    );
    writeFileSync(
      dir + 'index.html',
      '<!doctype html><html lang="zh-CN" class="dark"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>灯塔通讯</title><link rel="stylesheet" href="./player.css"><main></main><script src="./player.js"></script></html>',
    );
    json('entry', {
      projectId,
      versionId,
      interactionId,
      copyId: copy.id,
      revision: 1,
      zipSHA256: hash(zip),
    });
  } finally {
    await client.close();
    await revokeMcpToken(actor, token.id);
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => database().end());

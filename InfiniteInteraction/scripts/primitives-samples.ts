// Local synthetic accounts, in-process MCP V2 transport and immutable snapshots only.
import { projectArchiveFormat, projectArchiveManifest, projectArchiveVersion } from '../shared/project-archive';
// Never request publication. Each project starts with pictures and empty interaction tracks.
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { zipSync, strToU8 } from 'fflate';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpV2Server } from '../server/mcp/v2/server';
import { provisionUser } from '../server/auth';
import { createMcpToken, revokeMcpToken } from '../server/mcp/auth';
import { database } from '../server/db';
import { getProject } from '../server/projects';
import { commitProjectImport } from '../server/project-import';
import { exportProjectArchive } from '../server/project-export';
import { freezeVersion, checkPublication } from '../server/publishing/service';
import { playbackSnapshot } from '../server/publishing/snapshot';
import { login } from '../server/auth';
const root = '../tasks/requirements/REQ-027-interactive-clips/evidence/v2/';
const json = (p: string, v: unknown) => writeFileSync(p, JSON.stringify(v, null, 2));
const hash = (u: Uint8Array) => createHash('sha256').update(u).digest('hex');
const r = (x: number, y: number, width: number, height: number) => ({
  x: x / 540,
  y: y / 960,
  width: width / 540,
  height: height / 960,
});
const pt = (x: number, y: number) => ({ x: x / 540, y: y / 960 });
const specs = {
  archive: {
    title: '旧城声音博物馆',
    scenes: ['archive', 'archive-end'],
    extras: ['photo.png', 'voice.mp3'],
  },
  lunch: { title: '一人食堂', scenes: ['lunch', 'bowl0', 'bowl1', 'bowl2'], extras: [] },
  letter: { title: '海岸邮局', scenes: ['letter', 'stamp', 'ticket', 'sent'], extras: ['postage.png'] },
};
type Key = keyof typeof specs;
function empty(key: Key) {
  const { title, scenes, extras } = specs[key];
  const files: Record<string, Uint8Array> = {};
  const assets = [...scenes.map((n) => n + '.png'), ...extras].map((name) => {
    const id = randomUUID(),
      path = 'assets/' + name;
    files[path] = readFileSync(root + 'source/' + name);
    return { name, id, type: name.endsWith('.png') ? 'image' : 'audio', path, relativePath: path };
  });
  const nodes = scenes.map((id, i) => {
    const type = i === 0 ? 'start' : key === 'letter' && i < 3 ? 'scene' : 'end';
    return {
      id,
      type,
      position: { x: i * 380, y: 0 },
      data: {
        type,
        title: (
          {
            archive: '旧城展柜',
            'archive-end': '录音与照片相符',
            lunch: '今天的午餐',
            bowl0: '少量米饭',
            bowl1: '适中米饭',
            bowl2: '多些米饭',
            letter: '填写明信片',
            stamp: '盖邮戳',
            ticket: '寄件回执',
            sent: '信件已送出',
          } as Record<string, string>
        )[id],
        timeline: {
          version: 2,
          duration: 8,
          bookmarks: [],
          tracks: [
            {
              id: id + '-base',
              type: 'media',
              mediaRole: 'main',
              name: '主画面',
              clips: [
                {
                  id: id + '-still',
                  type: 'image',
                  name: title,
                  src: '',
                  assetId: assets[i].id,
                  startTime: 0,
                  duration: 8,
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
      title,
      format: projectArchiveFormat,
      schemaVersion: projectArchiveVersion,
      assets,
      graphData: { nodes, edges: [] },
      metadata: {
        ratio: '9:16',
        language: 'zh-CN',
        achievements: {
          version: 1,
          components: [],
          definitions: [
            { id: 'done', name: '首次完成', min: 0, max: 5, initial: 0, target: 1, description: title },
          ],
        },
      },
    }),
  );
  return zipSync(files, { level: 0 });
}
const points = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 199 / 297 },
  { x: 142 / 210, y: 199 / 297 },
  { x: 142 / 210, y: 1 },
  { x: 0, y: 1 },
];
function make(key: Key, assets: { name: string; id: string }[]) {
  const asset = (n: string) => assets.find((a) => a.name === n)!.id;
  const activity = (
    sceneId: string,
    label: string,
    targets: unknown[],
    dest: string[],
    props: object = {},
  ) => ({
    type: 'activity.upsert',
    interactionId: 'new:' + sceneId,
    sceneId,
    label,
    startTime: 0,
    duration: 2,
    activity: {
      version: 1,
      record: sceneId,
      targets,
      completion: 'submit',
      exits: dest.map((d, i) => ({
        id: 'go' + i,
        name: dest.length === 1 ? '继续' : ['少量', '适中', '多些'][i],
        ...(i < dest.length - 1 ? { when: { field: 'amount', equals: 'v' + i } } : {}),
      })),
      ...(key === sceneId
        ? { effects: [{ achievementId: 'done', formula: 'X+1' }], milestone: 'first' }
        : {}),
      ...props,
    },
    connections: dest.map((targetSceneId, i) => ({ exitId: 'go' + i, targetSceneId })),
  });
  if (key === 'archive')
    return [
      activity(
        key,
        '旧城展柜',
        [
          {
            id: 'photo',
            name: '旧照片',
            kind: 'inspect',
            rect: r(36, 318, 210, 297),
            hit: { type: 'polygon', points },
            feedback: '照片背面写着「旧城合唱团，1947 年」。',
            media: 'image',
            assetId: asset('photo.png'),
          },
          {
            id: 'voice',
            name: '试听声筒',
            kind: 'inspect',
            rect: r(275, 294, 226, 226),
            hit: { type: 'ellipse' },
            feedback: '声筒里传来一段老录音。',
            media: 'audio',
            assetId: asset('voice.mp3'),
          },
        ],
        ['archive-end'],
        { completion: 'auto', minimum: 2 },
      ),
    ];
  if (key === 'lunch')
    return [
      activity(
        key,
        '选择饭量',
        [
          {
            id: 'amount',
            kind: 'select',
            name: '米饭份量',
            errorHint: '先点一只碗',
            rect: r(30, 350, 480, 160),
            feedback: '',
            required: true,
            options: ['少量', '适中', '多些'].map((label, i) => ({
              id: 'v' + i,
              label,
              rect: r(36 + 158 * i, 362, 152, 136),
              hit: { type: 'ellipse' },
            })),
            style: {
              normal: { fill: '#fff9e9', opacity: 0, showLabel: false, strokeWidth: 0 },
              done: {
                fill: '#145347',
                opacity: 0.16,
                stroke: '#145347',
                strokeWidth: 3,
                color: '#113b35',
                fontSize: 16,
                radius: 12,
              },
              pressed: { fill: '#9d4829', opacity: 0.25 },
              focus: { stroke: '#8b3f2c', strokeWidth: 3 },
            },
          },
        ],
        ['bowl0', 'bowl1', 'bowl2'],
        {
          submitLabel: '确认饭量',
          submitStyle: {
            normal: {
              fill: '#114639',
              stroke: '#114639',
              strokeWidth: 1,
              opacity: 1,
              color: '#ffffff',
              fontSize: 17,
              radius: 12,
            },
            pressed: { fill: '#9d4829' },
          },
        },
      ),
    ];
  const submitStyle = {
    normal: {
      fill: '#9e3e2e',
      color: '#fff9e9',
      stroke: '#9e3e2e',
      strokeWidth: 0,
      opacity: 1,
      fontSize: 16,
      radius: 7,
    },
    pressed: { fill: '#743123' },
  };
  const ink = {
    normal: {
      fill: '#fffaf0',
      opacity: 1,
      color: '#153f40',
      stroke: '#155351',
      strokeWidth: 2,
      radius: 6,
      fontSize: 16,
    },
  };
  return [
    activity(
      'letter',
      '填写收件人并贴邮票',
      [
        {
          id: 'recipient',
          kind: 'text',
          name: '收件人',
          hint: '请填昵称',
          errorHint: '先写下收件人',
          rect: r(62, 339, 416, 132),
          maxLength: 12,
          required: true,
          feedback: '',
          style: { normal: { ...ink.normal, strokeWidth: 0 } },
        },
        {
          id: 'stamp',
          kind: 'place',
          name: '邮票',
          rect: r(56, 531, 160, 130),
          drop: r(312, 531, 160, 130),
          assetId: asset('postage.png'),
          media: 'image',
          errorHint: '请把邮票贴进虚线框',
          required: true,
          max: 1,
          feedback: '邮票已贴好',
          style: { normal: { fill: '#fff9e9', opacity: 0, strokeWidth: 0, showLabel: false } },
        },
      ],
      ['stamp'],
      { submitStyle, submitLabel: '去盖邮戳' },
    ),
    activity(
      'stamp',
      '盖邮戳',
      ['boat', 'sun', 'tower'].map((id, i) => ({
        id,
        kind: 'step',
        name: ['帆船', '日出', '灯塔'][i],
        errorHint: ['日出已盖好，接着盖帆船', '先盖日出', '最后盖上灯塔'][i],
        rect: r(40 + i * 160, 395, 140, 140),
        hit: { type: 'ellipse' },
        feedback: ['帆船已盖好', '日出已盖好', '灯塔已盖好'][i],
        style: {
          done: {
            fill: '#efbd78',
            opacity: 0.47,
            stroke: '#a64529',
            strokeWidth: 3,
            color: '#572514',
            fontSize: 15,
            radius: 8,
          },
        },
      })),
      ['ticket'],
      { completion: 'auto', sequence: ['sun', 'boat', 'tower'] },
    ),
    activity(
      'ticket',
      '核对收件人',
      [
        {
          id: 'name',
          kind: 'display',
          name: '收件人',
          rect: r(60, 362, 420, 130),
          feedback: '',
          source: { record: 'letter', field: 'recipient', empty: '未填写' },
          style: { normal: { ...ink.normal, showLabel: false, strokeWidth: 0, fontSize: 23 } },
        },
      ],
      ['sent'],
      { submitStyle, submitLabel: '收好回执' },
    ),
  ];
}
function simulations(key: Key, ids: Record<string, string>) {
  const go = (sceneId: string, action: string, targetId?: string, value?: unknown, expect?: object) => ({
    type: 'activity',
    sceneId,
    interactionId: ids['new:' + sceneId],
    action,
    targetId,
    value,
    expect,
  });
  const done = { submissions: 1, exit: 'go0' };
  if (key === 'archive') {
    const A = go(key, 'open', 'photo', pt(113, 428)),
      B = go(key, 'open', 'voice', pt(388, 407)),
      close = go(key, 'close'),
      end = go(key, 'close', undefined, undefined, done);
    return [
      [
        go(key, 'open', 'photo', pt(220, 550), { rejected: true }),
        go(key, 'open', 'voice', pt(282, 303), { rejected: true }),
        go(key, 'open', 'photo', pt(36, 318), { fields: ['photo'] }),
        close,
        A,
        close,
        B,
        end,
      ],
      [B, close, B, close, A, end],
    ];
  }
  if (key === 'lunch')
    return [0, 1, 2].map((i) => [
      go(key, 'set', 'amount', 'v' + ((i + 1) % 3)),
      { ...go(key, 'set', 'amount', 'v' + i), point: pt(112 + 158 * i, 415) },
      go(key, 'submit', undefined, undefined, { submissions: 1, exit: 'go' + i }),
    ]);
  return [
    [
      go(key, 'set', 'recipient', '小禾'),
      go(key, 'place', 'stamp', pt(224, 440), { rejected: true }),
      go(key, 'place', 'stamp', pt(390, 598)),
      go(key, 'submit', undefined, undefined, done),
      go('stamp', 'order', 'sun', pt(270, 465)),
      go('stamp', 'order', 'tower', pt(430, 465), { rejected: true }),
      go('stamp', 'order', 'boat', pt(110, 465)),
      go('stamp', 'order', 'tower', pt(430, 465), done),
      go('ticket', 'submit', undefined, undefined, done),
    ],
  ];
}
async function assemble(key: Key, other?: string) {
  const path = root + key + '/';
  mkdirSync(path, { recursive: true });
  const password = randomUUID(),
    actor = await provisionUser('ic27v2-' + randomUUID(), password);
  const token = await createMcpToken(actor, { name: 'IC27 primitives', expiresInDays: 1 });
  const server = createMcpV2Server({ ...actor, tokenId: token.id }),
    client = new Client({ name: 'IC27', version: '2' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  await client.connect(ct);
  const receipts: unknown[] = [];
  const call = async (name: string, args: Record<string, unknown>, reject = false) => {
    const result = await client.callTool({ name, arguments: args }),
      body = result.structuredContent as any;
    if (reject) {
      assert(result.isError, JSON.stringify({ name, args, body }).slice(0, 500));
      receipts.push({ name, args, rejected: body || result.content });
      return;
    }
    assert(!result.isError, name + JSON.stringify(body || result.content).slice(0, 1200));
    return body.data;
  };
  try {
    const { capabilities } = await call('mcp_get_account', {});
    assert.equal(capabilities.activities.primitives.version, 2);
    const seed = await commitProjectImport(actor, empty(key), key + '.zip', randomUUID());
    const projectId = seed.id;
    let revision = seed.revision;
    const read = (id = projectId, expectedRevision = revision, reject = false) =>
      call(
        'mcp_get_scene',
        { projectId: id, view: 'clips', sceneId: id === projectId ? key : 'archive', expectedRevision },
        reject,
      );
    if (other) await read(other, 0, true);
    const write = async (operations: unknown[], reject = false, repeat = false) => {
      const args = {
        projectId,
        baseRevision: revision,
        idempotencyKey: randomUUID(),
        summary: '基础能力',
        operations,
      };
      const p = await call('mcp_create_edit_proposal', args, reject);
      if (reject) return;
      const apply = () =>
        call('mcp_apply_proposal', { proposalId: p.id, expectedPayloadHash: p.payloadHash });
      await apply();
      if (repeat) await apply();
      revision++;
      const result = await read();
      receipts.push({ operations, idMap: p.idMap, repeat, revision, result });
      return { result, ids: p.idMap };
    };
    const start = await write(make(key, seed.assets), false, true);
    assert(start);
    const ids = start.ids;
    const clip = (res: any) => res.items.find((c: any) => c.activity);
    assert(!clip(start.result).activity.preset);
    if (key === 'archive') {
      const patch = async (props: object, reject = false) => {
        const change = await write(
          [
            {
              type: 'activity.target.patch',
              interactionId: ids['new:archive'],
              sceneId: key,
              targetId: 'photo',
              ...props,
            },
          ],
          reject,
        );
        if (change) return clip(change.result).activity.targets[0];
      };
      const original = clip(start.result).activity.targets[0];
      const styled = await patch({ style: { hover: { fill: '#bb5533', opacity: 0.2 } } });
      assert.deepEqual(styled.hit, original.hit);
      const rect = await patch({ hit: { type: 'rect' } });
      assert.deepEqual(rect.style, styled.style);
      assert.equal(rect.hit.type, 'rect');
      const restored = await patch({ style: null, hit: { type: 'polygon', points } });
      assert.deepEqual(restored, original);
      await patch(
        {
          hit: {
            type: 'polygon',
            points: [
              { x: 0, y: 0 },
              { x: 1, y: 1 },
              { x: 0, y: 1 },
              { x: 1, y: 0 },
            ],
          },
        },
        true,
      );
      await read(projectId, 0, true);
    }
    const traces = [];
    for (const [i, steps] of simulations(key, ids).entries()) {
      const sim = await call('mcp_simulate_playthrough', { projectId, expectedRevision: revision, steps });
      assert.deepEqual(sim.issues, [], JSON.stringify(sim).slice(-1000));
      assert.equal(
        sim.final.sceneId,
        key === 'archive' ? 'archive-end' : key === 'lunch' ? 'bowl' + i : 'sent',
      );
      assert.equal(sim.final.achievements.values.done, 1);
      traces.push({ steps, sim });
    }
    const project = await getProject(actor, projectId);
    assert.equal(project.revision, revision);
    const check = await checkPublication(actor, projectId);
    assert(check.canPublish, JSON.stringify(check).slice(0, 600));
    const v = await freezeVersion(actor, projectId, { sourceRevision: revision, commandId: randomUUID() });
    const dbSnapshot = async () =>
      (await database().query('SELECT snapshot FROM published_versions WHERE id=$1', [v.id])).rows[0]
        .snapshot;
    const snapshot = await dbSnapshot();
    assert.equal(snapshot.schemaVersion, 4);
    assert(snapshot.playerFiles);
    const zip = await exportProjectArchive(actor, projectId);
    const copy = await commitProjectImport(actor, zip, key + '.zip', randomUUID());
    const normalize = (p: typeof project) =>
      JSON.parse(
        p.assets.reduce((s, a) => s.replaceAll(a.id, a.name), JSON.stringify(playbackSnapshot(p, v.id))),
      );
    assert.deepEqual(normalize(copy), normalize(project));
    assert.deepEqual(await dbSnapshot(), snapshot);
    const record = {
      key,
      projectId,
      revision,
      versionId: v.id,
      reimportId: copy.id,
      ids,
      zipSHA256: hash(zip),
      assets: project.assets.map((a) => ({ id: a.id, name: a.name })),
    };
    writeFileSync(path + 'project.backup.zip', zip);
    json(path + 'snapshot.json', snapshot);
    json(path + 'entry.json', record);
    json(path + 'mcp.json', { primitives: capabilities.activities.primitives, receipts, traces });
    writeFileSync('/tmp/ic27-v2-' + projectId, (await login(actor.username, password)).token, {
      mode: 0o600,
      flag: 'wx',
    });
    console.log(key, projectId, revision);
    return projectId;
  } finally {
    await client.close();
    await revokeMcpToken(actor, token.id);
  }
}
async function main() {
  const one = process.argv[2] as Key;
  if (one) return assemble(one);
  const id = await assemble('archive');
  await assemble('lunch', id);
  await assemble('letter', id);
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => database().end());

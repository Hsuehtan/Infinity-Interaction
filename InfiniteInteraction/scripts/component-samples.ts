import { projectArchiveFormat, projectArchiveManifest, projectArchiveVersion } from '../shared/project-archive';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { strict as assert } from 'node:assert';
import { strToU8, zipSync, unzipSync } from 'fflate';
import { provisionUser } from '../server/auth';
import { database } from '../server/db';
import { createMcpToken, revokeMcpToken } from '../server/mcp/auth';
import { callMcpToolV2 } from '../server/mcp/v2/service';
import { mcpInputSchemasV2, type McpV2ToolName } from '../shared/mcp-contracts-v2';
import { componentInstance } from '../shared/component';
import { checkPackage } from '../server/interaction-packages';
import { commitProjectImport } from '../server/project-import';
import { exportProjectArchive } from '../server/project-export';
import { offlineArchive } from '../server/publishing/offline';
import { freezeVersion, checkPublication } from '../server/publishing/service';
import { requestBuild } from '../server/publishing/build-requests';
import { claimPublishBuild, runPublishBuild } from '../server/publishing/worker';
import { publishedManifest } from '../server/publishing/public-access';

const root = '../tasks/requirements/REQ-028-custom-interactions/';
const sdk = unzipSync(readFileSync(root + 'ii-sdk-1.0.0.zip'));
const hash = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
async function main() {
  const actor = await provisionUser('cc28-' + randomUUID().slice(0, 12), randomUUID());
  const token = await createMcpToken(actor, { name: 'CC09 local', expiresInDays: 1 });
  try {
    for (const key of ['channel', 'balance', 'hold']) {
      const canal = key === 'channel',
        hold = key === 'hold';
      const title = canal ? '给苗圃引水' : hold ? '信号校准' : '调平展台';
      const folder = root + 'evidence/' + key + '/';
      mkdirSync(folder, { recursive: true });
      const raw = JSON.parse(
        readFileSync('component-sdk/examples/' + (hold ? 'starter' : key) + '.json', 'utf8'),
      );
      if (hold) {
        raw.manifest.modes = ['paused', 'playing'];
        raw.manifest.packageVersion = '1.1.0';
        raw.manifest.params.hint.default = '按住信号区 0.8 秒，或用按钮开始蓄力';
        raw.files.find((f: { path: string }) => f.path === 'main.js').content = `let start=-1
 function update(e){
 let now=e.mediaTime===undefined?e.time:e.mediaTime
 if(e.type==="down"||e.id==="charge"||e.key==="Enter") start=now
 if(e.type==="up"||e.type==="cancel"||e.type==="pause") start=-1
 let amount=start<0?0:Math.min(1,(now-start)/0.8)
 sdk.clear()
 sdk.hint(params.hint)
 sdk.rect(0.1,0.4,0.8,0.2,"#324661")
 if(amount>0) sdk.rect(0.1,0.4,amount*0.8,0.2,"#48d9dc")
 sdk.button("charge","开始蓄力")
 if(start>=0){if(amount>=1)sdk.submit({status:"done"});else sdk.frame()}
 }`;
      }
      const { digest, pkg } = checkPackage(raw);
      const assetId = randomUUID(),
        slot = canal ? 'map' : 'weight',
        path = 'assets/' + slot + '.png';
      const names = canal
        ? ['修渠', '短渠 · 溪水直达苗圃', '长渠 · 绕行后抵达苗圃', '今日灌溉完成']
        : hold
          ? ['校准', '接通', '超时']
          : ['调平展台', '摆稳了', '再调一次'];
      const nodes = names.map((name, i) => {
        const type = i === 0 ? 'start' : canal && i !== 3 ? 'scene' : 'end';
        const id = 's' + i;
        return {
          id,
          type,
          position: { x: i * 350, y: 0 },
          data: {
            type,
            title: name,
            bodyText: name,
            timeline: {
              version: 2,
              duration: 6,
              tracks: [
                {
                  id: id + 'base',
                  type: 'media',
                  mediaRole: 'main',
                  name: '底片',
                  clips: [
                    {
                      id: id + 'media',
                      type: 'image',
                      enabled: true,
                      assetId,
                      name,
                      src: '',
                      fit: 'contain',
                      startTime: 0,
                      duration: 6,
                    },
                  ],
                },
              ],
            },
          },
        };
      });
      const bytes = zipSync({
        [path]: sdk[path],
        [projectArchiveManifest]: strToU8(
          JSON.stringify({
            format: projectArchiveFormat,
            schemaVersion: projectArchiveVersion,
            title,
            assets: [{ id: assetId, type: 'image', name: slot, path, relativePath: path }],
            graphData: { nodes, edges: [] },
            metadata: {
              ratio: '16:9',
              language: 'zh-CN',
              achievements: {
                version: 1,
                definitions: [
                  {
                    id: 'first',
                    name: '首次完成',
                    description: title,
                    min: 0,
                    max: 1,
                    initial: 0,
                    target: 1,
                  },
                ],
                components: [],
              },
            },
          }),
        ),
      });
      writeFileSync(folder + 'base.backup.zip', bytes);
      const project = await commitProjectImport(actor, bytes, key + '.zip', randomUUID());
      const call = async (name: McpV2ToolName, input: object) =>
        (
          await callMcpToolV2(
            { ...actor, tokenId: token.id },
            name,
            mcpInputSchemasV2[name].parse(
              name === 'mcp_apply_proposal' ? input : { projectId: project.id, ...input },
            ),
          )
        ).data;
      const info = await call('mcp_put_interaction_package', { package: pkg });
      assert.equal(info.digest, digest);
      const a = componentInstance(pkg.manifest, digest, 'result');
      if (!hold) a.resources[slot] = { assetId: project.assets[0].id };
      a.exits = [{ id: 'yes', name: names[1] }];
      if (!hold)
        a.exits = [
          { ...a.exits[0], when: { field: 'status', equals: canal ? 'connected' : 'balanced' } },
          { id: 'again', name: names[2] },
        ];
      else {
        a.mode = 'playing';
        a.timeout = { id: 'again', name: names[2] };
      }
      a.effects = [{ achievementId: 'first', formula: 'X+1' }];
      a.milestone = 'first';
      const first = {
        type: 'activity.upsert',
        sceneId: 's0',
        interactionId: 'new:main',
        startTime: 0,
        duration: 6,
        activity: a,
        label: title,
        connections: [
          { exitId: 'yes', targetSceneId: 's1' },
          { exitId: 'again', targetSceneId: 's2' },
        ],
      };
      const ops: unknown[] = [first];
      if (canal)
        for (const i of [1, 2])
          ops.push({
            ...first,
            sceneId: 's' + i,
            interactionId: 'new:replay' + i,
            label: names[i],
            activity: {
              ...a,
              effects: [],
              record: 'replay' + i,
              reviewOf: 'result',
              exits: [{ id: 'next', name: '收工' }],
            },
            connections: [{ exitId: 'next', targetSceneId: 's3' }],
          });
      if (hold)
        ops.push({
          type: 'checkpoints.set',
          policy: {
            version: 1,
            enabled: true,
            entry: 'auto',
            before: 'auto',
            after: 'auto',
            completed: 'auto',
          },
        });
      const p = await call('mcp_create_edit_proposal', {
        baseRevision: 0,
        idempotencyKey: randomUUID(),
        summary: title,
        operations: ops,
      });
      await call('mcp_apply_proposal', { proposalId: p.id, expectedPayloadHash: p.payloadHash });
      const check = await checkPublication(actor, project.id);
      assert(check.canPublish, JSON.stringify(check.issues));
      const version = await freezeVersion(actor, project.id, { commandId: randomUUID(), sourceRevision: 1 });
      const archive = await exportProjectArchive(actor, project.id);
      const copy = await commitProjectImport(actor, archive, key + '-export.zip', randomUUID());
      assert.notEqual(copy.assets[0].id, project.assets[0].id);
      await requestBuild(actor, project.id, version.id, {
        commandId: randomUUID(),
        baseGeneration: 0,
        shareScope: 'unlisted',
      });
      const lease = await claimPublishBuild(version.id);
      if (lease) assert(await runPublishBuild(lease));
      const frozen = await publishedManifest(version.id);
      assert.equal(frozen.snapshot.schemaVersion, 4);
      const offline = await offlineArchive(actor, project.id, version.id);
      writeFileSync(folder + 'project.backup.zip', archive);
      writeFileSync(folder + 'offline.zip', offline);
      writeFileSync(folder + 'package.json', JSON.stringify(pkg, null, 2));
      const record = {
        projectId: project.id,
        revision: 1,
        versionId: version.id,
        copyId: copy.id,
        packageVersion: pkg.manifest.packageVersion,
        digest,
        player: 4,
        archive: hash(archive),
        offline: hash(offline),
        checks: check,
        clip: p.idMap['new:main'],
      };
      writeFileSync(folder + 'receipt.json', JSON.stringify(record, null, 2));
      console.log(key, version.id);
    }
  } finally {
    await revokeMcpToken(actor, token.id);
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => database().end());

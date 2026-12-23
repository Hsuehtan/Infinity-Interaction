import { projectArchiveManifest } from '../shared/project-archive';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import assert from 'node:assert/strict';
import { database } from '../server/db';
import { provisionUser } from '../server/auth';
import { previewProjectImport, commitProjectImport } from '../server/project-import';
import { exportProjectArchive } from '../server/project-export';
import { checkPublication, freezeVersion } from '../server/publishing/service';
import { playbackSnapshot } from '../server/publishing/snapshot';
import { requestBuild } from '../server/publishing/build-requests';
import { claimPublishBuild, runPublishBuild } from '../server/publishing/worker';
import { publishedManifest } from '../server/publishing/public-access';
import { temporalSchema, type TemporalActivity, type TemporalTarget } from '../shared/temporal';
import type { ProjectDocument } from '../app/infinite/model';

const origin = '../tasks/requirements/REQ-027-interactive-clips/evidence/IC12/horn/';
const root = '../tasks/requirements/REQ-029-advanced-play/evidence/AP14/';
const canonical = (p: ProjectDocument & { assets: { id: string; name: string }[] }) => {
  let text = JSON.stringify(playbackSnapshot(p, 'frozen'));
  for (const asset of p.assets) text = text.replaceAll(asset.id, asset.name);
  return JSON.parse(text);
};
const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const username = 'req029-horn-local';
const filename = projectArchiveManifest;
async function main() {
  const actor =
    (await database().query('SELECT id, username FROM users WHERE username=$1', [username])).rows[0] ??
    (await provisionUser(username, randomUUID()));
  for (const key of ['horn', 'dual', 'moving']) {
    const dir = root + key + '/';
    mkdirSync(dir, { recursive: true });
    if (existsSync(dir + 'receipt.json')) continue;
    const files = unzipSync(readFileSync(origin + 'project.backup.zip'));
    const doc = JSON.parse(strFromU8(files[filename]));
    doc.title =
      '三号声筒 · ' + (key === 'dual' ? '先试听，再接通' : key === 'moving' ? '追踪轻颤' : '听见绿线');
    doc.graphData.nodes.shift();
    const first = doc.graphData.nodes[0];
    first.type = first.data.type = 'start';
    first.data.title = doc.title;
    for (const asset of doc.assets) if (asset.type === 'image') delete files[asset.path];
    doc.assets = doc.assets.filter((a: { type: string }) => a.type !== 'image');
    const left: TemporalTarget = {
      id: 'left',
      kind: 'inspect',
      action: 'tap',
      name: '试听',
      feedback: '绿线在颤动',
      assetId: doc.assets.find((a: { type: string }) => a.type === 'audio').id,
      media: 'audio',
      rect: { x: 0.072, y: 0.465, width: 0.235, height: 0.134 },
      window: [0, 3],
    };
    const middle: TemporalTarget = {
      id: 'middle',
      kind: 'inspect',
      action: 'hold',
      trigger: 'threshold',
      holdSec: 0.8,
      name: '按住接通',
      feedback: '已接通',
      rect: { x: 0.386, y: 0.449, width: 0.228, height: 0.13 },
      progress: 'ring',
    };
    if (key === 'moving') {
      left.rect = { x: 0.1, y: 0.23, width: 0.1, height: 0.09 };
      left.frames = [
        { time: 0, rect: left.rect },
        { time: 2, rect: { ...left.rect, x: 0.5 } },
      ];
      left.name = '轻颤';
      left.window = [0, 4];
    }
    const activity: TemporalActivity = {
      version: 2,
      kind: 'native',
      mode: 'playing',
      record: 'horn',
      targets: [left, middle],
      completion: key === 'horn' ? { allOf: ['middle'] } : { sequence: ['left', 'middle'] },
      exits: [{ id: 'connected', name: '听见原录音' }],
      timeout: { id: 'late', name: '老调音师唱完' },
      milestone: 'heard',
      effects: [{ achievementId: 'heard', formula: 'X+1' }],
    };
    first.data.timeline.tracks[1].clips = [
      {
        id: 'pick',
        name: '声筒',
        label: '按住接通',
        enabled: true,
        startTime: 13,
        duration: 4,
        type: 'button',
        pauseOnShow: false,
        relatedMediaClipId: 'meet-main',
        rect: middle.rect,
        activity: temporalSchema.parse(activity),
      },
    ];
    doc.graphData.edges = ['YES', 'LATE'].map((target, i) => ({
      id: randomUUID(),
      source: 'meet',
      target,
      sourceHandle: 'activity:pick:' + (i ? 'late' : 'connected'),
    }));
    files[filename] = strToU8(JSON.stringify(doc));
    const bytes = zipSync(files, { level: 0 });
    const preview = previewProjectImport(bytes, key + '.zip');
    assert(preview.canImport, JSON.stringify(preview.issues.slice(0, 4)));
    const p = await commitProjectImport(actor, bytes, key + '.zip', randomUUID());
    const check = await checkPublication(actor, p.id);
    assert(check.canPublish, JSON.stringify(check.issues.slice(0, 4)));
    const version = await freezeVersion(actor, p.id, { commandId: randomUUID(), sourceRevision: p.revision });
    const archive = await exportProjectArchive(actor, p.id);
    const copy = await commitProjectImport(actor, archive, key + '-copy.zip', randomUUID());
    assert.deepEqual(canonical(copy), canonical(p));
    await requestBuild(actor, p.id, version.id, {
      commandId: randomUUID(),
      baseGeneration: 0,
      shareScope: 'unlisted',
    });
    const lease = await claimPublishBuild(version.id);
    if (lease) assert(await runPublishBuild(lease));
    const { snapshot } = await publishedManifest(version.id);
    assert.deepEqual(snapshot, JSON.parse(JSON.stringify(playbackSnapshot(p, version.id))));
    assert.equal(snapshot.schemaVersion, 4);
    const receipt = {
      sourceVersionId: JSON.parse(readFileSync(origin + 'receipt.json', 'utf8')).versionId,
      projectId: p.id,
      revision: p.revision,
      versionId: version.id,
      copyId: copy.id,
      schemaVersion: snapshot.schemaVersion,
      roundTrip: true,
      archiveSha256: digest(archive),
      warnings: check.issues,
    };
    writeFileSync(dir + 'project.backup.zip', archive);
    writeFileSync(dir + 'snapshot.json', JSON.stringify(snapshot));
    writeFileSync(dir + 'receipt.json', JSON.stringify(receipt, null, 2));
    console.log(key, version.id);
  }
}
main()
  .catch((e) => {
    console.error(
      e.message.slice(0, 500),
      e.stack
        ?.split('\n')
        .filter((s: string) => s.includes(' at '))
        .slice(0, 3),
    );
    process.exitCode = 1;
  })
  .finally(() => database().end());

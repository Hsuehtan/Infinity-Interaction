import { projectArchiveManifest } from '../shared/project-archive';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';
import { provisionUser } from '../server/auth';
import { database } from '../server/db';
import { commitProjectImport } from '../server/project-import';
import { getProject, executeCommand } from '../server/projects';
import { freezeVersion } from '../server/publishing/service';
import { publicPackage, privatePackage, uploadPackage } from '../server/interaction-packages';
import { requestBuild } from '../server/publishing/build-requests';
import { claimPublishBuild, runPublishBuild } from '../server/publishing/worker';
import { offlineArchive } from '../server/publishing/offline';
const root = '../tasks/requirements/REQ-028-custom-interactions/evidence/';
const path = projectArchiveManifest;
const hash = (x: Uint8Array) => createHash('sha256').update(x).digest('hex');
const unpack = (n: string) => unzipSync(readFileSync(root + n + '/project.backup.zip'));
async function main() {
  const actor = await provisionUser('cc28-' + randomUUID().slice(0, 12), randomUUID());
  const files = unpack('balance'),
    other = unpack('channel');
  const doc = JSON.parse(strFromU8(files[path]));
  const map = JSON.parse(strFromU8(other[path])).assets[0];
  doc.assets.push(map);
  files[map.path] = other[map.path];
  files[path] = strToU8(JSON.stringify(doc));
  const { id } = await commitProjectImport(actor, zipSync(files), 'versions.zip', randomUUID());
  const project = await getProject(actor, id);
  const scene = project.graph.nodes.find((n) => n.type === 'start')!;
  const timeline = scene.data.timeline!;
  const clip = timeline.tracks.flatMap((t) => t.clips).find((c) => c.type === 'button');
  if (clip?.type !== 'button' || clip.activity?.version !== 2 || clip.activity.kind !== 'component')
    throw Error('component');
  const a = clip.activity;
  const first = a.digest;
  const pkg = await privatePackage(actor, id, first);
  pkg.manifest.packageVersion = '2.0.0';
  pkg.manifest.params.tolerance.default = 0;
  const second = await uploadPackage(actor, id, pkg);
  const pin = async (revision: number) => {
    const v = await freezeVersion(actor, id, { commandId: randomUUID(), sourceRevision: revision });
    await requestBuild(actor, id, v.id, {
      commandId: randomUUID(),
      baseGeneration: 0,
      shareScope: 'unlisted',
    });
    assert(await runPublishBuild((await claimPublishBuild(v.id))!));
    return v.id;
  };
  const original = await pin(project.revision);
  const before = await offlineArchive(actor, id, original);
  const alt = project.assets.find((x) => x.id !== a.resources.weight.assetId)!;
  Object.assign(a, second);
  a.params.tolerance = 0;
  a.resources.weight.assetId = alt.id;
  const replace = async (baseRevision: number) =>
    executeCommand(actor, id, {
      action: 'edit',
      commandId: randomUUID(),
      baseRevision,
      operations: [{ type: 'timeline.replace', id: scene.id, timeline }],
    });
  await replace(project.revision);
  const newer = await pin(project.revision + 1);
  timeline.tracks = timeline.tracks.filter((t) => t.type !== 'interaction');
  await replace(project.revision + 1);
  const current = await getProject(actor, id);
  assert(
    !current.graph.nodes
      .find((n) => n.id === scene.id)
      ?.data.timeline?.tracks.some((t) => t.clips.some((c) => c.id === clip.id)),
  );
  for (const [i, versionId] of [original, newer].entries()) {
    const bytes = await offlineArchive(actor, id, versionId);
    if (!i) assert.equal(hash(bytes), hash(before));
    const archive = unzipSync(bytes),
      snapshot = JSON.parse(strFromU8(archive['play.json'])).snapshot;
    const digest = i ? second.digest : first;
    assert.deepEqual(
      Object.keys(archive).filter((k) => k.startsWith('components/')),
      ['components/' + digest],
    );
    await assert.rejects(publicPackage(versionId, i ? first : second.digest));
    const folder = root + 'version' + (i + 1) + '/';
    mkdirSync(folder, { recursive: true });
    const receipt = {
      projectId: id,
      versionId,
      digest,
      player: snapshot.playerFiles,
      offline: hash(bytes),
      draftRemovedAt: current.revision,
      assets: Object.fromEntries(
        Object.keys(archive)
          .filter((k) => k.startsWith('assets/'))
          .map((k) => [k, hash(archive[k])]),
      ),
      tolerance: i ? 0 : 1,
    };
    assert.equal(Object.keys(receipt.assets).length, i + 1);
    writeFileSync(folder + 'offline.zip', bytes);
    writeFileSync(folder + 'receipt.json', JSON.stringify(receipt, null, 2));
    console.log(versionId, 'verified');
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => database().end());

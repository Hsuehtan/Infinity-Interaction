// Isolated local sample. Never mutates the REQ-027 archive or existing projects.
import { projectArchiveManifest } from '../shared/project-archive';
import { strict as assert } from 'node:assert';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { strFromU8, strToU8, zipSync, unzipSync } from 'fflate';
import { database } from '../server/db';
import { provisionUser } from '../server/auth';
import { commitProjectImport, previewProjectImport } from '../server/project-import';
import { exportProjectArchive } from '../server/project-export';
import { checkPublication, freezeVersion } from '../server/publishing/service';
import { requestBuild } from '../server/publishing/build-requests';
import { claimPublishBuild, runPublishBuild } from '../server/publishing/worker';
import { publishedManifest } from '../server/publishing/public-access';
import { executeCommand } from '../server/projects';
import { initialCheckpoints } from '../shared/checkpoint-policy';
import type { AppNode } from '../app/_types';

const dir = '../tasks/requirements/REQ-029-advanced-play/evidence/AP15/';
mkdirSync(dir, { recursive: true });
function exhibition() {
  const files = unzipSync(
    readFileSync('../tasks/requirements/REQ-027-interactive-clips/evidence/IC16/art/project.backup.zip'),
  );
  const file = projectArchiveManifest;
  const manifest = JSON.parse(strFromU8(files[file]));
  const nodes: AppNode[] = manifest.graphData.nodes;
  const [paint, look, end] = ['first', 'firstresult', 'end'].map((id) => nodes.find((n) => n.id === id)!);
  const button = (node: AppNode) =>
    node.data.timeline!.tracks.flatMap((t) => t.clips).find((c) => c.type === 'button')!;
  const first = button(paint),
    details = button(look);
  assert(first.activity?.version === 1 && details.activity?.version === 1);
  first.activity.effects = [{ achievementId: 'gallery', formula: 'X+1' }];
  first.activity.milestone = 'firstExhibition';
  first.activity.submitLabel = '挂上展墙';
  look.data.title = '街角 · 看两处细节';
  details.label = '初展勋章已获得 · 观察两处细节';
  details.activity = {
    version: 1,
    completion: 'submit',
    record: 'look',
    submitLabel: '完成参观',
    minimum: 2,
    exits: [{ id: 'go', name: '闭展' }],
    cancel: { id: 'back', name: '回看配色' },
    targets: [
      ...details.activity.targets.filter((t) => t.layer),
      {
        id: 'corner',
        kind: 'inspect',
        name: '天空与屋顶',
        required: true,
        rect: { x: 0.12, y: 0.16, width: 0.26, height: 0.16 },
        feedback: '抬头看屋顶的轮廓。天空和屋顶是相近色，还是强烈对比？',
      },
      {
        id: 'glow',
        kind: 'inspect',
        name: '橱窗的光',
        required: true,
        rect: { x: 0.55, y: 0.38, width: 0.26, height: 0.16 },
        feedback: '看看窗户里的光。它让街道更像清晨还是傍晚？',
      },
      {
        id: 'note',
        kind: 'text',
        name: '观展笔记（可选，仅本次）',
        maxLength: 32,
        rect: { x: 0.15, y: 0.63, width: 0.7, height: 0.12 },
        feedback: '',
      },
    ],
  };
  manifest.title = '画展续作 · 街角的光';
  manifest.metadata.checkpoints = { ...initialCheckpoints, enabled: true };
  manifest.metadata.achievements = {
    version: 1,
    definitions: [
      {
        id: 'gallery',
        name: '初展勋章',
        description: '第一次提交配色。本局只领取一次。',
        min: 0,
        max: 10,
        initial: 0,
        target: 1,
      },
    ],
    components: [],
  };
  manifest.graphData = {
    nodes: [paint, look, end],
    edges: [
      { id: randomUUID(), source: paint.id, target: look.id, sourceHandle: 'activity:first:go' },
      { id: randomUUID(), source: look.id, target: paint.id, sourceHandle: 'activity:firstresult:back' },
      { id: randomUUID(), source: look.id, target: end.id, sourceHandle: 'activity:firstresult:go' },
    ],
  };
  files[file] = strToU8(JSON.stringify(manifest));
  return zipSync(files, { level: 1 });
}

async function main() {
  const source = exhibition();
  const report = previewProjectImport(source, 'gallery.zip');
  assert(report.canImport, JSON.stringify(report.issues.slice(0, 2)));
  const actor = await provisionUser('gallery-' + randomUUID().slice(0, 10), randomUUID());
  const project = await commitProjectImport(actor, source, 'gallery.zip', randomUUID());
  assert(project.checkpoints?.enabled);
  const check = await checkPublication(actor, project.id);
  assert(check.canPublish, JSON.stringify(check.issues));
  const archive = await exportProjectArchive(actor, project.id);
  const copy = await commitProjectImport(actor, archive, 'copy.zip', randomUUID());
  assert.deepEqual(copy.checkpoints, project.checkpoints);
  assert.deepEqual(copy.achievements, project.achievements);
  assert(!copy.assets.some((a) => project.assets.some((b) => b.id === a.id)));
  const publish = async (revision: number) => {
    const version = await freezeVersion(actor, project.id, {
      commandId: randomUUID(),
      sourceRevision: revision,
    });
    await requestBuild(actor, project.id, version.id, {
      commandId: randomUUID(),
      baseGeneration: 0,
      shareScope: 'unlisted',
    });
    const lease = await claimPublishBuild(version.id);
    if (lease) assert(await runPublishBuild(lease));
    const frozen = await publishedManifest(version.id);
    assert.equal(frozen.snapshot.schemaVersion, 4);
    return frozen;
  };
  const a = await publish(0);
  const policy = {
    ...project.checkpoints,
    entry: 'manual',
    before: 'manual',
    after: 'manual',
    completed: 'manual',
  };
  const command = {
    action: 'edit',
    commandId: randomUUID(),
    operations: [{ type: 'checkpoints.set', policy }],
    baseRevision: 0,
  };
  await executeCommand(actor, project.id, command);
  await executeCommand(actor, project.id, command);
  await assert.rejects(executeCommand(actor, project.id, { ...command, commandId: randomUUID() }), {
    code: 'REVISION_CONFLICT',
  });
  const b = await publish(1);
  assert.deepEqual((await publishedManifest(a.versionId)).snapshot.checkpoints, project.checkpoints);
  assert.deepEqual(b.snapshot.checkpoints, policy);
  const receipt = {
    projectId: project.id,
    copyId: copy.id,
    revision: 0,
    versionId: a.versionId,
    manualVersionId: b.versionId,
    manualRevision: 1,
    format: a.snapshot.schemaVersion,
    assets: a.assets.length,
    roundTrip: true,
    idempotency: true,
    staleWriteRejected: true,
    sha256: createHash('sha256').update(archive).digest('hex'),
  };
  writeFileSync(dir + 'receipt.json', JSON.stringify(receipt, null, 2));
  writeFileSync(dir + 'project.backup.zip', archive);
  writeFileSync(dir + 'snapshot.json', JSON.stringify(a.snapshot));
  console.log(receipt);
}
main()
  .catch((e) => {
    console.error(e.message?.slice(0, 280), e.code);
    process.exitCode = 1;
  })
  .finally(() => database().end());

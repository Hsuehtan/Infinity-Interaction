import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { database } from '../server/db';
import { offlineArchive } from '../server/publishing/offline';
async function refresh() {
  for (const key of ['channel', 'balance', 'hold']) {
    const folder = '../tasks/requirements/REQ-028-custom-interactions/evidence/' + key + '/';
    const r = JSON.parse(readFileSync(folder + 'receipt.json', 'utf8'));
    const {
      rows: [actor],
    } = await database().query(
      "SELECT u.id,u.username FROM users u JOIN projects p ON u.id=p.owner_id WHERE p.id=$1 AND u.username like 'cc28-%'",
      [r.projectId],
    );
    if (!actor) throw Error('仅允许重建验收账号的离线包');
    const archive = await offlineArchive(actor, r.projectId, r.versionId);
    r.offline = createHash('sha256').update(archive).digest('hex');
    writeFileSync(folder + 'offline.zip', archive);
    writeFileSync(folder + 'receipt.json', JSON.stringify(r, null, 2));
    console.log(key, r.offline);
  }
}
refresh()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => database().end());

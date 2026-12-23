import { activityReferences } from '../shared/activity';
import { upgradePackages } from '../server/compile-gameplay';
import { Client } from 'pg';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { restoreGameplayModes, gameplayIssues } from '../shared/gameplay';
import { packageText } from '../shared/component-digest';
import type { AppNode } from '../app/_types';

async function run() {
  const url = new URL(process.env.DATABASE_URL!);
  assert(
    url.hostname === '127.0.0.1' && url.port === '55432' && url.pathname === '/interaction' && !url.search,
  );
  const [target = 'copy', action = 'audit'] = process.argv.slice(2);
  assert(['copy', 'local'].includes(target) && ['audit', 'apply', 'rollback'].includes(action));
  if (target === 'copy') url.pathname = '/req032_full_recheck';
  const dir = '.local/backups/req032';
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
  const baseline = hash(readFileSync(dir + '/baseline.dump'));
  assert.equal(baseline, process.env.REQ032_BACKUP_HASH);
  const client = new Client({ connectionString: url.href });
  await client.connect();
  try {
    await client.query('begin isolation level repeatable read');
    await client.query("set local lock_timeout='3s'");
    if (action !== 'audit') await client.query('lock table projects in share row exclusive mode');
    const { rows } = await client.query('select id,owner_id,revision,document from projects order by id');
    const { rows: packages } = await client.query(
      'select project_id,digest,source from interaction_packages',
    );
    const digests = new Set(
      packages.map((p) => {
        assert.equal(hash(packageText(p.source)), p.digest);
        return p.project_id + ':' + p.digest;
      }),
    );
    const report = {
      projects: rows.length,
      owners: new Set(rows.map((r) => r.owner_id)).size,
      empty: 0,
      native: 0,
      external: 0,
      mixed: 0,
      legacy: 0,
      packages: packages.length,
      missing: 0,
      changed: 0,
      held: 0,
      hidden: 0,
      disabled: 0,
      bindings: 0,
      resources: 0,
      checkpointPolicies: 0,
    };
    const original = JSON.parse(readFileSync(dir + '/local-audit-1798021052030.json', 'utf8'));
    assert.equal(original.baseline, baseline);
    const evidence = [];
    for (const row of rows) {
      const before = JSON.stringify(row.document);
      const nodes: AppNode[] = row.document.graph.nodes;
      const missing = nodes.filter((n) => n.data.gameplayMode === undefined).map((n) => n.id);
      if (row.document.checkpoints) report.checkpointPolicies++;
      restoreGameplayModes(nodes);
      const scenes = nodes.map((n) => {
        let native = 0,
          external = 0;
        const components = [];
        for (const t of n.data.timeline?.tracks ?? [])
          for (const c of t.clips)
            if (c.type === 'button') {
              if (c.hidden || t.hidden) report.hidden++;
              if (c.enabled === false) report.disabled++;
              const a = c.activity;
              if (a?.version === 2 && a.kind === 'component') {
                external++;
                if (a.manifest.sdkMajor === 1) report.legacy++;
                if (!digests.has(row.id + ':' + a.digest)) report.missing++;
                report.bindings += Object.keys(a.inputs).length;
                report.resources += Object.keys(a.resources).length;
                components.push({ id: c.id, digest: a.digest, version: a.manifest.sdkMajor });
              } else native++;
            }
        const category = native && external ? 'mixed' : native ? 'native' : external ? 'external' : 'empty';
        report[category]++;
        return { id: n.id, category, components };
      });
      const issues = gameplayIssues(nodes);
      const held =
        issues.length > 0 || (row.id === '660ea6df-8113-4a24-a5af-69a526019ef5' && row.revision === 7);
      if (held) report.held++;
      const legacy = scenes.some((s) => s.components.some((c) => c.version === 1));
      const mapping = [];
      if ((missing.length || legacy) && !held) {
        if (target === 'local' && action !== 'audit')
          assert(
            original.evidence.some(
              (r: { id: string; revision: number; hash: string }) =>
                r.id === row.id && r.revision === row.revision && r.hash === hash(before),
            ),
            'Baseline changed: ' + row.id,
          );
        report.changed++;
        if (action !== 'audit') {
          const prior = structuredClone(nodes);
          if (legacy) {
            mapping.push(...(await upgradePackages(client, row.id, nodes)));
            assert.deepEqual(activityReferences(nodes), activityReferences(prior));
          }
          for (const [i, n] of nodes.entries())
            for (const [j, t] of (n.data.timeline?.tracks ?? []).entries())
              for (const [k, c] of t.clips.entries()) {
                const old = prior[i].data.timeline!.tracks[j].clips[k];
                if (
                  c.type === 'button' &&
                  old.type === 'button' &&
                  old.activity?.version === 2 &&
                  old.activity.kind === 'component' &&
                  old.activity.manifest.sdkMajor === 1
                ) {
                  assert(
                    c.activity?.version === 2 &&
                      c.activity.kind === 'component' &&
                      c.activity.manifest.sdkMajor === 2,
                  );
                  old.activity = {
                    ...old.activity,
                    digest: c.activity.digest,
                    manifest: c.activity.manifest,
                  };
                  for (const e of old.activity.exits) delete e.when;
                }
              }
          assert.deepEqual(nodes, prior);
          const result = await client.query(
            'update projects set document=$1,revision=revision+1,updated_at=now() where id=$2 and revision=$3 and owner_id=$4 returning document',
            [row.document, row.id, row.revision, row.owner_id],
          );
          assert.equal(result.rowCount, 1);
          assert.deepEqual(result.rows[0].document, row.document);
        }
      }
      evidence.push({
        id: row.id,
        revision: row.revision,
        hash: hash(before),
        scenes,
        mapping,
        missing,
        held,
        issues,
      });
    }
    assert.equal(report.missing, 0);
    const counts = (
      await client.query(
        "select (select count(*) from commands) history,(select count(*) from published_versions) frozen,(select count(*) from project_imports) archives,(select count(*) from mcp_proposals where status in ('pending','approved')) proposals",
      )
    ).rows[0];
    const file = dir + '/' + target + '-' + action + '-' + Date.now() + '.json';
    writeFileSync(file, JSON.stringify({ baseline, report, counts, evidence }), { mode: 0o600, flag: 'wx' });
    await client.query(action === 'apply' ? 'commit' : 'rollback');
    console.log({ file, report, counts });
  } finally {
    await client.end();
  }
}
run().catch((e) => {
  console.error(e.stack?.slice(0, 800));
  process.exitCode = 1;
});

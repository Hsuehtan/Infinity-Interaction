import { Client } from 'pg';
import { normalizeDocument } from '../shared/normalize-interactions';
import { validateTimeline } from '../server/project-commands';
import { activitySchema, activityReferences } from '../shared/activity';
import { isDeepStrictEqual as same } from 'node:util';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
const url = new URL(process.env.DATABASE_URL!);
assert(
  url.hostname === '127.0.0.1' && url.port === '55432' && url.pathname === '/interaction' && !url.search,
);
const db = new Client({ connectionString: url.href });
const mode = process.argv[2] ?? 'audit',
  write = ['apply', 'rehearse'].includes(mode);
const folder = '.local/interaction-v7/';
const issues = new Map<string, number>();
function issue(s: string) {
  issues.set(s, (issues.get(s) ?? 0) + 1);
}
const stat = {
  projects: 0,
  changed: 0,
  commands: 0,
  historyChanged: 0,
  legacy: 0,
  presets: 0,
  converted: 0,
  proposals: 0,
  exhibition: 0,
  orphanLive: 0,
  orphanHistory: 0,
};
const hash = createHash('sha256');
const mapping: unknown[] = [];
function convert(raw: any, live = false) {
  if (!raw?.graph?.nodes) return raw;
  const next = normalizeDocument(raw);
  const buttons = (doc: any) =>
    doc.graph.nodes.flatMap(
      (n: any) =>
        n.data.timeline?.tracks.flatMap((t: any) => t.clips.filter((c: any) => c.type === 'button')) ?? [],
    );
  for (const n of next.graph.nodes)
    if (n.data.timeline)
      try {
        validateTimeline(n.data.timeline);
      } catch (e) {
        issue((e as Error).message.slice(0, 90));
      }
  const prev = buttons(raw),
    now = buttons(next);
  if (live) {
    stat.legacy += prev.filter((c: any) => !c.activity).length;
    stat.presets += prev.filter((c: any) => c.activity?.preset).length;
    stat.converted += now.length;
  }
  if (
    !same(
      JSON.parse(JSON.stringify(next)),
      JSON.parse(JSON.stringify(normalizeDocument(JSON.parse(JSON.stringify(next))))),
    )
  )
    issue('unstable stored representation');
  if (!same(normalizeDocument(next), next)) issue('not idempotent');
  for (const edge of raw.graph.edges)
    if (!next.graph.edges.some((e: any) => e.id === edge.id)) {
      const match = /^button:(.+):(click|timeout)$/.exec(edge.sourceHandle ?? '');
      if (
        !match ||
        raw.graph.nodes
          .find((n: any) => n.id === edge.source)
          ?.data.timeline?.tracks.some((t: any) =>
            t.clips.some(
              (c: any) => c.id === match[1] || c.activity?.exits.some((e: any) => e.id === match[1]),
            ),
          )
      )
        issue('live edge removed');
      stat[live ? 'orphanLive' : 'orphanHistory']++;
    }
  if (next.graph.edges.some((e: any) => e.sourceHandle?.startsWith('button:'))) issue('legacy edge');
  for (const c of now) {
    const parsed = activitySchema.safeParse(c.activity);
    if (!parsed.success)
      for (const i of parsed.error.issues) issue(i.path.join('.') + ' ' + i.message.slice(0, 110));
    if (c.activity?.preset || c.choiceGroupId || c.qte || c.template || !c.activity) issue('legacy');
  }
  for (const i of activityReferences(next.graph.nodes)) issue(i.code + ':' + i.message.slice(0, 42));
  return next;
}
async function run() {
  await db.connect();
  await db.query(write ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const identity = (
    await db.query(
      "select current_database() as db,current_user as role,inet_server_port() as port, current_setting('server_version_num')::integer as version",
    )
  ).rows[0];
  assert(
    identity.db === 'interaction' &&
      identity.role === 'interaction' &&
      identity.port === 5432 &&
      Math.floor(identity.version / 10000) === 16,
  );
  if (write)
    await db.query(
      "SET LOCAL lock_timeout='4s';LOCK TABLE projects,commands,mcp_proposals IN SHARE ROW EXCLUSIVE MODE",
    );
  const changedIds: string[] = [];
  const projects = (
    await db.query('SELECT id,revision,document,undo_stack,redo_stack,owner_id FROM projects ORDER BY id')
  ).rows;
  for (const p of projects) {
    stat.projects++;
    const next = convert(p.document, true);
    const changed = !same(p.document, next);
    if (p.document.title.includes('放学的小街')) stat.exhibition++;
    hash.update(JSON.stringify(p));
    hash.update(JSON.stringify(next));
    if (changed) {
      stat.changed++;
      changedIds.push(p.id);
      mapping.push({
        project: p.id,
        revision: p.revision,
        nodes: next.graph.nodes.map((n: any) => ({
          id: n.id,
          clips: n.data.timeline?.tracks.flatMap((t: any) =>
            t.clips
              .filter((c: any) => c.type === 'button')
              .map((c: any) => ({
                id: c.id,
                record: c.activity.record,
                exits: c.activity.exits.map((e: any) => e.id),
              })),
          ),
        })),
      });
      if (write)
        assert.equal(
          (
            await db.query(
              'UPDATE projects SET document=$1,revision=revision+1 WHERE id=$2 AND revision=$3 AND owner_id=$4',
              [next, p.id, p.revision, p.owner_id],
            )
          ).rowCount,
          1,
        );
    }
    const rows = (
      await db.query(
        'SELECT command_id,before_document,after_document,response FROM commands WHERE project_id=$1 ORDER BY result_revision',
        [p.id],
      )
    ).rows;
    for (const row of rows) {
      stat.commands++;
      hash.update(JSON.stringify(row));
      const values = [row.before_document, row.after_document, row.response],
        out = values.map((v) => convert(v));
      hash.update(JSON.stringify(out));
      if (!same(out, values)) {
        stat.historyChanged++;
        if (write)
          assert.equal(
            (
              await db.query(
                'UPDATE commands SET before_document=$1,after_document=$2,response=$3 WHERE command_id=$4 AND project_id=$5',
                [...out, row.command_id, p.id],
              )
            ).rowCount,
            1,
          );
      }
    }
  }
  const pending = (
    await db.query(
      `SELECT id,payload_hash FROM mcp_proposals
 WHERE status IN ('pending','approved') AND (
 (kind IN ('edit_project','history') AND project_id=ANY($1::uuid[]) AND base_revision IS NOT NULL)
 OR (kind='edit_project' AND EXISTS (
 SELECT 1 FROM jsonb_array_elements(payload->'operations') op,
 jsonb_array_elements(op->'timeline'->'tracks') t,jsonb_array_elements(t->'clips') c
 WHERE c->>'type'='button' AND (c->'activity' IS NULL OR c->'activity' ? 'preset' OR c ?| ARRAY['template','choiceGroupId','qte','mode']))))
 ORDER BY id`,
      [changedIds],
    )
  ).rows;
  for (const p of pending) {
    hash.update(JSON.stringify(p));
    if (write)
      await db.query("UPDATE mcp_proposals SET status='invalidated',reason=$1,updated_at=now() WHERE id=$2", [
        { code: 'INTERACTION_MODEL_CHANGED' },
        p.id,
      ]);
    stat.proposals++;
  }
  if (write) {
    const remaining = (
      await db.query(`WITH docs AS (SELECT document AS d FROM projects UNION ALL SELECT unnest(ARRAY[before_document,after_document,response]) FROM commands)
 SELECT (SELECT count(*) FROM docs,jsonb_array_elements(d->'graph'->'edges') e WHERE e->>'sourceHandle' LIKE 'button:%') + count(*) AS n FROM docs,jsonb_array_elements(d->'graph'->'nodes') n,jsonb_array_elements(n->'data'->'timeline'->'tracks') t,jsonb_array_elements(t->'clips') c
 WHERE c->>'type'='button' AND (c->'activity' IS NULL OR c->'activity' ? 'preset' OR c ?| ARRAY['template','choiceGroupId','qte','mode'])`)
    ).rows[0];
    assert.equal(Number(remaining.n), 0);
  }
  const digest = hash.digest('hex');
  console.log(JSON.stringify({ mode, identity, stat, digest, issues: [...issues].slice(0, 18) }, null, 2));
  assert.equal(issues.size, 0);
  if (mode === 'rehearse') {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    writeFileSync(folder + 'rehearsal-edges.json', JSON.stringify({ digest, mapping }), { mode: 0o600 });
  }
  if (mode === 'apply')
    assert.equal(JSON.parse(readFileSync(folder + 'rehearsal-edges.json', 'utf8')).digest, digest);
  await db.query(mode === 'apply' ? 'COMMIT' : 'ROLLBACK');
  console.log(mode === 'apply' ? 'COMMITTED' : 'ROLLED BACK');
}
run()
  .catch((e) => {
    console.error(
      e.code ?? e.name,
      e.message.slice(0, 100),
      e.stack?.split('\n').find((x: string) => x.includes('interaction-v7.ts')),
    );
    process.exitCode = 1;
  })
  .finally(() => db.end());

import { webDocument } from '../shared/web-assets';
import { componentEnabled } from './component-policy';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { componentPackageSchema, digestSchema, type ComponentPackage } from '../shared/component';
import { canonical, packageText } from '../shared/component-digest';
import { validateSource } from '../shared/component-source';
import type { Actor } from './auth';
import { database, transaction } from './db';
import { AppError, requireCondition } from './errors';
import type { AppNode } from '../app/_types';

export function checkPackage(raw: unknown) {
  const result = componentPackageSchema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new AppError(400, 'INVALID_PACKAGE', issue.path.join('.') + ' · ' + issue.message);
  }
  const pkg = result.data;
  try {
    if (pkg.manifest.sdkMajor === 2) webDocument(pkg);
    else validateSource(pkg);
  } catch (e) {
    throw new AppError(
      400,
      'INVALID_SOURCE',
      e instanceof Error ? e.message.slice(0, 180) : '请检查组件源码',
    );
  }
  return { digest: createHash('sha256').update(packageText(pkg)).digest('hex'), pkg };
}
export async function storePackage(
  client: Pick<PoolClient, 'query'>,
  projectId: string,
  raw: unknown,
  expected?: string,
) {
  const { digest, pkg } = checkPackage(raw);
  requireCondition(!expected || expected === digest, 400, 'PACKAGE_DIGEST', '组件包摘要不匹配');
  const { packageKey, packageVersion } = pkg.manifest;
  const params = [projectId, packageKey, packageVersion];
  await client.query(
    'INSERT INTO interaction_packages(project_id,package_key,package_version,digest,source) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
    [...params, digest, pkg],
  );
  const {
    rows: [row],
  } = await client.query(
    'SELECT digest FROM interaction_packages WHERE project_id=$1 AND package_key=$2 AND package_version=$3',
    params,
  );
  requireCondition(row?.digest === digest, 409, 'VERSION_LOCKED', '已有同版本的不同内容，请另建版本。');
  return { digest, manifest: pkg.manifest };
}
export async function uploadPackage(actor: Actor, id: string, raw: unknown) {
  return transaction(async (client) => {
    const project = await client.query('SELECT id FROM projects WHERE owner_id=$1 AND id=$2 FOR SHARE', [
      actor.id,
      id,
    ]);
    requireCondition(project.rowCount, 404, 'NOT_FOUND', '项目不可用');
    const parsed = componentPackageSchema.safeParse(raw);
    requireCondition(
      !parsed.success || parsed.data.manifest.sdkMajor === 2,
      400,
      'SDK_VERSION',
      '请上传 SDK 2 的 HTML 玩法包',
    );
    return storePackage(client, id, raw);
  });
}
export async function listPackages(actor: Actor, id: string, offset = 0, limit = 50) {
  const project = await database().query('SELECT id FROM projects WHERE owner_id=$1 AND id=$2', [
    actor.id,
    id,
  ]);
  requireCondition(project.rowCount, 404, 'NOT_FOUND', '项目不可用');
  const { rows } = await database().query(
    "SELECT digest,source->'manifest' manifest FROM interaction_packages WHERE project_id=$1 ORDER BY created_at, digest OFFSET $2 LIMIT $3",
    [id, offset, limit + 1],
  );
  return { items: rows.slice(0, limit), nextOffset: rows.length > limit ? offset + limit : null };
}
function verified(row: { source: ComponentPackage } | undefined, digest: string) {
  requireCondition(row, 404, 'PACKAGE_NOT_FOUND', '找不到可用的组件版本');
  const result = checkPackage(row.source);
  requireCondition(result.digest === digest, 409, 'PACKAGE_DIGEST', '组件校验失败');
  return result.pkg;
}
export async function privatePackage(actor: Actor, id: string, digest: string) {
  const { rows } = await database().query(
    'SELECT source FROM interaction_packages i JOIN projects p ON p.id=i.project_id WHERE p.owner_id=$1 AND i.project_id=$2 AND digest=$3',
    [actor.id, id, digest],
  );
  return verified(rows[0], digest);
}
export async function publicPackage(
  version: string,
  digest: string,
  scope: 'offline' | 'publish' = 'publish',
) {
  requireCondition(componentEnabled(scope), 403, 'COMPONENT_DISABLED', '此环境未启用该组件能力');
  const { rows } = await database().query(
    `SELECT i.source FROM published_interaction_packages x JOIN interaction_packages i USING(project_id,digest)
 JOIN published_versions v ON x.version_id=v.id AND x.project_id=v.project_id JOIN publish_builds b ON b.version_id=v.id
 WHERE v.id=$1 AND x.digest=$2 AND v.status='ready' AND b.status='succeeded' AND b.share_scope='unlisted'`,
    [version, digest],
  );
  return verified(rows[0], digest);
}
export async function packageClosure(client: Pick<PoolClient, 'query'>, projectId: string, nodes: AppNode[]) {
  const pkgs = new Map<string, ComponentPackage>();
  for (const n of nodes)
    for (const t of n.data.timeline?.tracks ?? [])
      for (const c of t.clips) {
        if (c.type !== 'button' || c.activity?.version !== 2 || c.activity.kind !== 'component') continue;
        const { digest, manifest } = c.activity;
        if (!pkgs.has(digest)) {
          const { rows } = await client.query(
            'SELECT source FROM interaction_packages WHERE project_id=$1 AND digest=$2',
            [projectId, digest],
          );
          pkgs.set(digest, verified(rows[0], digest));
        }
        requireCondition(
          canonical(pkgs.get(digest)!.manifest) === canonical(manifest),
          409,
          'MANIFEST_MISMATCH',
          n.id + ' / ' + c.id + ' 组件声明与原包不符',
        );
      }
  return pkgs;
}
export function unpackPackages(entries: Map<string, Uint8Array>) {
  const packages = new Map<string, ComponentPackage>();
  for (const [name, bytes] of entries) {
    if (!name.startsWith('components/')) continue;
    const digest = name.slice(11, -5);
    requireCondition(
      digestSchema.safeParse(digest).success && name === 'components/' + digest + '.json',
      400,
      'PACKAGE_PATH',
      '组件路径不合法',
    );
    let raw: unknown;
    try {
      raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      throw new AppError(400, 'INVALID_PACKAGE', '组件包无法解析');
    }
    const checked = checkPackage(raw);
    requireCondition(digest === checked.digest, 400, 'PACKAGE_DIGEST', '导入组件与原摘要不符');
    packages.set(digest, checked.pkg);
  }
  return packages;
}

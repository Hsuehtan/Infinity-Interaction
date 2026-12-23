import { code } from './gameplay-vm-bundle';
import { compileSource, componentView } from '../shared/component-source';
import type { ComponentActivity, ComponentPackage } from '../shared/component';
import { checkPackage } from '../server/interaction-packages';
import { canonical } from '../shared/component-digest';
import { createHash } from 'node:crypto';

export function convertPackage(pkg: ComponentPackage, activity: ComponentActivity) {
  const { manifest: m } = pkg;
  if (m.sdkMajor !== 1 || checkPackage(pkg).digest !== activity.digest) throw Error('SOURCE_MISMATCH');

  const routes = activity.exits.map(({ id, when }) => (when ? { id, when } : { id }));
  const payload = canonical({
    manifest: m,
    routes,
    view: componentView(pkg),
    program: JSON.parse(JSON.stringify(compileSource(pkg))),
  });
  const tag = createHash('sha256').update(payload).update(code).digest('hex');
  const html =
    '<!doctype html><html lang="zh-CN"><style>body{margin:0;display:flex;flex-direction:column;height:100vh;color:white;background:#151820;font:14px sans-serif}canvas{min-height:0;width:100%;flex:1;touch-action:none}footer,header{display:flex;justify-content:center;gap:6px;flex-wrap:wrap}button{font:inherit;padding:6px}output{position:absolute;top:4%;align-self:center;background:#181818be;pointer-events:none}</style><body><header></header><canvas tabindex="0" aria-label="互动区域"></canvas><output></output><footer></footer><script type="application/json" id="source">' +
    payload.replaceAll('<', '\\u003c') +
    '</script><script src="game.js"></script></body></html>';
  const converted = checkPackage({
    manifest: {
      packageKey: 'converted-' + tag,
      packageVersion: m.packageVersion,
      sdkMajor: 2,
      entry: 'index.html',
      presentation: 'region',
      capabilities: ['media.time', 'layout'],
      modes: m.modes,
      input: m.input,
      params: m.params,
      resources: m.resources,
      outputs: m.outputs,
      ...(m.inputs ? { inputs: m.inputs } : {}),
      ...(m.review ? { review: m.review } : {}),
      exits: routes.map((r) => r.id),
    },
    files: [
      { path: 'index.html', content: html },
      { path: 'game.js', content: code },
    ],
  });
  return converted;
}

import type { AppNode } from '../app/_types';
import { componentActivitySchema } from '../shared/component';
import { packageClosure, storePackage } from './interaction-packages';
import type { PoolClient } from 'pg';

export async function upgradePackages(
  client: Pick<PoolClient, 'query'>,
  projectId: string,
  nodes: AppNode[],
) {
  const mapping = [];
  const originals = new Map<string, ComponentActivity>();
  for (const n of nodes)
    for (const t of n.data.timeline?.tracks ?? [])
      for (const c of t.clips)
        if (c.type === 'button' && c.activity?.version === 2 && c.activity.kind === 'component')
          originals.set(c.activity.record, c.activity);
  const sources = await packageClosure(client, projectId, nodes);
  for (const n of nodes)
    for (const t of n.data.timeline?.tracks ?? [])
      for (const c of t.clips) {
        if (
          c.type !== 'button' ||
          c.activity?.version !== 2 ||
          c.activity.kind !== 'component' ||
          c.activity.manifest.sdkMajor !== 1
        )
          continue;
        const a = c.activity;
        const origin = a.reviewOf ? originals.get(a.reviewOf) : a;
        if (!origin || origin.digest !== a.digest || origin.reviewOf) throw Error('REVIEW_SOURCE_MISMATCH');
        const { pkg, digest } = convertPackage(sources.get(a.digest)!, origin);
        const next = {
          ...a,
          manifest: pkg.manifest,
          digest,
          exits: a.exits.map((e) => {
            const result = { ...e };
            delete result.when;
            return result;
          }),
        };
        componentActivitySchema.parse(next);
        await storePackage(client, projectId, pkg, digest);
        mapping.push({ scene: n.id, clip: c.id, original: a.digest, digest });
        c.activity = next;
      }
  if (mapping.length) await packageClosure(client, projectId, nodes);
  return mapping;
}

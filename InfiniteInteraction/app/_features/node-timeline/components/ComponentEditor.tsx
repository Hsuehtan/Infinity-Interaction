'use client';
import React, { useEffect, useState, useRef } from 'react';
import type { TimelineInteractionClip, AppEdge, AppNode, OpenFMVAsset } from '../../../_types';
import { useProjectSessionStore } from '../../project-session/store';
import { createInteractionClip } from '../schema';
import {
  componentInstance,
  componentActivitySchema,
  type ComponentActivity,
  type ComponentManifest,
  type ComponentPackage,
} from '@/shared/component';
import { activityRoutes } from '@/shared/activity';
type Entry = { digest: string; manifest: ComponentManifest };
type Props = { clip: TimelineInteractionClip; onChange: (clip: TimelineInteractionClip) => void };
const titles: Record<string, string> = {
  'garden-channel': '给苗圃引水',
  balance: '调平展台',
  starter: '起步示例',
};
const title = (m: ComponentManifest) => titles[m.packageKey] ?? m.packageKey;
async function request(url: string, body?: unknown) {
  const response = await fetch(
    url,
    body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : { cache: 'no-store' },
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '组件暂不可用');
  return data;
}
function useLibrary() {
  const id = useProjectSessionStore((s) => s.projectId);
  const base = id ? '/api/projects/' + id + '/components' : '';
  const [items, list] = useState<Entry[]>([]),
    [error, fail] = useState(''),
    [rev, refresh] = useState(0);
  useEffect(() => {
    if (!base) return;
    let live = true;
    async function read() {
      let offset: number | null = 0;
      const entries: Entry[] = [];
      while (live && offset !== null) {
        const page = await request(base + '?offset=' + offset);
        entries.push(...page.items);
        offset = page.nextOffset;
      }
      if (live) list(entries);
    }
    read().catch((e) => {
      if (live) fail(e.message);
    });
    const reload = () => refresh((n) => n + 1);
    window.addEventListener('ii-package', reload);
    return () => {
      live = false;
      window.removeEventListener('ii-package', reload);
    };
  }, [base, rev]);
  return { base, items, error, fail };
}
export function ComponentLibrary({
  time,
  duration,
  add,
}: {
  time: number;
  duration: number;
  add: (clip: TimelineInteractionClip) => void;
}) {
  const { base, items, error, fail } = useLibrary();
  const [source, show] = useState<ComponentPackage>(),
    [busy, setBusy] = useState(false);
  async function upload(read: () => Promise<unknown>) {
    try {
      setBusy(true);
      fail('');
      await request(base, await read());
      window.dispatchEvent(new Event('ii-package'));
    } catch (e) {
      fail(e instanceof Error ? e.message : '导入失败');
    } finally {
      setBusy(false);
    }
  }
  function insert({ manifest: m, digest }: Entry) {
    const clip = createInteractionClip('button', time, duration);
    const a = componentInstance(m, digest, crypto.randomUUID());
    add({
      ...clip,
      rect: { x: 0, y: 0, width: 1, height: 1 },
      label: title(m),
      name: title(m),
      pauseOnShow: a.mode === 'paused',
      activity: a,
    });
  }
  if (!base) return null;
  return (
    <details className="ic-editor rounded-lg border border-white/15 p-2">
      <summary>自定义组件 · {items.length}</summary>
      <p>导入 SDK 导出的 JSON 包，选中时只显示静态区域。</p>
      <label>
        导入组件
        <input
          disabled={busy}
          type="file"
          accept=".json"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file)
              void upload(async () => {
                if (file.size > 32 * 1024 * 1024) throw Error('包文件过大');
                return JSON.parse(await file.text());
              });
          }}
        />
      </label>
      <button
        disabled={busy}
        onClick={() =>
          upload(async () => (await import('../../../../component-sdk/examples/channel.json')).default)
        }
      >
        复制引水渠示例
      </button>
      <button
        disabled={busy}
        onClick={() =>
          upload(async () => (await import('../../../../component-sdk/examples/balance.json')).default)
        }
      >
        复制配重示例
      </button>
      {error && <p role="alert">{error}</p>}
      {items.map((e) => (
        <details key={e.digest} open>
          <summary>
            {title(e.manifest)} · {e.manifest.packageVersion}
          </summary>
          <button onClick={() => insert(e)}>插入播放头</button>
          <button
            onClick={() =>
              request(base + '/' + e.digest)
                .then(show)
                .catch((e) => fail(e.message))
            }
          >
            查看源码
          </button>
          <a download={e.manifest.packageKey + '.json'} href={base + '/' + e.digest}>
            下载包
          </a>
          {source?.manifest.packageKey === e.manifest.packageKey &&
            source?.manifest.packageVersion === e.manifest.packageVersion && (
              <>
                <button onClick={() => show(undefined)}>收起</button>
                {source?.files.map((f) => (
                  <details key={f.path}>
                    <summary>{f.path}</summary>
                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all">{f.content}</pre>
                  </details>
                ))}
              </>
            )}
        </details>
      ))}
    </details>
  );
}
export function ComponentArea({ clip, onChange }: Props) {
  const anchor = useRef<{ x: number; y: number; resize: boolean } | null>(null),
    [preview, move] = useState<typeof clip.rect>();
  const r = preview ?? clip.rect;
  return (
    <button
      className="ic-zone"
      style={{
        left: r.x * 100 + '%',
        top: r.y * 100 + '%',
        width: r.width * 100 + '%',
        height: r.height * 100 + '%',
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        anchor.current = { x: e.clientX, y: e.clientY, resize: e.target !== e.currentTarget };
      }}
      onPointerMove={(e) => {
        const start = anchor.current;
        if (!start) return;
        const box = e.currentTarget.parentElement!.getBoundingClientRect(),
          { x, y, width, height } = clip.rect;
        const dx = (e.clientX - start.x) / box.width,
          dy = (e.clientY - start.y) / box.height;
        move(
          start.resize
            ? {
                x,
                y,
                width: Math.min(1 - x, Math.max(0.1, width + dx)),
                height: Math.min(1 - y, Math.max(0.1, height + dy)),
              }
            : {
                width,
                height,
                x: Math.min(1 - width, Math.max(0, x + dx)),
                y: Math.min(1 - height, Math.max(0, y + dy)),
              },
        );
      }}
      onPointerCancel={() => {
        anchor.current = null;
        move(undefined);
      }}
      onPointerUp={() => {
        if (preview) onChange({ ...clip, rect: preview });
        anchor.current = null;
        move(undefined);
      }}
    >
      {clip.label} · 静态区域<span className="absolute right-0 bottom-0 cursor-nwse-resize p-3">↘</span>
    </button>
  );
}
type Route = ComponentActivity['exits'][number];
export function ComponentEditor({
  clip,
  onChange,
  nodes,
  edges,
  nodeId,
  assets,
  connect,
  activity: a,
}: Props & {
  activity: ComponentActivity;
  nodes: AppNode[];
  edges: AppEdge[];
  nodeId: string;
  assets: OpenFMVAsset[];
  connect: (id: string, target: string | null) => void;
}) {
  const { base, items, error, fail } = useLibrary();
  const [upgrade, compare] = useState<{ entry: Entry; files: string[] }>();
  const m = a.manifest;
  const records = nodes.flatMap(
    (n) =>
      n.data.timeline?.tracks.flatMap((t) =>
        t.clips.flatMap((c) =>
          c.type === 'button' &&
          c.activity?.version === 2 &&
          c.activity.kind === 'component' &&
          c.id !== clip.id &&
          !c.activity.reviewOf
            ? [{ a: c.activity, label: n.data.title + ' · ' + c.label }]
            : [],
        ),
      ) ?? [],
  );
  function patch(fields: Partial<ComponentActivity>) {
    const result = componentActivitySchema.safeParse({ ...a, ...fields });
    if (!result.success) {
      fail(result.error.issues.map((i) => i.path.join('.') + ' ' + i.message).join(' / '));
      return;
    }
    fail('');
    if (JSON.stringify(result.data) === JSON.stringify(a)) return;
    onChange({ ...clip, activity: result.data, pauseOnShow: result.data.mode === 'paused' });
  }
  function change(r: Route, v: Partial<Route>) {
    if (r === a.cancel) patch({ cancel: { ...r, ...v } });
    else if (r === a.escape) patch({ escape: { ...r, ...v } });
    else if (r === a.timeout) patch({ timeout: { ...r, ...v } });
    else patch({ exits: a.exits.map((x) => (x === r ? { ...r, ...v } : x)) });
  }
  async function diff(entry: Entry) {
    const [old, next]: ComponentPackage[] = await Promise.all(
      [a.digest, entry.digest].map((k) => request(base + '/' + k)),
    );
    const files = [...new Set([...old.files, ...next.files].map((f) => f.path))].filter(
      (path) =>
        old.files.find((f) => f.path === path)?.content !== next.files.find((f) => f.path === path)?.content,
    );
    compare({ entry, files });
  }
  const keys = Object.keys(m.outputs);
  const condition = (field: string) => {
    const s = m.outputs[field];
    return { field, equals: s.type === 'enum' ? s.values[0] : s.type === 'boolean' ? true : s.min };
  };
  return (
    <section className="ic-editor">
      <h3>
        {title(m)} · {m.packageVersion}
      </h3>
      {error && <p role="alert">{error}</p>}
      <label>
        组件版本
        <select
          value={a.digest}
          onChange={(e) => {
            const entry = items.find((x) => x.digest === e.target.value);
            if (entry) diff(entry).catch((e) => fail(e.message));
          }}
        >
          {items
            .filter((x) => x.manifest.packageKey === m.packageKey)
            .map((x) => (
              <option key={x.digest} value={x.digest}>
                {x.manifest.packageVersion} · {x.digest.slice(0, 8)}
              </option>
            ))}
        </select>
      </label>
      {upgrade && (
        <details open>
          <summary>仅切换当前实例至 {upgrade.entry.manifest.packageVersion}</summary>
          <p>变化文件 {upgrade.files.join('、') || '无'}</p>
          <pre className="max-h-48 overflow-auto">{JSON.stringify(upgrade.entry.manifest, null, 2)}</pre>
          <button
            onClick={() => {
              const { manifest, digest } = upgrade.entry;
              const initial = componentInstance(manifest, digest, a.record);
              patch({
                manifest,
                digest,
                params: Object.fromEntries(
                  Object.entries(initial.params).map(([k, v]) => [k, a.params[k] ?? v]),
                ),
                resources: Object.fromEntries(
                  Object.entries(a.resources).filter(([k]) => manifest.resources[k]),
                ),
              });
              compare(undefined);
            }}
          >
            应用版本
          </button>
          <button onClick={() => compare(undefined)}>取消</button>
        </details>
      )}
      <label>
        播放方式
        <select
          value={a.mode}
          onChange={(e) => {
            const mode = e.target.value as ComponentActivity['mode'];
            patch({
              mode,
              timeout: mode === 'playing' ? { id: 'timeout', name: '超时', resume: true } : undefined,
            });
          }}
        >
          {m.modes.map((mode) => (
            <option key={mode} value={mode}>
              {mode === 'playing' ? '持续播放' : '停帧'}
            </option>
          ))}
        </select>
      </label>
      {m.review && (
        <label>
          展示方式
          <select value={a.reviewOf ?? ''} onChange={(e) => patch({ reviewOf: e.target.value || undefined })}>
            <option value="">玩家操作</option>
            {records
              .filter((r) => r.a.digest === a.digest)
              .map((r) => (
                <option key={r.a.record} value={r.a.record}>
                  只读回看 · {r.label}
                </option>
              ))}
          </select>
        </label>
      )}
      <label>
        画面层级
        <select value={a.layer ?? 0} onChange={(e) => patch({ layer: Number(e.target.value) })}>
          {Array.from({ length: 9 }, (_, i) => (
            <option key={i} value={i}>
              {i + 1}
            </option>
          ))}
        </select>
      </label>
      <h3>实例参数</h3>
      {Object.entries(m.params).map(([k, p]) => (
        <label key={k}>
          {p.label ?? k}
          <input
            key={String(a.params[k])}
            type={p.type === 'label' ? 'text' : 'number'}
            defaultValue={a.params[k]}
            onBlur={(e) =>
              patch({
                params: { ...a.params, [k]: p.type === 'label' ? e.target.value : e.target.valueAsNumber },
              })
            }
          />
        </label>
      ))}
      {Object.entries(m.resources).map(([k, r]) => (
        <label key={k}>
          {r.label ?? k} · {r.type === 'audio' ? '音效' : '图片'}
          {r.required ? ' *' : ''}
          <select
            value={a.resources[k]?.assetId ?? ''}
            onChange={(e) => {
              const resources = { ...a.resources };
              if (e.target.value) resources[k] = { assetId: e.target.value };
              else delete resources[k];
              patch({ resources });
            }}
          >
            <option value="">未绑定</option>
            {assets
              .filter((s) => s.type === r.type)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
        </label>
      ))}
      {Object.keys(m.inputs ?? {}).map((k) => (
        <label key={k}>
          读取 · {k}
          <select
            value={JSON.stringify([a.inputs[k]?.record, a.inputs[k]?.field])}
            onChange={(e) => {
              const [record, field] = JSON.parse(e.target.value);
              patch({
                inputs: {
                  ...a.inputs,
                  [k]: {
                    record,
                    field,
                    empty:
                      a.inputs[k]?.empty ??
                      (m.inputs![k].type === 'boolean'
                        ? false
                        : m.inputs![k].type === 'number'
                          ? (m.inputs![k] as { min: number }).min
                          : (m.inputs![k] as { values: string[] }).values[0]),
                  },
                },
              });
            }}
          >
            <option disabled value="[null,null]">
              未绑定
            </option>
            {records.flatMap((r) =>
              Object.keys(r.a.manifest.outputs).map((f) => (
                <option key={r.a.record + f} value={JSON.stringify([r.a.record, f])}>
                  {r.label} · {f}
                </option>
              )),
            )}
          </select>
        </label>
      ))}
      {Object.entries(a.inputs).map(([k, b]) => {
        const spec = m.inputs![k];
        const update = (empty: string | number | boolean) =>
          patch({ inputs: { ...a.inputs, [k]: { ...b, empty } } });
        return (
          <label key={k}>
            {k} · 暂无记录时
            {spec.type === 'number' ? (
              <input
                type="number"
                step="any"
                min={spec.min}
                max={spec.max}
                defaultValue={Number(b.empty)}
                onBlur={(e) => update(e.target.valueAsNumber)}
              />
            ) : (
              <select
                value={String(b.empty)}
                onChange={(e) => update(spec.type === 'boolean' ? e.target.value === 'true' : e.target.value)}
              >
                {(spec.type === 'boolean' ? ['true', 'false'] : spec.values).map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            )}
          </label>
        );
      })}
      <label>
        关联底片
        <select
          value={clip.relatedMediaClipId ?? ''}
          onChange={(e) =>
            onChange({ ...clip, relatedMediaClipId: e.target.value || undefined, reviewRequired: undefined })
          }
        >
          <option value="">未关联</option>
          {nodes
            .find((n) => n.id === nodeId)
            ?.data.timeline?.tracks.flatMap((t) =>
              t.clips
                .filter((c) => c.type === 'video' || c.type === 'image')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                )),
            )}
        </select>
      </label>
      {clip.reviewRequired && (
        <button onClick={() => onChange({ ...clip, reviewRequired: undefined })}>已复核画面位置与时机</button>
      )}
      <h3>剧情出口</h3>
      {activityRoutes(a).map((r) => {
        const id = 'activity:' + clip.id + ':' + r.id;
        return (
          <details key={r.id} open>
            <summary>
              {r === a.timeout
                ? '超时'
                : r === a.cancel
                  ? '取消'
                  : r === a.escape
                    ? '常驻退出'
                    : r.when
                      ? '条件出口'
                      : '默认出口'}
            </summary>
            <label>
              名称
              <input key={r.name} defaultValue={r.name} onBlur={(e) => change(r, { name: e.target.value })} />
            </label>
            {r.when && (
              <>
                <select
                  aria-label="判定字段"
                  value={r.when.field}
                  onChange={(e) => change(r, { when: condition(e.target.value) })}
                >
                  {keys.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                {m.outputs[r.when.field].type === 'number' ? (
                  <input
                    type="number"
                    aria-label="结果值"
                    defaultValue={Number(r.when.equals)}
                    onBlur={(e) => change(r, { when: { ...r.when!, equals: e.target.valueAsNumber } })}
                  />
                ) : (
                  <select
                    aria-label="结果值"
                    value={String(r.when.equals)}
                    onChange={(e) =>
                      change(r, {
                        when: {
                          ...r.when!,
                          equals:
                            m.outputs[r.when!.field].type === 'boolean'
                              ? e.target.value === 'true'
                              : e.target.value,
                        },
                      })
                    }
                  >
                    {(m.outputs[r.when.field].type === 'enum'
                      ? (m.outputs[r.when.field] as { values: string[] }).values
                      : ['true', 'false']
                    ).map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                )}
                <button onClick={() => patch({ exits: a.exits.filter((x) => x !== r) })}>移除条件</button>
              </>
            )}
            <select
              aria-label="去向"
              value={
                r.resume
                  ? 'resume'
                  : (edges.find((e) => e.source === nodeId && e.sourceHandle === id)?.target ?? '')
              }
              onChange={(e) => {
                if (r.resume || e.target.value === 'resume')
                  change(r, { resume: e.target.value === 'resume' });
                else connect(id, e.target.value || null);
              }}
            >
              {r !== a.escape && <option value="resume">原片续播</option>}
              <option value="">待连接</option>
              {!r.resume &&
                nodes
                  .filter((n) => n.id !== nodeId)
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.data.title}
                    </option>
                  ))}
            </select>
          </details>
        );
      })}
      {keys.length > 0 && (
        <button
          onClick={() =>
            patch({
              exits: [
                ...a.exits.slice(0, -1),
                { id: crypto.randomUUID(), name: '结果', when: condition(keys[0]) },
                a.exits.at(-1)!,
              ],
            })
          }
        >
          ＋ 条件出口
        </button>
      )}
      {!a.cancel && (
        <button onClick={() => patch({ cancel: { id: 'cancel', name: '取消', resume: true } })}>
          ＋ 取消
        </button>
      )}
      {!a.escape && (
        <button onClick={() => patch({ escape: { id: 'exit', name: '退出' } })}>＋ 常驻退出</button>
      )}
      <label>
        一次性里程碑
        <input
          defaultValue={a.milestone ?? ''}
          onBlur={(e) => patch({ milestone: e.target.value || undefined })}
        />
      </label>
    </section>
  );
}

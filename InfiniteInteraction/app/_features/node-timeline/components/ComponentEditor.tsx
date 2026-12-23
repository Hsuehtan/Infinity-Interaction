'use client';
import { sceneDestination } from './sceneDestination';
import React, { useEffect, useState, useRef } from 'react';
import type { TimelineInteractionClip, AppEdge, AppNode, OpenFMVAsset } from '../../../_types';
import { useProjectSessionStore } from '../../project-session/store';
import { makeActivity } from '../activity-factory';
import {
  accepts,
  componentInstance,
  componentActivitySchema,
  type ComponentActivity,
  type ComponentManifest,
  type ComponentPackage,
} from '@/shared/component';
import { activityRoutes, activityReferences, nativeOutput } from '@/shared/activity';
import { componentPackageSchema } from '@/shared/component';
import { canonical, packageText } from '@/shared/component-digest';
import * as Dialog from '@/app/_components/ui/dialog';
import { ComponentStage } from '@/app/_components/player/ComponentStage';

type Output = ComponentManifest['outputs'][string];
function matchesInput(input: Output, output: Output | undefined) {
  if (!output || input.type !== output.type) return false;
  if (input.type === 'text' && output.type === 'text') return output.maxLength <= input.maxLength;
  if (input.type === 'number' && output.type === 'number')
    return output.min >= input.min && output.max <= input.max;
  if (input.type === 'enum' && output.type === 'enum')
    return output.values.every((v) => input.values.includes(v));
  return true;
}

function Trial({
  base,
  entry,
  assets,
  close,
}: {
  base: string;
  entry: Entry;
  assets: OpenFMVAsset[];
  close: () => void;
}) {
  const m = entry.manifest;
  const [values, setValues] = useState(() => componentInstance(m, entry.digest, 'test').params);
  const [selected, select] = useState<Record<string, string>>({});
  const [running, run] = useState(!Object.keys(m.params).length && !Object.keys(m.resources).length);
  const resources: Record<string, string> = {};
  const missing: string[] = [];
  for (const [key, r] of Object.entries(m.resources)) {
    const asset = assets.find((x) => x.type === r.type && x.id === selected[key]);
    if (asset)
      resources[key] =
        base.replace(/\/components$/, '') + '/assets/' + encodeURIComponent(asset.id) + '/content';
    else if (r.required || selected[key]) missing.push(r.label ?? key);
  }
  const invalid = Object.entries(m.params).find(
    ([k, p]) =>
      p.type !== 'label' &&
      (typeof values[k] !== 'number' ||
        !Number.isFinite(values[k]) ||
        Number(values[k]) < p.min ||
        Number(values[k]) > p.max ||
        (p.type === 'integer' && !Number.isInteger(values[k]))),
  );
  const problem = missing.length
    ? '请选择本项目素材：' + missing.join('、')
    : invalid
      ? '请检查参数：' + (invalid[1].label ?? invalid[0])
      : '';
  const [channel] = useState(() => crypto.randomUUID());
  const [pkg, setPkg] = useState<ComponentPackage>();
  const [result, report] = useState('');
  useEffect(() => {
    if (!running || problem) return;
    const abort = new AbortController();
    async function load() {
      const response = await fetch(base + '/' + entry.digest + '?run=1', {
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(12000)]),
        redirect: 'error',
        credentials: 'same-origin',
      });
      if (!response.ok) throw Error();
      const data = componentPackageSchema.parse(await response.json());
      const digest = Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(packageText(data)))),
        (b) => b.toString(16).padStart(2, '0'),
      ).join('');
      if (
        digest !== entry.digest ||
        canonical(data.manifest) !== canonical(entry.manifest) ||
        data.manifest.sdkMajor !== 2
      )
        throw Error();
      if (!abort.signal.aborted) setPkg(data);
    }
    load().catch(() => {
      if (!abort.signal.aborted) report('无法载入或校验该版本，请重试。');
    });
    return () => abort.abort();
  }, [base, entry.digest, entry.manifest, running, problem]);
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay />
        <Dialog.Content style={{ width: 'min(920px,96vw)', maxHeight: '92dvh', overflowY: 'auto' }}>
          <Dialog.Title>独立试玩 · {title(entry.manifest)}</Dialog.Title>
          <Dialog.Description>只使用本次选择的素材与参数，不读取剧情记录，不保存到作品。</Dialog.Description>
          {!running || problem ? (
            <div className="ic-editor">
              {Object.entries(m.params).map(([k, p]) => (
                <label key={k}>
                  {p.label ?? k}
                  <input
                    type={p.type === 'label' ? 'text' : 'number'}
                    maxLength={500}
                    {...(p.type === 'label'
                      ? {}
                      : { min: p.min, max: p.max, step: p.type === 'integer' ? 1 : 'any' })}
                    defaultValue={values[k]}
                    onChange={(e) =>
                      setValues({
                        ...values,
                        [k]: p.type === 'label' ? e.target.value : e.target.valueAsNumber,
                      })
                    }
                  />
                </label>
              ))}
              {Object.entries(m.resources).map(([k, r]) => (
                <label key={k}>
                  {r.label ?? k} · {r.type === 'image' ? '图片' : '音频'}
                  {r.required ? '（必需）' : ''}
                  <select
                    value={selected[k] ?? ''}
                    onChange={(e) => select({ ...selected, [k]: e.target.value })}
                  >
                    <option value="">未绑定</option>
                    {assets
                      .filter((x) => x.type === r.type)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                  </select>
                </label>
              ))}
              {problem && <p role="alert">{problem}</p>}
              <button type="button" disabled={!!problem} onClick={() => run(true)}>
                开始试玩
              </button>
            </div>
          ) : result ? (
            <p role="status">{result}</p>
          ) : pkg ? (
            <div className="relative aspect-video overflow-hidden bg-black">
              <ComponentStage
                channel={channel}
                pkg={pkg}
                params={values}
                resources={resources}
                inputs={{}}
                onSubmit={(_, __, exit) => report('试玩结果 · ' + exit)}
                onExit={close}
                onCancel={close}
              />
            </div>
          ) : (
            <p>正在校验玩法包…</p>
          )}
          <button type="button" onClick={close}>
            关闭试玩
          </button>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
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
function useLibrary(enabled = true) {
  const id = useProjectSessionStore((s) => s.projectId);
  const base = enabled && id ? '/api/projects/' + id + '/components' : '';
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
  assets = [],
  time,
  duration,
  add,
}: {
  assets?: OpenFMVAsset[];
  time: number;
  duration: number;
  add: (clip: TimelineInteractionClip) => void;
}) {
  const { base, items, error, fail } = useLibrary();
  const [source, show] = useState<ComponentPackage>(),
    [busy, setBusy] = useState(false);
  const [trial, setTrial] = useState<Entry>();
  const [file, selectFile] = useState<File>();
  const [packageKey, setKey] = useState('');
  const [version, setVersion] = useState('1.0.0');
  const [selector, bind] = useState('');
  const [exit, setExit] = useState('done');
  const [notice, report] = useState('');
  const html = file && /\.html?$/i.test(file.name);
  async function upload() {
    if (!file || busy) return;
    try {
      setBusy(true);
      fail('');
      report('');
      const { readWebFile } = await import('@/shared/web-package');
      const pkg = await readWebFile(file, {
        packageKey: packageKey.trim(),
        packageVersion: version.trim(),
        selector,
        exit,
      });
      await request(base, pkg);
      window.dispatchEvent(new Event('ii-package'));
      report(pkg.manifest.packageKey + ' 已入库，选择「插入播放头」开始使用。');
      selectFile(undefined);
    } catch (e) {
      fail(e instanceof Error ? e.message : '导入失败');
    } finally {
      setBusy(false);
    }
  }
  function insert({ manifest: m, digest }: Entry) {
    const clip = makeActivity('click', time, duration);
    const a = componentInstance(m, digest, crypto.randomUUID());
    add({
      ...clip,
      rect:
        m.presentation === 'region'
          ? { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }
          : { x: 0, y: 0, width: 1, height: 1 },
      label: title(m),
      name: title(m),
      pauseOnShow: a.mode === 'paused',
      activity: a,
    });
  }
  if (!base) return null;
  return (
    <section className="ic-editor scene-web-library">
      <h3>Web 玩法包</h3>
      <p>导入 HTML 或 SDK 2 包。只在试玩时运行网页。</p>
      <label>
        选择文件
        <input
          disabled={busy}
          type="file"
          accept=".html,.htm,.zip,.json"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            if (!picked) return;
            e.target.value = '';
            selectFile(picked);
            fail('');
            report('');
            setKey(
              picked.name
                .replace(/\.[^.]+$/, '')
                .replace(/[^A-Za-z0-9_-]/g, '')
                .slice(0, 90) || 'web-' + crypto.randomUUID().slice(0, 8),
            );
            setVersion('1.0.0');
            bind('');
            setExit('done');
          }}
        />
      </label>
      {file && (
        <>
          <strong>{file.name}</strong>
          {html && (
            <>
              <label>
                包标识
                <input value={packageKey} onChange={(e) => setKey(e.target.value)} />
              </label>
              <label>
                版本
                <input value={version} onChange={(e) => setVersion(e.target.value)} />
              </label>
              <label>
                完成按钮 ID
                <input placeholder="#finish" value={selector} onChange={(e) => bind(e.target.value)} />
              </label>
              <p>网页自行调用 ii.submit 时可留空。</p>
              <label>
                结果名称
                <input value={exit} onChange={(e) => setExit(e.target.value)} />
              </label>
            </>
          )}
          <button disabled={busy} onClick={() => void upload()}>
            {busy ? '检查中…' : '检查并导入'}
          </button>
          <button disabled={busy} onClick={() => selectFile(undefined)}>
            取消
          </button>
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {trial && (
        <Trial
          key={base + trial.digest}
          assets={assets}
          base={base}
          entry={trial}
          close={() => setTrial(undefined)}
        />
      )}
      {items.map((e) => (
        <details key={e.digest} open>
          <summary>
            {title(e.manifest)} · {e.manifest.packageVersion}
          </summary>
          {e.manifest.sdkMajor === 2 && (
            <button type="button" onClick={() => setTrial(e)}>
              独立试玩
            </button>
          )}
          {e.manifest.sdkMajor === 2 ? (
            <button onClick={() => insert(e)}>插入播放头</button>
          ) : (
            <p>旧版包仅供取回源码，请更新为 SDK 2。</p>
          )}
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
    </section>
  );
}
export function ComponentArea({ clip, onChange }: Props) {
  const anchor = useRef<{ x: number; y: number; resize: boolean } | null>(null),
    [preview, move] = useState<typeof clip.rect>();
  const a = clip.activity;
  if (a?.version === 2 && a.kind === 'component' && a.manifest.sdkMajor === 1)
    return (
      <span className="pointer-events-none absolute inset-x-0 top-0 text-white">旧版玩法 · 仅供查看</span>
    );
  const fullscreen = a?.version === 2 && a.kind === 'component' && a.manifest.presentation === 'fullscreen';
  if (fullscreen)
    return (
      <div className="pointer-events-none absolute inset-0 border border-white/40 p-2 text-sm text-white">
        <span className="rounded bg-black/60 p-1">{clip.label} · 独立全画幅</span>
      </div>
    );
  const r = preview ?? clip.rect;
  return (
    <button
      className="ic-zone touch-none"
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
        const box = e.currentTarget.offsetParent?.getBoundingClientRect();
        if (!box?.width || !box.height) return;
        const { x, y, width, height } = clip.rect;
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
export function versionPlan(
  a: ComponentActivity,
  entry: Entry,
  edges: AppEdge[],
  nodeId: string,
  clipId: string,
) {
  const { manifest: m, digest } = entry;
  const next = componentInstance(m, digest, a.record);
  const changes: string[] = [],
    blocked: string[] = [];
  const connected = (id: string) =>
    edges.some((e) => e.source === nodeId && e.sourceHandle === 'activity:' + clipId + ':' + id);
  const exits = next.exits.map((r) => a.exits.find((old) => old.id === r.id) ?? r);
  for (const old of a.exits)
    if (!exits.some((e) => e.id === old.id)) {
      if (connected(old.id)) blocked.push('请先解除「' + old.name + '」的场景连线');
      else changes.push('移除未接线结果「' + old.name + '」');
    }
  const mode = m.modes.includes(a.mode) ? a.mode : next.mode;
  if (mode !== a.mode) {
    if (a.timeout && connected(a.timeout.id)) blocked.push('请先解除超时连线');
    changes.push(mode === 'paused' ? '改为停帧并移除超时设置' : '改为持续播放，超时后续播');
  }
  for (const [k, v] of Object.entries(a.params)) {
    const p = m.params[k];
    if (!p) changes.push('移除参数 ' + k);
    else if (
      p.type === 'label'
        ? typeof v === 'string'
        : typeof v === 'number' && v >= p.min && v <= p.max && (p.type !== 'integer' || Number.isInteger(v))
    )
      next.params[k] = v;
    else changes.push('参数 ' + k + ' 恢复为 ' + p.default);
  }
  for (const [k, v] of Object.entries(a.resources)) {
    if (m.resources[k]?.type === a.manifest.resources[k]?.type) next.resources[k] = v;
    else changes.push('解除素材绑定 ' + k);
  }
  for (const [k, r] of Object.entries(m.resources))
    if (r.required && !next.resources[k]) changes.push('需重新选择素材 ' + (r.label ?? k));
  for (const [k, v] of Object.entries(a.inputs)) {
    const input = m.inputs?.[k];
    if (input && input.type === a.manifest.inputs?.[k]?.type && accepts(input, v.empty)) next.inputs[k] = v;
    else blocked.push('请先解除或调整结果引用 ' + k);
  }
  if (a.reviewOf) blocked.push('请先解除回看绑定');
  return {
    changes,
    blocked,
    fields: { ...next, mode, exits, timeout: mode === 'playing' ? (a.timeout ?? next.timeout) : undefined },
  };
}

type Route = ComponentActivity['exits'][number];
export function ComponentEditor({
  panel,
  escapeOwner,
  clip,
  onChange,
  nodes,
  edges,
  nodeId,
  sceneCodes,
  assets,
  connect,
  activity: a,
}: Props & {
  panel?: 'group' | 'rules' | 'escape' | 'leave';
  escapeOwner?: string;
  activity: ComponentActivity;
  nodes: AppNode[];
  edges: AppEdge[];
  nodeId: string;
  sceneCodes?: Map<string, string>;
  assets: OpenFMVAsset[];
  connect: (id: string, target: string | null) => void;
}) {
  const { base, items, error, fail } = useLibrary(!panel);
  const [upgrade, compare] = useState<{ entry: Entry; files: string[]; from: string }>();
  const diffId = useRef(0);
  const plan =
    upgrade && upgrade.from === a.digest ? versionPlan(a, upgrade.entry, edges, nodeId, clip.id) : undefined;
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
      const issue = result.error.issues[0];
      const slot = String(issue.path[1]);
      const param = m.params[slot];
      if (issue.path[0] === 'params' && param && param.type !== 'label') {
        fail(
          `「${param.label ?? slot}」请输入 ${param.min} 到 ${param.max} 之间的${param.type === 'integer' ? '整数' : '数值'}。`,
        );
      } else if (issue.message === 'EXIT_LIMIT') {
        fail('组件最多设置 12 条去向，包含取消、退出和超时。请先移除不需要的分支。');
      } else {
        fail(result.error.issues.map((i) => i.path.join('.') + ' ' + i.message).join(' / '));
      }
      return false;
    }
    if (fields.inputs || fields.manifest || fields.reviewOf) {
      const next = nodes.map((n) =>
        n.id === nodeId && n.data.timeline
          ? {
              ...n,
              data: {
                ...n.data,
                timeline: {
                  ...n.data.timeline,
                  tracks: n.data.timeline.tracks.map((t) => ({
                    ...t,
                    clips: t.clips.map((c) =>
                      c.type === 'button' && c.id === clip.id ? { ...c, activity: result.data } : c,
                    ),
                  })),
                },
              },
            }
          : n,
      );
      const old = activityReferences(nodes);
      const issue = activityReferences(next).find(
        (i) =>
          !old.some(
            (prev) => prev.nodeId === i.nodeId && prev.clipId === i.clipId && prev.message === i.message,
          ),
      );
      if (issue) {
        fail(issue.message);
        return false;
      }
    }
    fail('');
    if (JSON.stringify(result.data) !== JSON.stringify(a))
      onChange({ ...clip, activity: result.data, pauseOnShow: result.data.mode === 'paused' });
    return true;
  }
  function change(r: Route, v: Partial<Route>) {
    if (r === a.cancel) return patch({ cancel: { ...r, ...v } });
    if (r === a.escape) return patch({ escape: { ...r, ...v } });
    if (r === a.timeout) return patch({ timeout: { ...r, ...v } });
    return patch({ exits: a.exits.map((x) => (x === r ? { ...r, ...v } : x)) });
  }
  async function diff(entry: Entry) {
    const sequence = ++diffId.current;
    compare(undefined);
    fail('');
    if (entry.digest === a.digest) return;
    const [old, next]: ComponentPackage[] = await Promise.all(
      [a.digest, entry.digest].map((k) => request(base + '/' + k)),
    );
    const files = [...new Set([...old.files, ...next.files].map((f) => f.path))].filter(
      (path) =>
        old.files.find((f) => f.path === path)?.content !== next.files.find((f) => f.path === path)?.content,
    );
    if (sequence === diffId.current) compare({ entry, files, from: a.digest });
  }

  const modeField = (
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
  );
  const params = Object.entries(m.params).map(([k, p]) => (
    <label key={k}>
      {p.label ?? k}
      <input
        key={String(a.params[k])}
        type={p.type === 'label' ? 'text' : 'number'}
        min={p.type === 'label' ? undefined : p.min}
        max={p.type === 'label' ? undefined : p.max}
        step={p.type === 'integer' ? 1 : 'any'}
        defaultValue={a.params[k]}
        onBlur={(e) =>
          patch({
            params: { ...a.params, [k]: p.type === 'label' ? e.target.value : e.target.valueAsNumber },
          })
        }
      />
    </label>
  ));
  if (panel === 'group')
    return (
      <section className="ic-editor">
        {a.reviewOf ? (
          <p>只读回看使用已有结果，无需玩家重新完成。</p>
        ) : (
          <>
            <p className="ic-note">
              由「{title(m)}」判定并提交结果。
              {a.mode === 'playing' ? '片段结束仍未提交时走超时去向。' : '画面会停下等待玩家完成。'}
            </p>
            {m.modes.length > 1 && modeField}
            {params}
            {!params.length && m.modes.length === 1 && <p>组件未提供可调整的完成参数。</p>}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </section>
    );
  const leaving = panel === 'escape' || panel === 'leave';
  const visibleRoutes = activityRoutes(a).filter(
    (r) => !panel || leaving === (r === a.cancel || r === a.escape),
  );
  const routeControls = (
    <>
      {visibleRoutes.map((r) => {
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
                    : '结果 · ' + r.id}
            </summary>
            <label>
              名称
              <input key={r.name} defaultValue={r.name} onBlur={(e) => change(r, { name: e.target.value })} />
            </label>
            <select
              aria-label="去向"
              value={
                r.resume
                  ? 'resume'
                  : (edges.find((e) => e.source === nodeId && e.sourceHandle === id)?.target ?? '')
              }
              onChange={(e) => {
                const value = e.target.value;
                if ((r.resume || value === 'resume') && !change(r, { resume: value === 'resume' })) return;
                connect(id, value === 'resume' ? null : value || null);
              }}
            >
              {r !== a.escape && <option value="resume">原片续播</option>}
              <option value="">待连接</option>
              {nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {sceneDestination(nodes, n.id, nodeId, sceneCodes)}
                </option>
              ))}
            </select>
          </details>
        );
      })}
      {panel !== 'rules' && (
        <>
          {a.cancel ? (
            <button onClick={() => patch({ cancel: undefined })}>移除取消按钮</button>
          ) : (
            <button
              onClick={() => patch({ cancel: { id: crypto.randomUUID(), name: '取消', resume: true } })}
            >
              ＋ 添加取消按钮
            </button>
          )}
          {a.escape ? (
            <button onClick={() => patch({ escape: undefined })}>移除常驻退出</button>
          ) : escapeOwner ? (
            <p>请在「{escapeOwner}」修改已有的常驻退出。</p>
          ) : (
            <button onClick={() => patch({ escape: { id: crypto.randomUUID(), name: '退出' } })}>
              ＋ 添加常驻退出
            </button>
          )}
        </>
      )}
    </>
  );
  if (panel)
    return (
      <section className="ic-editor">
        <p className="ic-note">
          {leaving
            ? '取消只在组件操作期间生效。常驻退出在整个场景中可用。'
            : m.sdkMajor === 2
              ? '为网页提交的每种结果选择续播或跳转的场景。'
              : '提交后按顺序检查条件，采用首个符合的去向。其余情况使用「其他结果」。'}
        </p>
        {routeControls}
        {error && <p role="alert">{error}</p>}
      </section>
    );
  return (
    <section className="ic-editor">
      <h3>
        {title(m)} · {m.packageVersion}
      </h3>
      {error && <p role="alert">{error}</p>}
      {m.sdkMajor === 2 && (
        <>
          <p>
            {m.presentation === 'fullscreen'
              ? '独立全画幅'
              : m.presentation === 'region'
                ? '局部区域'
                : '透明叠加'}{' '}
            · {m.exits?.join('、')}
          </p>
          <button
            type="button"
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent('interaction:test', { detail: { nodeId, clipId: clip.id } }),
              )
            }
          >
            试玩此玩法
          </button>
        </>
      )}
      <label>
        组件版本
        <select
          value={plan && upgrade ? upgrade.entry.digest : a.digest}
          onChange={(e) => {
            const entry = items.find((x) => x.digest === e.target.value);
            if (entry) diff(entry).catch((e) => fail(e.message));
          }}
        >
          {items
            .filter((x) => x.manifest.sdkMajor === 2 && x.manifest.packageKey === m.packageKey)
            .map((x) => (
              <option key={x.digest} value={x.digest}>
                {x.manifest.packageVersion} · {x.digest.slice(0, 8)}
              </option>
            ))}
        </select>
      </label>
      {upgrade && plan && (
        <details open>
          <summary>仅切换当前实例至 {upgrade.entry.manifest.packageVersion}</summary>
          <p>变化文件 {upgrade.files.join('、') || '无'}</p>
          {plan?.changes.map((x) => (
            <p key={x}>{x}</p>
          ))}
          {plan?.blocked.map((x) => (
            <p key={x} role="alert">
              {x}
            </p>
          ))}
          <button
            type="button"
            disabled={!!plan?.blocked.length}
            onClick={() => {
              if (!plan || plan.blocked.length || !patch(plan.fields)) return;
              compare(undefined);
            }}
          >
            {plan?.changes.length ? '确认以上变化并应用' : '应用版本'}
          </button>
          <button onClick={() => compare(undefined)}>取消</button>
        </details>
      )}
      {modeField}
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
      {params.length > 0 && <h3>实例参数</h3>}
      {params}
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
              if (!record) {
                const inputs = { ...a.inputs };
                delete inputs[k];
                patch({ inputs });
                return;
              }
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
                          : m.inputs![k].type === 'text'
                            ? ''
                            : (m.inputs![k] as { values: string[] }).values[0]),
                  },
                },
              });
            }}
          >
            <option value="[null,null]">未绑定</option>
            {nodes.flatMap(
              (n) =>
                n.data.timeline?.tracks.flatMap((t) =>
                  t.clips.flatMap((c) =>
                    c.type === 'button' && c.activity?.version === 1
                      ? c.activity.targets
                          .filter(
                            (target) => !target.disabled && matchesInput(m.inputs![k], nativeOutput(target)),
                          )
                          .map((target) => (
                            <option
                              key={c.id + target.id}
                              value={JSON.stringify([c.activity!.record, target.id])}
                            >
                              {n.data.title} · {target.name}
                            </option>
                          ))
                      : [],
                  ),
                ) ?? [],
            )}
            {records.flatMap((r) =>
              Object.keys(r.a.manifest.outputs)
                .filter((f) => matchesInput(m.inputs![k], r.a.manifest.outputs[f]))
                .map((f) => (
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
            {spec.type === 'text' ? (
              <input
                defaultValue={String(b.empty)}
                maxLength={spec.maxLength}
                onBlur={(e) => update(e.target.value)}
              />
            ) : spec.type === 'number' ? (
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
      {m.sdkMajor === 2 && m.presentation !== 'fullscreen' && (
        <details>
          <summary>精确位置 · 画面百分比</summary>
          {(
            [
              ['x', '左侧'],
              ['y', '顶部'],
              ['width', '宽度'],
              ['height', '高度'],
            ] as const
          ).map(([key, name]) => {
            const r = clip.rect;
            const min = key === 'x' || key === 'y' ? 0 : 1;
            const other = { x: r.width, y: r.height, width: r.x, height: r.y }[key];
            const max = Number(((1 - other) * 100).toFixed(5));
            const value = Number((r[key] * 100).toFixed(5));
            return (
              <label key={key}>
                {name}
                <input
                  type="number"
                  step="any"
                  min={min}
                  max={max}
                  key={value}
                  defaultValue={value}
                  onBlur={(e) => {
                    const next = e.currentTarget.valueAsNumber;
                    if (!Number.isFinite(next) || next < min || next > max) {
                      e.currentTarget.value = String(value);
                      return;
                    }
                    if (next !== value)
                      onChange({ ...clip, rect: { ...r, [key]: Math.min(1 - other, next / 100) } });
                  }}
                />
              </label>
            );
          })}
        </details>
      )}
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
      {routeControls}
    </section>
  );
}

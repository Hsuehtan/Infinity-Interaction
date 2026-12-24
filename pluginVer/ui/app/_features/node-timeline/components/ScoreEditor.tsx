'use client';
import React, { useState } from 'react';
import { Select, Input, Checkbox } from '@/app/_components/ui/input';
import { Button } from '@/app/_components/ui/button';
import type { TimelineInteractionClip as Clip } from '@/app/_types';
import {
  achievementActionsSchema,
  evaluateAchievementFormula,
  formatAchievementValue,
  type AchievementDefinition as Definition,
  type AchievementEffect as Effect,
} from '@/shared/achievements';

type Op = '增加' | '减少' | '设为' | '自定义公式';
type Row = { id: string; op: Op; value: string };
function toRow({ achievementId: id, formula }: Effect): Row {
  const m = /^(X[+-])?(-?(?:\d+\.)?\d+)$/.exec(formula);
  if (!m || (m[1] && m[2].startsWith('-'))) return { id, op: '自定义公式', value: formula };
  return { id, op: m[1] === 'X+' ? '增加' : m[1] ? '减少' : '设为', value: m[2] };
}
function effect({ id, op, value }: Row): Effect {
  return { achievementId: id, formula: (op === '增加' ? 'X+' : op === '减少' ? 'X-' : '') + value };
}
function preview(d: Definition, row: Row) {
  try {
    const raw = evaluateAchievementFormula(effect(row).formula, d.initial);
    const limited = Math.max(d.min, Math.min(d.max, raw));
    const result = (Math.sign(limited) * Math.round(Math.abs(limited) * 10000)) / 10000;
    return (
      d.name +
      ' 从初始值 ' +
      formatAchievementValue(d.initial) +
      ' 变为 ' +
      formatAchievementValue(result) +
      (limited !== raw ? '（已达区间边界）' : '')
    );
  } catch {
    return '用初始值无法计算，实际结果取决于操作前的数值。';
  }
}
export function canEditScore(clip: Clip) {
  const a = clip.activity;
  return !!a && !(a.version === 2 && a.kind === 'component' && a.reviewOf);
}
export default function ScoreEditor({
  clip,
  definitions,
  onChange,
  onClose,
  onOpenAchievements,
  option,
  onOption,
}: {
  clip: Clip;
  definitions: Definition[];
  onChange: (next: Clip) => void;
  onClose: () => void;
  onOpenAchievements?: () => void;
  option?: { label: string; effects?: Effect[] };
  onOption?: (effects: Effect[]) => void;
}) {
  const a = clip.activity!;
  const timed = !option && a.version === 2 && a.kind === 'native';
  const success = option ? '操作「' + option.label + '」并完成后' : timed ? '操作成功时' : '完成这段互动后';
  const [rows, setRows] = useState(() => ({
    success: ((option ? option.effects : a.effects) ?? []).map(toRow),
    timeout: (timed ? (clip.achievementActions?.timeout ?? []) : []).map(toRow),
  }));
  const [legacyTimeout, setLegacyTimeout] = useState(() =>
    timed || option ? [] : (clip.achievementActions?.timeout ?? []),
  );
  const component = a.version===2 && a.kind==='component' ? a : undefined;
  const [effectExit,setEffectExit] = useState(component?.effectExit ?? '');
  const [milestone, setMilestone] = useState(a?.milestone);
  const all = [...rows.success, ...rows.timeout];
  const hasSavedEffects = option
    ? !!option.effects?.length
    : !!(
        a.effects?.length ||
        clip.achievementActions?.success?.length ||
        clip.achievementActions?.timeout?.length
      );
  const hasSavedScore = hasSavedEffects || (!option && !!a.milestone);
  // A deleted binding or a changed once-per-game setting still needs an explicit save.
  const needsAchievement =
    !definitions.length && !hasSavedEffects && !all.length && milestone === a.milestone;
  const actions = { success: rows.success.map(effect), timeout: rows.timeout.map(effect) };
  const parsed = achievementActionsSchema.safeParse(actions);
  const error = all.some((r) => !definitions.some((d) => d.id === r.id))
    ? '请更换或移除已失效的成就。'
    : all.some(
          (r) =>
            r.op !== '自定义公式' &&
            (!/^-?(?:\d+)?\.?\d+$/.test(r.value) ||
              !Number.isFinite(Number(r.value)) ||
              (r.op !== '设为' && r.value.startsWith('-'))),
        )
      ? '请输入数值，增加和减少请填非负数。'
      : !parsed.success
        ? '请检查公式，示例为 2X+1。'
        : '';
  function save() {
    if (error) return;
    if (option && onOption) {
      onOption(actions.success);
      onClose();
      return;
    }
    {
      const activity = { ...a, effects: actions.success };
      if(activity.version===2 && activity.kind==='component'){
        if(actions.success.length && effectExit) activity.effectExit=effectExit;
        else delete activity.effectExit;
      }
      if (milestone) activity.milestone = milestone;
      else delete activity.milestone;
      onChange({
        ...clip,
        activity,
        ...(timed || clip.achievementActions?.timeout?.length
          ? {
              achievementActions: {
                success: clip.achievementActions?.success ?? [],
                timeout: timed ? actions.timeout : legacyTimeout,
              },
            }
          : {}),
      });
    }
    onClose();
  }
  return (
    <section className="mt-4 grid gap-4 text-sm">
      {needsAchievement && (
        <p>项目中还没有成就。请先在「成就」页点击「新建成就」，保存后再回到这里设置计分。</p>
      )}
      {!needsAchievement && !option && a?.version === 1 && a.targets.some((t) => t.kind === 'select') && (
        <p>先计算整段计分，再计算所选选项的计分。</p>
      )}
      {component && !needsAchievement && component.exits.length>1 &&
        <label>计分条件<Select value={effectExit} onChange={e=>setEffectExit(e.target.value)}>
          <option value="">成功提交后都计分</option>
          {component.exits.map(exit=><option key={exit.id} value={exit.id}>仅提交「{exit.name}」时</option>)}
        </Select></label>}
      {(timed ? (['success', 'timeout'] as const) : (['success'] as const)).map((outcome) => {
        if (needsAchievement && (option || !milestone || outcome === 'timeout')) return null;
        const list = rows[outcome];
        const replace = (next: Row[]) => setRows({ ...rows, [outcome]: next });
        const unused = definitions.find((d) => !list.some((r) => r.id === d.id));
        const heading = outcome === 'success' ? success : '超时失败时';
        return (
          <section key={outcome} aria-label={heading} className="grid gap-2">
            <strong>{heading}</strong>
            {list.map((row, i) => {
              const update = (patch: Partial<Row>) =>
                replace(list.map((v, k) => (k === i ? { ...v, ...patch } : v)));
              const d = definitions.find((def) => def.id === row.id);
              const custom = row.op === '自定义公式';
              return (
                <div className="achievement-effect grid gap-2" key={i}>
                  <div className="flex items-center gap-2">
                    <Select
                      aria-label="成就"
                      className="min-w-0 flex-1"
                      value={row.id}
                      onChange={(e) => update({ id: e.target.value })}
                    >
                      {!d && <option value={row.id}>成就已失效</option>}
                      {definitions.map((def) => (
                        <option
                          key={def.id}
                          value={def.id}
                          disabled={list.some((r, k) => k !== i && r.id === def.id)}
                        >
                          {def.name}
                        </option>
                      ))}
                    </Select>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => replace(list.filter((_, k) => i !== k))}
                    >
                      移除
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Select
                      aria-label="变化方式"
                      value={row.op}
                      onChange={(e) => {
                        const op = e.target.value as Op;
                        update({
                          op,
                          value: op === '自定义公式' ? effect(row).formula : custom ? '' : row.value,
                        });
                      }}
                    >
                      {['增加', '减少', '设为', '自定义公式'].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </Select>
                    <Input
                      aria-label={custom ? '公式' : '数值'}
                      maxLength={256}
                      inputMode={custom ? 'text' : 'decimal'}
                      placeholder={custom ? '例如 2X+1' : '数值'}
                      value={row.value}
                      onChange={(e) => update({ value: e.target.value })}
                    />
                  </div>
                  {custom && <small>X 代表变化前的数值。例如 2X+1 表示翻倍后加 1。</small>}
                  {d && (
                    <small role="status" className="text-zinc-300">
                      {preview(d, row)}
                    </small>
                  )}
                </div>
              );
            })}
            {unused && canEditScore(clip) && list.length < 100 && (
              <Button
                type="button"
                onClick={() => replace([...list, { id: unused.id, op: '增加', value: '1' }])}
              >
                添加计分
              </Button>
            )}
            {!option && outcome === 'success' && (list.length > 0 || milestone || a.milestone) && (
              <div>
                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={!!milestone}
                    onChange={(e) =>
                      setMilestone(e.target.checked ? (a.milestone ?? crypto.randomUUID()) : undefined)
                    }
                  />
                  {timed ? '成功时本局只计一次' : '本局只计一次'}
                </label>
                <small className="text-zinc-300">
                  {milestone ? '再次进入也不重复计分。' : '只回看不计分。'}
                  {timed ? '超时计分不受影响。' : ''}
                  {milestone && a.milestone && '与原先共用这次计分的互动合计只算一次。'}
                </small>
              </div>
            )}
          </section>
        );
      })}
      {legacyTimeout.length > 0 && (
        <section className="grid gap-2">
          <strong>原有超时计分</strong>
          <small>当前操作不会触发这项计分。保留后可在恢复限时操作时使用。</small>
          {legacyTimeout.map((item, index) => {
            const row = toRow(item);
            return (
              <div key={index} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 break-all">
                  {definitions.find((d) => d.id === row.id)?.name ?? '已失效成就'} · {row.op} {row.value}
                </span>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setLegacyTimeout(legacyTimeout.filter((_, i) => i !== index))}
                >
                  移除超时计分
                </Button>
              </div>
            );
          })}
        </section>
      )}
      {error && (
        <p role="alert" className="text-red-300">
          {error}
        </p>
      )}
      <footer className="flex justify-end gap-2">
        <Button type="button" onClick={onClose}>
          {needsAchievement ? '返回剪辑' : '取消'}
        </Button>
        {needsAchievement ? (
          onOpenAchievements && (
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                onClose();
                onOpenAchievements();
              }}
            >
              前往成就
            </Button>
          )
        ) : (
          <Button
            type="button"
            variant="primary"
            disabled={!!error || (!all.length && !hasSavedScore)}
            onClick={save}
          >
            保存计分
          </Button>
        )}
      </footer>
    </section>
  );
}

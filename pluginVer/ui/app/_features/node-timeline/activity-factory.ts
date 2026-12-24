import { clampTimelineTime, createTimelineId, getDefaultOverlayRect } from './schema';
import { DEFAULT_INTERACTION_CLIP_DURATION, MIN_TIMELINE_CLIP_DURATION } from './constants';
const createShell = (
  type: 'button',
  startTime: number,
  timelineDuration: number,
): TimelineInteractionClip => {
  const safeStart = clampTimelineTime(startTime, timelineDuration);
  const duration = Math.min(
    DEFAULT_INTERACTION_CLIP_DURATION,
    Math.max(MIN_TIMELINE_CLIP_DURATION, timelineDuration - safeStart || DEFAULT_INTERACTION_CLIP_DURATION),
  );

  return {
    id: createTimelineId(),
    type,
    name: 'Button',
    label: 'New choice',
    startTime: safeStart,
    duration,
    rect: getDefaultOverlayRect(type),
    pauseOnShow: false,
    enabled: true,
    opacity: 1,
    rotation: 0,
  };
};

import { defaultTemporal } from '../../../shared/temporal';
import type { ActivityV1 as Activity, ActivityTarget } from '../../../shared/activity';
import type { TimelineInteractionClip } from '../../_types';
type Source = { options?: ActivityTarget['options'] };
const kinds = {
  inspect: '固定区域点击',
  text: '文本输入',
  number: '数字输入',
  select: '普通选择',
  mark: '标记位置',
  place: '拖放',
  display: '显示记录',
  step: '点击 · 有序',
  color: '历史颜色',
  level: '普通选择',
};
const basics = ['inspect', 'select', 'text', 'number', 'mark', 'place', 'display'] as const;
export type Tool = (typeof basics)[number] | 'click' | 'playing' | 'rapid';
export const isActivityTool = (v: unknown): v is Tool =>
  typeof v === 'string' && [...basics, 'click', 'playing', 'rapid'].includes(v);
const uid = () => crypto.randomUUID();

function target(
  tool: Tool,
  index: number,
  source?: NonNullable<ActivityTarget['source']> & Pick<Source, 'options'>,
): ActivityTarget {
  const kind = tool === 'rapid' || tool === 'playing' || tool === 'click' ? 'inspect' : tool;
  const t: ActivityTarget = {
    id: uid(),
    kind,
    feedback: '',
    name: tool === 'click' ? '点击' : kinds[kind] + (index + 1),
    rect: { x: 0.35, y: 0.38, width: 0.3, height: 0.24 },
  };
  if (kind === 'inspect') t.detail = false;
  if (tool === 'click') {
    t.rect = { x: 0.36, y: 0.7, width: 0.28, height: 0.13 };
    t.style = {
      normal: {
        fill: '#182d40',
        opacity: 0.92,
        radius: 10,
        color: '#ffffff',
        showLabel: true,
      },
      pressed: { opacity: 0.72 },
    };
  }
  if (kind === 'select') {
    t.rect = { x: 0.15, y: 0.72, width: 0.7, height: 0.16 };
    t.options = ['选项一', '选项二'].map((label) => ({ id: uid(), label }));
  }
  if (kind === 'place') {
    t.rect = { x: 0.12, y: 0.44, width: 0.18, height: 0.18 };
    t.max = 1;
    t.drop = { x: 0.65, y: 0.4, width: 0.25, height: 0.25 };
  }
  if (kind === 'display' && source) {
    const { options, ...binding } = source;
    t.source = binding;
    t.rect = { x: 0.09, y: 0.71, width: 0.82, height: 0.09 };
    if (options) t.options = options;
  }
  if (kind === 'number' || kind === 'text') t.required = true;
  return t;
}

export function makeActivity(
  tool: Tool,
  time: number,
  duration: number,
  source?: NonNullable<ActivityTarget['source']> & Pick<Source, 'options'>,
): TimelineInteractionClip {
  const clip = createShell('button', Math.min(time, Math.max(0, duration - 0.1)), duration);
  if (tool === 'rapid') {
    const a = defaultTemporal(uid(), clip.duration);
    delete a.preset;
    const { rect, style } = target('click', 0);
    a.targets = [
      {
        id: uid(),
        kind: 'inspect',
        action: 'tap',
        name: '点击',
        feedback: '',
        rect,
        style,
        clickCount: 1,
        showCountdown: true,
        showCueLabel: true,
      },
    ];
    a.exits[0].name = '成功';
    a.timeout.name = '超时';
    return { ...clip, label: '限时操作', name: '限时操作', activity: a };
  }
  if (tool === 'playing') {
    const a = defaultTemporal(uid(), clip.duration);
    delete a.preset;
    const [hold] = a.targets;
    hold.name = '长按';
    hold.feedback = '';
    hold.hit = { type: 'rect' };
    hold.progress = 'ring';
    a.exits[0].name = '完成';
    a.timeout.name = '超时';
    return {
      ...clip,
      pauseOnShow: false,
      label: '长按',
      name: '长按',
      activity: a,
    };
  }
  const label =
    tool === 'inspect'
      ? '点击'
      : tool === 'text'
        ? '输入'
        : tool === 'select'
          ? '选择'
          : tool === 'display'
            ? '结果展示'
            : tool === 'click'
              ? '单击'
              : kinds[tool];
  const activity: Activity = {
    version: 1,
    record: uid(),
    targets: [target(tool, 0, source)],
    minimum: tool === 'display' ? 0 : 1,
    completion: ['click', 'inspect', 'select'].includes(tool) ? 'auto' : 'submit',
    exits: [{ id: 'done', name: '继续', resume: true }],
  };
  return { ...clip, pauseOnShow: true, name: label, label, activity };
}

import React, {useState} from 'react';
import type {NodeTimeline, TimelineMediaClip} from '@/app/_types';
import {useProjectSessionStore} from '@/app/_features/project-session/store';
import {Input, Select} from '@/app/_components/ui/input';
import {FormField} from '@/app/_components/ui/surface';
import {
  getClipEndTime, getTimelineMediaPlaybackRate, MIN_TIMELINE_CLIP_DURATION,
  roundTimelineTime, updateTimelineClip,
} from '@/app/_features/node-timeline';

type Props = {
  clip: TimelineMediaClip;
  timeline: NodeTimeline;
  onCommit(timeline: NodeTimeline): void;
};

export default function LocalSource({clip, timeline, onCommit}: Props) {
  const assets = useProjectSessionStore(s => s.assets);
  const [warning, setWarning] = useState('');
  const current = assets.find(a => a.id === clip.assetId);
  const choices = assets.filter(a => (a.type === clip.type || (clip.type === 'audio' && a.id === clip.assetId && a.type === 'video')) && a.path && !a.metadata?.missing);
  const available = choices.some(a => a.id === clip.assetId);
  const still = clip.type === 'image' || clip.freezeFrameTime !== undefined;
  const rate = still ? 1 : getTimelineMediaPlaybackRate(clip);
  const from = still ? 0 : (clip.sourceStart || 0);
  const to = roundTimelineTime(from + (still ? clip.duration : clip.sourceDuration ?? clip.duration * rate), .001);
  const locked = timeline.tracks.some(t => t.locked && t.clips.some(c => c.id === clip.id));

  function commit(next: TimelineMediaClip) {
    const updated = updateTimelineClip({timeline, clipId: clip.id, update: () => next});
    if (next.duration < clip.duration && Math.abs(getClipEndTime(clip) - timeline.duration) < .001) {
      updated.duration = Math.max(...updated.tracks.flatMap(t => t.clips.map(getClipEndTime)));
    }
    setWarning('');
    onCommit(updated);
  }

  function replace(id: string) {
    const asset = choices.find(a => a.id === id);
    if (locked || !asset || asset.id === clip.assetId) return;
    // Match the local writer's checks before a rejected replacement can leave
    // the entire timeline stuck in a failed save.
    if (clip.type !== 'image') {
      const length = Number(asset.metadata?.duration);
      const requiredEnd = clip.freezeFrameTime ?? Math.max(to, from + clip.duration * rate);
      if (!Number.isFinite(length) || length <= 0) {
        setWarning('无法确认新素材时长，请先让 Agent 补全素材信息。已保留原片。');
        return;
      }
      if (requiredEnd > length + .001) {
        setWarning('新素材仅 ' + length + ' 秒，当前出点超出素材时长，已保留原片。');
        return;
      }
      if (clip.type === 'video' && (current?.metadata?.hasAudio === undefined ||
          current.metadata.hasAudio !== asset.metadata?.hasAudio)) {
        setWarning('新旧视频需同时有原声或同时无声。未能确认音轨一致，已保留原片。');
        return;
      }
    }
    const name = !clip.name || clip.name === current?.name ? asset.name : clip.name;
    commit({...clip, assetId:asset.id, src:asset.path, playbackId:undefined, poster:undefined, name});
  }

  function trim(start: number, end: number) {
    if (locked) return;
    const span = roundTimelineTime(end - start, .001);
    const duration = roundTimelineTime(span / rate, .001);
    const limit = Number(current?.metadata?.duration);
    if (!Number.isFinite(start + end) || start < 0 || duration < MIN_TIMELINE_CLIP_DURATION) {
      setWarning('请填写有效时间，片段时长至少 ' + MIN_TIMELINE_CLIP_DURATION + ' 秒。');
    } else if (!still && limit > 0 && end > limit + .001) {
      setWarning('源出点超出原片时长 ' + limit + ' 秒。');
    } else if (duration < clip.duration && timeline.tracks.some(t => !t.hidden && t.clips.some(c =>
      c.type === 'button' && c.enabled && !c.hidden && c.startTime >= clip.startTime &&
      c.startTime < getClipEndTime(clip) && getClipEndTime(c) > clip.startTime + duration + .001
    ))) {
      setWarning('裁剪将截断互动，请先调整互动时间。');
    } else {
      commit(still ? {...clip, duration} : {...clip, duration, sourceStart:start, sourceDuration:span});
    }
  }

  function timeField(label: string, value: number, apply: (n:number) => void) {
    return <FormField className="block min-w-0">
      <span className="mb-2 block text-xs font-semibold text-openfmv-muted">{label}</span>
      <Input key={value} type="number" min="0" step="0.01" aria-label={label} defaultValue={value}
        className="h-openfmv-control w-full rounded-openfmv-tool border border-white/12 bg-white/[0.075] px-2 font-mono text-xs text-white"
        onKeyDown={event => {
          if (event.key === 'Escape') event.currentTarget.value = String(value);
          if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
        }}
        onBlur={event => {
          const next = event.currentTarget.valueAsNumber;
          event.currentTarget.value = String(value);
          if (next !== value) apply(next);
        }}/>
    </FormField>;
  }

  return <fieldset disabled={locked} className="min-w-0 space-y-3">
    <FormField className="block">
      <span className="mb-2 block text-xs font-semibold text-openfmv-muted">更换素材</span>
      <Select aria-label="更换素材" value={clip.assetId ?? ''} onChange={event => replace(event.currentTarget.value)}
        className="openfmv-dark-select h-openfmv-control w-full rounded-openfmv-tool border border-white/12 bg-white/[0.075] px-3 text-sm text-white">
        {!available && <option disabled value={clip.assetId ?? ''}>素材缺失 · {current?.name ?? clip.assetId}</option>}
        {choices.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
      </Select>
    </FormField>
    <div className="grid grid-cols-2 gap-2">
      {!still && timeField('源入点', from, start => trim(start, to))}
      {timeField(still ? '显示时长' : '源出点', to, end => trim(from, end))}
    </div>
    {warning && <p role="alert" className="text-xs text-orange-200">{warning}</p>}
  </fieldset>;
}

import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { requireCondition } from './errors';
import type { TimelineMediaClip } from '../app/_types';

const exec = promisify(execFile), requireModule = createRequire(import.meta.url);
export type FrameEdge = 'first' | 'last';

/** Source time uses the same zero-based media clock as timeline playback. */
export function clipFrameRange(clip: TimelineMediaClip, sourceDuration: number) {
  const start = clip.freezeFrameTime ?? clip.sourceStart ?? 0;
  const end = clip.freezeFrameTime === undefined
    ? Math.min(sourceDuration, (clip.sourceStart ?? 0) + clip.duration * (clip.playbackRate ?? 1),
      (clip.sourceStart ?? 0) + (clip.sourceDuration ?? sourceDuration))
    : start;
  requireCondition(Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start < sourceDuration &&
    (clip.freezeFrameTime !== undefined ? end === start : end > start), 400, 'INVALID_TRIM', '视频片段的取帧范围无效。');
  return { start, end, frozen: clip.freezeFrameTime !== undefined };
}

export function selectFrame(times: number[], range: { start: number; end: number; frozen: boolean }, edge: FrameEdge) {
  requireCondition(times.length && times.every(Number.isFinite), 415, 'INVALID_MEDIA', '视频中没有可抽取的有效帧。');
  const target = edge === 'first' || range.frozen ? range.start : range.end;
  let index = 0;
  for (let i = 0; i < times.length; i++) {
    const included = edge === 'last' && !range.frozen ? times[i] < target - 1e-7 : times[i] <= target + 1e-7;
    if (included) index = i;
    else break;
  }
  return { index, time: times[index] };
}

export async function extractVideoFrame(source: string, output: string, clip: TimelineMediaClip, duration: number, edge: FrameEdge) {
  const probe = process.env.FFPROBE_PATH || (requireModule('ffprobe-static') as { path: string }).path;
  const decoder = process.env.FFMPEG_PATH || requireModule('ffmpeg-static') as string;
  requireCondition(decoder, 503, 'MEDIA_UNAVAILABLE', '视频处理组件暂时不可用，请稍后重试。');
  const { stdout } = await exec(probe, ['-v','error','-max_alloc','67108864','-threads','1','-protocol_whitelist','file','-select_streams','V:0',
    '-show_frames','-show_streams','-show_entries','frame=best_effort_timestamp_time:stream=start_time,width,height,sample_aspect_ratio','-of','json',source],
  { timeout: 45_000, maxBuffer: 16_000_000, killSignal: 'SIGKILL' });
  const data = JSON.parse(stdout) as { frames?: Array<{best_effort_timestamp_time?: string}>; streams?: Array<{start_time?: string; width?: number; height?: number; sample_aspect_ratio?: string}> };
  const stream = data.streams?.[0];
  const [sarNumerator, sarDenominator] = String(stream?.sample_aspect_ratio ?? '1:1').split(':').map(Number);
  const sar = sarNumerator > 0 && sarDenominator > 0 ? sarNumerator / sarDenominator : 1;
  const displayWidth = Math.round(Number(stream?.width) * sar), height = Number(stream?.height);
  requireCondition(displayWidth > 0 && height > 0 && displayWidth <= 8192 && height <= 8192 && displayWidth * height <= 33554432,
    415, 'INVALID_DIMENSIONS', '视频显示尺寸超过图片素材支持范围。');
  const raw = (data.frames ?? []).map(frame => Number(frame.best_effort_timestamp_time));
  const origin = Number(data.streams?.[0]?.start_time ?? raw[0]);
  const times = raw.map(time => time - origin);
  requireCondition(times.every((time, index) => index === 0 || time >= times[index - 1]), 415, 'INVALID_MEDIA', '视频帧时间戳无效。');
  const range = clipFrameRange(clip, duration), frame = selectFrame(times, range, edge);
  await exec(decoder, ['-v','error','-nostdin','-max_alloc','67108864','-threads','1','-protocol_whitelist','file','-i',source,'-map','0:V:0',
    '-vf',`select=eq(n\\,${frame.index}),scale=w='round(iw*sar)':h=ih,setsar=1`,'-frames:v','1','-threads','1','-y',output],
  { timeout: 45_000, maxBuffer: 1_000_000, killSignal: 'SIGKILL' });
  return { sourceTime: frame.time, frameIndex: frame.index, range };
}

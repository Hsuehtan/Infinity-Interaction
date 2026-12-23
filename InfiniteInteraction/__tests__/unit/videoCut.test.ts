import { afterEach, it, expect, vi } from 'vitest';
import { captureCut, clearCut, releaseOnPaint } from '../../app/_components/player/videoCut';
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
function setup() {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 16));
  vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  const canvas = document.createElement('canvas'),
    video = document.createElement('video');
  const drawImage = vi.fn();
  Object.defineProperty(canvas, 'getContext', { value: () => ({ drawImage }) });
  Object.defineProperties(video, {
    readyState: { value: 2 },
    videoWidth: { value: 1920 },
    videoHeight: { value: 1080 },
  });
  const parent = document.createElement('div');
  parent.style.opacity = '0.45';
  parent.style.width = '75%';
  parent.append(video);
  video.className = 'object-cover';
  canvas.hidden = true;
  captureCut(canvas, video);
  return { canvas, video, drawImage };
}
it('retains ordinary footage until the next presented frame and preserves the outgoing layer', () => {
  const { canvas, video, drawImage } = setup();
  expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 1280, 720);
  expect(canvas.style.objectFit).toBe('cover');
  expect(canvas.style.opacity).toBe('0.45');
  expect(canvas.style.width).toBe('75%');
  let frame!: VideoFrameRequestCallback;
  video.requestVideoFrameCallback = (cb) => {
    frame = cb;
    return 12;
  };
  video.cancelVideoFrameCallback = vi.fn();
  releaseOnPaint(canvas, video);
  vi.advanceTimersByTime(320);
  expect(canvas.hidden).toBe(false);
  frame(0, {} as VideoFrameCallbackMetadata);
  vi.advanceTimersByTime(16);
  expect(canvas.hidden).toBe(false);
  vi.advanceTimersByTime(16);
  expect(canvas.hidden).toBe(true);
  expect(canvas.width).toBe(1);
  expect(vi.getTimerCount()).toBe(0);
});
it('does not let a detached or failed decoder hide a newer cut', () => {
  const { canvas, video } = setup();
  const stop = releaseOnPaint(canvas, video);
  stop();
  video.dispatchEvent(new Event('error'));
  vi.advanceTimersByTime(6000);
  expect(canvas.hidden).toBe(false);
  const second = document.createElement('video');
  releaseOnPaint(canvas, second);
  second.dispatchEvent(new Event('error'));
  expect(canvas.hidden).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
it('releases a missing first frame, and clears to blank without a successor', () => {
  const { canvas, video } = setup();
  releaseOnPaint(canvas, document.createElement('video'));
  vi.advanceTimersByTime(5100);
  expect(canvas.hidden).toBe(true);
  captureCut(canvas, video);
  clearCut(canvas);
  expect(canvas.hidden).toBe(true);
});

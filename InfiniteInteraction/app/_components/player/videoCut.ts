// Keep decoded pixels only for the hand-off between two primary videos.
// Layout is copied from the outgoing layer, never from the surrounding UI.
export function captureCut(canvas: HTMLCanvasElement, video: HTMLVideoElement) {
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight || video.error) return;
  const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  try {
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const style = video.parentElement?.style;
    for (const key of ['left', 'top', 'width', 'height', 'opacity', 'transform'] as const)
      canvas.style[key] = style?.[key] ?? '';
    canvas.style.objectFit = video.classList.contains('object-cover') ? 'cover' : 'contain';
    canvas.hidden = false;
  } catch {
    clearCut(canvas);
  }
}
export function clearCut(canvas: HTMLCanvasElement) {
  canvas.hidden = true;
  canvas.width = canvas.height = 1;
}
export function releaseOnPaint(canvas: HTMLCanvasElement, video: HTMLVideoElement) {
  let active = true,
    frame: number | undefined,
    paint: number | undefined;
  function detach() {
    if (!active) return;
    active = false;
    if (frame !== undefined) video.cancelVideoFrameCallback?.(frame);
    if (paint !== undefined) cancelAnimationFrame(paint);
    clearTimeout(timer);
    video.removeEventListener('error', release);
    video.removeEventListener('abort', release);
    video.removeEventListener('loadeddata', decoded);
  }
  function release() {
    if (!active) return;
    detach();
    clearCut(canvas);
  }
  function decoded() {
    if (!active || paint !== undefined) return;
    paint = requestAnimationFrame(() => {
      if (active) paint = requestAnimationFrame(release);
    });
  }
  const timer = setTimeout(release, 5000);
  video.addEventListener('error', release);
  video.addEventListener('abort', release);
  if (video.error) release();
  else if (typeof video.requestVideoFrameCallback === 'function')
    frame = video.requestVideoFrameCallback(decoded);
  else if (video.readyState >= 2) decoded();
  else video.addEventListener('loadeddata', decoded);
  return detach;
}

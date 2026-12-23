import { getMedia } from './storage';
import { requireCondition } from './errors';
export async function serveMedia(
  row: { storage_key: string; metadata: Record<string, unknown> },
  range: string | null,
  head = false,
  cacheControl = 'no-store',
  download = false,
  client?: AbortSignal,
) {
  const size = Number(row.metadata.size);
  let interval: string | undefined;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2]))
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
    const end = match[1] ? (match[2] ? Math.min(size - 1, Number(match[2])) : size - 1) : size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size)
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    interval = `bytes=${start}-${end}`;
  }
  const extension =
    (
      {
        'image/svg+xml': 'svg',
        'image/png': 'png',
        'image/jpeg': 'jpg',
        'image/webp': 'webp',
        'video/mp4': 'mp4',
      } as Record<string, string>
    )[String(row.metadata.mime)] ?? 'bin';
  const headers: Record<string, string> = {
    'Content-Type': String(row.metadata.mime),
    'Cache-Control': cacheControl,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': download ? `attachment; filename="asset.${extension}"` : 'inline',
  };
  if (row.metadata.mime === 'image/svg+xml')
    headers['Content-Security-Policy'] = "sandbox; default-src 'none'; style-src 'unsafe-inline'";
  if (head) return new Response(null, { headers: { ...headers, 'Content-Length': String(size) } });
  // Only the browser playback routes opt in. Downloads and MCP retain their total deadline.
  const playback = client && !download && /^(audio|video)\//.test(headers['Content-Type']);
  const upstream = playback ? new AbortController() : undefined;
  const deadline =
    upstream &&
    setTimeout(() => upstream.abort(new DOMException('Storage headers timed out', 'TimeoutError')), 120_000);
  const result = await getMedia(
    row.storage_key,
    interval,
    upstream && client ? AbortSignal.any([client, upstream.signal]) : undefined,
  ).finally(() => clearTimeout(deadline));
  requireCondition(result.Body, 503, 'CONTENT_UNAVAILABLE', '素材暂时无法读取。');
  if (result.ContentLength != null) headers['Content-Length'] = String(result.ContentLength);
  if (result.ContentRange) headers['Content-Range'] = result.ContentRange;
  const body = result.Body.transformToWebStream() as ReadableStream<Uint8Array>;
  return new Response(upstream && client ? playbackStream(body, client, upstream) : body, {
    status: interval ? 206 : 200,
    headers,
  });
}

// Time only outstanding reads. A full downstream queue may stay idle for an entire movie.
function playbackStream(body: ReadableStream<Uint8Array>, client: AbortSignal, upstream: AbortController) {
  const reader = body.getReader();
  let ended = false,
    timer: ReturnType<typeof setTimeout> | undefined;
  let controller: ReadableStreamDefaultController<Uint8Array>;
  function finish() {
    ended = true;
    clearTimeout(timer);
    client.removeEventListener('abort', abort);
  }
  function stop(reason: unknown) {
    if (ended) return;
    finish();
    controller.error(reason);
    void reader.cancel(reason).catch(() => {});
    upstream.abort(reason);
  }
  function abort() {
    stop(client.reason);
  }
  return new ReadableStream<Uint8Array>(
    {
      start(c) {
        controller = c;
        if (client.aborted) abort();
        else client.addEventListener('abort', abort, { once: true });
      },
      async pull(c) {
        timer = setTimeout(() => stop(new DOMException('Storage read timed out', 'TimeoutError')), 120_000);
        try {
          const { done, value } = await reader.read();
          if (ended) return;
          if (done) {
            finish();
            c.close();
          } else c.enqueue(value);
        } catch (e) {
          stop(e);
        } finally {
          clearTimeout(timer);
        }
      },
      cancel(reason) {
        if (ended) return;
        finish();
        const pending = reader.cancel(reason);
        upstream.abort(reason);
        return pending;
      },
    },
    { highWaterMark: 0 },
  );
}

// @vitest-environment node
import { it, expect, vi, afterEach } from 'vitest';
import { serveMedia } from '../../server/media-response';
import { getMedia } from '../../server/storage';
vi.mock('../../server/storage', () => ({ getMedia: vi.fn() }));
const row = { storage_key: 'fixture', metadata: { size: 2, mime: 'video/mp4' } };
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});
function setup() {
  vi.useFakeTimers();
  const client = new AbortController(),
    cancel = vi.fn();
  let source!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      source = c;
    },
    cancel,
  });
  vi.mocked(getMedia).mockResolvedValue({
    Body: { transformToWebStream: () => stream },
    ContentLength: 2,
    ContentRange: 'bytes 0-1/2',
  } as never);
  return { source, client, cancel };
}
it('allows backpressure beyond two minutes, even between range chunks', async () => {
  const { source, client } = setup();
  const response = await serveMedia(row, 'bytes=0-', false, 'no-store', false, client.signal);
  expect(response.status).toBe(206);
  expect(response.headers.get('Content-Range')).toBe('bytes 0-1/2');
  const reader = response.body!.getReader();
  for (const value of [1, 2]) {
    source.enqueue(Uint8Array.of(value));
    await vi.advanceTimersByTimeAsync(180000);
    expect(vi.mocked(getMedia).mock.calls[0][2]?.aborted).toBe(false);
    expect((await reader.read()).value?.[0]).toBe(value);
  }
  source.close();
  expect((await reader.read()).done).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
it('aborts stalled upstream headers and clears the timer', async () => {
  const { client } = setup();
  vi.mocked(getMedia).mockImplementationOnce(
    (_k, _r, s) => new Promise((_ok, fail) => s!.addEventListener('abort', () => fail(s!.reason))),
  );
  const check = expect(serveMedia(row, null, false, 'no-store', false, client.signal)).rejects.toMatchObject({
    name: 'TimeoutError',
  });
  await vi.advanceTimersByTimeAsync(120000);
  await check;
  expect(vi.getTimerCount()).toBe(0);
});
it.each(['read', 'disconnect', 'cancel'])('releases pending store body on %s', async (kind) => {
  const { client, cancel } = setup();
  const response = await serveMedia(row, null, false, 'no-store', false, client.signal);
  const reader = response.body!.getReader();
  const pending = reader.read();
  if (kind === 'cancel') {
    await reader.cancel();
    expect((await pending).done).toBe(true);
  } else {
    const check = expect(pending).rejects.toMatchObject({
      name: kind === 'read' ? 'TimeoutError' : 'AbortError',
    });
    if (kind === 'read') await vi.advanceTimersByTimeAsync(120000);
    else client.abort();
    await check;
  }
  expect(cancel).toHaveBeenCalledOnce();
  expect(vi.mocked(getMedia).mock.calls[0][2]?.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
it('retains default deadlines for MCP, download and images and skips HEAD', async () => {
  const { client } = setup();
  await serveMedia(row, null, true, 'no-store', false, client.signal);
  expect(getMedia).not.toHaveBeenCalled();
  await serveMedia(row, null, false, 'no-store', true, client.signal);
  await serveMedia(row, null);
  await serveMedia(
    { ...row, metadata: { ...row.metadata, mime: 'image/png' } },
    null,
    false,
    'no-store',
    false,
    client.signal,
  );
  expect(vi.mocked(getMedia).mock.calls.map((call) => call[2])).toEqual([undefined, undefined, undefined]);
});

import { it, expect, vi } from 'vitest';
import { withAdvancedSupport } from '../../shared/activity-client';
import { advancedCapabilities } from '../../shared/mcp-contracts-v2';
it('never sends a write before playback and recovery support have been negotiated', async () => {
  const write = vi.fn(async () => true);
  const needs = { mode: 'component/playing' as const, localSave: true };
  expect((await withAdvancedSupport(async () => ({}), needs, write)).ok).toBe(false);
  expect(write).not.toHaveBeenCalled();
  expect(
    (
      await withAdvancedSupport(
        async () => ({ capabilities: { advanced: advancedCapabilities } }),
        needs,
        write,
      )
    ).ok,
  ).toBe(true);
  expect(write).toHaveBeenCalledOnce();
});
it('does not send shaped timed targets to a rectangle-only server', async () => {
  const write = vi.fn();
  const needs = {
    mode: 'native/playing' as const,
    shapes: ['polygon'],
    maxPoints: 6,
    states: ['focus'],
  };
  const temporal = { ...advancedCapabilities.temporal, shapes: ['rect'] };
  expect(
    (await withAdvancedSupport(async () => ({ capabilities: { advanced: { temporal } } }), needs, write))
      .ok,
  ).toBe(false);
  expect(write).not.toHaveBeenCalled();
  expect(
    (
      await withAdvancedSupport(
        async () => ({ capabilities: { advanced: advancedCapabilities } }),
        needs,
        write,
      )
    ).ok,
  ).toBe(true);
});

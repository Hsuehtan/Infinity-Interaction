import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { compileSource, validateSource } from '../../shared/component-source';
import { machine } from '../../component-sdk/src/vm';
import { componentPackageSchema } from '../../shared/component';
import { buildSync } from 'esbuild';
import { workerSource } from '../../component-sdk/src/worker-source';

function pkg(name = 'starter') {
  return componentPackageSchema.parse(
    JSON.parse(readFileSync('component-sdk/examples/' + name + '.json', 'utf8')),
  );
}
function fixture(js: string) {
  const p = pkg();
  p.files[0].content = 'function update(e){' + js + '}';
  return p;
}
function run(
  name: string,
  changes: Record<string, number> = {},
  review?: { x: number; y: number }[],
) {
  const p = pkg(name);
  validateSource(p);
  const params = {
    ...Object.fromEntries(Object.entries(p.manifest.params).map(([k, v]) => [k, v.default])),
    ...changes,
  };
  return machine(compileSource(p), { params, readOnly: !!review, review });
}
it('pins the worker to the tested interpreter and compiler', () => {
  const bundle = buildSync({
    entryPoints: ['component-sdk/src/worker.ts'],
    bundle: true,
    platform: 'browser',
    target: 'es2020',
    write: false,
    minify: true,
    legalComments: 'inline',
  });
  expect(bundle.outputFiles[0].text === workerSource).toBe(true);
});
it('bounds source capabilities before execution and rebuilds view primitives', () => {
  for (const js of [
    'document.body',
    'navigator.mediaDevices',
    "fetch('invalid')",
    'self',
    'sdk.navigate()',
    "import('invalid')",
    'localStorage',
    "eval('invalid')",
    'new Array(1)',
    'postMessage({})',
    'window',
    'let x=0; x.constructor',
    'sdk.submit.call()',
    '(()=>{})()',
    'let x = /a/',
  ]) {
    expect(() => validateSource(fixture(js)), js).toThrow();
  }
  for (const [index, value] of [
    [1, "<img src='x'>"],
    [1, "<p onclick='x'>x</p>"],
    [2, "p{background:url('x')}"],
    [3, '<svg viewBox="0 0 100 100"><script/></svg>'],
  ] as const) {
    const p = pkg();
    p.files[index].content = value;
    expect(() => validateSource(p)).toThrow('INVALID_VIEW');
  }
});
it('rejects budget exhaustion, unexpected field access, mutable inputs and excessive messages', () => {
  for (const [js, err] of [
    ['while(true){}', 'STEP_LIMIT'],
    ['update(e)', 'CALL_LIMIT'],
    ["params.hint='x'", 'READ_ONLY'],
    ['let x={};x.x=x;sdk.submit(x)', 'MEMORY_LIMIT'],
    ['let x=[];x[3000]=0', 'ARRAY_LIMIT'],
    ['let x=[];x["proto"+"type"]', 'UNSAFE_FIELD'],
    ['for(let i=0;i<513;i++)sdk.clear()', 'COMMAND_LIMIT'],
    ['for(let i=0;i<400;i++)sdk.hint("' + 'x'.repeat(100) + '")', 'MESSAGE_LIMIT'],
  ]) {
    const step = machine(compileSource(fixture(js)), { params: { hint: 'one' } });
    expect(() => step({ type: 'mount' }), err).toThrow(err);
  }
});
it('distinguishes a shortcut through protected land from detours including a grazing line', () => {
  for (const [via, band] of [
    [[], null],
    [
      [
        [0.3, 0.4],
        [0.7, 0.4],
      ],
      null,
    ],
    [
      [
        [0.3, 0.2],
        [0.7, 0.2],
      ],
      'short',
    ],
    [
      [
        [0.2, 0.05],
        [0.8, 0.05],
      ],
      'long',
    ],
  ] as const) {
    const update = run('channel');
    const path = [[0.1, 0.5], ...via, [0.9, 0.5]].map(([x, y]) => ({ x, y }));
    for (const p of path) update({ type: 'down', ...p });
    const commands = update({ type: 'action', id: 'send', time: 0 });
    if (!band) {
      expect(commands.some((c) => c.includes('#ff5151'))).toBe(true);
      expect(commands.some((c) => c[0] === 'submit' || c[0] === 'frame')).toBe(false);
      continue;
    }
    expect(commands.some((c) => c[0] === 'frame')).toBe(true);
    const result = update({ type: 'frame', time: 2 });
    expect(result).toContainEqual([
      'submit',
      { status: band === 'long' ? 'detour' : 'connected', lengthBand: band },
      path,
    ]);
    const frozen = run('channel', {}, path)({ type: 'mount' });
    expect(frozen.some((c) => c[0] === 'submit')).toBe(false);
    expect(frozen.filter((c) => c.includes('#00bfff'))).toHaveLength(path.length - 1);
  }
});
it('checks torque at the threshold, fractional positions, missed drag, undo and an independent tolerance', () => {
  for (const tolerance of [1, 0]) {
    const update = run('balance', { tolerance });
    const action = (id: string) => update({ type: 'action', id });
    action('switch');
    expect(action('send')).toContainEqual(['submit', { status: 'left' }, [-3, 1]]);
    action('right');
    expect(action('send')).toContainEqual([
      'submit',
      { status: tolerance ? 'balanced' : 'left' },
      [-3, 2],
    ]);
    action('right');
    expect(action('send')).toContainEqual(['submit', { status: 'balanced' }, [-3, 3]]);
    action('more');
    expect(action('send')).toContainEqual([
      'submit',
      { status: tolerance ? 'balanced' : 'right' },
      [-3, 3.1],
    ]);
    action('undo');
    update({ type: 'down', x: 0.74, y: 0.5 });
    update({ type: 'move', x: 0.63, y: 0.5 });
    update({ type: 'up', x: 1.2, y: 0.5 });
    expect(action('send')).toContainEqual(['submit', { status: 'balanced' }, [-3, 3]]);
  }
});

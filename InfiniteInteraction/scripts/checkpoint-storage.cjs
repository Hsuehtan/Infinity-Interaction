// Browser-level IndexedDB failures on a fresh, intercepted localhost document only.
const { chromium } = require('playwright-core');
const { build } = require('esbuild');
const fs = require('node:fs');
const dir = '../tasks/requirements/REQ-029-advanced-play/evidence/AP15/';
async function main() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.route('**/*', (r) => r.fulfill({ body: '<main></main>', contentType: 'text/html' }));
    await page.goto('http://127.0.0.1:3100/fixture');
    const { outputFiles } = await build({
      stdin: {
        contents: `
     import * as store from './app/_features/playback-save/slot';
     import {captureCheckpoint} from './shared/checkpoints';
     import {createRuntime} from './app/_utils/graphRuntime';
     window.fixture={...store,captureCheckpoint,createRuntime};`,
        resolveDir: process.cwd(),
      },
      bundle: true,
      write: false,
      platform: 'browser',
    });
    await page.addScriptTag({ content: outputFiles[0].text });
    const result = await page.evaluate(
      async (snapshot) => {
        const { readSlot, writeSlot, eraseSlot, saveMessage, captureCheckpoint, createRuntime } =
          window.fixture;
        const check = (ok, message) => {
          if (!ok) throw new Error(message);
        };
        const reject = async (p, msg) => {
          try {
            await p;
          } catch (e) {
            const message = saveMessage(e);
            check(message.includes(msg), message);
            return message;
          }
          throw Error('missing failure ' + msg);
        };
        const r = createRuntime(snapshot.graph, { achievementSystem: snapshot.achievements });
        const context = {
          scope: { environment: 'preview', workId: 'gallery', versionId: 'revision-1', player: 'one' },
          program: r.program,
          policy: snapshot.checkpoints,
        };
        const point = captureCheckpoint(r.program, context.policy, r.start()).point;
        const first = await readSlot(context),
          one = await writeSlot(context, first, point);
        const read = () => readSlot(context);
        const write = () => writeSlot(context, one, point);
        const matrix = [];
        for (const scope of [
          { player: 'two' },
          { workId: 'other' },
          { versionId: 'revision-2' },
          { environment: 'published' },
          { environment: 'offline' },
        ]) {
          const other = await readSlot({ ...context, scope: { ...context.scope, ...scope } });
          check(other.key !== one.key && other.sequence === 0, 'cross partition');
          matrix.push(scope);
        }
        const errors = {};
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function () {
          throw new DOMException('simulated', 'QuotaExceededError');
        };
        errors.quota = await reject(write(), '不足');
        IDBObjectStore.prototype.put = put;
        check((await read()).sequence === 1, 'quota destroyed slot');
        IDBObjectStore.prototype.put = function (...args) {
          const request = put.apply(this, args);
          this.transaction.abort();
          return request;
        };
        errors.abort = await reject(write(), '无法');
        IDBObjectStore.prototype.put = put;
        check((await read()).sequence === 1, 'partial write');
        const open = IDBFactory.prototype.open;
        IDBFactory.prototype.open = function () {
          throw new DOMException('simulated', 'SecurityError');
        };
        errors.denied = await reject(read(), '无法');
        IDBFactory.prototype.open = open;
        const second = await write();
        errors.stale = await reject(write(), '其他标签页');
        check((await read()).sequence === 2, 'stale write');
        const modify = async (callback) => {
          const db = await new Promise((resolve) => {
            const q = indexedDB.open('ii-player-progress');
            q.onsuccess = () => resolve(q.result);
          });
          const row = await new Promise((resolve) => {
            const q = db.transaction('saves').objectStore('saves').get(one.key);
            q.onsuccess = () => resolve(q.result);
          });
          const next = JSON.parse(row.current.bytes);
          callback(next);
          row.current.bytes = JSON.stringify(next);
          row.current.checksum = Array.from(
            new Uint8Array(
              await crypto.subtle.digest('SHA-256', new TextEncoder().encode(row.current.bytes)),
            ),
            (n) => n.toString(16).padStart(2, '0'),
          ).join('');
          await new Promise((resolve) => {
            const t = db.transaction('saves', 'readwrite');
            t.objectStore('saves').put(row, one.key);
            t.oncomplete = resolve;
          });
          db.close();
        };
        await modify((body) => {
          body.point.timelineTime = 99;
        });
        const backup = await read();
        check(
          backup.problem === 'backup' && backup.item.sequence === 1,
          'valid checksum cannot skip time validation',
        );
        await modify((body) => {
          body.format = 20;
        });
        const newer = await read();
        check(newer.problem === 'unsupported' && !newer.item, 'future version');
        errors.unsupported = await reject(writeSlot(context, newer, point), '兼容版本');
        const deleted = await eraseSlot(newer);
        errors.deleted = await reject(writeSlot(context, second, point), '其他标签页');
        check((await read()).sequence === 0, 'resurrected');
        const longGraph = {
          nodes: [{ id: 'longScene', type: 'start', data: {} }],
          edges: [{ source: 'longScene', target: 'longScene' }],
        };
        const runtime = createRuntime(longGraph);
        const longContext = {
          ...context,
          program: runtime.program,
          scope: { ...context.scope, workId: 'long' },
        };
        const head = await writeSlot(
          longContext,
          await readSlot(longContext),
          captureCheckpoint(runtime.program, context.policy, runtime.start()).point,
        );
        errors.size = await reject(
          writeSlot(longContext, head, { ...head.item.point, history: Array(28000).fill('longScene') }),
          '256 KiB',
        );
        check((await readSlot(longContext)).sequence === 1, 'size limit');
        return {
          matrix,
          errors,
          sequence: [first.sequence, one.sequence, second.sequence, backup.item.sequence, deleted.sequence],
        };
      },
      JSON.parse(fs.readFileSync(dir + 'snapshot.json', 'utf8')),
    );
    fs.writeFileSync(dir + 'storage.json', JSON.stringify({ chrome: browser.version(), ...result }, null, 2));
    console.log(result);
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e.message.slice(0, 550));
  process.exitCode = 1;
});

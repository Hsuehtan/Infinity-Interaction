import { projectArchiveFormat, projectArchiveManifest, projectArchiveVersion } from '../shared/project-archive';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { join, extname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate';
import { strict as assert } from 'node:assert';
import { activitySchema, type Activity, type ActivityTarget } from '../shared/activity';
import { database } from '../server/db';
import { provisionUser } from '../server/auth';
import { commitProjectImport, previewProjectImport } from '../server/project-import';
import { exportProjectArchive } from '../server/project-export';
import { freezeVersion, checkPublication } from '../server/publishing/service';

import { playbackSnapshot } from '../server/publishing/snapshot';

import type { ProjectDocument } from '../app/infinite/model';

const req = createRequire(import.meta.url);
const base = '../evaluations/education-video/',
  out = '../tasks/requirements/REQ-027-interactive-clips/evidence';
const work = base + 'v3-product/work/media/',
  art = base + 'v3-product/art/media/',
  web = base + 'v3-playable/';
const horn = '../skills/validation/vibemotion/media/';
const tmp = '/private/tmp/req27-media/';
mkdirSync(tmp, { recursive: true });
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const opts = (...labels: string[]) => labels.map((label, i) => ({ id: 'v' + i, label }));
type Field = ActivityTarget;
const field = (
  id: string,
  kind: Field['kind'],
  name: string,
  r: Field['rect'],
  extra: Partial<Field> = {},
): Field => ({ id, kind, name, rect: r, feedback: '', ...extra });
const view = (
  id: string,
  name: string,
  record: string,
  key: string,
  r: Field['rect'],
  extra: Partial<Field> = {},
) => field(id, 'display', name, r, { source: { record, field: key, empty: '暂无记录' }, ...extra });
const when = (field: string, equals: string | number | boolean) => ({ field, equals });
const route = (id: string, name: string, condition?: Field['when']) => ({ id, name, when: condition });
const clip = (
  record: string,
  label: string,
  targets: Field[],
  extra: Partial<Activity> = {},
  startTime = 0,
) => ({
  id: record,
  type: 'button',
  name: label,
  label,
  pauseOnShow: true,
  enabled: true,
  startTime,
  duration: 0.5,
  rect: rect(0.1, 0.1, 0.8, 0.7),
  activity: activitySchema.parse({
    version: 1,
    record,
    completion: 'submit',
    targets,
    exits: [route('go', '继续')],
    ...extra,
  }),
});
const dirs: Record<string, string> = {
  clues: 'IC22',
  poster: 'IC22',
  horn: 'IC12',
  wps: 'IC15',
  art: 'IC16',
  bridge: 'IC18',
  meal: 'IC19',
  peace: 'IC21',
  wpsA: 'IC03',
  artA: 'IC03',
};
class Sample {
  files = new Map<string, string>();
  graph: { nodes: any[]; edges: any[] } = { nodes: [], edges: [] };
  definitions: any[] = [];
  constructor(
    public key: string,
    public title: string,
    public ratio = '16:9',
  ) {}
  asset(path: string) {
    if (!this.files.has(path)) this.files.set(path, randomUUID());
    return this.files.get(path)!;
  }
  scene(id: string, title: string, media: string, interactions: any[] = [], duration = 5, end = false) {
    const type = end ? 'end' : this.graph.nodes.length ? 'scene' : 'start';
    const i = this.graph.nodes.length;
    const video = media.endsWith('.mp4');
    const tracks: any[] = [
      {
        id: id + '-media',
        type: 'media',
        mediaRole: 'main',
        name: '主画面',
        clips: [
          {
            id: id + '-main',
            assetId: this.asset(media),
            src: '',
            name: title,
            enabled: true,
            type: video ? 'video' : 'image',
            fit: 'contain',
            startTime: 0,
            duration,
          },
        ],
      },
    ];
    if (interactions.length)
      tracks.push({ id: id + '-actions', type: 'interaction', name: '互动', clips: interactions });
    this.graph.nodes.push({
      id,
      type,
      position: { x: (i % 5) * 380, y: Math.floor(i / 5) * 350 },
      data: { type, title, timeline: { version: 2, duration, bookmarks: [], tracks } },
    });
    return this;
  }
  edge(source: string, target: string, handle = 'node:default') {
    this.graph.edges.push({ id: randomUUID(), source, sourceHandle: handle, target });
    return this;
  }
  link(source: string, target: string, exit = 'go') {
    return this.edge(source, target, 'activity:' + source + ':' + exit);
  }
  choice(id: string, title: string, path: string, items: [string, string, Field['rect']][]) {
    const options = items.map(([label, to, r], i) => {
      const option = id + i;
      this.link(id, to, option);
      return {
        id: option,
        label,
        rect: r,
        style: {
          normal: {
            fill: '#ffffff',
            opacity: 0.06,
            strokeWidth: 1,
            stroke: '#ef8f35',
            fontSize: 10,
            color: '#1a4232',
            showLabel: true,
          },
        },
      };
    });
    const action = clip(
      id,
      title,
      [field('choice', 'select', '选择', rect(0, 0, 1, 1), { layout: 'objects', required: true, options })],
      {
        completion: 'auto',
        minimum: 1,
        exits: [
          ...options.map((o) => route(o.id, o.label, when('choice', o.id))),
          { ...route('continue', '其他情况'), resume: true },
        ],
      },
    );
    this.scene(id, title, path, [{ ...action, duration: 5 }]);
  }
  archive() {
    const entries: Record<string, Uint8Array> = {};
    const assets = [...this.files].map(([file, id]) => {
      const path = 'assets/' + id + extname(file);
      entries[path] = readFileSync(file);
      return {
        id,
        path,
        relativePath: path,
        name: file.split('/').at(-1),
        type: path.endsWith('mp4') ? 'video' : path.endsWith('mp3') ? 'audio' : 'image',
      };
    });
    entries[projectArchiveManifest] = strToU8(
      JSON.stringify({
        format: projectArchiveFormat,
        schemaVersion: projectArchiveVersion,
        title: 'IC · ' + this.title,
        assets,
        graphData: this.graph,
        metadata: {
          language: 'zh-CN',
          ratio: this.ratio,
          achievements: { version: 1, definitions: this.definitions, components: [] },
        },
      }),
    );
    return zipSync(entries, { level: 0 });
  }
}
function video(dir: string, id: string) {
  return dir + JSON.parse(readFileSync(dir + id + '.json', 'utf8')).file;
}
function ff(input: string, output: string, ...args: string[]) {
  if (!existsSync(output))
    execFileSync(req('ffmpeg-static'), ['-loglevel', 'error', '-i', input, ...args, output]);
  return output;
}
function cabinet() {
  const p = new Sample('horn', '三号声筒 · 柜面调查', '9:16');
  const photo = ff(video(horn, 'FIND_A'), tmp + 'photo.jpg', '-ss', '6', '-frames:v', '1');
  const sound = ff(video(horn, 'FIND_B'), tmp + 'sound.mp3', '-ss', '5', '-t', '4', '-vn');
  p.definitions = [
    { id: 'heard', name: '首次接通', description: '中筒原声', min: 0, max: 1, initial: 0, target: 1 },
  ];
  p.scene('desk', '同一座展柜', horn + 'MEET-tail.png', [
    clip(
      'desk',
      '查验任一线索后接通中筒',
      [
        field('photo', 'inspect', '翻看照片', rect(0.07, 0.58, 0.38, 0.09), {
          feedback: '照片中，中筒连着绿线。',
          media: 'image',
          assetId: p.asset(photo),
        }),
        field('sound', 'inspect', '试听', rect(0.55, 0.58, 0.38, 0.09), {
          feedback: '轻颤沿着绿线传到中筒。',
          media: 'audio',
          assetId: p.asset(sound),
        }),
      ],
      { minimum: 1, submitLabel: '接通', cancel: route('cancel', '放弃调查') },
    ),
  ]);
  p.scene(
    'meet',
    '绿线轻颤',
    video(horn, 'MEET'),
    [
      {
        type: 'button',
        id: 'pick',
        name: '中筒',
        label: '接通中筒',
        enabled: true,
        startTime: 13,
        duration: 4,
        pauseOnShow: false,
        rect: rect(0.386, 0.449, 0.228, 0.11),
        activity: activitySchema.parse({
          version: 2,
          kind: 'native',
          mode: 'playing',
          record: 'pick',
          targets: [
            {
              ...field('horn', 'inspect', '中筒', rect(0.386, 0.449, 0.228, 0.11)),
              action: 'tap',
              clickCount: 1,
              showCueLabel: false,
              showCountdown: false,
            },
          ],
          completion: { any: true },
          exits: [route('go', '接通')],
          timeout: { id: 'timeout', name: '超时' },
          effects: [{ achievementId: 'heard', formula: 'X+1' }],
        }),
      },
    ],
    17,
  );
  for (const k of ['YES', 'LATE'])
    p.scene(
      k,
      k === 'YES' ? '原声' : '调音师唱完',
      video(horn, k),
      [],
      JSON.parse(readFileSync(horn + k + '.json', 'utf8')).durationSeconds,
      true,
    );
  p.link('desk', 'meet')
    .link('desk', 'LATE', 'cancel')
    .edge('meet', 'YES', 'activity:pick:go')
    .edge('meet', 'LATE', 'activity:pick:timeout')
    .edge('meet', 'LATE');
  return p;
}
function basic(wps: boolean) {
  const p = new Sample(wps ? 'wpsA' : 'artA', wps ? '通知 · 画面操作' : '画展 · 画面操作');
  if (wps) {
    for (const [i, key] of ['edit-start', 'date', 'date-time', 'ready', 'room-first', 'room'].entries()) {
      const rows: [string, string, Field['rect']][] = [];
      if ([0, 4].includes(i)) rows.push(['改日期', i ? 'room' : 'date', rect(0.085, 0.377, 0.495, 0.08)]);
      if ([1, 5].includes(i))
        rows.push(['改时间', i === 1 ? 'date-time' : 'files', rect(0.085, 0.46, 0.495, 0.08)]);
      if ([0, 2].includes(i))
        rows.push(['改地点', i ? 'files' : 'room-first', rect(0.085, 0.55, 0.495, 0.08)]);
      if (rows.length) {
        if (rows.length === 1) rows.push(['查阅原件', 'original', rect(0.04, 0.125, 0.56, 0.07)]);
        p.choice(key, '核对通知', work + key + '.png', rows);
      }
    }
    p.choice('files', '交接', work + 'handoff-folder.png', [
      ['旧稿', 'original', rect(0.055, 0.37, 0.57, 0.11)],
      ['新稿', 'new', rect(0.055, 0.5, 0.57, 0.11)],
    ]);
    p.scene('original', '六月六日', work + 'preview-old.png', [], 12, true).scene(
      'new',
      '六月十三日',
      work + 'preview-new.png',
      [],
      12,
      true,
    );
  } else {
    p.choice('sky', '颜料', art + 'pick-sky.png', [
      ['晴空蓝', 'blue', rect(0.63, 0.326, 0.18, 0.08)],
      ['杏子橙', 'orange', rect(0.63, 0.417, 0.18, 0.08)],
    ]);
    for (const [i, key] of ['blue', 'orange'].entries()) {
      p.choice(key, '选画', tmp + 'pair' + i + '.png', [
        ['左画框', 'left' + i, rect(0.03, 0.22, 0.45, 0.52)],
        ['右画框', 'right' + i, rect(0.52, 0.22, 0.45, 0.52)],
      ]);
      for (const [j, side] of ['left', 'right'].entries())
        p.scene(side + i, '上墙', art + 'save-' + i + j + '0.png', [], 12, true);
    }
  }
  return p;
}
function notice() {
  const p = new Sample('wps', '仓库交接台 · 另存通知');
  const fields = ['日期', '时间', '地点', '另存为'].map((name, i) =>
    field('f' + i, 'text', name, rect(0.06, 0.37 + i * 0.089, 0.53, 0.083), {
      required: true,
      maxLength: i === 3 ? 48 : 18,
      ...(i === 3
        ? { forbidden: ['安全例会通知_0606', '安全例会通知_0606.docx'] }
        : {
            accept: [
              ['6月13日', '6 月 13 日', '六月十三日'],
              ['下午两点', '下午2:00', '14:00', '下午 2:00', '下午2点'],
              ['二楼培训室'],
            ][i],
          }),
    }),
  );
  p.scene('edit', '原件为六月六日 · 一楼小会议室', work + 'edit-start.png', [
    clip('edit', '参会人不变，另存新文件', fields, {
      submitLabel: '保存新稿',
      cancel: route('cover', '覆盖原件'),
    }),
  ]);
  p.scene('cover', '保护原件', work + 'name-conflict.png', [], 2).edge('cover', 'edit');
  p.link('edit', 'cover', 'cover').link('edit', 'files');
  const show = (i: number, r: Field['rect']) => view('row' + i, fields[i].name, 'edit', 'f' + i, r);
  p.scene('files', '文件夹', work + 'handoff-folder.png', [
    clip(
      'files',
      '核对后发给同事',
      [
        show(3, rect(0.06, 0.495, 0.55, 0.125)),
        field('send', 'select', '交付', rect(0.06, 0.66, 0.55, 0.12), {
          required: true,
          options: opts('六月六日原件', '我的新稿'),
        }),
      ],
      {
        exits: [route('old', '原件', when('send', 'v0')), route('go', '新稿')],
        cancel: route('back', '重新编辑'),
      },
    ),
  ]);
  p.link('files', 'wrong', 'old').link('files', 'new').link('files', 'edit', 'back');
  p.scene('wrong', '同事收到六月六日旧通知，请重交', work + 'preview-old.png', [
    clip(
      'wrong',
      '同事追问，还是一楼吗？请返回重做交付。',
      [view('new', '另存稿', 'edit', 'f3', rect(0.07, 0.62, 0.52, 0.1))],
      { submitLabel: '重新选择' },
    ),
  ]).link('wrong', 'files');
  p.scene('new', '同事收到新通知', work + 'ready.png', [
    clip(
      'new',
      '交接完成 · 参会人仍是仓库各班组代表',
      fields.map((_, i) => show(i, rect(0.05, 0.25 + i * 0.12, 0.56, 0.11))),
      { cancel: route('back', '更换文件') },
    ),
  ])
    .link('new', 'files', 'back')
    .link('new', 'end');
  p.scene('end', '交接完成', work + 'done.png', [], 8, true);
  return p;
}
function exhibition() {
  const p = new Sample('art', '给放学的小街办一场画展');
  const palette = JSON.parse(readFileSync(tmp + 'palette.json', 'utf8'));
  const base = tmp + 'base.png';
  const layers = ['sky', 'shop', 'light'].map((id, i) =>
    field(id, 'color', ['天空', '店面', '灯光'][i], rect(0.68, 0.13 + i * 0.205, 0.31, 0.2), {
      layer: rect(0.01, 0.1, 0.656, 0.66),
      required: true,
      options: palette[id].map(([label, color]: string[], j: number) => ({
        id: 'v' + j,
        label,
        color,
        assetId: p.asset(tmp + id + j + '.png'),
      })),
    }),
  );
  p.scene('first', '初稿', base, [clip('first', '给三个部位上色', layers, { submitLabel: '保存初稿' })]);
  p.scene('second', '改稿', base, [
    clip('second', '这一次只换一处颜色', layers, {
      compareTo: 'first',
      submitLabel: '挂上展墙',
    }),
  ]);
  p.link('first', 'second').link('second', 'wall');
  const show = (record: string, x: number, w: number) =>
    layers.map((t) =>
      view(record + t.id, t.name, record, t.id, rect(x, 0.57, w, 0.08), {
        layer: rect(x, 0.08, w, 0.52),
        options: t.options,
      }),
    );
  p.scene('wall', '展墙', base, [
    clip(
      'wall',
      '为一幅画写展签',
      [
        ...show('first', 0.02, 0.46),
        ...show('second', 0.52, 0.46),
        field('choice', 'select', '入选', rect(0.2, 0.67, 0.6, 0.1), {
          required: true,
          options: opts('初稿', '改稿'),
        }),
      ],
      {
        exits: [route('first', '初稿', when('choice', 'v0')), route('go', '改稿')],
        cancel: route('back', '调整改稿'),
      },
    ),
  ]);
  p.link('wall', 'second', 'back');
  for (const k of ['first', 'second']) {
    const id = k + 'tag',
      result = k + 'result';
    p.link('wall', id, k === 'first' ? 'first' : 'go');
    p.scene(id, '我的观察', base, [
      clip(
        id,
        '在画中点出发现，再写展签或口述',
        [
          ...show(k, 0.03, 0.62),
          field('mark', 'mark', '点画面标记', rect(0.03, 0.08, 0.62, 0.52), { required: true }),
          field('mode', 'select', '表达', rect(0.69, 0.2, 0.29, 0.25), {
            required: true,
            options: opts('写展签', '口述'),
          }),
          field('label', 'text', '我的展签', rect(0.12, 0.67, 0.76, 0.15), {
            when: when('mode', 'v0'),
            required: true,
          }),
        ],
        { cancel: route('back', '换画') },
      ),
    ]);
    p.link(id, result).link(id, 'wall', 'back');
    p.scene(result, '我的画展', base, [
      clip(
        result,
        '安静看画',
        [
          ...show(k, 0.1, 0.8),
          view('tag', '展签', id, 'label', rect(0.1, 0.67, 0.8, 0.13), {
            source: { record: id, field: 'label', empty: '口述' },
          }),
        ],
        { cancel: route('back', '重选展品') },
      ),
    ]);
    p.link(result, 'wall', 'back').link(result, 'end');
  }
  p.scene('end', '展览结束', web + 'art/media/gallery.mp4', [], 3, true);
  return p;
}
function duration(file: string) {
  const d = +execFileSync(
    req('ffprobe-static').path,
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file],
    { encoding: 'utf8' },
  );
  return Math.floor(d * 100) / 100;
}
function peace() {
  const p = new Sample('peace', '今天我想怎样打招呼');
  const dir = web + 'boundary/media/';
  const nodes: [string, string, string[], string[]][] = [
    ['meet', '我想怎样打招呼', ['愿意拥抱', '挥手', '先走近一点'], ['hug', 'wave', 'near']],
    ['near', '现在也能改主意', ['等一下，我改主意了', '想抱抱'], ['change', 'nearhug']],
    ...['wave', 'hug', 'nearhug', 'change'].map((id): [string, string, string[], string[]] => [
      id,
      '由自己决定',
      ['做小禾的同伴'],
      ['peer'],
    ]),
    ['peer', '先问小禾', ['要去找老师吗', '陪你走开吗'], ['askteacher', 'askwalk']],
    ['askteacher', '小禾来决定', ['一起找老师', '在这里待一会儿'], ['teacher', 'stay']],
    ['askwalk', '小禾来决定', ['一起走开', '在这里待一会儿'], ['walk', 'stay']],
    ...['teacher', 'stay', 'walk'].map((id): [string, string, string[], string[]] => [
      id,
      '尊重小禾的决定',
      ['安静结束'],
      ['end'],
    ]),
  ];
  for (const [id, name, labels, to] of nodes) {
    const path = dir + id + '.mp4',
      d = duration(path);
    const exits = labels.map((label, i) =>
      route('r' + i, label, i === labels.length - 1 ? undefined : when('choice', 'v' + i)),
    );
    const targets =
      labels.length > 1
        ? [
            field('choice', 'select', name, rect(0.12, 0.55, 0.76, 0.22), {
              required: true,
              options: opts(...labels),
            }),
          ]
        : [field('next', 'inspect', name, rect(0.2, 0.56, 0.6, 0.12), { feedback: '自己的想法可以改变。' })];
    const c = clip(
      id,
      name,
      targets,
      {
        exits,
        escape: route('exit', '安静结束'),
        submitLabel: labels.length > 1 ? '确定' : labels[0],
      },
      d - 0.5,
    );
    p.scene(id, name, path, [c], d);
    to.forEach((k, i) => p.link(id, k, 'r' + i));
    p.link(id, 'end', 'exit');
  }
  p.scene('end', '安静结束', dir + 'quiet.jpg', [], 60, true);
  return p;
}
function bridge() {
  const p = new Sample('bridge', '纸桥实验 · 模拟条件下的承重');
  const dir = web + 'steam/media/';
  const predict = (id: string) =>
    field(id, 'number', '预测稳住几枚', rect(0.15, 0.21, 0.7, 0.13), { required: true, min: 0, max: 100 });
  p.scene('start', '模拟实验', dir + 'overhead.jpg', [
    clip(
      'start',
      '相同跨度、纸张、硬币 · 模拟实验',
      [
        predict('guess'),
        field('paper', 'select', '先试哪一种', rect(0.2, 0.5, 0.6, 0.18), {
          options: opts('平放纸面', '手风琴折法'),
          required: true,
        }),
      ],
      { exits: [route('flat', '平放', when('paper', 'v0')), route('go', '折纸')] },
    ),
  ]);
  for (const first of ['flat', 'fold']) {
    p.link('start', first + '1', first === 'flat' ? 'flat' : 'go');
    for (const round of [1, 2]) {
      const id = first + round,
        kind = round === 1 ? first : first === 'flat' ? 'fold' : 'flat',
        max = kind === 'flat' ? 3 : 6;
      if (round === 2)
        p.scene(id + 'predict', '第二轮预测', dir + kind + '-0.jpg', [
          clip(id + 'predict', '换新纸，再预测', [predict('guess')], {}),
        ]).link(id + 'predict', id);
      const coin = field('coin', 'place', '硬币', rect(0.06, 0.62, 0.19, 0.14), {
        required: true,
        max,
        drop: rect(0.38, 0.4, 0.24, 0.21),
        accept: [String(max)],
        feedback: '观察纸面，滑落的那枚不计入读数',
        layer: rect(0, 0, 1, 1),
        options: Array.from({ length: max }, (_, i) => ({
          id: String(i + 1),
          label: i === max - 1 ? '滑落' : '稳住',
          transition: { assetId: p.asset(dir + kind + '-' + (i + 1) + '.mp4') },
          assetId: p.asset(dir + kind + '-' + (i === max - 1 ? 'slip' : i + 1) + '.jpg'),
        })),
      });
      p.scene(id, '模拟投币', dir + kind + '-0.jpg', [
        clip(
          id,
          '模拟实验 · 逐枚放到桥上，直到滑落',
          [
            coin,
            field('replay', 'inspect', '重看滑落', rect(0.73, 0.64, 0.22, 0.1), {
              when: when('coin', max),
              media: 'video',
              assetId: p.asset(dir + kind + '-' + max + '.mp4'),
              feedback: '最后一枚滑落',
            }),
            field('read', 'number', '稳住枚数', rect(0.32, 0.65, 0.35, 0.11), {
              when: when('coin', max),
              required: true,
              accept: [String(max - 1)],
              min: 0,
              max,
            }),
          ],
          {},
        ),
      ]);
      p.link(id, round === 1 ? first + '2predict' : first + 'compare');
    }
    const id = first + 'compare';
    const rows = [
      ['第一轮预测', 'start', 'guess'],
      ['稳住', first + '1', 'read'],
      ['第二轮预测', first + '2predict', 'guess'],
      ['稳住', first + '2', 'read'],
    ].map(([n, r, k], i) => view('v' + i, n, r, k, rect(0.02 + i * 0.245, 0.57, 0.23, 0.09)));
    const levels = opts('0 枚', '1 枚', '2 枚');
    p.scene(id, '同载比较', dir + 'overhead.jpg', [
      clip(
        id,
        '比较两桥 · 同载模拟',
        [
          ...rows,
          field('load', 'select', '同载', rect(0.19, 0.69, 0.62, 0.13), { options: levels, required: true }),
          ...levels.flatMap((o, j) =>
            ['flat', 'fold'].map((kind, i) =>
              field(kind + j, 'inspect', i ? '折纸' : '平放', rect(0.14 + i * 0.49, 0.45, 0.2, 0.09), {
                when: when('load', o.id),
                layer: rect(0.02 + i * 0.49, 0.07, 0.46, 0.39),
                media: 'image',
                assetId: p.asset(dir + kind + '-' + j + '.jpg'),
              }),
            ),
          ),
        ],
        { submitLabel: '结束并可重开' },
      ),
    ]).link(id, 'end');
  }
  p.scene('end', '重新开始可重做两轮', dir + 'overhead.jpg', [], 10, true);
  return p;
}
function meal() {
  const p = new Sample('meal', '17 号餐盘', '9:16'),
    dir = web + 'public/media/';
  const amounts = opts('半勺', '一平勺', '一满勺'),
    feel = opts('还有点饿', '差不多了', '已经饱了'),
    act = opts('又添半勺', '就此吃完', '吃饱停筷');
  p.scene('serve', '窗口', dir + 'ladle.jpg', [
    clip(
      'serve',
      '今天先盛多少？',
      [
        field('amount', 'select', '首盛', rect(0.08, 0.5, 0.84, 0.26), {
          required: true,
          options: amounts.map((o, i) => ({ ...o, assetId: p.asset(dir + 'state-' + i + '.jpg') })),
          layer: rect(0, 0, 1, 1),
        }),
      ],
      {
        exits: amounts.map((o, i) => route('s' + i, o.label, i === 2 ? undefined : when('amount', o.id))),
      },
    ),
  ]);
  for (let i = 0; i < 3; i++) {
    const id = 'tray' + i;
    p.link('serve', id, 's' + i);
    const exits = feel.map((o, j) => route('f' + j, o.label, j === 2 ? undefined : when('feel', o.id)));
    p.scene(id, '看看餐盘', dir + 'state-' + i + '.jpg', [
      clip(
        id,
        '还饿吗？',
        [field('feel', 'select', '胃口', rect(0.06, 0.58, 0.88, 0.19), { required: true, options: feel })],
        { exits },
      ),
    ]);
    for (let j = 0; j < 3; j++) {
      const choice = id + 'f' + j;
      p.link(id, choice, 'f' + j);
      p.scene(choice, '桌边决定', dir + 'state-' + i + '.jpg', [
        clip(
          choice,
          feel[j].label,
          [field('action', 'select', '决定', rect(0.05, 0.54, 0.9, 0.24), { required: true, options: act })],
          {
            exits: act.map((o, k) => route('a' + k, o.label, k === 2 ? undefined : when('action', o.id))),
          },
        ),
      ]);
      for (let k = 0; k < 3; k++) {
        const code = choice + 'a' + k,
          file = dir + 'action-' + i + '-' + ['add' + j, 'finish', 'stop'][k] + '.mp4';
        p.link(choice, code, 'a' + k);
        const left =
          k === 1 || (!k && !j)
            ? '饭和菜都吃完了'
            : k === 2
              ? ['两三口饭', '约四分之一勺饭', '约半勺饭'][i] + '和几口菜'
              : j === 1
                ? '添的饭剩两三口，还有一点菜'
                : '原有的饭、添饭的大半和几口菜';
        const fields = [
          view('amount', '第一次盛饭', 'serve', 'amount', rect(0.08, 0.19, 0.84, 0.1), { options: amounts }),
          view('feel', '当时胃口', id, 'feel', rect(0.08, 0.32, 0.84, 0.1), { options: feel }),
          view('act', '桌边决定', choice, 'action', rect(0.08, 0.45, 0.84, 0.1), { options: act }),
          view('left', '盘里剩下', choice, 'action', rect(0.08, 0.58, 0.84, 0.14), {
            options: [{ id: act[k].id, label: left }],
          }),
        ];
        const d = duration(file);
        p.scene(
          code,
          '17 号餐盘小票',
          file,
          [clip(code, '慢慢看完再离开', fields, { submitLabel: '离开' }, d - 0.5)],
          d,
        ).link(code, 'end');
      }
    }
  }
  p.scene('end', '午休结束', dir + 'cover.jpg', [], 10, true);
  return p;
}
function clues() {
  const p = new Sample('clues', '档案室 · 复核变更');
  const targets = ['日期', '时间', '地点'].map((name, i) =>
    field('row' + i, 'step', name, rect(0.085, 0.377 + i * 0.086, 0.495, 0.078), {
      required: true,
      feedback: ['六月六日应为十三日', '应在下午两点开会', '应去二楼培训室'][i],
    }),
  );
  p.scene('check', '校对通知', work + 'edit-start.png', [
    clip('check', '从上往下复核通知与便签不符的三行', targets, {
      sequence: targets.map((t) => t.id),
      submitLabel: '签发更正',
    }),
  ]);
  p.link('check', 'end').scene('end', '复核通过', work + 'ready.png', [], 12, true);
  return p;
}
function poster() {
  const p = new Sample('poster', '夜市 · 招牌设计');
  const palette = JSON.parse(readFileSync(tmp + 'palette.json', 'utf8'));
  const options = palette.shop.map(([label, color]: string[], j: number) => ({
    id: 'v' + j,
    label,
    color,
    assetId: p.asset(tmp + 'shop' + j + '.png'),
  }));
  const layer = rect(0.02, 0.13, 0.64, 0.61);
  const background = tmp + 'base.png';
  p.scene('design', '开张', background, [
    clip(
      'design',
      '为街角小店配色并取名',
      [
        field('paint', 'color', '门面', rect(0.68, 0.16, 0.31, 0.4), { required: true, layer, options }),
        field('title', 'text', '店名', rect(0.17, 0.745, 0.66, 0.1), { required: true, maxLength: 12 }),
      ],
      { submitLabel: '挂招牌' },
    ),
  ]);
  p.link('design', 'open')
    .scene('open', '试营业', background, [
      clip(
        'open',
        '招牌已挂上',
        [
          view('color', '门面', 'design', 'paint', rect(0.69, 0.2, 0.28, 0.15), { options, layer }),
          view('sign', '招牌', 'design', 'title', rect(0.22, 0.27, 0.24, 0.086)),
        ],
        { cancel: route('again', '重新设计') },
      ),
    ])
    .link('open', 'design', 'again')
    .link('open', 'end');
  p.scene('end', '开张', background, [], 4, true);
  return p;
}
const samples = {
  clues,
  poster,
  horn: cabinet,
  wpsA: () => basic(true),
  artA: () => basic(false),
  wps: notice,
  art: exhibition,
  bridge,
  meal,
  peace,
};
async function run() {
  const actorName = 'req027-local-acceptance';
  const actor =
    (await database().query('SELECT id,username FROM users WHERE username=$1', [actorName])).rows[0] ??
    (await provisionUser(actorName, randomUUID()));
  for (const [key, make] of Object.entries(samples)) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(key)) continue;
    const folder = join(out, dirs[key], key);
    mkdirSync(folder, { recursive: true });
    const sample = make();
    const source = sample.archive();
    const report = previewProjectImport(source, key + '.zip');
    assert(report.canImport, JSON.stringify(report.issues.slice(0, 3)));
    const project = await commitProjectImport(actor, source, key + '.zip', randomUUID());
    const check = await checkPublication(actor, project.id);
    assert(check.canPublish, JSON.stringify(check.issues.slice(0, 4)));
    const version = await freezeVersion(actor, project.id, {
      commandId: randomUUID(),
      sourceRevision: project.revision,
    });
    const snapshot = (
      await database().query('SELECT snapshot FROM published_versions WHERE id=$1', [version.id])
    ).rows[0].snapshot;
    const archive = await exportProjectArchive(actor, project.id);
    const copy = await commitProjectImport(actor, archive, key + '-export.zip', randomUUID());
    const canonical = (doc: ProjectDocument, assets: { id: string; name: string }[]) => {
      let s = JSON.stringify(playbackSnapshot(doc, 'frozen'));
      for (const a of assets) s = s.replaceAll(a.id, a.name);
      return JSON.parse(s);
    };
    assert.deepEqual(canonical(project, project.assets), canonical(copy, copy.assets));
    const files = unzipSync(archive);
    const manifest = JSON.parse(strFromU8(files[projectArchiveManifest]));
    const fingerprints = manifest.assets.map((a: any) => ({
      id: a.id,
      name: a.name,
      sha256: hash(files[a.path]),
    }));
    const record = {
      projectId: project.id,
      revision: project.revision,
      versionId: version.id,
      copyId: copy.id,
      format: snapshot.schemaVersion,
      sha256: hash(archive),
      files: fingerprints,
      warnings: check.issues,
      roundTrip: true,
    };
    writeFileSync(join(folder, 'project.backup.zip'), archive);
    writeFileSync(join(folder, 'snapshot.json'), JSON.stringify(snapshot));
    writeFileSync(join(folder, 'receipt.json'), JSON.stringify(record, null, 2));
    console.log(key, project.id, version.id, project.assets.length, check.issues.length);
  }
}
run()
  .catch((e) => {
    console.error(
      e.message?.slice(0, 600),
      e.stack
        ?.split('\n')
        .filter((s: string) => s.includes(' at '))
        .slice(0, 4),
    );
    process.exitCode = 1;
  })
  .finally(() => database().end());

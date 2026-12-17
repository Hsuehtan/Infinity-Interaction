// Designed at 960 × 540. All positions are reconstructed from clip data and the requested frame.
const unit = (n) => Math.max(0, Math.min(1, n));
const progress = (frame, a, b) => unit((frame - a) / (b - a));
const ease = (t) => t * t * (3 - 2 * t);

function box(g, x, y, width, height, fill) {
  g.fillStyle = fill;
  g.fillRect(x, y, width, height);
}
function stroke(g, points, color, width = 2) {
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke();
}
function shape(g, points, fill) {
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}
function dot(g, x, y, r, fill) {
  g.beginPath();
  g.arc(x, y, r, 0, 2 * Math.PI);
  g.fillStyle = fill;
  g.fill();
}
function label(s, value, x, y, size, color, weight = 500) {
  s.g.fillStyle = color;
  s.g.font = weight + ' ' + size + 'px ' + s.style.font;
  s.g.fillText(String(value), x, y);
}
function photo(g, image, x, y, width, height) {
  const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
  const w = image.naturalWidth * scale,
    h = image.naturalHeight * scale;
  g.drawImage(image, x + (width - w) / 2, y + (height - h) / 2, w, h);
}
function compare(s) {
  const { g, f, q, art, copy, style } = s;
  const enter = ease(progress(f, q.incoming, q.align));
  const mark = ease(progress(f, q.align, q.read));
  box(g, 0, 0, 960, 540, style.paper);
  label(s, copy.title, 46, 80, 43, style.ink, 700);
  stroke(
    g,
    [
      [46, 106],
      [914, 106],
    ],
    style.ink,
  );
  label(s, copy.context, 46, 151, 22, style.ink);
  const left = 55 + 128 * (1 - enter),
    right = 515 + 480 * (1 - enter);
  for (const [x, img] of [
    [left, art.signed],
    [right, art.incoming],
  ]) {
    box(g, x + 5, 198, 396, 212, '#baae91');
    box(g, x, 192, 396, 212, '#fbf4dd');
    photo(g, img, x, 192, 396, 212);
  }
  for (const x of [left, right]) {
    for (const [row, offset, width] of copy.marks) {
      if (mark)
        stroke(
          g,
          [
            [x + 396 * offset, 192 + 212 * row],
            [x + 396 * (offset + width * mark), 192 + 212 * row],
          ],
          style.red,
          3,
        );
    }
  }
  if (f >= q.read) label(s, copy.prompt, 55, 476, 25, style.ink);
}
function flow(s) {
  const { g, f, q, copy, data } = s;
  const t = progress(f, q.rain, q.stop);
  const total = t * data.incoming;
  const caps = data.capacities ?? [data.capacity];
  const ceiling = data.scaleMax ?? Math.max(...caps, ...caps.map((cap) => data.incoming - cap));
  const paired = caps.length === 2;
  const base = 383,
    px = 138 / ceiling;
  box(g, 0, 0, 960, 540, '#142d31');
  label(s, copy.title, 44, 69, 40, '#f5ebce', 700);
  label(s, copy.context, 45, 110, 21, '#bad4c7');
  for (const [index, cap] of caps.entries()) {
    const x = paired ? 52 + 462 * index : 180;
    const tankX = x + 82,
      tankW = paired ? 99 : 161;
    const trayX = tankX + tankW + 67,
      trayW = paired ? 88 : 140;
    const stored = Math.min(cap, total),
      excess = total - stored;
    const rim = base - cap * px;
    const roofY = 219;
    // The same input is repeated for each design; neither tank takes water from the other.
    label(
      s,
      (paired ? ['方案 A', '方案 B'][index] + '　' : '') + copy.limit + ' ' + cap + ' L',
      x,
      168,
      24,
      '#f2e5c4',
      650,
    );
    shape(
      g,
      [
        [x, roofY - 9],
        [x + 63, roofY - 33],
        [x + 113, roofY - 8],
        [x + 51, roofY + 15],
      ],
      '#b5ac83',
    );
    stroke(
      g,
      [
        [x + 50, roofY + 16],
        [x + 112, roofY - 7],
        [x + 123, roofY + 2],
      ],
      '#cac4a0',
      4,
    );
    const surface = base - stored * px;
    if (t > 0 && t < 1) {
      for (let i = 0; i < 10; i++) {
        const dx = x + 10 + ((i * 23) % 83),
          dy = roofY - 45 + ((f * 2 + i * 11) % 20);
        stroke(
          g,
          [
            [dx, dy],
            [dx - 3, dy + 6],
          ],
          '#a2d4cc',
        );
      }
      stroke(
        g,
        [
          [x + 123, roofY + 2],
          [x + 123, surface],
        ],
        '#77c1b0',
        3,
      );
    }
    box(g, tankX + 2, surface, tankW - 4, stored * px, '#64ad9e');
    stroke(
      g,
      [
        [tankX, rim],
        [tankX, base],
        [tankX + tankW, base],
        [tankX + tankW, rim],
      ],
      '#dae6cd',
      3,
    );
    // The second reading is a graduated collection measure; its scale matches the tank.
    box(g, trayX + 2, base - excess * px, trayW - 4, excess * px, '#75b3ba');
    stroke(
      g,
      [
        [trayX, base - 138],
        [trayX, base],
        [trayX + trayW, base],
        [trayX + trayW, base - 138],
      ],
      '#bed5cb',
      2,
    );
    for (let j = 1; j <= 4; j++) {
      const tick = base - (138 * j) / 4;
      stroke(
        g,
        [
          [trayX, tick],
          [trayX + 8, tick],
        ],
        '#bed5cb',
        1.5,
      );
    }
    if (excess > 0) {
      const y = rim + 2,
        spout = tankX + tankW;
      stroke(
        g,
        [
          [spout, y],
          [spout + 30, y],
          [spout + 41, y + 9],
        ],
        '#82cabe',
        4,
      );
      shape(
        g,
        [
          [spout + 34, y + 10],
          [spout + 45, y + 13],
          [spout + 42, y + 2],
        ],
        '#82cabe',
      );
    }
    label(s, copy.tank, tankX, base + 35, 20, '#dae6cd');
    label(s, copy.tray, trayX, base + 35, 20, '#dae6cd');
    label(s, stored.toFixed(1) + ' L', tankX, base + 72, 30, '#f5ebce', 700);
    label(s, excess.toFixed(1) + ' L', trayX, base + 72, 30, '#f5ebce', 700);
  }
  label(
    s,
    (paired ? '每个屋面 · ' : '') + copy.supply + ' ' + total.toFixed(1) + ' L',
    45,
    508,
    23,
    '#bad4c7',
  );
}
function section(s) {
  const { g, f, q, copy, style } = s;
  const spread = ease(progress(f, q.open, q.inspect)) * (1 - ease(progress(f, q.close, q.settle)));
  box(g, 0, 0, 960, 540, '#f1eede');
  label(s, copy.title, 44, 69, 42, style.ink, 700);
  label(s, copy.context, 46, 108, 20, '#49634d');
  const paints = [
    ['#a8b985', '#728865', '#53694e'],
    ['#bb9b71', '#987957', '#735e49'],
    ['#93acaa', '#668d91', '#51757b'],
  ];
  for (const i of [2, 1, 0]) {
    const y = 208 + i * 23 + (i - 1) * spread * 85;
    const [top, left, right] = paints[i];
    shape(
      g,
      [
        [110, y + 30],
        [375, y - 45],
        [568, y + 17],
        [305, y + 96],
      ],
      top,
    );
    shape(
      g,
      [
        [110, y + 30],
        [305, y + 96],
        [305, y + 117],
        [110, y + 51],
      ],
      left,
    );
    shape(
      g,
      [
        [305, y + 96],
        [568, y + 17],
        [568, y + 38],
        [305, y + 117],
      ],
      right,
    );
    if (i === 0)
      for (let j = 0; j < 12; j++) {
        const x = 214 + (j % 4) * 60 + (j % 3) * 8,
          z = y + 22 + Math.floor(j / 4) * 10;
        stroke(
          g,
          [
            [x - 5, z - 8],
            [x, z],
            [x + 5, z - 14],
          ],
          '#566d49',
          2,
        );
      }
    if (spread > 0) {
      g.save();
      g.globalAlpha = spread;
      stroke(
        g,
        [
          [559, y + 22],
          [612, y + 22],
          [650, y + 5],
        ],
        '#647362',
      );
      label(s, copy.layers[i], 663, y + 12, 24, style.ink);
      g.restore();
    }
  }
  label(s, copy.caption, 46, 497, 20, '#48604a');
}
function proof(s) {
  const { g, f, q, copy, data, style } = s;
  box(g, 0, 0, 960, 540, '#203b35');
  label(s, copy.title, 46, 77, 42, '#f8eed4', 700);
  const n = data.side,
    tile = Math.min(68, 280 / n),
    left = 103,
    bottom = 410;
  const draw = progress(f, q.build, q.finish) * (n * n - 1) + 1;
  const counts = [];
  let index = 0;
  for (let k = 0; k < n; k++) {
    counts.push(2 * k + 1);
    const color = ['#d2b783', '#8dc6ae', '#e3dcca', '#b7c4d0'][k % 4];
    const ring = [];
    for (let y = 0; y <= k; y++) ring.push([k, y]);
    for (let x = k - 1; x >= 0; x--) ring.push([x, k]);
    for (const [x, y] of ring) {
      const a = unit(draw - index++);
      g.save();
      g.globalAlpha = 0.17 + 0.83 * a;
      stroke(
        g,
        [
          [left + x * tile, bottom - y * tile],
          [left + (x + 1) * tile - 4, bottom - y * tile],
          [left + (x + 1) * tile - 4, bottom - (y + 1) * tile + 4],
        ],
        color,
      );
      if (a) box(g, left + x * tile, bottom - (y + 1) * tile + 4, tile - 4, (tile - 4) * a, color);
      g.restore();
    }
  }
  const seen = counts.filter((_, i) => draw > i * i);
  label(s, copy.context, 446, 206, 24, '#c3d3b9');
  label(s, seen.join(' + '), 445, 276, 44, '#f5ebc9', 700);
  if (f >= q.finish) label(s, '= ' + n + ' × ' + n + ' = ' + n * n, 446, 347, 38, '#c9cb97');
}
function operation(s) {
  const { g, f, q, copy, style } = s;
  const travel = ease(progress(f, q.move, q.press)),
    done = f >= q.ack;
  box(g, 0, 0, 960, 540, '#e6ece6');
  label(s, copy.title, 48, 73, 42, style.ink, 700);
  box(g, 78, 119, 804, 342, '#f9f9f0');
  box(g, 78, 119, 804, 60, '#27453f');
  label(s, copy.context, 104, 159, 23, '#f2f3dc');
  label(s, copy.job, 121, 259, 37, style.ink, 700);
  label(s, done ? copy.after : copy.before, 121, 313, 27, done ? '#8c452b' : '#376654');
  box(g, 578, 227, 225, 73, done ? '#dae1d6' : f >= q.press ? '#203e34' : '#3d6556');
  label(s, done ? copy.after : copy.action, 602, 275, 26, done ? style.ink : '#ffffff', 600);
  if (done) label(s, copy.receipt, 121, 405, 23, style.ink);
  const x = 342 + 339 * travel,
    y = 371 - 98 * travel;
  shape(
    g,
    [
      [x, y],
      [x + 7, y + 31],
      [x + 14, y + 21],
      [x + 28, y + 22],
    ],
    '#b35236',
  );
}
function trend(s) {
  const { g, f, q, copy, data, style } = s;
  box(g, 0, 0, 960, 540, '#f1ede2');
  label(s, copy.title, 49, 78, 43, style.ink, 700);
  label(s, copy.context, 51, 124, 21, '#525b55');
  const left = 103,
    right = 850,
    base = 413,
    top = 176;
  const max = data.axisMax,
    vals = data.values;
  const pos = vals.map((v, i) => [
    left + (i * (right - left)) / (vals.length - 1),
    base - (v / max) * (base - top),
  ]);
  for (let k = 0; k <= 4; k++) {
    const y = base - ((base - top) * k) / 4;
    stroke(
      g,
      [
        [left, y],
        [right, y],
      ],
      '#ccc8ba',
    );
    label(s, String((max * k) / 4), 51, y + 6, 18, style.ink);
  }
  pos.forEach(([x], i) => label(s, copy.periods[i], x - 18, base + 41, 19, style.ink));
  const reveal = progress(f, q.trace, q.last) * (vals.length - 1);
  for (let i = 0; i < vals.length; i++) {
    const [x, y] = pos[i];
    if (i > 0 && reveal > i - 1) {
      const [px, py] = pos[i - 1],
        t = unit(reveal - i + 1);
      stroke(
        g,
        [
          [px, py],
          [px + (x - px) * t, py + (y - py) * t],
        ],
        '#326d63',
        5,
      );
    }
    if (i <= reveal) dot(g, x, y, 6, '#295950');
  }
  if (f >= q.inspect) {
    const [x, y] = pos[data.focusIndex];
    dot(g, x, y, 9, style.red);
    label(s, String(vals[data.focusIndex]) + ' ' + copy.unit, x - 25, y - 18, 22, style.ink, 700);
  }
  label(s, copy.source, 51, 504, 17, '#525b55');
}
const templates = {
  'document-compare': { draw: compare, beats: ['incoming', 'align', 'read'] },
  'quantity-flow': { draw: flow, beats: ['rain', 'stop'] },
  'system-section': { draw: section, beats: ['open', 'inspect', 'close', 'settle'] },
  'board-proof': { draw: proof, beats: ['build', 'finish'] },
  'operation-focus': { draw: operation, beats: ['move', 'press', 'ack'] },
  'data-trend': { draw: trend, beats: ['trace', 'last', 'inspect'] },
};
export function validateTreatment(clip) {
  const { template, cues, data, copy } = clip;
  const require = (ok, field) => {
    if (!ok) throw new Error(clip.clipKey + ' / ' + field + '：请核对模板参数');
  };
  require(Object.hasOwn(templates, template), 'template');
  let previous = -1;
  for (const name of templates[template].beats) {
    require(Number.isInteger(cues[name]) && cues[name] > previous && cues[name] < clip.frameCount, name);
    previous = cues[name];
  }
  require(Object.keys(cues).every(
    (name) => templates[template].beats.includes(name) || name.startsWith('mark_'),
  ), 'cues（额外的旁白或审阅标记以 mark_ 开头）');
  require(typeof copy?.title === 'string' && typeof copy.context === 'string', 'copy');
  if (template === 'document-compare') {
    require(clip.art?.signed && clip.art?.incoming, 'art');
    require(Array.isArray(copy.marks) &&
      copy.marks.every(
        (row) =>
          Array.isArray(row) &&
          row.length === 3 &&
          row.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) &&
          row[1] + row[2] <= 1,
      ), 'marks');
  }
  if (template === 'quantity-flow') {
    require(Number.isFinite(data?.incoming) && data.incoming >= 0, 'incoming');
    const caps = data.capacities ?? [data.capacity];
    require(Array.isArray(caps) &&
      (data.capacities === undefined
        ? caps.length === 1
        : caps.length === 2 && data.capacity === undefined) &&
      caps.every((v) => Number.isFinite(v) && v > 0), 'capacity 或 capacities');
    require(data.scaleMax === undefined ||
      (Number.isFinite(data.scaleMax) &&
        caps.every((v) => data.scaleMax >= Math.max(v, data.incoming - v))), 'scaleMax');
  }
  if (template === 'system-section') require(copy.layers?.length === 3, 'layers');
  if (template === 'board-proof')
    require(Number.isInteger(data?.side) && data.side >= 2 && data.side <= 5, 'side (2–5)');
  if (template === 'data-trend') {
    require(Number.isFinite(data?.axisMax) &&
      data.axisMax > 0 &&
      Array.isArray(data.values) &&
      data.values.length >= 2 &&
      data.values.length === copy.periods?.length, 'axisMax / values / periods');
    require(data.values.every((n) => Number.isFinite(n) && n >= 0 && n <= data.axisMax) &&
      Number.isInteger(data.focusIndex) &&
      data.focusIndex >= 0 &&
      data.focusIndex < data.values.length, 'values / focusIndex');
  }
}
export function drawScene(g, clip, f, images, style) {
  const art = Object.fromEntries(
    Object.entries(clip.art ?? {}).map(([slot, id]) => [slot, images.get(id)]),
  );
  templates[clip.template].draw({ g, f, q: clip.cues, art, copy: clip.copy, data: clip.data, style });
}

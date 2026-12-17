// The five treatments share the room, palette and actors. All time comes from the input frame.
const clamp = (n) => Math.max(0, Math.min(1, n));
function ramp(frame, first, last) {
  const t = clamp((frame - first) / Math.max(1, last - first));
  return t * t * (3 - 2 * t);
}
const mix = (a, b, t) => a + (b - a) * t;
function layer(g, opacity, paint) {
  if (opacity <= 0) return;
  g.save();
  g.globalAlpha *= clamp(opacity);
  paint();
  g.restore();
}
function path(g, d, fill, stroke, width = 1) {
  const p = new Path2D(d);
  if (fill) {
    g.fillStyle = fill;
    g.fill(p);
  }
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = width;
    g.stroke(p);
  }
}
function oval(g, x, y, rx, ry, color, outline, width = 1, angle = 0) {
  g.beginPath();
  g.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), angle, 0, 2 * Math.PI);
  if (color) {
    g.fillStyle = color;
    g.fill();
  }
  if (outline) {
    g.strokeStyle = outline;
    g.lineWidth = width;
    g.stroke();
  }
}
function camera(g, zoom, x, y, paint) {
  g.save();
  g.translate(270, 480);
  g.scale(zoom, zoom);
  g.translate(-x, -y);
  paint();
  g.restore();
}
function room(s) {
  s.g.drawImage(s.art.room, 0, 0, 540, 960);
}
function chair(g, x, y, scale) {
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  path(
    g,
    'M10 8q23-10 61-8l2 12-58 10z M15 18l6 69 8-1-4-69z M63 10l-1 72 7 2 4-76z',
    '#86745a',
    '#483f32',
    2,
  );
  path(g, 'm15 82 59-10 31 18-62 15z', '#ad9670', '#4b4637', 2);
  path(g, 'm17 87 8 2-2 43-6 2z m27 15 8-2-2 48-6 2z m51-14 7-2 4 46-6 2z', '#6b634c');
  g.restore();
}
function actor(s, x, y, scale, { arm = 0, hat = 1, sing = 0, look = 0, lean = 0 } = {}) {
  const g = s.g,
    img = s.art.actor;
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  g.translate(98, 435);
  g.rotate(lean);
  g.translate(-98, -435);
  g.drawImage(img, 0, 0, 200, 455, 0, 0, 200, 455);
  path(g, 'M84 74q6 ' + (1 + look * 2) + ' 11 0', null, '#514e42', 1.7);
  if (sing > 0.01) oval(g, 96, 99, 4, 1 + sing * 3, '#6e5246');
  g.save();
  g.translate(163, 211);
  g.rotate(arm);
  g.drawImage(img, 212, 92, 128, 76, -114, -36, 128, 76);
  g.restore();
  const hatX = mix(-6, 55, hat),
    hatY = mix(202, -18, hat);
  g.drawImage(img, 212, 12, 128, 50, hatX, hatY, 113, 46);
  g.restore();
}
function cabinet(s) {
  const { g } = s;
  path(g, 'M-35 690 569 622 570 674-30 751z', '#92754e', '#3c4234', 3);
  path(g, 'M-35 746 569 660 570 857-16 978z', '#4a4a3a');
  path(g, 'M-10 745 550 667v15L-12 764z', '#b29468');
  path(g, 'M-10 778 551 692m-551 232 551-109', null, '#756a50', 3);
  for (let i = 0; i < 4; i++) {
    const x = 10 + i * 143,
      y = 787 - i * 21;
    path(g, 'm' + x + ' ' + y + ' 115-17v95l-115 23z', null, '#756d51', 1.5);
  }
}
const mouths = [
  [91, 544, 0.85],
  [270, 484, 0.97],
  [440, 428, 1.03],
];
function horns(s, tremor = 0, dust = 0) {
  const { g, art, style, f } = s;
  path(g, 'M-22 733C48 731 87 686 154 681S229 692 278 617', null, '#24372d', 9);
  path(g, 'M-22 729C48 727 87 682 154 677S229 688 278 613', null, style.wire, 4.5);
  for (const [i, [x, y, z]] of mouths.entries()) {
    const jitter = i === 1 ? tremor : 0;
    g.save();
    g.translate(x, y + 154 * z);
    g.rotate(jitter * 0.009);
    g.scale(z, z);
    g.drawImage(art.horn, -80, -219, 160, 240);
    g.restore();
  }
  layer(g, dust, () => {
    for (let i = 0; i < 18; i++) {
      const life = (f * 0.012 + i * 0.41) % 1,
        x = 216 + i * 2.5 + life * 6,
        y = 463 + Math.sin(i * 0.9) * 11 - life * 23;
      layer(g, Math.sin(life * Math.PI), () => oval(g, x, y, 1.5, 0.9, style.paper));
    }
  });
}
function fullRoom(s, { zoom = 1, panX = 270, panY = 480, tremor = 0, dust = 0, hat = 1, lift = 0 } = {}) {
  camera(s.g, zoom, panX, panY, () => {
    room(s);
    chair(s.g, 420, 565, 0.65);
    actor(s, 274, 300, 0.82, { hat, arm: -0.28 * lift, lean: 0.025 * lift });
    cabinet(s);
    horns(s, tremor, dust);
  });
}
function text(s, value, x, y, size, alpha = 1, color = s.style.paper) {
  if (!value) return;
  layer(s.g, alpha, () => {
    s.g.fillStyle = color;
    s.g.font = '500 ' + size + 'px ' + s.style.font;
    s.g.textBaseline = 'alphabetic';
    s.g.fillText(value, x, y);
  });
}
function subtitle(s, line, alpha) {
  if (!line || alpha <= 0) return;
  const g = s.g;
  layer(g, alpha, () => {
    const shade = g.createLinearGradient(0, 742, 0, 960);
    shade.addColorStop(0, 'rgba(10,25,25,0)');
    shade.addColorStop(0.6, 'rgba(10,25,25,.82)');
    shade.addColorStop(1, 'rgba(10,25,25,.85)');
    g.fillStyle = shade;
    g.fillRect(0, 742, 540, 218);
    text(s, line, 36, 871, 24);
  });
}
function kineticType(s) {
  const { f, q, copy, g } = s,
    ask = ramp(f, q.question, q.question + 30),
    shift = ramp(f, q.hand, q.rest);
  const quiet = 1 - ramp(f, q.answerSpace + 38, q.hand);
  fullRoom(s, {
    zoom: 1.05 - 0.05 * shift,
    panX: 264 + 6 * shift,
    panY: 473 + 7 * shift,
    hat: 1,
    lift: shift,
  });
  layer(g, quiet, () => {
    const shade = g.createLinearGradient(0, 0, 40, 440);
    shade.addColorStop(0, 'rgba(17,38,39,.9)');
    shade.addColorStop(1, 'rgba(17,38,39,0)');
    g.fillStyle = shade;
    g.fillRect(0, 0, 540, 440);
    text(s, copy.title, 36, 97, 53, 1 - ask);
    text(s, copy.voice, 38, 75, 18, ask, s.style.brass);
    for (const [i, line] of (copy.lines ?? []).entries()) {
      const t = ramp(f, q.question + i * 26, q.question + 26 + i * 26);
      text(s, line, 36 + 12 * (1 - t), 142 + i * 57, 43, t);
    }
  });
}
function archive(s) {
  const { f, q, g, copy } = s,
    lift = ramp(f, q.lift, q.detail),
    detail = ramp(f, q.detail, q.read);
  const lower = ramp(f, q.return, q.rest),
    height = lift * (1 - lower);
  fullRoom(s, { zoom: 1.025, panY: 479, hat: 1 });
  layer(g, 0.34 * height, () => {
    g.fillStyle = '#122b2b';
    g.fillRect(0, 0, 540, 960);
  });
  const zoom = 0.82 + 0.3 * height + 0.44 * detail * (1 - lower);
  g.save();
  g.translate(234 + 22 * height - 65 * detail * (1 - lower), 872 - 372 * height);
  g.rotate(-0.15 + 0.13 * height);
  g.scale(zoom, zoom);
  g.fillStyle = '#172621';
  g.fillRect(-174, -134, 363, 292);
  g.drawImage(s.art.photo, -180, -145, 360, 290);
  path(g, 'M-181 114q14-36 25-30 8 4 4 16l-4 12 11 26-8 15-32-12z', '#b49a79', '#6e6955', 1.8);
  g.restore();
  subtitle(s, copy.caption, ramp(f, q.read, q.read + 18) * (1 - ramp(f, q.return - 15, q.return + 8)));
}
function echo(s, index, start) {
  const age = s.f - start;
  if (age < 0 || age > 48) return;
  const [x, y] = mouths[index];
  for (let n = 0; n < 2; n++) {
    const t = clamp((age - n * 8) / 40);
    layer(s.g, Math.sin(t * Math.PI) * 0.65, () =>
      oval(s.g, x, y, 30 + 43 * t, 21 + 32 * t, null, s.style.paper, 1.8, -0.15),
    );
  }
}
function signalPath(s) {
  const { q, f, g, copy } = s;
  if (q.trace !== undefined) {
    const near = ramp(f, q.trace, q.breathe) * (1 - ramp(f, q.hat, q.settle));
    const wave = ramp(f, q.breathe - 14, q.breathe + 12) * (1 - ramp(f, q.hat + 12, q.settle));
    const hat = 1 - ramp(f, q.hat, q.settle - 24);
    fullRoom(s, {
      zoom: 1 + 0.16 * near,
      panX: 270 - 9 * near,
      panY: 480 + 34 * near,
      tremor: Math.sin(f * 0.43) * wave,
      dust: wave,
      hat,
      lift: 1 - hat,
    });
  } else {
    const lean = ramp(f, 0, q.tapLeft) * (1 - ramp(f, q.breathe + 45, q.rest));
    fullRoom(s, {
      zoom: 1 + 0.08 * lean,
      panY: 480 + 10 * lean,
      tremor:
        Math.sin(f * 0.42) * ramp(f, q.breathe, q.breathe + 12) * (1 - ramp(f, q.breathe + 52, q.rest)),
      hat: 1,
    });
    // Pulse locations follow the same camera as their source.
    camera(g, 1 + 0.08 * lean, 270, 480 + 10 * lean, () => {
      echo(s, 0, q.tapLeft);
      echo(s, 2, q.tapRight);
      echo(s, 1, q.breathe);
    });
    g.save();
    g.translate(-28 - 70 * (1 - lean), 630 + 66 * (1 - lean));
    g.rotate(-0.25);
    path(g, 'M30 175C-16 75 6 6 56 6q54 3 62 87', null, '#292f2a', 14);
    path(g, 'M31 171C-9 74 9 10 56 11q48 4 56 81', null, '#aa9f78', 3);
    oval(g, 112, 104, 19, 32, '#4b5142', '#ad9e75', 4);
    g.restore();
    subtitle(s, copy.caption, ramp(f, q.breathe + 16, q.breathe + 32) * (1 - ramp(f, q.rest - 28, q.rest)));
  }
}
function morph(s) {
  const { g, q, f, copy } = s;
  const travel = ramp(f, q.travel, q.tile),
    tile = ramp(f, q.tile, q.rest);
  fullRoom(s, { hat: 0, lift: 1 });
  // One ellipse starts in the flared mouth, flattens along the rail, then rests on the floor tile.
  layer(g, travel, () => {
    room(s);
    chair(g, 426, 578, 0.72);
    path(g, 'M105 792l109-31 95 22-113 43z', '#b9a47d', '#dac9a0', 2);
    const step = ramp(f, q.step, q.rest);
    actor(s, 338 - 224 * step, 383 + 3 * Math.sin(step * Math.PI * 4), 0.9, {
      hat: 0,
      arm: -0.14 * step,
      lean: 0.035 * Math.sin(step * Math.PI * 2),
    });
  });
  const note = ramp(f, q.sing, q.sing + 12),
    fade = 1 - ramp(f, q.step, q.rest);
  for (let i = 0; i < 4; i++) {
    const life = clamp((f - q.sing - i * 9) / 50);
    const x = mix(mix(270, 370, travel), 202, tile),
      y = mix(mix(484, 556, travel), 792, tile);
    layer(g, note * fade * (1 - 0.18 * i), () =>
      oval(
        g,
        x,
        y,
        34 + i * 8 + life * 20,
        mix(22 + i * 4, 7 + i * 1.8, travel),
        null,
        s.style.brass,
        1.8,
        -0.16,
      ),
    );
  }
  subtitle(s, copy.caption, ramp(f, q.rest - 22, q.rest + 6));
}
function puppet(s) {
  const { g, f, q, copy } = s,
    fall = ramp(f, q.power, q.breathe - 12);
  // Direct cut to the listener. The window remains a fill light when the cabinet goes dark.
  const closer = ramp(f, q.breathe, q.sing + 30) * (1 - ramp(f, q.release, q.chair));
  const reach = ramp(f, q.chair, q.chair + 45),
    back = ramp(f, q.chair + 42, q.rest);
  camera(g, 1.06 + 0.14 * closer, 273 + 18 * closer, 486 - 43 * closer, () => {
    room(s);
    layer(g, fall * 0.45, () => {
      g.fillStyle = '#0c262a';
      g.fillRect(0, 0, 540, 960);
    });
    chair(g, 113 + 63 * back, 571 + 16 * back, 0.94);
    const vocal = ramp(f, q.sing, q.sing + 6) * (1 - ramp(f, q.release - 12, q.release));
    actor(s, 167 + 18 * back, 247, 1.1, {
      hat: 0,
      arm: -0.17 - 0.57 * reach + 0.3 * back,
      lean: 0.04 * reach,
      look: closer,
      sing: vocal * (0.6 + 0.4 * Math.sin(f * 0.3)),
    });
    path(g, 'M-80 841 162 786l14 11L-48 869z', '#695f48', '#b6a074', 2);
  });
  subtitle(
    s,
    copy.caption,
    ramp(f, q.release - 8, q.release + 20) * (1 - ramp(f, q.rest - 16, q.rest + 10)),
  );
}
// Add one entry for a new painting style. Only its own slots and beats are required.
const cabinetArt = ['room', 'horn', 'actor'];
const treatments = {
  'kinetic-type': {
    draw: kineticType,
    art: cabinetArt,
    beats: ['establish', 'question', 'answerSpace', 'hand', 'rest'],
  },
  archive: {
    draw: archive,
    art: [...cabinetArt, 'photo'],
    beats: ['establish', 'lift', 'detail', 'read', 'return', 'rest'],
  },
  'signal-path': {
    draw: signalPath,
    art: cabinetArt,
    beats(clip) {
      return clip.cues.trace !== undefined
        ? ['establish', 'trace', 'breathe', 'hat', 'settle', 'operate']
        : ['establish', 'tapLeft', 'tapRight', 'breathe', 'rest'];
    },
  },
  morph: {
    draw: morph,
    art: cabinetArt,
    beats: ['establish', 'breathe', 'sing', 'travel', 'tile', 'step', 'rest'],
  },
  puppet: {
    draw: puppet,
    art: ['room', 'actor'],
    beats: ['establish', 'power', 'breathe', 'sing', 'release', 'chair', 'rest'],
  },
};

export function validateTreatment(clip) {
  const key = clip.template;
  if (!Object.hasOwn(treatments, key)) throw new Error(clip.clipKey + '：请先注册模板 ' + key);
  const treatment = treatments[key];
  const ordered = typeof treatment.beats === 'function' ? treatment.beats(clip) : treatment.beats;
  let last = -1;
  for (const name of ordered) {
    const n = clip.cues[name];
    if (!Number.isInteger(n) || n <= last || n >= clip.frameCount) {
      throw new Error(clip.clipKey + '：请检查该拍法所需的动作帧 ' + name);
    }
    last = n;
  }
  for (const slot of treatment.art) {
    if (!clip.art?.[slot]) throw new Error(clip.clipKey + '：该示例构图需要美术槽 ' + slot);
  }
}
export function drawScene(g, clip, f, images, style) {
  const paint = treatments[clip.template]?.draw;
  if (!paint) throw new Error('未注册的模板 ' + clip.template);
  g.fillStyle = style.ink;
  g.fillRect(0, 0, 540, 960);
  const art = Object.fromEntries(
    Object.entries(clip.art ?? {}).map(([slot, id]) => [slot, images.get(id)]),
  );
  paint({ g, f, art, style, q: clip.cues, copy: clip.copy ?? {}, clip });
}

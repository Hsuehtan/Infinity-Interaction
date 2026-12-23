// Local original vector backplates, rasterized before importing as ordinary project assets.
const fs = require('node:fs'),
  sharp = require('sharp'),
  { unzipSync } = require('fflate');
const base = '../tasks/requirements/REQ-027-interactive-clips/evidence/';
const dir = base + 'v2/source/';
fs.mkdirSync(dir, { recursive: true });
const old = unzipSync(fs.readFileSync(base + 'IC12/horn/project.backup.zip'));
const doc = JSON.parse(Buffer.from(old['project.infinite-interaction.json']));
const media = (name) => Buffer.from(old[doc.assets.find((a) => a.name === name).path]);
const fill = (x, y, w, h, color, r = 0) =>
  '<rect x="' +
  x +
  '" y="' +
  y +
  '" width="' +
  w +
  '" height="' +
  h +
  '" fill="' +
  color +
  '" rx="' +
  r +
  '"/>';
const text = (x, y, label, size, color = '#153c37', bold = 600) =>
  '<text text-anchor="middle" x="' +
  x +
  '" y="' +
  y +
  '" font-family="PingFang SC,Heiti SC,sans-serif" font-size="' +
  size +
  '" font-weight="' +
  bold +
  '" fill="' +
  color +
  '">' +
  label +
  '</text>';
const path = (d, color, stroke = 'none', w = 1) =>
  '<path d="' + d + '" fill="' + color + '" stroke="' + stroke + '" stroke-width="' + w + '"/>';
const circle = (x, y, r, color) =>
  '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + color + '"/>';
const glow = (id, a, b) =>
  '<radialGradient id="' +
  id +
  '"><stop stop-color="' +
  a +
  '"/><stop offset="1" stop-color="' +
  b +
  '"/></radialGradient>';
const grad = (id, colors) =>
  '<linearGradient id="' +
  id +
  '" x2="0.8" y2="1">' +
  colors.map((c, i) => '<stop offset="' + i / (colors.length - 1) + '" stop-color="' + c + '"/>').join('') +
  '</linearGradient>';
const image = (x, y, w, h) =>
  '<image href="data:image/png;base64,' +
  media('photo.png').toString('base64') +
  '" x="' +
  x +
  '" y="' +
  y +
  '" width="' +
  w +
  '" height="' +
  h +
  '" preserveAspectRatio="xMidYMid slice"/>';
const asset = async (name, body) => {
  const svg =
    '<svg width="1080" height="1920" viewBox="0 0 540 960" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><defs>' +
    glow('shade', '#2c4a44', '#09181f') +
    grad('brass', ['#6a381b', '#d9ad61', '#f8dea0', '#97703d', '#392516']) +
    glow('inside', '#171614', '#754022') +
    grad('teal', ['#447e6f', '#153631', '#0b241e']) +
    grad('warm', ['#f7f1dc', '#efe0bd']) +
    grad('wood', ['#805038', '#42281f', '#211819']) +
    '</defs>' +
    body +
    '</svg>';
  await sharp(Buffer.from(svg.replaceAll('<image href=', '<image xlink:href=')))
    .png()
    .toFile(dir + name + '.png');
};
const paper =
  fill(0, 0, 540, 960, 'url(#warm)') +
  Array.from(
    { length: 40 },
    (_, i) => fill(i * 16, 0, 1, 960, '#ddc79730') + fill(0, i * 24, 540, 1, '#ddc79730'),
  ).join('');
async function build() {
  fs.writeFileSync(dir + 'voice.mp3', media('sound.mp3'));
  fs.writeFileSync(dir + 'photo.png', media('photo.png'));
  const amber = '#f3dba5';
  const cut = 'M36 318H246V517H178V615H36Z';
  const stage =
    fill(0, 0, 540, 960, 'url(#shade)') +
    fill(0, 606, 540, 354, 'url(#wood)') +
    Array.from({ length: 14 }, (_, i) => fill(0, 610 + i * 27, 540, 1, '#c7855128')).join('') +
    fill(0, 596, 540, 10, '#100e0c') +
    path('M-10 270H550 M-10 273H550', 'none', '#efd59633') +
    path('M260 0L525 0L360 630L-120 730Z', '#f2d8910c') +
    text(270, 118, 'S O U N D    A R C H I V E     /     0 3', 13, amber) +
    text(270, 177, '谁在唱这首歌？', 35, '#fff2d6') +
    text(270, 222, '找出展柜里留下的两条线索', 19, '#d6e1d5', 400) +
    fill(277, 585, 233, 68, '#150f0e', 8) +
    fill(274, 571, 235, 66, 'url(#wood)', 7) +
    fill(268, 570, 245, 12, 'url(#brass)', 4) +
    path('M383 557Q350 536 334 484L426 479Q439 503 435 550Z', 'url(#brass)') +
    path('M394 542Q399 565 460 554Q503 554 491 512', 'none', '#b79058', 11) +
    text(389, 615, '03   /   1947', 16, amber) +
    '<ellipse cx="388" cy="407" rx="118" ry="119" fill="#0b1514"/>' +
    circle(388, 407, 113, 'url(#brass)') +
    circle(388, 407, 106, 'url(#inside)') +
    Array.from(
      { length: 16 },
      (_, i) =>
        '<g transform="rotate(' +
        i * 22.5 +
        ' 388 407)">' +
        path('M388 408L376 303L397 303Z', i % 2 ? '#fad59624' : '#fbe0a211') +
        path('M388 407L388 302', 'none', '#ffe79644', 1.5) +
        '</g>',
    ).join('') +
    circle(388, 407, 28, '#724c28') +
    circle(388, 407, 24, '#0e1716') +
    circle(388, 407, 17, '#080e10') +
    '<defs><clipPath id="cut">' +
    path(cut, 'white') +
    '</clipPath></defs><g transform="translate(3 7)">' +
    path(cut, '#0e1011') +
    '</g>' +
    path(cut, '#d1b784') +
    '<g clip-path="url(#cut)">' +
    image(45, 327, 192, 271) +
    '</g>' +
    path(cut, 'none', '#f8dfa5', 3) +
    text(104, 612, 'O C T    1 9 4 7', 11, '#443223') +
    path('M188 524v90l54-90Z', '#ffffff08') +
    fill(0, 705, 540, 255, '#091718aa') +
    text(270, 768, '旧城声音博物馆', 16, '#ceb889') +
    text(270, 799, '音  乐  厅     ·     典  藏  展  柜', 13, '#adab94', 400);
  await asset('archive', stage);
  await asset(
    'archive-end',
    fill(0, 0, 540, 960, 'url(#shade)') +
      image(154, 168, 232, 412) +
      text(270, 657, '录音与照片相符', 31, amber) +
      text(270, 704, '馆藏 03 号   ·   旧城合唱团', 20, '#dfdfcb'),
  );
  const bowl = (x, y, s, n) =>
    '<g transform="translate(' +
    x +
    ' ' +
    y +
    ') scale(' +
    s +
    ')"><ellipse cx="0" cy="89" rx="82" ry="14" fill="#774b2e33"/>' +
    fill(-35, 72, 70, 16, '#173e37', 5) +
    path('M-95 0Q-92 80 0 80Q92 80 95 0Z', 'url(#teal)') +
    '<ellipse rx="95" ry="39" fill="#366759" stroke="#14342e" stroke-width="3"/>' +
    '<ellipse cy="' +
    (8 - n * 8) +
    '" rx="' +
    (52 + n * 11) +
    '" ry="' +
    (22 + n * 7) +
    '" fill="#fff9e3"/>' +
    Array.from(
      { length: 34 },
      (_, i) =>
        '<ellipse cx="' +
        Math.sin(i * 13) * (39 + n * 7) +
        '" cy="' +
        (8 - n * 8 + Math.cos(i * 3) * (12 + n * 5)) +
        '" rx="4" ry="2" fill="#dfc994"/>',
    ).join('') +
    path('M-95 0Q-92 80 0 80Q92 80 95 0Q91 40 0 40Q-91 40 -95 0', 'url(#teal)') +
    path('M-93 1Q-43 68 93 4', 'none', '#dbb971', 4) +
    '</g>';
  const lunch =
    paper +
    text(270, 148, '一  人  食  堂     /     午  餐', 17, '#9b5738') +
    text(270, 215, '今天想吃多少？', 35) +
    text(270, 256, '点碗选择一份米饭。', 18, '#5a5b40', 400);
  await asset(
    'lunch',
    lunch +
      fill(0, 319, 540, 212, '#bc8e5124') +
      [0, 1, 2].map((i) => bowl(112 + 158 * i, 415, 0.71, i + 1)).join('') +
      ['少量', '适中', '多些'].map((n, i) => text(112 + 158 * i, 556, n, 22)).join('') +
      text(270, 714, '确认之前都能改选', 18, '#5a5b40', 400),
  );
  for (const [i, label] of ['少量', '适中', '多些'].entries())
    await asset(
      'bowl' + i,
      paper +
        text(270, 200, '你 的 午 餐', 21) +
        bowl(270, 407, 1.75, i + 1) +
        text(270, 665, label + '米饭已盛好', 34) +
        text(270, 712, '请端好餐盘，慢慢享用。', 20, '#5a5b40', 400),
    );
  const post =
    paper +
    fill(27, 98, 486, 731, '#fff9e9', 16) +
    Array.from({ length: 21 }, (_, i) => fill(i * 22 + 41, 117, 15, 5, i % 2 ? '#b13d2c' : '#235c63')).join(
      '',
    ) +
    text(270, 169, '海  岸  邮  局      /      0 7', 18, '#9e3e2e');
  const postage =
    '<svg width="640" height="520" viewBox="0 0 160 130" xmlns="http://www.w3.org/2000/svg"><defs><mask id="post">' +
    fill(0, 0, 160, 130, 'white') +
    Array.from(
      { length: 16 },
      (_, i) => circle(5 + 10 * i, 0, 3, 'black') + circle(5 + 10 * i, 130, 3, 'black'),
    ).join('') +
    Array.from(
      { length: 13 },
      (_, i) => circle(0, 5 + 10 * i, 3, 'black') + circle(160, 5 + 10 * i, 3, 'black'),
    ).join('') +
    '</mask></defs><g mask="url(#post)">' +
    fill(0, 0, 160, 130, '#ce9b62') +
    fill(8, 8, 144, 114, '#faeac6') +
    fill(11, 11, 138, 85, '#205860') +
    circle(106, 44, 22, '#eab670') +
    path('M11 82Q36 62 86 79T149 66V97H11Z', '#133d45') +
    path('M49 26L23 68H49ZM54 38V68H76ZM21 71H79L68 80H31Z', amber) +
    path('M88 76h32m-16 5h37M20 88h53M80 88h23', 'none', '#78b9ae', 2) +
    text(80, 115, '海岸邮政  ·  80 分', 13, '#9f472c') +
    '</g></svg>';
  await sharp(Buffer.from(postage))
    .png()
    .toFile(dir + 'postage.png');
  const slot =
    '<rect x="306" y="526" width="172" height="140" rx="6" stroke="#986c4f" stroke-dasharray="9 6" stroke-width="3" fill="none"/>' +
    path('M235 596H280M268 584L280 596L268 608', 'none', '#986c4f', 3);
  await asset(
    'letter',
    post +
      slot +
      text(270, 232, '寄一封明信片', 34) +
      text(270, 287, '写下收件人，把邮票贴进虚线框。', 19, '#394a47', 400) +
      fill(65, 325, 410, 1, '#c4b295') +
      fill(65, 486, 410, 1, '#c4b295') +
      text(270, 752, '可拖动，也可先点邮票，再点虚线框。', 18, '#635c4f', 400),
  );
  await asset(
    'stamp',
    post +
      text(270, 229, '依次盖上三枚邮戳', 32) +
      text(270, 285, '日出   →   帆船   →   灯塔', 24, '#9e3e2e') +
      [0, 1, 2]
        .map(
          (i) =>
            '<g transform="translate(' +
            (110 + i * 160) +
            ' 465)">' +
            circle(0, 0, 70, '#174d4e') +
            circle(0, 0, 66, '#fff9e9') +
            circle(0, 0, 60, '#174d4e') +
            [
              path('M-37 21H37L20 34H-20ZM-4 -40L-34 14H-4ZM4 -29V14H32Z', amber),
              circle(0, 0, 27, '#e6a355') +
                path('M-46 8H46V40H-46Z', '#174d4e') +
                path('M-42 9H42M-35 18H35M-20 27H20', 'none', amber, 4),
              path('M-22 35H22L13 -10H-13ZM-17 -15H17V-30H-17ZM-22 -35L0 -46L22 -35Z', amber) +
                fill(-9, -25, 18, 7, '#174d4e'),
            ][i] +
            '</g>',
        )
        .join('') +
      text(270, 679, '次序错了，可从上一步接着盖。', 19),
  );
  await asset(
    'ticket',
    post +
      text(270, 268, '已交寄', 37) +
      text(270, 324, '收  件  人', 18, '#9e3e2e') +
      fill(65, 350, 410, 1, '#c4b295') +
      fill(65, 503, 410, 1, '#c4b295') +
      text(270, 610, '三枚邮戳已盖齐', 23) +
      text(270, 690, 'P O S T C A R D   /   0 7', 17),
  );
  await asset(
    'sent',
    post + text(270, 451, '海风捎去了你的问候', 31) + text(270, 534, 'P O S T C A R D   /   0 7', 17),
  );
}
build().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

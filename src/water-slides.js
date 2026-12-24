import { WATER_EXPERIMENTS } from './data/water-experiments.js';

const FONT = '"Microsoft YaHei UI","Microsoft YaHei",sans-serif';
const INK = '#173f3a';
const MUTED = '#42685c';
const ICE = '#256c9c';
const WATER = '#167967';
const GAS = '#6c568d';
const HEAT = '#a15329';

export const WATER_EXPERIMENT = { x: 680, y: 228, width: 855, height: 590 };

const STATES = [
  { label: '固态', name: '冰', note: '有固定形状', color: ICE },
  { label: '液态', name: '水', note: '形状随容器改变', color: WATER },
  { label: '气态', name: '水蒸气', note: '肉眼看不见', color: GAS }
];

const ENGLISH_SLIDE_TEXT = {
  '小学科学 · 水的三态变化': 'Science · Water',
  认识物态: 'States of matter', 水的三种状态: 'The three states of water',
  固态: 'Solid', 液态: 'Liquid', 气态: 'Gas',
  冰: 'Ice', 水: 'Water', 水蒸气: 'Water vapor',
  有固定形状: 'Keeps its shape', 形状随容器改变: 'Takes the container’s shape', 肉眼看不见: 'Invisible',
  比较变化: 'Compare the changes',
  冰与水可以互相转化: 'Water and ice can change into each other',
  水与水蒸气可以互相转化: 'Water and vapor can change into each other',
  '熔化 · 吸热': 'Melting · Absorbs heat', '凝固 · 放热': 'Freezing · Releases heat',
  '汽化 · 吸热': 'Vaporization · Absorbs heat', '液化 · 放热': 'Condensation · Releases heat',
  物态变化: 'Changes of state', 课堂总结: 'Summary',
  '三种状态，四种变化': 'Three states, four changes',
  '哪些变化吸热，哪些放热？': 'Which changes absorb or release heat?',
  吸热: 'Absorbs heat', 放热: 'Releases heat', 遇冷放热: 'Releases heat as it cools',
  熔化: 'Melting', 凝固: 'Freezing', 汽化: 'Vaporization', 液化: 'Condensation',
  实验观察: 'Experiment', 观察水杯中的气泡: 'Watch the bubbles',
  观察冷盖下的小水滴: 'Look for droplets under the cool lid',
  冰吸热变成水: 'Ice melts into water', 水放热变成冰: 'Water freezes into ice',
  水吸热变成水蒸气: 'Water turns into vapor', 水蒸气遇冷: 'Water vapor cools', 变成小水滴: 'Tiny droplets form',
  '固态 → 液态': 'Solid → Liquid', '液态 → 固态': 'Liquid → Solid',
  '液态 → 气态': 'Liquid → Gas', '气态 → 液态': 'Gas → Liquid',
  '冰块缩小，液态水增多': 'The ice shrinks as liquid water collects.',
  '表面开始结冰，冰层逐渐扩大': 'Watch ice spread across the surface.',
  观察沸腾时的气泡与水位: 'Watch the bubbles and the water level.',
  观察冷盖: 'Watch the cool lid', 观察盖底的小水滴: 'Look for droplets under the lid.',
  '从冰变成水，物质仍然是水。': 'Ice and liquid water are the same substance.',
  '水在冷却过程中向周围放热。': 'Water releases heat to its surroundings.',
  '沸腾是汽化的一种方式，虚线箭头表示水蒸气的路径。': 'Boiling is one kind of vaporization. The arrows show the vapor’s path.',
  '虚线箭头表示水蒸气的路径。': 'Dashed arrows show the vapor’s path.',
  回看冰棍: 'Back to the ice pop', '看见的「白气」是什么？': 'What is the mist we can see?',
  白气中的小水滴: 'Tiny droplets in mist', 聚在一起能看见: 'Visible as a group', 遇冷液化: 'Condenses',
  课堂提问: 'Class question', 答案解析: 'Explanation', 冰饮料瓶为什么: 'Why does a',
  '会「出汗」？': 'cold bottle “sweat”?',
  空气中的水蒸气: 'Water vapor in the air',
  '在冷瓶壁上液化成小水滴。': 'condenses into droplets on the cold bottle.',
  '选出变化名称，再说说水滴从哪来。': 'Name the change, then explain where the droplets came from.',
  实验预测: 'Make a prediction', 冷空杯: 'Cold empty cup',
  '杯子里没有装水。': 'The cup is empty.', '观察杯外壁。': 'Watch the outside of the cup.',
  课后观察: 'Look for this at home', '壶嘴旁的「白气」在哪儿出现？': 'Where does mist appear near a kettle?',
  观察壶嘴附近和稍远处: 'Look near the spout and a little farther away.',
  '你在哪里最先看到「白气」？': 'Where can you first see the mist?',
  '记录你看到的位置，再解释原因。': 'Note where the mist appears and explain why.'
};

export function waterSlideForBeat(beat) {
  if (beat?.slide) return beat.slide;
  if (beat?.stage === 'summary') return 'summary';
  if (beat?.ask || beat?.stage === 'feedback') return 'question';
  if (beat?.target === 'kp4') return 'mist';
  return { kp1: 'states', kp2: 'solid-liquid', kp3: 'liquid-gas' }[beat?.target] || 'intro';
}

export function waterSlideAnchor(slide) {
  return {
    states: [.50, .51], 'solid-liquid': [.50, .55], 'liquid-gas': [.50, .55],
    'heat-map': [.54, .54], mist: [.66, .53], question: [.75, .54],
    answer: [.69, .54], summary: [.50, .57]
  }[slide] || [.5, .53];
}

export function drawWaterSlide(ctx, slide, experiment, options, language) {
  ctx.canvas.lang = language === 'en' ? 'en' : 'zh-CN';
  if (experiment?.kind === 'empty-cup') {
    tag(ctx, '实验预测');
    text(ctx, '冷空杯', 90, 442, { size: 103, weight: 760, color: ICE });
    text(ctx, '杯子里没有装水。', 91, 582, { size: 51 });
    text(ctx, '观察杯外壁。', 91, 675, { size: 47, color: MUTED });
  } else if (experiment) drawExperiment(ctx, experiment);
  else if (slide === 'showcase-boiling' || slide === 'showcase-condensing') drawShowcasePhase(ctx, slide === 'showcase-boiling');
  else if (slide === 'states') drawStates(ctx);
  else if (slide === 'solid-liquid') drawPair(ctx, 0, '熔化', '凝固');
  else if (slide === 'liquid-gas') drawPair(ctx, 1, '汽化', '液化');
  else if (slide === 'showcase-comparison') drawPair(ctx, 1, '汽化', '液化', 618);
  else if (slide === 'heat-map' || slide === 'summary') drawHeatMap(ctx, slide === 'summary');
  else if (slide === 'mist') drawMist(ctx);
  else if (slide === 'question' || slide === 'answer') drawBottle(ctx, slide === 'answer', options);
  else if (slide === 'extension') drawExtension(ctx);
  else drawIntro(ctx);
}

function drawShowcasePhase(ctx, heating) {
  const accent = heating ? HEAT : ICE;
  const first = heating ? 1 : 2;
  const second = heating ? 2 : 1;
  heading(ctx, heating ? '观察水杯中的气泡' : '观察冷盖下的小水滴', heating ? '汽化' : '液化');
  for (const [index, x] of [[first, 95], [second, 1085]]) {
    const state = STATES[index];
    card(ctx, x, 305, 420, 520, state.color);
    icon(ctx, index, x + 210, 503, 1.04);
    text(ctx, state.name, x + 210, 731, { size: 75, align: 'center', maxWidth: 375 });
  }
  text(ctx, heating ? '吸热' : '遇冷放热', 800, 501, { size: 69, color: accent, align: 'center', maxWidth: 438 });
  arrow(ctx, 580, 1020, 566, accent);
}

function text(ctx, content, x, y, { size = 40, weight = 600, color = INK, align = 'left', maxWidth } = {}) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  if (ctx.canvas.lang === 'en') {
    const value = ENGLISH_SLIDE_TEXT[content] ?? content;
    const wide = align === 'center' ? 2 * Math.min(x, 1600 - x) - 70 : 1520 - x;
    const box = maxWidth ?? wide;
    const measured = ctx.measureText(value).width;
    if (measured > box) ctx.font = `${weight} ${size * box / measured}px ${FONT}`;
    ctx.fillText(value, x, y);
  } else ctx.fillText(content, x, y);
  ctx.textAlign = 'left';
}

function tag(ctx, content) {
  ctx.fillStyle = WATER;
  ctx.fillRect(82, 88, 29, 4);
  text(ctx, content, 126, 102, { size: 32, color: WATER });
}

function heading(ctx, section, title) {
  tag(ctx, section);
  text(ctx, title, 82, 211, { size: 77, weight: 760 });
}

function card(ctx, x, y, w, h, color) {
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, `${color}25`);
  g.addColorStop(1, `${color}09`);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 28);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = `${color}65`;
  ctx.lineWidth = 2;
  ctx.stroke();
}

function dot(ctx, x, y, r, color) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function shape(ctx, pairs, fill, outline) {
  ctx.beginPath();
  ctx.moveTo(...pairs[0]);
  for (const pair of pairs.slice(1)) ctx.lineTo(...pair);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (outline) { ctx.strokeStyle = outline; ctx.lineWidth = 3; ctx.stroke(); }
}

function icon(ctx, kind, x, y, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  if (kind === 0) {
    shape(ctx, [[-87, -43], [8, -94], [91, -49], [-3, 5]], '#d8f3ff', ICE);
    shape(ctx, [[-87, -43], [-3, 5], [-3, 104], [-87, 56]], '#477eae', ICE);
    shape(ctx, [[-3, 5], [91, -49], [91, 49], [-3, 104]], '#7fbcdf', ICE);
    shape(ctx, [[-72, -34], [-14, 0], [-14, 30], [-72, -5]], '#bde9ff68');
  } else if (kind === 1) {
    const g = ctx.createLinearGradient(-65, -60, 65, 85);
    g.addColorStop(0, '#a4fff0');
    g.addColorStop(1, '#269eac');
    ctx.beginPath();
    ctx.moveTo(0, -96);
    ctx.bezierCurveTo(42, -35, 77, -4, 77, 36);
    ctx.bezierCurveTo(77, 135, -77, 135, -77, 36);
    ctx.bezierCurveTo(-77, -4, -42, -35, 0, -96);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = WATER;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-35, 26, 11, 25, .38, 0, Math.PI * 2);
    ctx.fillStyle = '#dafff2a0';
    ctx.fill();
  } else {
    const points = [[-90, -30], [-30, -68], [68, -57], [9, -17], [93, 17], [-69, 38], [-12, 84], [50, 62]];
    points.forEach(([dx, dy], i) => {
      dot(ctx, dx, dy, 22, '#73589d25');
      dot(ctx, dx, dy, i % 3 === 0 ? 9 : 7, GAS);
    });
  }
  ctx.restore();
}

function arrow(ctx, start, end, y, color) {
  const direction = Math.sign(end - start);
  ctx.beginPath();
  ctx.moveTo(start, y);
  ctx.lineTo(end - 10 * direction, y);
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.stroke();
  shape(ctx, [[end, y], [end - 19 * direction, y - 11], [end - 19 * direction, y + 11]], color);
}

function drawIntro(ctx) {
  tag(ctx, '小学科学 · 水的三态变化');
  if (ctx.canvas.lang === 'en') {
    icePop(ctx, 1210, 515);
    const title = { size: 84, weight: 750, maxWidth: 820 };
    text(ctx, 'Where does the mist', 82, 343, title);
    text(ctx, 'around an ice pop', 82, 440, title);
    text(ctx, 'come from?', 82, 537, title);
    text(ctx, 'Look at the ice pop and the air around it.', 84, 674, { size: 43, color: MUTED, maxWidth: 820 });
    return;
  }
  text(ctx, '冰棍周围的', 82, 372, { size: 104, weight: 750 });
  text(ctx, '「白气」从哪来？', 73, 510, { size: 100, weight: 750 });
  text(ctx, '观察冰棍周围和冰棍表面。', 89, 655, { size: 47, color: MUTED });
  icePop(ctx, 1175, 515);
}

function icePop(ctx, x, y) {
  const halo = ctx.createRadialGradient(x, y, 40, x, y, 420);
  halo.addColorStop(0, '#5bc5ef4a');
  halo.addColorStop(1, '#5bc5ef00');
  ctx.fillStyle = halo;
  ctx.fillRect(x - 420, y - 420, 840, 840);
  for (const [dx, dy, rx, ry] of [[-110, -118, 177, 66], [17, -183, 171, 73], [85, -117, 166, 47]]) {
    ctx.beginPath();
    ctx.ellipse(x + dx, y + dy, rx, ry, -.15, 0, Math.PI * 2);
    ctx.fillStyle = '#e2f5ff';
    ctx.fill();
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(.26);
  card(ctx, -38, 47, 76, 240, HEAT);
  const g = ctx.createLinearGradient(-152, 0, 153, 0);
  g.addColorStop(0, '#227eae');
  g.addColorStop(.47, '#8adef4');
  g.addColorStop(1, '#4a97c1');
  ctx.beginPath();
  ctx.roundRect(-152, -239, 304, 424, [105, 105, 41, 41]);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = '#c9f4ff';
  ctx.lineWidth = 4;
  ctx.stroke();
  card(ctx, -98, -169, 51, 258, ICE);
  card(ctx, 9, -169, 51, 258, ICE);
  ctx.restore();
}

function drawStates(ctx) {
  heading(ctx, '认识物态', '水的三种状态');
  STATES.forEach((state, i) => {
    const x = 82 + i * 490;
    card(ctx, x, 288, 454, 578, state.color);
    text(ctx, state.label, x + 35, 362, { size: 41, color: state.color });
    icon(ctx, i, x + 227, 529, .96);
    text(ctx, state.name, x + 227, 722, { size: 62, align: 'center', maxWidth: 400 });
    text(ctx, state.note, x + 227, 798, { size: 35, color: MUTED, align: 'center', maxWidth: 400 });
  });
}

function drawPair(ctx, left, forward, reverse, reverseLabelY = 739) {
  const [a, b] = STATES.slice(left);
  heading(ctx, '比较变化', `${a.name}与${b.name}可以互相转化`);
  for (const [index, x, state] of [[left, 82, a], [left + 1, 1122, b]]) {
    card(ctx, x, 300, 396, 548, state.color);
    icon(ctx, index, x + 198, 522);
    text(ctx, state.name, x + 198, 728, { size: 67, align: 'center', maxWidth: 344 });
    text(ctx, state.label, x + 198, 797, { size: 37, color: state.color, align: 'center' });
  }
  text(ctx, `${forward} · 吸热`, 800, 435, { size: 56, color: HEAT, align: 'center', maxWidth: 527 });
  arrow(ctx, 522, 1078, 474, HEAT);
  arrow(ctx, 1078, 522, 662, ICE);
  text(ctx, `${reverse} · 放热`, 800, reverseLabelY, { size: 56, color: ICE, align: 'center', maxWidth: 527 });
}

function drawExperiment(ctx, { kind, step }) {
  const info = WATER_EXPERIMENTS[kind];
  const warm = info.thermal === 'warm';
  const accent = warm ? HEAT : ICE;
  tag(ctx, '实验观察');
  const aside = { maxWidth: 551 };
  text(ctx, info.title, 82, 349, { ...aside, size: 137, weight: 760, color: accent });
  const lines = info.process.includes('，') ? info.process.split('，') : [info.process];
  lines.forEach((line, i) => text(ctx, line, 90, 488 + i * 77, { ...aside, size: 54 }));
  text(ctx, info.transition, 90, 672, { ...aside, size: 50, color: WATER });
  text(ctx, warm ? '吸热' : '放热', 90, 757, { size: 55, color: accent });
  const { x, y, width, height } = WATER_EXPERIMENT;
  text(ctx, kind === 'condensation' && step === 'process' ? '观察冷盖' : info.observe,
    x + width / 2, y - 22, { color: accent, size: 43, align: 'center', maxWidth: width - 24 });
  text(ctx, info.note, x + width / 2, y + height + 63, { color: MUTED, size: 30, align: 'center', maxWidth: width - 24 });
}

function drawHeatMap(ctx, summary) {
  heading(ctx, summary ? '课堂总结' : '物态变化', summary ? '三种状态，四种变化' : '哪些变化吸热，哪些放热？');
  const xs = [340, 800, 1260];
  arrow(ctx, 340, 1260, 344, HEAT);
  text(ctx, '吸热', 82, 358, { size: 49, color: HEAT });
  text(ctx, '熔化', 570, 314, { size: 42, color: HEAT, align: 'center' });
  text(ctx, '汽化', 1030, 314, { size: 42, color: HEAT, align: 'center' });
  STATES.forEach((state, i) => {
    card(ctx, xs[i] - 149, 412, 298, 271, state.color);
    icon(ctx, i, xs[i], 510, .56);
    text(ctx, state.name, xs[i], 640, { size: 51, align: 'center', maxWidth: 265 });
  });
  arrow(ctx, 1260, 340, 761, ICE);
  text(ctx, '放热', 82, 776, { size: 49, color: ICE });
  text(ctx, '凝固', 570, 834, { size: 42, color: ICE, align: 'center' });
  text(ctx, '液化', 1030, 834, { size: 42, color: ICE, align: 'center' });
}

function drawMist(ctx) {
  heading(ctx, '回看冰棍', '看见的「白气」是什么？');
  card(ctx, 82, 313, 569, 511, GAS);
  card(ctx, 949, 313, 569, 511, WATER);
  icon(ctx, 2, 367, 496, .8);
  icon(ctx, 1, 1234, 496, .8);
  text(ctx, '水蒸气', 367, 690, { size: 62, align: 'center' });
  text(ctx, '肉眼看不见', 367, 770, { color: GAS, align: 'center' });
  text(ctx, '白气中的小水滴', 1234, 690, { size: 56, align: 'center', maxWidth: 505 });
  text(ctx, '聚在一起能看见', 1234, 770, { color: WATER, align: 'center' });
  arrow(ctx, 683, 917, 551, ICE);
  text(ctx, '遇冷液化', 800, 506, { size: 42, color: ICE, align: 'center', maxWidth: 224 });
}

function drawBottle(ctx, answer, options) {
  tag(ctx, answer ? '答案解析' : '课堂提问');
  text(ctx, '冰饮料瓶为什么', 82, 315, { size: 87, weight: 750 });
  text(ctx, '会「出汗」？', 73, 428, { size: 87, weight: 750 });
  card(ctx, 1008, 172, 510, 700, ICE);
  const g = ctx.createLinearGradient(1090, 0, 1400, 0);
  g.addColorStop(0, '#4785ad');
  g.addColorStop(.54, '#b6eff6');
  g.addColorStop(1, '#428cae');
  ctx.beginPath();
  ctx.moveTo(1217, 325);
  ctx.lineTo(1309, 325);
  ctx.bezierCurveTo(1309, 438, 1394, 396, 1394, 525);
  ctx.lineTo(1394, 741);
  ctx.quadraticCurveTo(1394, 772, 1350, 772);
  ctx.lineTo(1176, 772);
  ctx.quadraticCurveTo(1132, 772, 1132, 741);
  ctx.lineTo(1132, 525);
  ctx.bezierCurveTo(1132, 396, 1217, 438, 1217, 325);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = '#daf8ff';
  ctx.lineWidth = 3;
  ctx.stroke();
  card(ctx, 1202, 272, 122, 64, ICE);
  for (const [x, y, r] of [[1167, 503, 10], [1189, 566, 16], [1145, 628, 12], [1349, 481, 15], [1364, 568, 10], [1335, 646, 20], [1213, 707, 13], [1311, 727, 10]]) {
    dot(ctx, x, y, r, '#085980bb');
    dot(ctx, x - r * .2, y - r * .3, Math.max(3, r / 3), '#e2f8ffc8');
  }
  if (answer) {
    text(ctx, '空气中的水蒸气', 88, 595, { size: 53, color: GAS });
    text(ctx, '在冷瓶壁上液化成小水滴。', 88, 691, { size: 53, color: WATER, maxWidth: 870 });
  } else {
    options.forEach(({ key, text: label }, i) => {
      const x = 85 + i * 283;
      card(ctx, x, 570, 250, 107, ICE);
      text(ctx, `${key}  ${label}`, x + 125, 642, { size: 50, align: 'center', maxWidth: 224 });
    });
    text(ctx, '选出变化名称，再说说水滴从哪来。', 88, 785, { size: 42, color: MUTED });
  }
}

function drawExtension(ctx) {
  heading(ctx, '课后观察', '壶嘴旁的「白气」在哪儿出现？');
  card(ctx, 82, 341, 1436, 370, ICE);
  text(ctx, '观察壶嘴附近和稍远处', 800, 492, { size: 66, align: 'center' });
  text(ctx, '你在哪里最先看到「白气」？', 800, 615, { size: 55, color: WATER, align: 'center' });
  text(ctx, '记录你看到的位置，再解释原因。', 82, 844, { size: 41, color: MUTED });
}

import { WATER_LESSON } from './lessons.js';
import { WATER_DETAILS, splitWaterNarration } from './water-explanations.js';

const experimentBeat = kind => WATER_LESSON.beats.find(beat => beat.visual?.kind === kind);
export const CONDENSATION_NARRATION = '把冷盖移到杯口上方。你看，盖子底下有小水珠了。水蒸气碰到冷盖，就变成了水。这就是液化。';

export const WATER_SHOWCASE_CHAPTERS = [
  { stage: 'intro', slide: 'states', title: '导入', text: '今天学习水的三种状态、熔化与凝固、汽化与液化，还有白气的形成。请跟我到实验台。', gesture: 'invite', expr: 'warm' },
  { ...experimentBeat('vaporization'), slide: 'showcase-boiling', title: '汽化',
    text: `看杯底，水受热后，气泡不断往上冒。水吸热变成水蒸气，这就是汽化。${WATER_DETAILS.vaporization}${WATER_DETAILS.evaporation}再看大屏上的三种状态。${WATER_DETAILS.states}`,
    start: '看杯底', change: '气泡',
    topics: [
      { at: '汽化可以在水的表面发生', title: '蒸发与沸腾', slide: 'showcase-boiling', gesture: 'compare' },
      { at: '再看大屏', title: '水的三种状态', slide: 'states', gesture: 'openBoth' }
    ],
    note: '观察杯中的气泡。虚线箭头表示水蒸气的移动方向。' },
  { ...experimentBeat('condensation'), slide: 'showcase-condensing', title: '液化',
    text: `${CONDENSATION_NARRATION}${WATER_DETAILS.condensation}${WATER_DETAILS.mist}`, firstLine: CONDENSATION_NARRATION,
    start: '把冷盖', change: '有小水珠了',
    topics: [{ at: '观察热水杯上方', title: '白气的形成', slide: 'mist', gesture: 'openBoth' }],
    note: '向冷盖下方看，小水滴逐渐变大。' },
  { stage: 'explain', slide: 'showcase-comparison', title: '吸热与放热',
    text: `水变成水蒸气要吸热，水蒸气变回水要放热。汽化和液化的方向正好相反。再把冰也放进来，看看熔化和凝固。${WATER_DETAILS.melting}${WATER_DETAILS.freezing}${WATER_DETAILS.heat}${WATER_DETAILS.identification}`,
    topics: [
      { at: '再把冰也放进来', title: '熔化与凝固', slide: 'heat-map', gesture: 'compare' },
      { at: '把四种变化连成一张图看', title: '四种变化对比', slide: 'heat-map', gesture: 'openBoth' }
    ],
    gesture: 'compare', expr: 'warm' }
];

export function showcaseSections(beat) {
  const sections = [{ title: beat.title, slide: beat.slide, gesture: beat.target ? 'explain' : beat.gesture, from: 0 }];
  for (const topic of beat.topics || []) {
    const from = beat.text.indexOf(topic.at);
    if (from > sections.at(-1).from) sections.push({ ...topic, from });
  }
  return sections.map((section, index) => {
    const text = beat.text.slice(section.from, sections[index + 1]?.from);
    const lines = beat.recording ? [text]
      : index === 0 && beat.firstLine ? [beat.firstLine, ...splitWaterNarration(text.slice(beat.firstLine.length))]
      : splitWaterNarration(text);
    return { ...section, lines };
  });
}

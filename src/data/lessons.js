/**
 * 《水的三态变化》的课程数据。
 *
 * beat 字段：
 *   stage   教学环节 id（对应左侧"教学环节"列表）
 *   text    讲解文本（送进 TTS，并切成字幕/口型/手势共用的时间轴）
 *   target  语义目标（板书要点 id）：驱动"指向哪里 / 高亮哪里 / 视线看哪里"
 *   gesture point | sweep | count | explain | emphasize | invite | think | thumbsup | relax
 *   expr    focus | warm | question | think | praise | concern
 *
 * quiz 字段：
 *   type    choice（选择题）| text（简答，关键词判定）
 *   fbTarget 练习对应的知识卡片，也是讲解答案时指向的板书要点
 */

import { WATER_DETAILS, splitWaterNarration } from './water-explanations.js';

function waterDetailBeats(detail, slide, target = null, gesture = 'explain') {
  return splitWaterNarration(WATER_DETAILS[detail]).map((text, index) =>
    ({ stage: 'explain', slide, target, text, gesture: index === 0 ? gesture : 'explain', expr: 'warm' }));
}

const STAGES = [
  { id: 'intro', name: '导入' },
  { id: 'explain', name: '讲解' },
  { id: 'ask', name: '提问' },
  { id: 'feedback', name: '反馈' }
];

export const WATER_LESSON = {
  id: 'states',
  title: '水的三态变化：熔化·凝固·汽化·液化',
  subject: '小学科学',
  grade: '四年级',
  goals: [
    '说出水的三种状态',
    '辨别熔化、凝固、汽化和液化',
    '解释冰棍周围的白气和冷饮瓶壁的水滴'
  ],
  persona: { name: '林知微', role: '科学 · 主讲教师' },
  board: {
    kind: 'states',
    title: '水的三态变化',
    subtitle: 'Solid · Liquid · Gas · 吸热与放热',
    bullets: [
      { id: 'kp1', label: '① 三种状态', text: '固态冰、液态水、气态水蒸气', anchor: { u: 0.30, v: 0.215 } },
      { id: 'kp2', label: '② 熔化 / 凝固', text: '冰吸热熔化成水，水放热凝固成冰。', anchor: { u: 0.30, v: 0.325 } },
      { id: 'kp3', label: '③ 汽化 / 液化', text: '水吸热汽化成水蒸气，水蒸气遇冷放热液化成水。', anchor: { u: 0.30, v: 0.435 } },
      { id: 'kp4', label: '④ 白气的形成', text: '水蒸气遇冷液化成小水滴，聚在一起形成肉眼可见的白气。', anchor: { u: 0.30, v: 0.545 } }
    ]
  },
  stages: STAGES,
  beats: [
    { stage: 'intro', text: '今天学习水的三态变化。知识点有水的三种状态、熔化与凝固、汽化与液化，以及白气的形成。', expr: 'warm', gesture: 'explain' },

    { stage: 'explain', slide: 'states', target: 'kp1', text: '水在自然界有三种状态：固态的冰、液态的水，还有气态的水蒸气。', gesture: 'point', expr: 'focus' },
    ...waterDetailBeats('states', 'states', 'kp1'),
    { stage: 'explain', slide: 'solid-liquid', target: 'kp2', text: '冰吸热变成水，这个过程叫熔化。', gesture: 'point', expr: 'focus',
      visual: { kind: 'melting', change: '变成水' } },
    ...waterDetailBeats('melting', 'solid-liquid', 'kp2'),
    { stage: 'explain', slide: 'solid-liquid', target: 'kp2', text: '水放热变成冰，叫凝固。', gesture: 'point', expr: 'focus',
      visual: { kind: 'freezing', change: '变成冰' } },
    ...waterDetailBeats('freezing', 'solid-liquid', 'kp2'),
    { stage: 'explain', slide: 'liquid-gas', target: 'kp3', text: '水吸热变成水蒸气，叫汽化。', gesture: 'point', expr: 'focus',
      visual: { kind: 'vaporization', change: '变成水蒸气' } },
    ...waterDetailBeats('vaporization', 'liquid-gas', 'kp3', 'compare'),
    ...waterDetailBeats('evaporation', 'liquid-gas', 'kp3'),
    { stage: 'explain', slide: 'liquid-gas', target: 'kp3', text: '水蒸气遇冷变回水，叫液化。', gesture: 'point', expr: 'focus',
      visual: { kind: 'condensation', change: '变回水' } },
    ...waterDetailBeats('condensation', 'liquid-gas', 'kp3'),
    { stage: 'explain', slide: 'heat-map', target: 'kp3', text: '你看，四个词其实两两成对：吸收热量往一个方向走，放出热量就往回走。', gesture: 'sweep', expr: 'warm' },
    ...waterDetailBeats('heat', 'heat-map', null, 'compare'),

    { stage: 'explain', target: 'kp4', text: '冰棍周围的白气，是空气中的水蒸气遇冷液化后形成的小水滴。真正的水蒸气，是看不见的。', gesture: 'point', expr: 'focus' },
    ...waterDetailBeats('mist', 'mist', 'kp4'),
    ...waterDetailBeats('identification', 'heat-map'),

    { stage: 'ask', ask: 'q1', target: 'kp3', text: '请判断：从冰箱里拿出的饮料瓶，瓶壁上会出汗，这是哪种变化？', gesture: 'invite', expr: 'question' }
  ],
  quiz: [
    {
      id: 'q1',
      type: 'choice',
      stage: 'ask',
      stem: '饮料瓶壁上的"汗"，是空气中的水蒸气发生了什么变化？',
      options: [
        { key: 'A', text: '汽化' },
        { key: 'B', text: '液化' },
        { key: 'C', text: '熔化' }
      ],
      answer: 'B',
      fbTarget: 'kp3',
      hint: {
        text: '瓶壁是冷的。水蒸气碰到冷的东西，是变成水，还是变成冰？变成水，叫什么？',
        expr: 'think', gesture: 'think'
      },
      feedback: {
        correct: { text: '对，是液化。水蒸气遇冷变成小水滴，附着在瓶壁上，看起来就像在出汗。', expr: 'praise', gesture: 'thumbsup' },
        wrong: { text: '再想一步：水蒸气遇冷变成水，叫液化；相反，水变成水蒸气才叫汽化。瓶壁上的水是"变出来"的，所以是液化。', expr: 'focus', gesture: 'point' }
      }
    }
  ]
};

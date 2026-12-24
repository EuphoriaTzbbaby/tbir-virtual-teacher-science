/**
 * 教学智能层（可替换为大模型）：
 *   教学上下文 → 意图识别 → 策略决策 → 行为规划（TBIR）→ 作答判定 → 学情更新
 * 当前实现为"规则 + 模板"的确定性版本，保证无 API Key、断网也能演示；
 * 接入 LLM 时只需替换 classifyIntent / planBeat 内的文本与策略生成，TBIR 协议不变。
 */
import { makeClip, GESTURE_META } from './gestures.js?v=20261213-sentence-gestures';
import { planSpeech } from './tts.js';
import { validateTBIR } from './tbir.js?v=20261213-sentence-gestures';
import { clamp } from './util.js';

const KEYWORDS = ['反射定律', '反射角', '入射角', '法线', '镜面', '光路', '卷积核', '滤波器', '滑动窗口', '步长', '特征图', '权重', '输出尺寸', '开口方向', '开口', '对称轴', '顶点', '绝对值', '三种状态', '凝固', '熔化', '汽化', '液化', '水蒸气'];

export function createSession(lesson) {
  return {
    sessionId: 'VTS-' + Date.now().toString(36).toUpperCase(),
    lessonId: lesson.id,
    turn: 0,
    stage: lesson.stages[0].id,
    mastery: 0.40,
    attempts: 0,
    hintLevel: 0,
    feedbackGiven: false,
    latency: [],
    history: [],
    records: [],
    startedAt: Date.now()
  };
}

export function buildContext(lesson, session) {
  return {
    course: lesson.subject,
    grade: lesson.grade,
    topic: lesson.title,
    goals: lesson.goals,
    stage: session.stage,
    history: session.history.slice(-6),
    learner: {
      mastery: +session.mastery.toFixed(2),
      attempts: session.attempts,
      hintLevel: session.hintLevel
    }
  };
}

export function knowledgeProgress(lesson, completedBeats, results = []) {
  return lesson.board.bullets.map(point => {
    const beats = lesson.beats.filter(beat => beat.stage === 'explain' && beat.target === point.id);
    const practiced = lesson.quiz.flatMap((question, index) => question.fbTarget === point.id ? [results[index]] : []);
    const taught = beats.length > 0 && beats.every(beat => completedBeats.has(beat));
    return { ...point, taught, practiced };
  });
}

/** 在本课讲稿中寻找与学生问题最接近的讲解。 */
export function answerFromLesson(lesson, question) {
  const query = question.replace(/请问|老师|什么是|什么叫|是什么|叫什么|为什么|怎么|如何|[吗呢呀啊]/g, '');
  const pair = lesson.board.bullets.find(point => {
    const terms = point.label.replace(/^[①-⑳]\s*/, '').split(' / ');
    return terms.length > 1 && terms.every(term => query.includes(term));
  });
  if (pair) return pair.text;
  const tokens = new Map();
  for (const chunk of query.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []) {
    for (let size = 2; size <= 3; size++) {
      for (let i = 0; i + size <= chunk.length; i++) tokens.set(chunk.slice(i, i + size), size - 1);
    }
  }
  let best = null;
  let bestScore = 0;
  for (const beat of lesson.beats) {
    if (beat.stage !== 'explain') continue;
    const text = beat.text.toLowerCase();
    const score = [...tokens].reduce((sum, [term, weight]) => text.includes(term) ? sum + weight : sum, 0);
    if (score > bestScore) {
      best = beat;
      bestScore = score;
    }
  }
  const names = lesson.board.bullets.map(point => point.label.replace(/^[①-⑳]\s*/, '')).join('、');
  return best?.text || `这节课的知识点有${names}。你想了解哪一个？`;
}

const INTENT_BY_STAGE = {
  intro: 'explain',
  explain: 'explain',
  emphasize: 'emphasize',
  ask: 'question',
  feedback: 'correct',
  summary: 'summarize'
};

export function classifyIntent(beat, extra = {}) {
  const type = extra.type || INTENT_BY_STAGE[beat.stage] || 'explain';
  // 用"是否有语义目标 + 文本长度"做一个可解释的置信度估计
  let conf = 0.88;
  if (beat.target) conf += 0.05;
  if (KEYWORDS.some((k) => beat.text.includes(k))) conf += 0.04;
  if (beat.gesture) conf += 0.02;
  return {
    type,
    sub_intent: beat.gesture || (beat.target ? 'target_reference' : 'narration'),
    confidence: +Math.min(0.98, conf).toFixed(2),
    goal: `${beat.stage}环节：${(beat.text || '').slice(0, 18)}…`,
    knowledge_point: beat.target || null,
    stage: beat.stage
  };
}

function findKeywordTime(speech, keywords) {
  const matches = keywords.flatMap(keyword => {
    const index = speech.text.indexOf(keyword);
    return index < 0 ? [] : [{ keyword, index }];
  });
  matches.sort((a, b) => a.index - b.index || b.keyword.length - a.keyword.length);
  if (!matches.length) return null;
  const { keyword, index } = matches[0];
  const char = speech.chars.find(c => c.index + c.ch.length > index);
  return char ? { keyword, t: char.t + char.d * 0.35 } : null;
}

function pickGesture(beat, intentType, hasTarget) {
  if (beat.gesture && GESTURE_META[beat.gesture]) return beat.gesture;
  if (intentType === 'question') return 'invite';
  if (intentType === 'summarize') return hasTarget ? 'point' : 'openBoth';
  if (intentType === 'emphasize') return hasTarget ? 'point' : 'emphasize';
  if (intentType === 'encourage') return 'fist';
  return hasTarget ? 'point' : 'explain';
}

const EXPR_BY_INTENT = {
  explain: 'focus', emphasize: 'focus', question: 'question',
  correct: 'concern', encourage: 'praise', summarize: 'warm'
};

const SENTENCE_SEGMENTERS = {
  zh: new Intl.Segmenter('zh-CN', { granularity: 'sentence' }),
  en: new Intl.Segmenter('en-US', { granularity: 'sentence' })
};
const seconds = value => +value.toFixed(3);

function timedSentences(speech, language, turn) {
  const segmenter = SENTENCE_SEGMENTERS[language] ?? SENTENCE_SEGMENTERS.zh;
  const sentences = [];
  for (const { segment, index: from } of segmenter.segment(speech.text)) {
    const to = from + segment.length;
    const spoken = speech.chars.find(char =>
      char.index >= from && char.index < to && /[\p{L}\p{N}]/u.test(char.ch));
    if (!spoken) continue;
    sentences.push({ id: `s${turn}-${sentences.length + 1}`, text: segment.trim(), from, to, start: spoken.t });
  }
  return sentences.map((sentence, index) => ({
    ...sentence, end: sentences[index + 1]?.start ?? speech.total
  }));
}

/**
 * 行为规划：把讲解片段按句编译成 TBIR。
 */
export function planBeat({ lesson, beat, session, board, teacher, turn, strategy = 'explain', intentType = null, exprOverride = null, textOverride = null, textSource = null, rate = 1, speechPlan = null, gestureCue = null, targetWorld = null, narrationCues = [], continuousGesture = null }) {
  const text = (textOverride || beat.text || '').trim();
  const speech = speechPlan ?? planSpeech(text, rate);
  const intent = classifyIntent({ ...beat, text }, intentType ? { type: intentType } : {});
  const bullet = beat.target ? lesson.board.bullets.find((b) => b.id === beat.target) : null;
  const object = beat.visual?.object;
  const world = bullet ? targetWorld || board.anchorWorld(bullet.id) : null;
  const targetEntities = bullet
    ? [{ id: object?.id || bullet.id, label: object?.label || bullet.label, type: object || targetWorld ? 'experiment_object' : 'board_bullet', anchor: object ? undefined : bullet.anchor, world: { x: +world.x.toFixed(3), y: +world.y.toFixed(3), z: +world.z.toFixed(3) } }]
    : [];
  const target = targetEntities[0];

  const topic = (bullet?.label || '').match(/[\p{Script=Han}]{2,}/gu) || [];
  const kw = findKeywordTime(speech, object ? ['空杯'] : topic) || findKeywordTime(speech, KEYWORDS);
  const primary = pickGesture(beat, intent.type, !!bullet);
  const sentences = timedSentences(speech, lesson.language, turn);
  const visualIndex = beat.visual?.change ? speech.text.indexOf(beat.visual.change) : -1;
  const experimentCue = visualIndex >= 0 ? speech.chars.find(char => char.index === visualIndex)?.t : undefined;
  const requestedCue = gestureCue ?? experimentCue;
  const cue = requestedCue ?? kw?.t ?? sentences[0]?.start ?? 0;
  const anchorTime = continuousGesture ? continuousGesture.start + .1 : cue;
  const anchorIndex = Math.max(0, sentences.findLastIndex(sentence => sentence.start <= anchorTime));
  let nextStart = 0;
  const gesturePlan = sentences.map((sentence, index) => {
    const isAnchor = index === anchorIndex;
    const id = `g${turn}-${index + 1}`;
    if (isAnchor && continuousGesture) return { ...continuousGesture, sentence_id: sentence.id };

    const startLimit = Math.max(sentence.start, nextStart);
    const span = sentence.end - startLimit;
    const scripted = narrationCues.find(item => item.index >= sentence.from && item.index < sentence.to);
    const observationActive = continuousGesture && startLimit < continuousGesture.start + continuousGesture.dur
      && sentence.end > continuousGesture.start;
    const usePrimary = isAnchor && (Number.isFinite(requestedCue) || /^(point|sweep)$/.test(primary) || !scripted);
    const question = /[?？][”’」』"）)]*$/.test(sentence.text);
    const gentle = index % 2 === 0 ? 'openHand' : 'explain';
    const gesture = observationActive ? (question ? 'invite' : scripted?.gesture === 'gather' ? 'gather' : 'openHand')
      : span < .85 && !usePrimary ? 'openHand' : usePrimary ? primary : scripted?.gesture ?? (question ? 'invite' : gentle);
    const targeted = /^(point|sweep)$/.test(gesture) ? target?.id : null;
    const meta = GESTURE_META[gesture];
    const clip = makeClip(gesture, {
      aim: (side, point) => teacher.aimArm(side, point), target: targeted ? world : null, onlyLeft: observationActive
    });
    const limit = targeted && beat.visual?.kind === 'vaporization' ? 1.25 : clip.dur;
    const dur = Math.max(.2, Math.min(limit, span * .93));
    const accent = usePrimary && (Number.isFinite(requestedCue) || targeted) ? cue
      : scripted?.time ?? sentence.start + span * .38;
    const start = clamp(accent - dur * .38, startLimit, Math.max(startLimit, sentence.end - dur - .025));
    nextStart = start + dur;
    const strength = targeted ? 1 : observationActive ? .48 : scripted ? .85 : usePrimary || question ? .72 : .55;
    return {
      id, sentence_id: sentence.id, gesture,
      label: observationActive && gesture === 'gather' ? '单手示意水滴汇聚' : meta.label,
      channel: observationActive ? 'armL' : meta.channel,
      target: targeted ?? null, start: seconds(start), dur: seconds(dur),
      stroke: clamp((accent - start) / dur, .20, .48),
      priority: meta.priority, intensity: strength * (dur < .85 ? .65 : 1), clip
    };
  }).sort((a, b) => a.start - b.start);
  const total = Math.max(speech.total + .45, ...gesturePlan.map(g => g.start + g.dur));

  const expr = exprOverride || beat.expr || EXPR_BY_INTENT[intent.type] || 'focus';
  // 视线策略：提问/邀请作答时看学生；讲解/强调且有点时看板书
  const lookAtTarget = target && (object || (intent.type !== 'question' && primary !== 'invite'));
  const gazeTarget = lookAtTarget ? `${target.type === 'experiment_object' ? 'object' : 'board'}:${target.id}` : 'students';
  const tbir = {
    tbir_id: `TBIR-${session.sessionId.slice(-4)}-${String(turn).padStart(3, '0')}`,
    session_id: session.sessionId,
    turn,
    stage: beat.stage,
    strategy,
    intent,
    utterances: [{
      id: `u${turn}`, text, segments: speech.segments,
      sentences: sentences.map(({ id, text, start, end }) => ({ id, text, start: seconds(start), end: seconds(end) })),
      tone: expr, rate, language: lesson.language === 'en' ? 'en-US' : 'zh-CN', source: textSource || 'script'
    }],
    target_entities: targetEntities,
    gesture_plan: gesturePlan,
    facial_expression: [{ expr, intensity: 0.85, start: 0, dur: +speech.total.toFixed(2) }],
    gaze: [{ target: gazeTarget, start: 0, dur: +speech.total.toFixed(2) }],
    posture: { lean: beat.stage === 'emphasize' ? 0.06 : 0.02, weight: 0.5, openness: 0.8 },
    timing: { total: seconds(total), speech: [{ start: 0, end: seconds(speech.total) }], estimated: !speechPlan },
    priority: 5,
    transition: { next: 'next_beat', hold_ms: 220 },
    interaction_policy: beat.interaction || (beat.ask
      ? { expect: 'answer', question_id: beat.ask, on_correct: 'praise_then_next', on_wrong: 'socratic_follow_up', on_partial: 'socratic_follow_up', on_review: 'show_explanation' }
      : { expect: 'attention', on_correct: 'continue', on_wrong: 'continue', max_attempts: 0 }
    )
  };
  const validation = validateTBIR(tbir);
  return { tbir, speech, validation, keyword: kw };
}

/** 反馈环节的 TBIR（由判定结果生成） */
export function planFeedback({ lesson, question, judgment, feedbackKey, session, board, teacher, turn, rate = 1, speechPlan }) {
  const fb = question.feedback[feedbackKey] || question.feedback.wrong;
  const intentType = feedbackKey === 'correct' ? 'encourage' : 'correct';
  const beat = {
    stage: 'ask',
    text: fb.text,
    target: question.fbTarget || (question.id === 'q1' ? 'kp3' : 'kp2'),
    gesture: fb.gesture,
    expr: fb.expr
  };
  const res = planBeat({ lesson, beat, session, board, teacher, turn, strategy: `feedback:${feedbackKey}`, intentType, exprOverride: fb.expr, rate, speechPlan });
  res.tbir.judgement = judgment;
  return res;
}

/** 作答判定：选择题精确匹配；文本题关键词覆盖 */
export function judgeAnswer(question, raw) {
  const t0 = performance.now();
  const ans = String(raw ?? '').trim();
  if (question.type === 'choice') {
    const ok = ans.toUpperCase() === question.answer;
    return {
      result: ok ? 'correct' : 'wrong',
      reason: ok ? `选项 ${ans} 与标准答案 ${question.answer} 一致` : `选项 ${ans} 与标准答案 ${question.answer} 不一致`,
      matched: [], latency: performance.now() - t0, raw: ans
    };
  }
  const norm = ans.replace(/[\s，。、！？,.!?]/g, '');
  const matched = (question.accept || []).filter((k) => norm.includes(k));
  if (matched.length) {
    return { result: 'correct', reason: `命中关键表述「${matched[0]}」`, matched, latency: performance.now() - t0, raw: ans };
  }
  const partial = (question.partial || []).filter((k) => norm.includes(k));
  if (partial.length) {
    return { result: 'partial', reason: `部分命中「${partial[0]}」，但表述不完整`, matched: partial, latency: performance.now() - t0, raw: ans };
  }
  return { result: 'wrong', reason: '未命中任何关键表述', matched: [], latency: performance.now() - t0, raw: ans };
}

export function updateMastery(session, result) {
  const delta = result === 'correct' ? 0.17 : result === 'partial' ? 0.06 : -0.05;
  session.mastery = clamp(session.mastery + delta, 0.05, 0.98);
  return session.mastery;
}

/** 策略状态机的一步：根据判定决定"下一步教什么" */
export function strategyStep(session, question, judgment) {
  if (judgment.result === 'correct') {
    return { action: 'praise', feedbackKey: 'correct', advance: true, label: '鼓励确认 → 进入下一环节' };
  }
  return { action: 'hint', advance: false, label: `追问引导（第 ${session.attempts} 次尝试）` };
}

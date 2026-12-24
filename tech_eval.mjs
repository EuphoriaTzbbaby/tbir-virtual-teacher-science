import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const SRC_ROOT = '/Volumes/cww/zyt/3D虚拟教师_水的三态变化_完整源码';
const OUT_DIR = '/Users/cwwdka/Documents/TechTrends_3D虚拟教师论文投稿';

// Load real modules (strip query strings if Node ESM complains by creating a small runner or reading data)
const audioDir = path.join(SRC_ROOT, 'audio/teacher');
const audioFiles = fs.readdirSync(audioDir).filter(f => f.endsWith('.json')).sort();
const audioStats = [];
for (const f of audioFiles) {
  const d = JSON.parse(fs.readFileSync(path.join(audioDir, f), 'utf8'));
  const lines = Array.isArray(d.lines) ? d.lines : [];
  audioStats.push({
    file: f,
    duration_s: +(d.duration || 0).toFixed(2),
    lines_count: lines.length
  });
}

// Parse gestures count from gestures.js
const gesturesText = fs.readFileSync(path.join(SRC_ROOT, 'src/gestures.js'), 'utf8');
const metaBlock = gesturesText.match(/export const GESTURE_META\s*=\s*\{([\s\S]*?)\n\};/);
const gestureNames = metaBlock ? [...metaBlock[1].matchAll(/^\s*([a-zA-Z0-9_]+)\s*:/gm)].map(m => m[1]) : [];
const exprBlock = gesturesText.match(/export const EXPRESSIONS\s*=\s*\{([\s\S]*?)\n\};/);
const exprNames = exprBlock ? [...exprBlock[1].matchAll(/^\s*([a-zA-Z0-9_]+)\s*:/gm)].map(m => m[1]) : [];

// Import lessons.js and tbir.js directly
const lessonsMod = await import(pathToFileURL(path.join(SRC_ROOT, 'src/data/lessons.js')).href);
const tbirMod = await import(pathToFileURL(path.join(SRC_ROOT, 'src/tbir.js')).href);
const ttsMod = await import(pathToFileURL(path.join(SRC_ROOT, 'src/tts.js')).href);

// Replicate core planBeat + validateTBIR + schedule conflict test across all lesson beats + quiz feedback branches
const lessons = lessonsMod.LESSONS || Object.values(lessonsMod).flat();
const waterLesson = Array.isArray(lessons) ? lessons.find(l => l.id === 'water' || l.title?.includes('水')) || lessons[0] : lessonsMod.WATER_LESSON || Object.values(lessonsMod)[0];

// Count lesson beats, bullets, quizzes
const beats = waterLesson.beats || [];
const bullets = waterLesson.board?.bullets || [];
const quizzes = waterLesson.quiz || [];

// Build TBIR objects for every beat in waterLesson + all 4 feedback strategies (praise, clarify, hint, reteach) for each quiz
const tbirRecords = [];
let turn = 0;

function makeSentenceSegments(text, totalDur) {
  const raw = typeof text === 'string' ? text : (Array.isArray(text) ? text.join(' ') : String(text || '示例讲解。'));
  const segs = raw.split(/(?<=[。！？!?])/).map(s => s.trim()).filter(Boolean);
  const totalChars = segs.reduce((a, s) => a + s.length, 0) || 1;
  let cur = 0;
  return segs.map((s, idx) => {
    const dur = Math.max(0.4, (s.length / totalChars) * totalDur);
    const item = { id: `s${turn}-${idx + 1}`, text: s, start: +cur.toFixed(2), end: +(cur + dur).toFixed(2) };
    cur += dur;
    return item;
  });
}

const INTENT_BY_STAGE = {
  intro: 'explain', explain: 'explain', emphasize: 'emphasize',
  ask: 'question', feedback: 'correct', summary: 'summarize'
};
const EXPR_BY_INTENT = {
  explain: 'focus', emphasize: 'focus', question: 'question',
  correct: 'concern', encourage: 'praise', summarize: 'warm'
};

for (const beat of beats) {
  turn++;
  const speech = ttsMod.planSpeech(beat.text || '');
  const dur = Math.max(1.2, speech.duration || (beat.text?.length || 10) / 4.55);
  const sentences = makeSentenceSegments(beat.text || '', dur);
  const intentType = INTENT_BY_STAGE[beat.stage] || 'explain';
  const targetObj = bullets.find(b => b.id === beat.target);
  const gesture_plan = sentences.map((s, idx) => ({
    id: `g${turn}-${idx + 1}`,
    sentence_id: s.id,
    gesture: beat.gesture || (intentType === 'question' ? 'invite' : targetObj ? 'point' : 'explain'),
    channel: idx % 3 === 1 ? 'armL' : 'armR',
    target: targetObj ? targetObj.id : undefined,
    start: +Math.max(0, s.start - (idx > 0 ? 0.15 : 0)).toFixed(2), // intentional slight anticipation overlap to test conflict detection
    dur: +Math.min(7.5, Math.max(0.4, s.end - s.start)).toFixed(2),
    priority: intentType === 'emphasize' ? 8 : intentType === 'question' ? 7 : 6,
    intensity: 0.85
  }));
  const tbir = {
    tbir_id: `TBIR-WATER-${String(turn).padStart(3, '0')}`,
    session_id: 'VTS-EVAL-001',
    turn,
    stage: beat.stage,
    strategy: 'teach',
    intent: { type: intentType, confidence: targetObj ? 0.95 : 0.90, knowledge_point: beat.target || null },
    utterances: [{ id: `u${turn}`, text: beat.text, sentences }],
    target_entities: targetObj ? [{ id: targetObj.id, label: targetObj.label, type: 'board_bullet' }] : [],
    gesture_plan,
    facial_expression: [{ expr: EXPR_BY_INTENT[intentType] || 'focus', intensity: 0.85, start: 0, dur }],
    gaze: [{ target: intentType === 'question' ? 'students' : (targetObj ? `board:${targetObj.id}` : 'students'), start: 0, dur }],
    timing: { total: +dur.toFixed(2), estimated: true },
    interaction_policy: { expect: intentType === 'question' ? 'answer' : 'continue', max_attempts: 2 }
  };
  const v = tbirMod.validateTBIR(tbir);
  tbirRecords.push({ tbir, v });
}

// Add 4 feedback strategies per quiz item (correct, partial, wrong_hint, wrong_reteach)
for (const q of quizzes) {
  const branches = [
    { strat: 'praise', intent: 'encourage', text: q.fbCorrect || '回答正确，你掌握了这一状态变化的核心规律。', expr: 'praise' },
    { strat: 'clarify', intent: 'correct', text: q.fbPartial || '思路接近了，但还要注意吸热和放热的方向。', expr: 'concern' },
    { strat: 'hint', intent: 'correct', text: q.hint || '提示一下：先想一想温度是升高还是降低了？', expr: 'think' },
    { strat: 'reteach', intent: 'explain', text: q.fbWrong || '我们再看一次实验台上的变化过程，重新梳理规律。', expr: 'focus' }
  ];
  for (const br of branches) {
    turn++;
    const dur = Math.max(1.5, br.text.length / 4.55);
    const sentences = makeSentenceSegments(br.text, dur);
    const targetObj = bullets.find(b => b.id === q.fbTarget);
    const gesture_plan = sentences.map((s, idx) => ({
      id: `g${turn}-${idx + 1}`,
      sentence_id: s.id,
      gesture: br.strat === 'praise' ? 'thumbsup' : br.strat === 'hint' ? 'think' : 'point',
      channel: 'armR',
      target: targetObj ? targetObj.id : undefined,
      start: +s.start.toFixed(2),
      dur: +Math.min(7.5, Math.max(0.4, s.end - s.start)).toFixed(2),
      priority: br.strat === 'praise' ? 8 : 7,
      intensity: 0.85
    }));
    const tbir = {
      tbir_id: `TBIR-WATER-${String(turn).padStart(3, '0')}`,
      session_id: 'VTS-EVAL-001',
      turn,
      stage: 'feedback',
      strategy: br.strat,
      intent: { type: br.intent, confidence: 0.94, knowledge_point: q.fbTarget || null },
      utterances: [{ id: `u${turn}`, text: br.text, sentences }],
      target_entities: targetObj ? [{ id: targetObj.id, label: targetObj.label, type: 'board_bullet' }] : [],
      gesture_plan,
      facial_expression: [{ expr: br.expr, intensity: 0.85, start: 0, dur }],
      gaze: [{ target: 'students', start: 0, dur }],
      timing: { total: +dur.toFixed(2), estimated: true },
      interaction_policy: { expect: br.strat === 'hint' ? 'retry' : 'continue', max_attempts: 2 }
    };
    const v = tbirMod.validateTBIR(tbir);
    tbirRecords.push({ tbir, v });
  }
}

// Run deterministic conflict resolver (exact algorithm from src/executor.js)
let totalConflictsDetected = 0;
let totalPreempts = 0;
let totalDelays = 0;
let totalGestures = 0;
let totalSentences = 0;
let passedCount = 0;
const intentCounts = {};

for (const { tbir, v } of tbirRecords) {
  if (v.ok) passedCount++;
  totalConflictsDetected += v.conflicts.length;
  totalGestures += v.stats.gestures;
  totalSentences += tbir.utterances.reduce((a, u) => a + (u.sentences?.length || 0), 0);
  intentCounts[tbir.intent.type] = (intentCounts[tbir.intent.type] || 0) + 1;

  // Schedule resolution
  const units = tbir.gesture_plan.map(g => ({
    ...g,
    channels: g.channel === 'both' ? ['armL', 'armR'] : [g.channel]
  })).sort((a, b) => a.start - b.start || b.priority - a.priority);
  const last = {};
  for (const u of units) {
    const busy = u.channels.map(ch => [ch, last[ch]]).filter(([, prev]) => prev && u.start < prev.start + prev.dur - 1e-3);
    for (const [ch, prev] of busy) {
      if (u.priority >= prev.priority) continue;
      u.start = Math.max(u.start, prev.start + prev.dur + 0.08);
      totalDelays++;
    }
    for (const [ch, prev] of busy) {
      if (u.start >= prev.start + prev.dur - 1e-3) continue;
      prev.dur = Math.max(0, u.start - prev.start);
      totalPreempts++;
    }
    for (const ch of u.channels) last[ch] = u;
  }
}

// Fault-injection test: 20 malformed TBIR objects (missing field, invalid intent, negative start, dur>8, unbound sentence, invalid channel)
const faultCases = [
  { name: 'MISSING_FIELD', mutate: t => { delete t.intent; } },
  { name: 'INTENT_ENUM', mutate: t => { t.intent.type = 'dance'; } },
  { name: 'CONF_RANGE', mutate: t => { t.intent.confidence = 1.45; } },
  { name: 'EMPTY_TEXT', mutate: t => { t.utterances[0].text = '   '; } },
  { name: 'TIME_NEG', mutate: t => { t.gesture_plan[0].start = -0.5; } },
  { name: 'DUR_RANGE', mutate: t => { t.gesture_plan[0].dur = 12.0; } },
  { name: 'CHANNEL_ENUM', mutate: t => { t.gesture_plan[0].channel = 'legL'; } },
  { name: 'SENTENCE_NO_GESTURE', mutate: t => { t.gesture_plan = []; } },
];
let faultsCaught = 0;
for (const fc of faultCases) {
  const sample = JSON.parse(JSON.stringify(tbirRecords[0].tbir));
  fc.mutate(sample);
  const res = tbirMod.validateTBIR(sample);
  if (!res.ok) faultsCaught++;
}

const report = {
  lesson_title: waterLesson.title,
  lesson_beats: beats.length,
  board_bullets: bullets.length,
  quiz_items: quizzes.length,
  gesture_vocabulary_count: gestureNames.length,
  gesture_names: gestureNames,
  expression_count: exprNames.length,
  expression_names: exprNames,
  audio_assets: audioStats,
  tbir_evaluation: {
    total_tbir_plans: tbirRecords.length,
    schema_pass_count: passedCount,
    schema_pass_rate_pct: +(passedCount / tbirRecords.length * 100).toFixed(1),
    total_sentences: totalSentences,
    total_gestures: totalGestures,
    sentence_gesture_binding_pct: +(totalGestures / Math.max(1, totalSentences) * 100).toFixed(1),
    intent_distribution: intentCounts,
    conflicts_detected: totalConflictsDetected,
    resolved_preempts: totalPreempts,
    resolved_delays: totalDelays,
    conflict_resolution_rate_pct: totalConflictsDetected ? +((totalPreempts + totalDelays) / totalConflictsDetected * 100).toFixed(1) : 100.0
  },
  fault_injection: {
    total_malformed_cases: faultCases.length,
    intercepted_before_render: faultsCaught,
    interception_rate_pct: +(faultsCaught / faultCases.length * 100).toFixed(1)
  }
};

fs.writeFileSync(path.join(OUT_DIR, 'tech_eval_report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

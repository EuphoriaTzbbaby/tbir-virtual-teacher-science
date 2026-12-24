/**
 * TBIR：教学行为中间表示 —— 定义 + 校验。
 * 设计原则（对应技术方案 2.3）：结构化优先、生成与执行解耦、可追踪可修正。
 */
import { EXPRESSIONS } from './gestures.js';

export const INTENT_TYPES = ['explain', 'emphasize', 'question', 'correct', 'encourage', 'summarize'];
export const CHANNELS = ['armL', 'armR', 'head', 'face', 'torso', 'speech'];
export const TBIR_REQUIRED = ['tbir_id', 'session_id', 'turn', 'intent', 'utterances', 'target_entities', 'gesture_plan', 'facial_expression', 'gaze', 'timing', 'interaction_policy'];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export function validateTBIR(t) {
  const errors = [];
  const warnings = [];
  const add = (list, code, msg, path) => list.push({ code, msg, path });
  const sentences = new Map();

  for (const k of TBIR_REQUIRED) if (t[k] === undefined) add(errors, 'MISSING_FIELD', `缺少必填字段 ${k}`, k);

  if (t.intent) {
    if (!INTENT_TYPES.includes(t.intent.type)) add(errors, 'INTENT_ENUM', `意图类别不在枚举内：${t.intent.type}`, 'intent.type');
    if (!isNum(t.intent.confidence) || t.intent.confidence < 0 || t.intent.confidence > 1) add(errors, 'CONF_RANGE', '意图置信度必须位于 [0,1]', 'intent.confidence');
  }

  if (Array.isArray(t.utterances)) {
    if (!t.utterances.length) add(errors, 'EMPTY_UTTER', '话语片段不能为空', 'utterances');
    t.utterances.forEach((u, i) => {
      if (!u.text || !String(u.text).trim()) add(errors, 'EMPTY_TEXT', `第 ${i + 1} 段话语为空`, `utterances[${i}].text`);
      (u.sentences || []).forEach((sentence, j) => {
        const path = `utterances[${i}].sentences[${j}]`;
        if (!sentence.id || sentences.has(sentence.id)) add(errors, 'SENTENCE_ID', '句子需要唯一标识', path);
        else sentences.set(sentence.id, path);
        if (!isNum(sentence.start) || !isNum(sentence.end) || sentence.start < 0 || sentence.end < sentence.start) {
          add(errors, 'SENTENCE_TIME', '句子起止时间无效', path);
        }
      });
    });
  }

  const targetIds = new Set((t.target_entities || []).map((e) => e.id));
  const gestures = t.gesture_plan || [];
  const covered = new Set();
  gestures.forEach((g, i) => {
    const p = `gesture_plan[${i}]`;
    if (!isNum(g.start) || g.start < 0) add(errors, 'TIME_NEG', '动作开始时间必须 ≥ 0', `${p}.start`);
    if (!isNum(g.dur) || g.dur < 0.2 || g.dur > 8) add(errors, 'DUR_RANGE', '动作时长需落在 [0.2, 8] 秒', `${p}.dur`);
    if (!CHANNELS.includes(g.channel) && g.channel !== 'both') add(errors, 'CHANNEL_ENUM', `未知骨骼通道：${g.channel}`, `${p}.channel`);
    if (g.target && !targetIds.has(g.target)) add(warnings, 'TARGET_MISSING', `动作目标 ${g.target} 不在 target_entities 中`, `${p}.target`);
    if (!isNum(g.priority) || g.priority < 1 || g.priority > 10) add(warnings, 'PRIORITY_RANGE', '优先级建议落在 [1,10]', `${p}.priority`);
    if (g.sentence_id) {
      if (!sentences.has(g.sentence_id) || covered.has(g.sentence_id)) {
        add(errors, 'GESTURE_SENTENCE', '动作必须关联到唯一的已登记句子', `${p}.sentence_id`);
      }
      covered.add(g.sentence_id);
    }
  });
  for (const [id, path] of sentences) {
    if (!covered.has(id)) add(errors, 'SENTENCE_NO_GESTURE', '该句还未安排手势', path);
  }

  (t.facial_expression || []).forEach((f, i) => {
    if (!EXPRESSIONS[f.expr]) add(warnings, 'EXPR_UNKNOWN', `未登记的表情：${f.expr}`, `facial_expression[${i}].expr`);
  });

  if (t.timing && isNum(t.timing.total)) {
    const maxEnd = Math.max(0, ...gestures.map((g) => (g.start || 0) + (g.dur || 0)));
    if (t.timing.total + 0.05 < maxEnd) add(warnings, 'TIME_OVERFLOW', `timing.total(${t.timing.total.toFixed(2)}s) 小于动作末尾(${maxEnd.toFixed(2)}s)`, 'timing.total');
  }

  // 通道重叠检测（规划期冲突，执行器会消解）
  const conflicts = [];
  const byChannel = {};
  gestures.forEach((g) => {
    const chs = g.channel === 'both' ? ['armL', 'armR'] : [g.channel];
    for (const ch of chs) (byChannel[ch] = byChannel[ch] || []).push(g);
  });
  for (const [ch, list] of Object.entries(byChannel)) {
    list.sort((a, b) => a.start - b.start);
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1], cur = list[i];
      if (cur.start < prev.start + prev.dur - 0.01) {
        conflicts.push({ channel: ch, a: prev.id || prev.gesture, b: cur.id || cur.gesture, overlap: +(prev.start + prev.dur - cur.start).toFixed(2) });
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    conflicts,
    stats: {
      gestures: gestures.length,
      targets: targetIds.size,
      duration: t.timing?.total ?? 0,
      channels: Object.keys(byChannel).length
    }
  };
}

export function validationSummary(v) {
  if (!v.ok) return { kind: 'err', text: `教学行为记录需要检查（${v.errors.length} 项）`, detail: v.errors[0]?.msg };
  if (v.conflicts.length) return { kind: 'warn', text: `已调整 ${v.conflicts.length} 处重叠动作`, detail: v.conflicts.map((c) => `${c.channel}:${c.a}→${c.b}`).join('，') };
  if (v.warnings.length) return { kind: 'warn', text: `动作安排已检查（${v.warnings.length} 条提示）`, detail: v.warnings[0]?.msg };
  return { kind: 'ok', text: '动作安排已检查', detail: `本轮共安排 ${v.stats.gestures} 个动作` };
}

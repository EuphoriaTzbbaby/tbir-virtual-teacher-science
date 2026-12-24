/**
 * 指标计算：全部围绕"一次会话的 records"做纯函数统计，便于论文直接引用口径。
 * 记录类型：
 *   type='beat'   每轮教学行为（意图、手势、目标、校验）
 *   type='answer' 每次作答（判定、反应时、策略、掌握度）
 *   type='qa' 学生的自由提问和教师回答
 */

export function instructionSeconds(records) {
  return records.reduce((total, record) => {
    const instructional = record.instructional ?? (record.stage === 'intro' || record.stage === 'explain');
    return record.type === 'beat' && instructional ? total + (record.instruction_seconds ?? record.speech_actual ?? 0) : total;
  }, 0);
}

export function computeStats(session) {
  const recs = session.records || [];
  const beats = recs.filter((r) => r.type === 'beat');
  const answers = recs.filter((r) => r.type === 'answer');

  const byResult = { correct: 0, partial: 0, wrong: 0 };
  answers.forEach((a) => { if (byResult[a.result] !== undefined) byResult[a.result] += 1; });

  // 首次作答（每个题目只算第一次）
  const seen = new Set();
  const firsts = [];
  answers.forEach((a) => {
    const key = a.question;
    if (!seen.has(key) && a.attempt_index === 1) {
      seen.add(key);
      firsts.push(a);
    }
  });
  const firstCorrect = firsts.filter((a) => a.result === 'correct').length;
  const firstAcc = firsts.length ? firstCorrect / firsts.length : 0;

  const finalByQ = {};
  answers.forEach((a) => { finalByQ[a.question] = a.result; });
  const finals = Object.values(finalByQ);
  const finalAcc = finals.length ? finals.filter((r) => r === 'correct').length / finals.length : 0;

  const rts = answers.map((a) => a.rt_ms).filter((v) => typeof v === 'number' && v > 0).sort((a, b) => a - b);
  const rtMedian = rts.length ? rts[Math.floor(rts.length / 2)] : 0;
  const rtMean = rts.length ? rts.reduce((a, b) => a + b, 0) / rts.length : 0;
  const rtMax = rts.length ? rts[rts.length - 1] : 0;

  const hintUsers = answers.filter((a) => a.strategy === 'hint').length;
  const hintRate = answers.length ? hintUsers / answers.length : 0;

  const llmBeats = beats.filter((b) => b.text_source === 'llm').length;
  const llmRate = beats.length ? llmBeats / beats.length : 0;

  const validOk = beats.filter((b) => b.validation_ok).length;
  const validRate = beats.length ? validOk / beats.length : 0;
  const conflicts = beats.reduce((s, b) => s + (b.conflicts || 0), 0);

  const intents = {};
  beats.forEach((b) => { intents[b.intent] = (intents[b.intent] || 0) + 1; });

  const strategies = {};
  answers.forEach((a) => { strategies[a.strategy] = (strategies[a.strategy] || 0) + 1; });

  const llmReviews = answers.filter((a) => a.llm_review && a.llm_review.used).length;

  // 语音时间轴校准：实际时长 / 预估时长，越接近 1 越同步
  const ratios = beats.map((b) => b.speech_ratio).filter((v) => typeof v === 'number' && v > 0);
  const sync = ratios.length
    ? {
        mean: ratios.reduce((a, b) => a + b, 0) / ratios.length,
        drift: ratios.reduce((a, b) => a + Math.abs(b - 1), 0) / ratios.length,
        n: ratios.length
      }
    : { mean: 0, drift: 0, n: 0 };

  return {
    subject: session.subjectId || '—',
    sessionId: session.sessionId,
    turns: session.turn || beats.length,
    beats: beats.length,
    answers: answers.length,
    firstAcc,
    finalAcc,
    byResult,
    rt: { median: Math.round(rtMedian), mean: Math.round(rtMean), max: Math.round(rtMax), n: rts.length },
    hintRate,
    llmRate,
    llmBeats,
    validRate,
    conflicts,
    intents,
    strategies,
    llmReviews,
    sync,
    mastery: session.mastery,
    durationMin: Math.round(instructionSeconds(recs) / 60),
    rating: session.rating || null
  };
}

/** 作答明细（CSV 用） */
export function answerRows(session) {
  return (session.records || [])
    .filter((r) => r.type === 'answer')
    .map((a, i) => ({
      序号: i + 1,
      被试: a.subject || session.subjectId || '',
      题号: a.question,
      作答: a.answer,
      判定: a.result,
      首次作答: a.first_attempt ? '是' : '否',
      第几次: a.attempt_index,
      反应时ms: a.rt_ms ?? '',
      判定耗时ms: a.judge_ms ?? '',
      策略: a.strategy,
      掌握度: a.mastery,
      大模型复核: a.llm_review && a.llm_review.used ? a.llm_review.result : ''
    }));
}

export function toCSV(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\r\n');
}

/** 专家评分表（人工打分用，1–5 分） */
export const RATING_DIMENSIONS = [
  { key: 'naturalness', label: '自然度', hint: '动作和表情是否自然连贯' },
  { key: 'fitness', label: '教学适切性', hint: '手势和表情是否帮助学生理解教学内容' },
  { key: 'clarity', label: '表达清晰度', hint: '口型、指向和板书是否清楚易懂' },
  { key: 'presence', label: '临场感', hint: '课堂画面和互动是否带来参与感' }
];

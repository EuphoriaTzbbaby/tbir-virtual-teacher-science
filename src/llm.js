/**
 * 本地大模型适配层（Ollama / Qwen2.5-1.5B-Instruct）
 * ------------------------------------------------------------
 * 定位（对应论文的"大模型生成候选 + 规则约束"）：
 *   1) 生成教学台词   —— 大模型写"说什么"
 *   2) 开放性作答判定 —— 大模型判断"答得对不对、为什么"
 *   3) 自然语言指令解析 —— "请强调XX并指向第二条" → 结构化指令
 * 所有输出都要过本地校验，不合格立刻回退到规则模板（保证现场不翻车）。
 * 模型不可用 / 超时 / 输出跑偏 → 整条链路自动退回规则引擎。
 */

const DEFAULT_MODEL_HINTS = ['qwen2.5', 'qwen', 'llama', 'glm', 'deepseek'];

export class LocalLLM {
  constructor() {
    this.available = false;
    this.model = null;
    this.models = [];
    this.enabled = false;
    this.endpoint = '';
    this.calls = 0;
    this.errors = 0;
    this.lastLatency = 0;
    this.cache = new Map();
    this.source = 'rule'; // rule | llm
  }

  async health() {
    try {
      const r = await fetch('./api/llm/health', { cache: 'no-store' });
      const j = await r.json();
      this.available = !!j.ok;
      this.models = j.models || [];
      this.endpoint = j.endpoint || '';
      if (this.available) this.model = this.pickModel(this.models);
      return j;
    } catch (e) {
      this.available = false;
      return { ok: false, error: String(e) };
    }
  }

  pickModel(models) {
    if (!models.length) return null;
    for (const hint of DEFAULT_MODEL_HINTS) {
      const m = models.find((x) => x.toLowerCase().includes(hint));
      if (m) return m;
    }
    return models[0];
  }

  /** 低层调用：返回文本 */
  async chat({ system, user, json = false, temperature = 0.25, numPredict = 160, timeoutMs = 20000 }) {
    if (!this.enabled || !this.available || !this.model) throw new Error('LLM 未启用');
    const key = `${json ? 'j' : 't'}|${system}|${user}`;
    if (this.cache.has(key)) return this.cache.get(key);

    const t0 = performance.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch('./api/llm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          model: this.model,
          stream: false,
          options: { temperature, num_predict: numPredict, top_p: 0.9, stop: ['\n\n\n'] },
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user }
          ]
        })
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const text = (data.message?.content || '').trim();
      this.lastLatency = performance.now() - t0;
      this.calls++;
      this.cache.set(key, text);
      return text;
    } catch (e) {
      this.errors++;
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  /** 从模型输出里抠出第一个 JSON 对象 */
  static extractJSON(text) {
    if (!text) return null;
    const cleaned = text.replace(/```json|```/g, '').trim();
    const start = cleaned.indexOf('{');
    if (start < 0) return null;
    let depth = 0;
    for (let i = start; i < cleaned.length; i++) {
      if (cleaned[i] === '{') depth++;
      else if (cleaned[i] === '}') {
        depth--;
        if (depth === 0) {
          try { return JSON.parse(cleaned.slice(start, i + 1)); } catch { return null; }
        }
      }
    }
    return null;
  }

  /* ---------------- ① 生成教学台词（改写而非自由发挥） ---------------- */
  async writeUtterance({ stage, kpLabel, kpText, sourceText, fallback, teacherStyle = '亲切、简洁' }) {
    const stageName = { intro: '导入', explain: '讲解', emphasize: '强调', ask: '提问', feedback: '反馈', summary: '总结' }[stage] || stage;
    const system = '你是一名中国中小学老师的课堂语言助手。只输出一句课堂台词，不要引号、不要解释、不要分点、不要括号说明。';
    const user = [
      `教学环节：${stageName}`,
      `要表达的意思：${sourceText}`,
      kpLabel ? `当前板书要点：${kpLabel}` : '',
      kpText ? `要点解释：${kpText}` : '',
      `请把它改成一句更口语、更像课堂说话的台词，保持原意，不增加新知识，不超过 45 个汉字，风格${teacherStyle}。`,
      '直接输出这句台词。'
    ].filter(Boolean).join('\n');

    try {
      const text = await this.chat({ system, user, temperature: 0.55, numPredict: 90 });
      const clean = text.replace(/^["“」]|["”「]$/g, '').replace(/\n+/g, ' ').trim();
      const ok = this.validateUtterance(clean, kpLabel, sourceText);
      if (!ok.pass) return { text: fallback, used: false, reason: ok.reason };
      return { text: clean, used: true, reason: 'LLM 改写' };
    } catch (e) {
      return { text: fallback, used: false, reason: '调用失败：' + e.message };
    }
  }

  /** 台词校验：长度、语言、是否跑偏（与原文的最长公共子串） */
  validateUtterance(text, kpLabel, sourceText) {
    if (!text) return { pass: false, reason: '空输出' };
    const len = [...text].length;
    if (len < 10) return { pass: false, reason: '太短' };
    if (len > 90) return { pass: false, reason: '太长' };
    if (/[a-zA-Z]{4,}/.test(text)) return { pass: false, reason: '夹带英文' };
    if (/作为(一个)?(AI|人工智能)|抱歉|无法|对不起|I'm sorry/i.test(text)) return { pass: false, reason: '跑偏' };
    if (/^[-*#0-9]/.test(text)) return { pass: false, reason: '不是口语' };
    if (sourceText) {
      const lcs = longestCommonSubstring(text, sourceText);
      if (lcs < 3) return { pass: false, reason: `与原文不符（重合 ${lcs} 字）` };
    }
    if (kpLabel) {
      const core = kpLabel.replace(/[①-⑩\s]/g, '').replace(/[A-Za-z]/g, '');
      if (core.length >= 2 && !text.includes(core.slice(0, 2)) && !sourceText) {
        return { pass: false, reason: '没提到要点' };
      }
    }
    return { pass: true };
  }

  /* ---------------- ② 开放性作答判定 ---------------- */
  async judgeOpen({ stem, reference, answer }) {
    const system = '你是判卷助手，只输出一行 JSON，不要解释。';
    const user = [
      `题目：${stem}`,
      `参考答案要点：${reference}`,
      `学生回答：${answer}`,
      '请判断这条回答属于哪一类，并给出理由。',
      '输出格式：{"result":"x","reason":"y"}',
      '其中 x 只能是 correct、partial、wrong 三者之一；y 是不超过 20 个汉字的理由。'
    ].join('\n');
    try {
      const text = await this.chat({ system, user, json: true, temperature: 0.1, numPredict: 90 });
      const obj = LocalLLM.extractJSON(text);
      if (!obj || !['correct', 'partial', 'wrong'].includes(obj.result)) {
        return { used: false, reason: '输出格式不合格：' + String(text).slice(0, 40) };
      }
      return {
        used: true,
        result: obj.result,
        reason: String(obj.reason || '大模型判定').slice(0, 40)
      };
    } catch (e) {
      return { used: false, reason: '调用失败：' + e.message };
    }
  }

  /* ---------------- ③ 自然语言指令解析 ---------------- */
  async parseInstruction({ text, bullets }) {
    const system = '你是课堂指令解析器，只输出一行 JSON，不要解释。';
    const user = [
      `教师指令：${text}`,
      `板书要点列表：${bullets.map((b, i) => `${i + 1}.${b.label}（${b.text}）`).join('；')}`,
      '请解析：intent 取 explain/emphasize/question 之一；kp 是要指向的要点序号（从 1 开始，若没提到则给 2）；utterance 是老师接着要说的一句话（不超过 40 字）。',
      '输出格式：{"intent":"x","kp":2,"utterance":"y"}'
    ].join('\n');
    try {
      const raw = await this.chat({ system, user, json: true, temperature: 0.2, numPredict: 120 });
      const obj = LocalLLM.extractJSON(raw);
      if (!obj || !obj.utterance) return { used: false, reason: '输出格式不合格' };
      const intent = ['explain', 'emphasize', 'question'].includes(obj.intent) ? obj.intent : 'emphasize';
      const kp = Math.max(1, Math.min(bullets.length, Number(obj.kp) || 2));
      const utterance = String(obj.utterance).replace(/^["“]|["”]$/g, '').trim();
      if ([...utterance].length < 6) return { used: false, reason: '台词过短' };
      return { used: true, intent, kpIndex: kp - 1, utterance };
    } catch (e) {
      return { used: false, reason: '调用失败：' + e.message };
    }
  }

  statusText() {
    if (!this.available) return '未检测到 Ollama';
    if (!this.enabled) return `本地模型可用（${this.models.length} 个）`;
    return `${this.shortModel()} · ${this.calls} 次调用`;
  }

  shortModel() {
    if (!this.model) return 'LLM';
    return this.model.split('/').pop().replace(/:latest$/, '').replace(/-GGUF$/, '');
  }
}

/** 最长公共子串长度：用于判断"改写"有没有跑偏 */
function longestCommonSubstring(a, b) {
  const s1 = Array.from(a), s2 = Array.from(b);
  let best = 0;
  const dp = new Array(s2.length + 1).fill(0);
  for (let i = 1; i <= s1.length; i++) {
    let prev = 0;
    for (let j = 1; j <= s2.length; j++) {
      const tmp = dp[j];
      if (s1[i - 1] === s2[j - 1]) {
        dp[j] = prev + 1;
        if (dp[j] > best) best = dp[j];
      } else {
        dp[j] = 0;
      }
      prev = tmp;
    }
  }
  return best;
}

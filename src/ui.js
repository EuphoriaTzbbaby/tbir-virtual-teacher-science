/**
 * 界面层：把引擎状态渲染成可视化（管线、TBIR、校验日志、字幕、作答、学情）。
 */
import { $, el, highlightJSON, toast, fmt, formatDuration } from './util.js';
import { validationSummary } from './tbir.js?v=20261213-sentence-gestures';
import { computeStats, answerRows, instructionSeconds, toCSV, RATING_DIMENSIONS } from './stats.js';
import { estimateInstructionSeconds } from './tts.js';

export class UI {
  constructor() {
    this.dom = {
      currentLesson: $('#currentLesson'), lessonMeta: $('#lessonMeta'), lessonTitle: $('#lessonTitle'),
      lessonGoals: $('#lessonGoals'),
      stageList: $('#stageList'), stageHint: $('#stageHint'),
      masteryFill: $('#masteryFill'), masteryNum: $('#masteryNum'), masteryTxt: $('#masteryTxt'),
      stAttempts: $('#stAttempts'), stHint: $('#stHint'), stTurns: $('#stTurns'), stLatency: $('#stLatency'),
      nowTeaching: $('#nowTeaching'), subtitle: $('#subtitle'),
      pipeline: $('#pipeline'), pipeHint: $('#pipeHint'),
      tbirBox: $('#tbirBox'), tbirSentences: $('#tbirSentences'), tbirHint: $('#tbirHint'), valLog: $('#valLog'),
      tbirToggle: $('#tbirToggle'), btnCopyTbir: $('#btnCopyTbir'),
      answerQ: $('#answerQ'), answerHint: $('#answerHint'), choices: $('#choices'), quizHud: $('#quizHud'),
      askInput: $('#askInput'), btnAsk: $('#btnAsk'), btnNewQuestion: $('#btnNewQuestion'), chatLog: $('#chatLog'),
      knowledgeFeedback: $('#knowledgeFeedback'), knowledgeBody: $('#knowledgeBody'),
      knowledgeProgress: $('#knowledgeProgress'), knowledgeCards: $('#knowledgeCards'),
      answerHistory: $('#answerHistory'), questionHistory: $('#questionHistory'),
      hudFps: $('#hudFps'), hudUnits: $('#hudUnits'), hudVal: $('#hudVal'),
      btnStart: $('#btnStart'), btnReplay: $('#btnReplay'), btnExport: $('#btnExport'),
      muteToggle: $('#muteToggle'), rateRange: $('#rateRange'), rateTxt: $('#rateTxt'),
      promptInput: $('#promptInput'), btnPrompt: $('#btnPrompt'), btnDemo: $('#btnDemo'),
      loadingMask: $('#loadingMask'), loaderSub: $('#loaderSub'),
      chipLLM: $('#chipLLM'), dotLLM: $('#dotLLM'), txtLLM: $('#txtLLM'),
      chipSid: $('#chipSid'), txtSid: $('#txtSid'),
      btnSubject: $('#btnSubject'), btnNewSubject: $('#btnNewSubject'),
      statsModal: $('#statsModal'), statsBody: $('#statsBody'),
      btnStats: $('#btnStats'), btnExportCSV: $('#btnExportCSV'),
      btnExportJSON: $('#btnExportJSON'), btnCloseStats: $('#btnCloseStats'),
      txtEngine: $('#txtEngine'), txtVoice: $('#txtVoice'), txtFps: $('#txtFps'),
      dotVoice: $('#dotVoice')
    };
    this._subText = '';
    this._subIdx = -1;
    this._pipeStart = {};
    this.dom.knowledgeFeedback.querySelectorAll('[data-history-target]').forEach(button => {
      button.addEventListener('click', () => {
        const title = document.getElementById(button.dataset.historyTarget);
        title.focus({ preventScroll: true });
        title.scrollIntoView({ block: 'start' });
      });
    });
    $('#btnDownloadKnowledge').addEventListener('click', () => this.downloadKnowledgeCards());
    $('#btnCloseKnowledge').addEventListener('click', () => this.closeKnowledgeCards());

    // TBIR 面板：点击标题折叠、点按钮复制
    this.dom.tbirToggle?.addEventListener('click', () => this.toggleTbir());
    this.dom.btnCopyTbir?.addEventListener('click', (e) => { e.stopPropagation(); this.copyTbir(); });
  }

  /* ---------------- 课程 ---------------- */
  setLesson(lesson) {
    this.language = lesson.language ?? 'zh';
    this.dom.currentLesson.textContent = lesson.subject;
    this.dom.lessonTitle.textContent = lesson.board.title;
    const minutes = Math.max(1, Math.round(estimateInstructionSeconds(lesson.beats) / 60));
    this.dom.lessonMeta.textContent = this.language === 'en' ? `${lesson.grade} · About ${minutes} min` : `${lesson.grade} · 讲解约 ${minutes} 分钟`;
    this.dom.lessonMeta.title = this.language === 'en' ? 'Includes the introduction and explanation' : '预计用时包含导入与讲解';
    this.dom.lessonGoals.innerHTML = '';
    lesson.goals.forEach((g) => this.dom.lessonGoals.append(el('li', {}, g)));
    this.dom.stageList.innerHTML = '';
    lesson.stages.forEach((s, i) => {
      const item = el('button', { type: 'button', class: 'stage-item jumpable', 'data-stage': s.id, title: `进入${s.name}环节` },
        el('span', { class: 'idx' }, el('span', {}, String(i + 1))),
        el('span', { class: 't' }, s.name),
        el('span', { class: 'jump', 'aria-hidden': 'true' }, '›'));
      item.addEventListener('click', () => {
        this._onStageJump?.(s.id);
      });
      this.dom.stageList.append(item);
    });
    this.dom.stageHint.textContent = `0 / ${lesson.stages.length}`;
  }

  /** 注册"点击环节跳转"的回调 */
  onStageJump(fn) { this._onStageJump = fn; }

  setStage(activeId, doneIds = []) {
    let count = 0;
    this.dom.stageList.querySelectorAll('.stage-item').forEach((n) => {
      const id = n.dataset.stage;
      const on = id === activeId;
      n.classList.toggle('active', on);
      if (on) n.setAttribute('aria-current', 'step');
      else n.removeAttribute('aria-current');
      n.classList.toggle('done', doneIds.includes(id) && !on);
      if (doneIds.includes(id)) count++;
    });
    const total = this.dom.stageList.children.length;
    this.dom.stageHint.textContent = `${count} / ${total}`;
  }

  setQuizVisible(visible) {
    this.dom.quizHud.hidden = !visible;
  }

  hideKnowledgeCards() {
    this.dom.knowledgeFeedback.hidden = true;
  }

  closeKnowledgeCards() {
    const { knowledgeFeedback, btnStart } = this.dom;
    if (knowledgeFeedback.hidden) return;
    const focusInFeedback = knowledgeFeedback.contains(document.activeElement);
    this.hideKnowledgeCards();
    if (focusInFeedback) btnStart.focus({ preventScroll: true });
  }

  showKnowledgeCards(points, quiz, records) {
    const { knowledgeFeedback, knowledgeProgress, knowledgeCards, answerHistory, questionHistory } = this.dom;
    const practicedPoints = points.filter(point => point.practiced.length > 0);
    const passed = point => point.practiced.length > 0 && point.practiced.every(result => result === 'correct');
    const taught = points.filter(point => point.taught).length;
    knowledgeProgress.textContent = `导入与讲解用时 ${formatDuration(instructionSeconds(records))} · 知识卡片 ${taught}/${points.length} 已学习 · 练习通过 ${practicedPoints.filter(passed).length}/${practicedPoints.length}`;
    const cards = points.map(point => {
      let state = point.taught ? '已学习' : '待学习';
      let tone = point.taught ? 'studied' : 'pending';
      if (passed(point)) {
        state = '已通过练习';
        tone = 'passed';
      } else if (point.practiced.length) {
        const answered = point.practiced.some(result => result && result !== 'correct');
        state = answered ? '待巩固' : '待作答';
        tone = answered ? 'review' : 'pending';
      }
      return el('li', { class: 'knowledge-card' },
        el('div', {},
          el('h3', {}, point.label.replace(/^[①-⑳]\s*/, '')),
          el('span', { class: `knowledge-status ${tone}` }, state)),
        el('p', {}, point.text));
    });
    knowledgeCards.replaceChildren(...cards);
    const answers = records.filter(record => record.type === 'answer');
    const resultLabel = { correct: '正确', partial: '部分正确', wrong: '未答对' };
    const answerGroups = quiz.flatMap(question => {
      const attempts = answers.filter(record => record.question === question.id);
      if (!attempts.length) return [];
      const display = value => {
        const option = question.options?.find(item => item.key === value);
        return option ? `${option.key} · ${option.text}` : value;
      };
      const items = attempts.map((attempt, index) => el('li', {},
        el('span', {}, `第 ${index + 1} 次 · ${display(attempt.answer)}`),
        el('span', { class: `history-result ${attempt.result}` }, resultLabel[attempt.result] || attempt.result)));
      const reference = question.type === 'choice' ? display(question.answer) : question.feedback?.correct?.text;
      return [el('article', {},
        el('h4', {}, question.stem),
        el('ol', { 'aria-label': '历次作答' }, items),
        reference && el('p', {}, `参考答案：${reference}`))];
    });
    const questions = records.filter(record => record.type === 'qa').map(record =>
      el('article', {}, el('h4', {}, `学生：${record.question}`), el('p', {}, `老师：${record.answer}`)));
    answerHistory.replaceChildren(...(answerGroups.length ? answerGroups : [el('p', {}, '完成课堂提问后，可在这里查看答题记录。')]));
    questionHistory.replaceChildren(...(questions.length ? questions : [el('p', {}, '向老师提问后，可在这里查看问题和回答。')]));
    if (knowledgeFeedback.hidden) this.dom.knowledgeBody.scrollTop = 0;
    knowledgeFeedback.hidden = false;
  }

  downloadKnowledgeCards() {
    const { knowledgeFeedback, lessonTitle } = this.dom;
    const feedback = knowledgeFeedback.cloneNode(true);
    feedback.querySelector('nav').remove();
    const title = `${lessonTitle.textContent} · 学习卡片`;
    feedback.querySelector('header').prepend(el('h1', {}, title));
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;padding:24px;max-width:960px;font:15px/1.65 system-ui,sans-serif;color:#142234;background:#fff}
h1{font-size:clamp(21px,4vw,32px);line-height:1.3}h2{font-size:18px}h3,h4,p{margin:0 0 .48em}ol{padding-left:1.5em}
header{border-bottom:1px solid #ccd5df;margin-bottom:16px}#knowledgeCards{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:12px}
.knowledge-card,article{border:1px solid #d9e2ec;border-radius:10px;padding:14px;margin-bottom:8px;overflow-wrap:anywhere;break-inside:avoid}
.knowledge-status,.history-result{color:#365774;font-size:.9em}.history-result{margin-left:1em}.knowledge-history{margin-top:20px}
@media print{body{padding:0}#knowledgeCards{grid-template-columns:1fr 1fr}}
</style></head><body>${feedback.outerHTML}</body></html>`;
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    const link = el('a', { href: url, download: '学习卡片.html' });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------------- 管线 ---------------- */
  resetPipeline() {
    this.dom.pipeline.querySelectorAll('.pipe-step').forEach((n) => {
      n.classList.remove('active', 'done');
      n.querySelector('.ms').textContent = '';
    });
    this.dom.pipeHint.textContent = '待启动';
  }

  markPipeline(key, ms = null) {
    const steps = [...this.dom.pipeline.querySelectorAll('.pipe-step')];
    const idx = steps.findIndex((n) => n.dataset.k === key);
    steps.forEach((n, i) => {
      n.classList.toggle('active', i === idx);
      if (i < idx) n.classList.add('done');
      if (i > idx) n.classList.remove('done');
    });
    if (ms != null) {
      const msEl = steps[idx]?.querySelector('.ms');
      if (msEl) msEl.textContent = `${Math.round(ms)}ms`;
    }
    this.dom.pipeHint.textContent = steps[idx] ? steps[idx].querySelector('.t').textContent : '';
  }

  /* ---------------- TBIR ---------------- */
  renderTBIR(tbir, hint = '') {
    this._lastTbir = tbir;
    const sentences = tbir.utterances?.flatMap(utterance => utterance.sentences ?? []) ?? [];
    const gestures = new Map(tbir.gesture_plan.map(gesture => [gesture.sentence_id, gesture]));
    const list = this.dom.tbirSentences;
    list.hidden = !sentences.length;
    list.replaceChildren(...sentences.map(sentence => {
      const gesture = gestures.get(sentence.id);
      const action = gesture
        ? `${gesture.label} · ${gesture.start.toFixed(2)}–${(gesture.start + gesture.dur).toFixed(2)} 秒`
        : '待安排';
      return el('li', {}, el('p', {}, sentence.text), el('small', {}, action));
    }));
    this.dom.tbirBox.innerHTML = highlightJSON(tbir);
    this.dom.tbirHint.textContent = hint || `${tbir.tbir_id}`;
  }

  renderDialogueTrace(records) {
    const panel = document.getElementById('dialogueAudit');
    const turns = records.filter(item => item.type === 'qa' && item.behavior).slice(-4).reverse();
    const statuses = { pending: '正在准备动作', playing: '正在执行', completed: '已完成', interrupted: '已中断', text_only: '仅文字' };
    const openTurns = new Set([...panel.querySelectorAll('details[open]')].map(item => item.dataset.turn));
    panel.hidden = !turns.length;
    panel.replaceChildren(...turns.map(({ ts, question, answer, reason, behavior, topic }) => {
      const actual = behavior.actual.map(move => `${move.label}${move.target ? ` · ${behavior.target?.label || move.target}` : ''}`);
      return el('details', { 'data-turn': ts, open: openTurns.has(String(ts)) ? '' : null },
        el('summary', {}, `${statuses[behavior.status]} · ${topic}`),
        el('p', {}, `学生发言　${question}`),
        el('p', {}, `教学依据　${reason}`),
        el('p', {}, `老师回应　${answer}`),
        el('p', {}, `实际手势　${actual.join('、') || '—'}`),
        el('p', {}, `实际视线　${behavior.looked_at || '—'}${behavior.tbir ? `　${behavior.tbir}` : ''}`));
    }));
  }

  /** 折叠/展开 TBIR 面板 */
  toggleTbir() {
    const card = this.dom.tbirToggle?.closest('.card');
    if (!card) return;
    card.classList.toggle('is-collapsed');
  }

  /** 复制当前 TBIR JSON 到剪贴板 */
  async copyTbir() {
    if (!this._lastTbir) { toast('开始上课后即可复制教学行为记录。', 'info'); return; }
    const text = JSON.stringify(this._lastTbir, null, 2);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // 无剪贴板权限时退化为 execCommand
      const ta = el('textarea', { style: 'position:fixed;opacity:0' });
      ta.value = text;
      document.body.append(ta); ta.select();
      document.execCommand('copy'); ta.remove();
    }
    const btn = this.dom.btnCopyTbir;
    if (btn) {
      btn.textContent = '已复制';
      btn.classList.add('done');
      setTimeout(() => { btn.textContent = '复制记录'; btn.classList.remove('done'); }, 1200);
    }
  }

  pushValidation(v) {
    const s = validationSummary(v);
    const icon = s.kind === 'ok' ? '✓' : s.kind === 'warn' ? '!' : '×';
    const item = el('div', { class: `val-item ${s.kind}` },
      el('span', { class: 'ic' }, icon),
      el('span', { html: s.detail ? `${s.text} <span style="color:var(--dim)">— ${s.detail}</span>` : s.text }));
    this.dom.valLog.prepend(item);
    while (this.dom.valLog.children.length > 6) this.dom.valLog.lastChild.remove();
    this.dom.hudVal.textContent = s.kind === 'ok' ? '通过' : s.kind === 'warn' ? '通过，有提示' : '未通过';
    this.dom.hudVal.style.color = s.kind === 'ok' ? 'var(--green)' : s.kind === 'warn' ? 'var(--amber)' : 'var(--rose)';
  }

  /* ---------------- 字幕 ---------------- */
  setSubtitle(text) {
    this._subText = text;
    this._subIdx = -1;
    this._subPages = [0];
    const limit = /\p{Script=Han}/u.test(text) ? 33 : 68;
    while (this._subPages.at(-1) + limit < text.length) {
      const from = this._subPages.at(-1);
      const chunk = text.slice(from, from + limit);
      const breakAt = pattern => {
        const last = [...chunk.matchAll(pattern)].at(-1);
        return last ? last.index + last[0].length : 0;
      };
      const sentence = breakAt(/[。！？.!?]\s*/gu);
      const phrase = breakAt(/[,、，；;：:]\s*/gu);
      const word = breakAt(/\s+/gu);
      const offset = [sentence, phrase, word].find(i => i >= limit * .38) ?? limit;
      this._subPages.push(from + offset);
    }
    this._subPages.push(text.length);
    if (text) this.setSubtitleProgress(0);
    else this.dom.subtitle.textContent = '';
  }

  setSubtitleProgress(index) {
    if (!this._subText) return;
    const idx = Math.max(0, Math.min(this._subText.length, index));
    if (idx === this._subIdx) return;
    this._subIdx = idx;
    const page = this._subPages.findIndex((start, i) => i > 0 && idx < start);
    const end = page === -1 ? this._subPages.length - 1 : page;
    const spoken = escapeHtml(this._subText.slice(this._subPages[end - 1], idx).trimStart());
    const rest = escapeHtml(this._subText.slice(idx, this._subPages[end]).trimEnd());
    this.dom.subtitle.innerHTML = `<span class="spoken">${spoken}</span><span class="cursor"></span><span class="rest">${rest}</span>`;
  }

  setSubtitleIdle(text) {
    this._subText = '';
    this.dom.subtitle.innerHTML = text ? `<span class="rest">${escapeHtml(text)}</span>` : '';
  }

  /* ---------------- 作答 ---------------- */
  /** 提问 HUD：第几题 / 对错点 / 正确率 / 掌握度 */
  updateQuizHud({ index = 0, total = 0, results = [], mastery = 0 } = {}) {
    const box = this.dom.quizHud;
    if (!box) return;
    const answered = results.filter((r) => r);
    const ok = answered.filter((r) => r === 'correct').length;
    const rate = answered.length ? Math.round((ok / answered.length) * 100) : 0;
    const dots = [];
    for (let i = 0; i < total; i++) {
      const r = results[i];
      const cls = r || '';
      const mark = r === 'correct' ? '✓' : r === 'partial' ? '!' : r === 'wrong' ? '✗' : String(i + 1);
      dots.push(`<span class="dot ${cls} ${i === index ? 'active' : ''}">${mark}</span>`);
    }
    box.innerHTML = `
      <span class="q-count">第 ${Math.min(index + 1, total || index + 1)} / ${total || '—'} 题</span>
      <span class="dots">${dots.join('')}</span>
      <span class="stat">正确率 <b>${rate}%</b></span>
      <span class="stat">掌握度 <b>${(mastery * 100).toFixed(0)}%</b></span>
      <span class="bar"><i style="width:${(mastery * 100).toFixed(0)}%"></i></span>`;
  }

  /** 判定结果闪示 */
  flashResult(kind) {
    const wrap = document.getElementById('stageWrap');
    if (!wrap) return;
    let n = wrap.querySelector('.result-flash');
    if (!n) { n = el('div', { class: 'result-flash' }); wrap.appendChild(n); }
    n.textContent = kind === 'correct' ? '答对了' : kind === 'partial' ? '部分正确' : '再想一想';
    n.className = `result-flash ${kind} show`;
    clearTimeout(this._flashT);
    this._flashT = setTimeout(() => n.classList.remove('show'), 1400);
  }


  /** 问答记录：student / teacher */
  pushChat(role, text) {
    const box = this.dom.chatLog;
    if (!box) return;
    const row = el('div', { class: `chat-row ${role}` },
      el('span', { class: 'who' }, role === 'student' ? '我' : '老师'),
      el('span', { class: 'msg' }, text));
    box.appendChild(row);
    box.scrollTop = box.scrollHeight;
  }

  setAskState({ continuing = false, busy = false, busyLabel } = {}) {
    const { askInput, btnAsk, btnNewQuestion } = this.dom;
    const en = this.language === 'en';
    askInput.placeholder = continuing
      ? (en ? 'Share your thinking' : '说说你的想法')
      : (en ? 'What would you like to ask?' : '你想问老师什么？');
    askInput.setAttribute('aria-label', continuing ? (en ? 'Reply to the teacher' : '回答老师的追问') : (en ? 'Ask the teacher' : '向老师提问'));
    btnAsk.disabled = busy;
    btnAsk.textContent = busy ? (busyLabel ?? (en ? 'Teacher is replying…' : '老师正在回应…'))
      : continuing ? (en ? 'Reply' : '发送想法') : (en ? 'Send question' : '发送问题');
    btnNewQuestion.textContent = en ? 'New question' : '换个问题';
    btnNewQuestion.hidden = !continuing;
    btnNewQuestion.disabled = busy;
  }

  clearChat() {
    if (this.dom.chatLog) this.dom.chatLog.innerHTML = '';
  }

  setAnswerPrompt(text, hint = '') {
    this.dom.answerQ.innerHTML = text;
    this.dom.answerHint.textContent = hint;
  }

  setFollowUp(text) {
    this.dom.answerQ.replaceChildren(el('b', {}, '老师追问'), `　${text}`);
    this.dom.answerHint.textContent = '';
  }

  clearChoices() {
    this.cancelAnswer?.();
    this.dom.choices.innerHTML = '';
  }

  ask(question, opts = {}) {
    return new Promise((resolve) => {
      this.clearChoices();
      const shownAt = performance.now();
      this.lastAnswerRT = null;
      let settled = false;
      let keyHandler = null;
      let autoTimer;
      const finish = (v) => {
        if (settled) return;
        settled = true;
        clearTimeout(autoTimer);
        this.cancelAnswer = null;
        this.lastAnswerRT = performance.now() - shownAt;
        if (keyHandler) window.removeEventListener('keydown', keyHandler);
        resolve(v);
      };
      this.cancelAnswer = () => finish(null);
      if (question.type === 'choice') {
        question.options.forEach((o) => {
          const btn = el('button', { class: 'choice', 'data-key': o.key },
            el('span', { class: 'key' }, o.key),
            el('span', {}, o.text));
          btn.addEventListener('click', () => {
            if (btn.disabled) return;
            this.dom.choices.querySelectorAll('.choice').forEach((b) => { b.classList.remove('selected'); b.disabled = true; });
            btn.classList.add('selected');
            setTimeout(() => finish(o.key), 260);
          });
          this.dom.choices.append(btn);
        });
        this.dom.answerHint.textContent = '请选择一个答案。也可按数字键 1–3 作答。';
        keyHandler = (e) => {
          if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable) return;
          const n = Number(e.key);
          if (n >= 1 && n <= question.options.length) {
            const btn = this.dom.choices.querySelector(`[data-key="${question.options[n - 1].key}"]`);
            btn?.click();
          }
        };
        window.addEventListener('keydown', keyHandler);
        if (opts.auto) {
          const target = question.options.find((o) => o.key === (opts.value || question.answer)) || question.options[0];
          autoTimer = setTimeout(() => {
            const btn = this.dom.choices.querySelector(`[data-key="${target.key}"]`);
            btn?.click();
          }, opts.autoDelay ?? 1300);
        }
      } else {
        const input = el('input', {
          class: 'choice',
          type: 'text',
          placeholder: question.placeholder || '请写下你的答案',
          style: 'flex:1 1 100%;cursor:text;font-size:13px'
        });
        const submit = el('button', { class: 'btn primary', style: 'padding:9px 16px' }, '提交回答');
        this.dom.choices.append(input, submit);
        for (const { label, value } of opts.actions || []) {
          const button = el('button', { type: 'button', class: 'btn ghost' }, label);
          button.addEventListener('click', () => finish(value));
          this.dom.choices.append(button);
        }
        const done = () => {
          const v = input.value.trim();
          if (!v) { input.focus(); return; }
          input.disabled = true; submit.disabled = true;
          finish(v);
        };
        submit.addEventListener('click', done);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) done(); });
        input.focus();
        this.dom.answerHint.textContent = '请用一句话回答，可按回车键提交。';
        if (opts.auto) {
          input.value = opts.value || question.accept?.[0] || '';
          autoTimer = setTimeout(() => opts.autoAction ? finish(opts.autoAction) : done(), opts.autoDelay ?? 1500);
        }
      }
    });
  }

  markChoiceAnswer(key, correctKey, revealAnswer) {
    this.dom.choices.querySelectorAll('.choice').forEach((b) => {
      if (b.dataset.key === key) b.classList.add(key === correctKey ? 'correct' : 'wrong');
      if (revealAnswer && b.dataset.key === correctKey) b.classList.add('correct');
    });
  }

  /* ---------------- 学情 / 状态 ---------------- */
  updateStats(session) {
    const pct = Math.round(session.mastery * 100);
    this.dom.masteryFill.style.width = `${pct}%`;
    this.dom.masteryNum.textContent = fmt(session.mastery, 2);
    this.dom.masteryTxt.textContent = `${pct}%`;
    this.dom.stAttempts.textContent = String(session.attempts);
    this.dom.stHint.textContent = session.hintLevel ? `${session.hintLevel} 级` : '未使用';
    this.dom.stTurns.textContent = String(session.turn);
    const lats = session.latency || [];
    const avg = lats.length ? lats.reduce((a, b) => a + b, 0) / lats.length : 0;
    this.dom.stLatency.textContent = lats.length ? `${avg < 10 ? avg.toFixed(1) : Math.round(avg)}ms` : '--';
  }

  setNowTeaching(text) {
    this.dom.nowTeaching.textContent = text;
  }

  setFps(fps, units = 0) {
    this.dom.hudFps.textContent = String(Math.round(fps));
    this.dom.txtFps.textContent = `${Math.round(fps)} 帧/秒`;
    this.dom.hudUnits.textContent = String(units);
  }

  setVoiceState(text, ok = true) {
    this.dom.txtVoice.textContent = text;
    this.dom.dotVoice.className = `dot ${ok ? 'ok' : 'warn'}`;
  }

  setEngineState(text) {
    this.dom.txtEngine.textContent = text;
  }

  /** 被试模式：隐藏研究面板，放大作答区 */
  setSubjectMode(on) {
    document.body.classList.toggle('subject', !!on);
    if (this.dom.btnSubject) {
      this.dom.btnSubject.classList.toggle('primary', !!on);
      this.dom.btnSubject.textContent = on ? '返回教师视图' : '学生视图';
    }
  }

  setSubjectId(sid) {
    if (!this.dom.chipSid) return;
    if (sid) {
      this.dom.chipSid.style.display = '';
      this.dom.txtSid.textContent = `学生 ${sid}`;
    } else {
      this.dom.chipSid.style.display = 'none';
    }
  }

  /** 本地大模型状态芯片 */  setLLMState({ available, enabled, text, model }) {
    const { chipLLM, dotLLM, txtLLM } = this.dom;
    if (!chipLLM) return;
    txtLLM.textContent = text;
    dotLLM.className = `dot ${!available ? 'off' : enabled ? 'ok' : 'warn'}`;
    chipLLM.classList.toggle('on', !!enabled);
    chipLLM.title = !available
      ? '本地教学助手未连接，点击重新连接。'
      : enabled ? `本地教学助手已启用（${model || '本地模型'}），点击停用。` : '点击启用本地教学助手。';
  }

  hideLoading() {
    this.dom.loadingMask.classList.add('hide');
  }

  setLoadingText(t) { this.dom.loaderSub.textContent = t; }

  /* ---------------- 导出 ---------------- */
  /* ---------------- 数据面板 ---------------- */
  openStats(session) {
    this.renderStats(session);
    this.dom.statsModal.hidden = false;
  }

  closeStats() { this.dom.statsModal.hidden = true; }

  renderStats(session) {
    const s = computeStats(session);
    const body = this.dom.statsBody;
    const pct = (v) => `${Math.round(v * 100)}%`;
    const bar = (label, value, total, color) => {
      const w = total ? Math.round((value / total) * 100) : 0;
      return `<div class="bar-row"><span class="lbl">${label}</span>
        <span class="bar"><i style="width:${w}%;background:${color}"></i></span>
        <span class="num">${value}</span><span class="pct">${w}%</span></div>`;
    };

    const rows = answerRows(session);
    const resultLabel = { correct: '正确', partial: '部分正确', wrong: '未答对' };
    const feedbackLabel = { praise: '肯定作答', clarify: '补充说明', hint: '提供提示', reteach: '再次讲解' };
    const tableRows = rows.slice(-12).map((r) => `<tr>
        <td>${r.题号}</td><td>${escapeHtml(String(r.作答).slice(0, 14))}</td>
        <td><span class="tag ${r.判定}">${resultLabel[r.判定] || '待确认'}</span></td>
        <td>${r.首次作答}</td><td>${r.反应时ms}</td><td>${feedbackLabel[r.策略] || '—'}</td>
      </tr>`).join('');

    const rating = session.rating || {};
    const stars = RATING_DIMENSIONS.map((d) => {
      const v = rating[d.key] || 0;
      const items = [1, 2, 3, 4, 5].map((i) =>
        `<span class="star ${i <= v ? 'on' : ''}" data-dim="${d.key}" data-v="${i}">★</span>`).join('');
      return `<div class="rating-row"><span class="name">${d.label}</span>
        <span class="hint">${d.hint}</span><span class="stars">${items}</span></div>`;
    }).join('');

    body.innerHTML = `
      <div class="stat-grid">
        <div class="stat-card"><div class="k">教学轮次</div><div class="v">${s.turns}<small>轮</small></div></div>
        <div class="stat-card"><div class="k">首次正确率</div><div class="v">${pct(s.firstAcc)}<small>${s.answers} 次作答</small></div></div>
        <div class="stat-card"><div class="k">最终正确率</div><div class="v">${pct(s.finalAcc)}<small>含提示后</small></div></div>
        <div class="stat-card"><div class="k">作答用时中位数</div><div class="v">${s.rt.median || '—'}<small>ms</small></div></div>
      </div>

      <div class="stat-row2">
        <div class="stat-block">
          <h4>答题结果</h4>
          ${bar('正确', s.byResult.correct, s.answers, 'var(--green)')}
          ${bar('部分正确', s.byResult.partial, s.answers, 'var(--amber)')}
          ${bar('未答对', s.byResult.wrong, s.answers, 'var(--rose)')}
          <h4 style="margin-top:12px">教学反馈方式</h4>
          ${Object.entries(s.strategies).map(([k, v]) => bar(feedbackLabel[k] || '其他', v, s.answers, 'var(--violet)')).join('') || '<div class="bar-row" style="color:var(--dim)">暂无作答</div>'}
        </div>
        <div class="stat-block">
          <h4>教学运行情况</h4>
          ${bar('行为计划通过检查', Math.round(s.validRate * 100), 100, 'var(--teal)')}
          ${bar('AI 生成讲解占比', Math.round(s.llmRate * 100), 100, 'var(--teal)')}
          ${bar('获得提示的作答', Math.round(s.hintRate * 100), 100, 'var(--amber)')}
          <div class="bar-row"><span class="lbl">动作重叠调整</span><span class="num" style="width:auto">${s.conflicts} 处</span></div>
          <div class="bar-row"><span class="lbl">AI 复核答题</span><span class="num" style="width:auto">${s.llmReviews} 次</span></div>
          <div class="bar-row"><span class="lbl">语音实际用时 / 预计用时</span><span class="num" style="width:auto">${s.sync.n ? `${fmt(s.sync.mean, 2)}× ± ${fmt(s.sync.drift, 2)}` : '—'}</span></div>
          <div class="bar-row"><span class="lbl">掌握度</span><span class="num" style="width:auto">${fmt(s.mastery, 2)}</span></div>
        </div>
      </div>

      <div class="stat-block" style="margin-bottom:14px">
        <h4>作答明细（最近 12 条）</h4>
        <table class="mini-table">
          <thead><tr><th>题号</th><th>作答</th><th>判定</th><th>首次</th><th>作答用时（毫秒）</th><th>反馈方式</th></tr></thead>
          <tbody>${tableRows || '<tr><td colspan="6" style="color:var(--dim)">暂无作答记录</td></tr>'}</tbody>
        </table>
      </div>

      <div class="stat-block">
        <h4>课堂观察评分（1–5 分）</h4>
        ${stars}
        <textarea class="rating-note" id="ratingNote" placeholder="可记录讲解、演示或师生互动中的观察。">${escapeHtml(session.ratingNote || '')}</textarea>
      </div>
    `;

    body.querySelectorAll('.star').forEach((st) => {
      st.addEventListener('click', () => {
        const dim = st.dataset.dim;
        const v = Number(st.dataset.v);
        session.rating = session.rating || {};
        session.rating[dim] = v;
        this.renderStats(session);
      });
    });
    const note = body.querySelector('#ratingNote');
    note?.addEventListener('input', (e) => { session.ratingNote = e.target.value; });
  }

  exportCSV(session) {
    const rows = answerRows(session);
    if (!rows.length) { toast('完成至少一次作答后即可导出答题表。', 'info'); return; }
    const csv = '\ufeff' + toCSV(rows);
    const name = `${session.subjectId ? session.subjectId + '_' : ''}作答明细_${session.sessionId}.csv`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = el('a', { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    toast(`已导出 ${rows.length} 条作答记录（CSV）`, 'ok');
  }

  exportLog(session) {
    const payload = {
      exported_at: new Date().toISOString(),
      subject: session.subjectId || null,
      session_id: session.sessionId,
      lesson: session.lessonId,
      mastery: session.mastery,
      rating: session.rating || null,
      rating_note: session.ratingNote || '',
      turns: session.turn,
      instruction_seconds: +instructionSeconds(session.records).toFixed(2),
      records: session.records
    };
    const name = `${session.subjectId ? session.subjectId + '_' : ''}${session.sessionId}.json`;
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const a = el('a', { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    toast(`学习记录已导出`, 'ok');
  }

  toast(msg, kind = 'info') { toast(msg, kind); }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

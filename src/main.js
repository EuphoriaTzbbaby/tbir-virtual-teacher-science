/**
 * 应用主控：3D 场景 + 教学智能层 + 行为执行器 + 交互闭环
 */
import { Stage } from './scene.js';
import { Board } from './board.js?v=20261213-classroom-review';
import { Teacher } from './teacher.js?v=20261213-classroom-review';
import { BehaviorExecutor } from './executor.js?v=20261213-classroom-review';
import { UI } from './ui.js?v=20261213-sentence-gestures';
import { WATER_LESSON } from './data/lessons.js';
import { classroomPreferences, classroomUrl } from './classroom-preferences.js';
import { englishWaterLesson, ENGLISH_EXPERIMENTS } from './data/water-localization.js';
import { WATER_EXPERIMENTS } from './data/water-experiments.js';
import { waterNarrationCues } from './data/water-gestures.js?v=20261213-sentence-gestures';
import * as engine from './engine.js?v=20261213-sentence-gestures';
import { makeClip, GESTURE_META } from './gestures.js?v=20261213-sentence-gestures';
import { LocalLLM } from './llm.js';
import { Voice, isInstructionStage, planSpeech, speechFrame } from './tts.js';
import { openClassroomVoice, preferredVoiceOrder, readLessonVoices, rememberLessonVoice, synthesizeClassroomLine } from './lesson-voices.js?v=20261213-bilingual';
import { setupWaterShowcase } from './water-showcase.js?v=20261213-sentence-gestures';
import { bindVoiceRecording } from './voice-recording.js';
import { encourageBeforeQuestion, guideTurn, recordedQuizPrompt } from './socratic.js?v=20261213-bilingual';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRY_QUIZ = Symbol('retry quiz');
const REVIEW_QUIZ = Symbol('review quiz');

/** 调试用：固定口型（?viseme=a|i|u|o|e|m|f），便于逐张检查口型是否可区分 */
const VISEME_LOCK = {
  a: { aperture: 0.95, width: 0.06, lipClose: 0, teeth: 0 },
  i: { aperture: 0.26, width: 0.60, lipClose: 0, teeth: 0 },
  u: { aperture: 0.34, width: -0.62, lipClose: 0, teeth: 0 },
  o: { aperture: 0.68, width: -0.52, lipClose: 0, teeth: 0 },
  e: { aperture: 0.55, width: 0.12, lipClose: 0, teeth: 0 },
  m: { aperture: 0.08, width: 0, lipClose: 1, teeth: 0 },
  f: { aperture: 0.18, width: 0.10, lipClose: 0.45, teeth: 0.85 }
};

class App {
  constructor() {
    const bootQ = new URLSearchParams(location.search);
    this.ui = new UI();
    this.experimentMenu = document.getElementById('experimentMenu');
    this.stage = new Stage(document.getElementById('view'));
    this.board = new Board();
    this.stage.scene.add(this.board.group);
    this.teacher = new Teacher();
    this.stage.scene.add(this.teacher.root);
    this.stage.scene.updateMatrixWorld(true);

    // 画质：URL 强制低配，或运行中低于 26fps 自动降一档
    this.autoQuality = bootQ.get('quality') !== 'low';
    this.stage.setQuality(bootQ.get('quality') === 'low' ? 'low' : 'high', true);
    this._fpsSamples = [];
    this._lastFpsCheck = performance.now();
    this.stage.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.ui.toast('课堂画面暂时中断，正在恢复…', 'warn');
    });
    this.stage.renderer.domElement.addEventListener('webglcontextrestored', () => {
      if (this.board.experiment) this.board.experiment.needsRender = true;
      this.ui.toast('课堂画面已恢复', 'ok');
    });

    this.stage.setPersonalComposition(this.board.group, this.teacher.root);
    this.teacher.root.visible = false;

    this.executor = new BehaviorExecutor(this.teacher, this.board, {
      onUnitStart: (unit, at) => this.onTeachingGesture(unit, at)
    });
    this.voice = new Voice();
    this.llm = new LocalLLM();
    const { language, teacher } = classroomPreferences(bootQ);
    this.language = language;
    this.preferredTeacher = teacher;
    this.transportCopy = language === 'en'
      ? { start: 'Start lesson', pause: 'Pause', resume: 'Resume', again: 'Start again' }
      : { start: '开始上课', pause: '暂停', resume: '继续上课', again: '重新上课' };
    this.lesson = language === 'en' ? englishWaterLesson(WATER_LESSON) : WATER_LESSON;
    this.session = engine.createSession(this.lesson);
    this.busy = false;
    this.stopped = true;
    this.paused = false;
    this._runId = 0;
    this._beatIndex = 0;
    this.autoDemo = false;
    this.answerMode = 'correct';
    this.subjectMode = false;
    this.subjectId = null;
    this.fps = 60;
    this._frames = 0;
    this._fpsT = 0;
    this._completedBeats = new Set();

    this.board.setLesson(this.lesson);
    this.ui.setLesson(this.lesson);
    this.ui.dom.btnStart.textContent = this.transportCopy.start;
    this.ui.setAskState();
    if (language === 'en') {
      this.ui.dom.btnReplay.textContent = 'Restart';
      this.experimentMenu.querySelector('summary').textContent = 'Experiments';
      document.getElementById('classroomVoiceLabel').textContent = 'Teacher';
      document.getElementById('lessonGoalTitle').textContent = 'What you will learn';
      document.getElementById('classroomProgressLabel').textContent = 'Lesson progress';
      for (const button of document.querySelectorAll('[data-view]')) {
        button.textContent = { medium: 'Classroom', close: 'Teacher', wide: 'Wide' }[button.dataset.view];
      }
    }
    this.ui.setSubtitleIdle(this.language === 'en'
      ? 'Start the lesson to explore the three states of water.'
      : '点击「开始上课」，跟着老师观察水的三态变化。');
    this.refreshLanguageEntry();
    this.ui.resetPipeline();
    this.ui.updateStats(this.session);
    this.ui.setEngineState('课程讲解已就绪');
    this.ui.setVoiceState(this.voice.supported ? '语音讲解可用' : '当前使用字幕', this.voice.supported);

    // 探测本机 Ollama，可用就自动启用（点击顶栏芯片可切回规则模式）
    this.llm.health().then((h) => {
      if (h.ok) this.llm.enabled = true;
      this.refreshLLMUI();
    });

    this._bind();
    if (bootQ.get('showcase') !== 'water') {
      this.teacherReady = this.classroomVoiceReady = this.bindClassroomVoice();
      const showRecording = bootQ.get('voiceTrial') === '1';
      const teacherTools = document.getElementById('teacherTools');
      bindVoiceRecording({
        open: showRecording,
        pauseClass: () => {
          if (this.busy) this.pause();
          if (this.currentSpeech) {
            this.voice.stop();
            this.endLine(this.currentSpeech);
          }
        },
        preview: (text, recording) => {
          teacherTools.hidePopover();
          return this.previewExperiment('condensation', { text, recording });
        }
      });
      if (showRecording) teacherTools.showPopover();
    }
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);

    setTimeout(() => {
      this.ui.hideLoading();
    }, 900);
  }

  async setTeacherAvatar(avatar) {
    await this.teacher.loadMetaPerson(avatar);
    this.teacher.root.visible = true;
  }

  async loadInitialTeacher() {
    try {
      await this.setTeacherAvatar();
    } catch (error) {
      console.warn('Could not load the initial teacher', error);
      this.ui.toast('暂时无法加载虚拟教师，请刷新页面重试。', 'warn');
    }
  }

  refreshLanguageEntry() {
    const en = this.language === 'en';
    const settings = document.getElementById('classroomSettingsLink');
    settings.textContent = en ? 'English · Classroom settings' : '中文 · 课堂设置';
    settings.href = `./settings.html?lang=${this.language}&teacher=${this.preferredTeacher}`;
    const showcase = document.getElementById('lessonShowcaseLink');
    showcase.href = classroomUrl(this.language, this.preferredTeacher, true);
    if (en) showcase.textContent = 'Enter the lab';
  }

  async bindClassroomVoice() {
    const options = await readLessonVoices('classroom-voice', this.language);
    const select = document.getElementById('classroomVoice');
    select.replaceChildren(...options.map(voice => new Option(voice.teacherLabel, voice.id)));
    for (const voice of preferredVoiceOrder(options, this.preferredTeacher)) {
      try {
        const recording = await openClassroomVoice(voice);
        await this.setTeacherAvatar(voice.avatar);
        this.classroomVoice = recording;
        break;
      } catch (error) {
        console.warn('Could not load classroom teacher', error);
      }
    }
    if (!this.classroomVoice) {
      await this.loadInitialTeacher();
      return;
    }
    select.value = this.classroomVoice.id;
    document.getElementById('classroomVoicePicker').hidden = false;
    this.refreshVoiceState();
    select.addEventListener('change', () => {
      const next = options.find(voice => voice.id === select.value);
      if (next) this.classroomVoiceReady = this.switchClassroomVoice(next, select);
    });
  }

  async switchClassroomVoice(voice, select) {
    const resume = this.busy;
    if (resume) this.pause();
    else if (this.currentSpeech) {
      this.voice.stop();
      this.endLine(this.currentSpeech);
    }
    select.disabled = true;
    try {
      const recording = await openClassroomVoice(voice);
      await this.setTeacherAvatar(voice.avatar);
      this.classroomVoice = recording;
      rememberLessonVoice(voice.id);
      this.preferredTeacher = voice.id;
      this.refreshLanguageEntry();
      this.refreshVoiceState();
    } catch (error) {
      console.warn('Could not switch classroom teacher', error);
      select.value = this.classroomVoice.id;
      this.ui.toast('这位老师暂时无法加载，请稍后重试。', 'warn');
    } finally {
      select.disabled = false;
      if (resume && this.paused) this.resume();
    }
  }

  refreshVoiceState() {
    const available = this.classroomVoice || this.voice.supported;
    const label = this.classroomVoice?.label ?? (this.voice.supported ? '语音讲解可用' : '当前使用字幕');
    this.ui.setVoiceState(this.voice.muted ? '已静音' : label, !this.voice.muted && Boolean(available));
  }

  _bind() {
    const { ui } = this;
    ui.dom.btnStart.addEventListener('click', () => {
      if (this.paused) this.resume();
      else if (this.busy) this.pause();
      else this.start();
    });
    ui.dom.btnReplay.addEventListener('click', () => { this.stop(); setTimeout(() => this.start(), 260); });
    const experimentOptions = document.getElementById('experimentOptions');
    for (const [kind, experiment] of Object.entries(WATER_EXPERIMENTS)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.experiment = kind;
      button.textContent = this.language === 'en' ? ENGLISH_EXPERIMENTS[kind] : experiment.title;
      button.addEventListener('click', () => {
        this.experimentMenu.open = false;
        this.experimentMenu.querySelector('summary').focus();
        this.previewExperiment(kind);
      });
      experimentOptions.append(button);
    }
    this.experimentMenu.addEventListener('keydown', e => { if (e.code === 'Space') e.stopPropagation(); });
    ui.dom.btnExport.addEventListener('click', () => ui.exportLog(this.session));
    ui.onStageJump?.((id) => this.jumpToStage(id));
    ui.dom.btnAsk?.addEventListener('click', () => {
      if (this._asking) return;
      const v = ui.dom.askInput?.value || '';
      ui.dom.askInput.value = '';
      this.askTeacher(v);
    });
    ui.dom.askInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (this._asking) return;
        const v = ui.dom.askInput.value || '';
        ui.dom.askInput.value = '';
        this.askTeacher(v);
      }
    });
    ui.dom.btnNewQuestion.addEventListener('click', () => {
      this.questionThread = null;
      ui.setAskState();
      ui.dom.askInput.value = '';
      ui.dom.askInput.focus();
    });
    ui.dom.btnStats?.addEventListener('click', () => {
      document.getElementById('teacherTools').hidePopover();
      ui.openStats(this.session);
    });
    ui.dom.btnCloseStats?.addEventListener('click', () => ui.closeStats());
    ui.dom.btnExportCSV?.addEventListener('click', () => ui.exportCSV(this.session));
    ui.dom.btnExportJSON?.addEventListener('click', () => ui.exportLog(this.session));
    ui.dom.statsModal?.addEventListener('click', (e) => { if (e.target === ui.dom.statsModal) ui.closeStats(); });
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (!ui.dom.statsModal.hidden) ui.closeStats();
      else ui.closeKnowledgeCards();
    });
    ui.dom.btnSubject?.addEventListener('click', () => {
      document.getElementById('teacherTools').hidePopover();
      this.setSubjectMode(!this.subjectMode);
    });
    ui.dom.btnNewSubject?.addEventListener('click', () => {
      const sid = window.prompt('请输入学生编号，例如 S01', this._nextSid());
      if (!sid) return;
      this.stop();
      this.session = engine.createSession(this.lesson);
      this.session.subjectId = sid;
      this.setSubjectId(sid);
      this.resetLessonProgress();
      this.clearQuestions();
      this.ui.updateStats(this.session);
      this.ui.resetPipeline();
      this.ui.clearChoices();
      this.ui.setAnswerPrompt('已准备好新的学习记录', '');
      this.ui.setSubtitleIdle('点击「开始上课」，开启本次学习。');
      this.ui.toast(`已为学生 ${sid} 新建学习记录`, 'ok');
    });
    ui.dom.chipLLM?.addEventListener('click', async () => {
      if (!this.llm.available) {
        const h = await this.llm.health();
        if (!h.ok) { ui.toast('本地教学助手暂未连接，请确认服务已启动。', 'warn'); this.refreshLLMUI(); return; }
      }
      this.llm.enabled = !this.llm.enabled;
      this.refreshLLMUI();
      ui.toast(this.llm.enabled ? '已启用本地教学助手' : '已停用本地教学助手', this.llm.enabled ? 'ok' : 'info');
    });
    ui.dom.muteToggle.addEventListener('change', (e) => {
      this.voice.muted = e.target.checked;
      if (e.target.checked) this.voice.silence();
      this.refreshVoiceState();
    });
    ui.dom.rateRange.addEventListener('input', (e) => {
      this.voice.rate = Number(e.target.value);
      ui.dom.rateTxt.textContent = `${this.voice.rate.toFixed(2)}×`;
    });
    document.querySelectorAll('.vbtn').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('.vbtn').forEach((button) => {
          button.classList.toggle('on', button === b);
          button.setAttribute('aria-pressed', String(button === b));
        });
        this.stage.setView(b.dataset.view);
      });
    });
    ui.dom.btnPrompt.addEventListener('click', () => this.runPrompt(ui.dom.promptInput.value));
    ui.dom.btnDemo.addEventListener('click', () => { this.autoDemo = true; this.start(); });
    window.addEventListener('keydown', (e) => {
      if (this.showcase) return;
      if (e.target.matches?.('input, textarea, select, button, a, summary, [contenteditable]')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (this.paused) this.resume();
        else if (this.busy) this.pause();
        else this.start();
      }
      else if (e.key.toLowerCase() === 'r') { this.stop(); setTimeout(() => this.start(), 200); }
      else if (e.key.toLowerCase() === 'm') {
        ui.dom.muteToggle.checked = !ui.dom.muteToggle.checked;
        ui.dom.muteToggle.dispatchEvent(new Event('change'));
      }
    });
  }

  /* ---------------- 主流程 ---------------- */
  async start(fromBeat = 0, { restart = fromBeat === 0 } = {}) {
    await this.classroomVoiceReady;
    if (this.busy) return;
    if (this.previewSpeech && this.currentSpeech === this.previewSpeech) {
      this.voice.stop();
      this.currentSpeech = null;
    }
    this.stage.restoreView();
    const runId = ++this._runId;
    this.busy = true;
    this.stopped = false;
    this.paused = false;
    if (restart) {
      const beforeLesson = !this.session.records.some(record => record.type === 'answer' || (record.type === 'beat' && !record.dialogue));
      const questions = beforeLesson ? this.session.records.filter(record => record.type === 'qa') : [];
      if (!beforeLesson) this.clearQuestions();
      this.session = engine.createSession(this.lesson);
      this.session.subjectId = this.subjectId;
      this.session.records.push(...questions);
      this.ui.updateStats(this.session);
      this.ui.clearChoices();
      this.board.setActive(null);
      this.board.setLesson(this.lesson);
      this.resetLessonProgress();
    }
    this.ui.hideKnowledgeCards();
    this.ui.setQuizVisible(false);
    this.ui.dom.btnStart.textContent = this.transportCopy.pause;
    this.ui.setAnswerPrompt('有疑问时，可以直接向老师提问。');
    this.executor.stop();

    try {
      for (let bi = fromBeat; bi < this.lesson.beats.length; bi++) {
        this._beatIndex = bi;
        const beat = this.lesson.beats[bi];
        if (this.stopped) return;
        const pending = beat.ask ? this.lesson.quiz.find((x) => x.id === beat.ask) : null;
        await this.playBeat(beat, { pendingQuestion: pending, instructional: isInstructionStage(beat.stage), runId });
        if (runId !== this._runId) return;
        if (pending) {
          await this.handleQuestion(pending, runId);
          if (runId !== this._runId) return;
        }
        this._completedBeats.add(beat);
      }
      if (!this.stopped) this.finish();
    } catch (err) {
      console.error(err);
      this.ui.toast('课堂暂时中断，请点击「从头开始」重试。', 'err');
    } finally {
      if (runId === this._runId) {
        this.busy = false;
        if (!this.paused && !this.stopped) this.ui.dom.btnStart.textContent = this.transportCopy.start;
      }
    }
  }

  /** 暂停：停住当前一轮，记住讲到第几句，继续时从这一句重讲 */
  pause() {
    if (!this.busy) return;
    this._runId++;
    this.paused = true;
    this.stopped = true;
    this.busy = false;
    this.voice.stop();
    this.currentSpeech = null;
    this.executor.stop();
    this.ui.clearChoices();
    this.teacher.setViseme(null);
    this.ui.dom.btnStart.textContent = this.transportCopy.resume;
    this.ui.toast('课堂已暂停，点击「继续上课」接着学习。', 'info');
  }

  /** 续播：从暂停时的那一句重新开始 */
  resume() {
    if (!this.paused) return;
    const at = Math.max(0, this._beatIndex || 0);
    this.paused = false;
    this.start(at, { restart: false });
  }

  stop() {
    this._runId++;
    this.stopped = true;
    this.paused = false;
    this.busy = false;
    this.voice.stop();
    this.currentSpeech = null;
    this.board.prepareLessonVisual();
    this.stage.restoreView();
    this.executor.stop();
    this.ui.clearChoices();
    this.ui.setQuizVisible(false);
    this.teacher.setViseme(null);
    this.ui.dom.btnStart.textContent = this.transportCopy.start;
  }

  /* ---------------- 被试模式（现场实验用） ---------------- */
  setSubjectMode(on) {
    this.subjectMode = !!on;
    this.ui.setSubjectMode(on);
    setTimeout(() => {
      this.stage.resize();
      this.stage.setView(on ? 'subject' : 'medium');
    }, 80);
    if (on) this.ui.toast('已切换到学生视图', 'ok');
    else this.ui.toast('已返回教师视图', 'info');
  }

  setSubjectId(sid) {
    this.subjectId = sid || null;
    if (this.session) this.session.subjectId = sid || null;
    this.ui.setSubjectId(sid);
    this._sidSeq = sid || this._sidSeq;
  }

  _nextSid() {
    const m = String(this._sidSeq || '').match(/(\d+)/);
    const n = m ? Number(m[1]) + 1 : 1;
    return 'S' + String(n).padStart(2, '0');
  }

  refreshLLMUI() {    const on = this.llm.enabled && this.llm.available;
    this.ui.setLLMState({
      available: this.llm.available,
      enabled: on,
      model: this.llm.model,
      text: !this.llm.available
        ? '本地教学助手未连接'
        : on ? `本地教学助手 · 已使用 ${this.llm.calls} 次` : '本地教学助手已停用'
    });
  }

  setStageActive(stageId) {
    const completed = this.lesson.stages
      .filter(({ id }) => id !== 'feedback' && this.lesson.beats.every(beat => beat.stage !== id || this._completedBeats.has(beat)))
      .map(({ id }) => id);
    this.ui.setStage(stageId, stageId === 'feedback' ? [...completed, stageId] : completed);
    this.session.stage = stageId;
    const s = this.lesson.stages.find((x) => x.id === stageId);
    this.ui.setNowTeaching(s?.name || '课堂活动');
  }

  /** 播放一个教学节拍：上下文 → 意图 → 规划 → 生成 → 执行 */
  async playBeat(beat, planOpts = {}) {
    const { ui } = this;
    const runId = planOpts.runId ?? this._runId;
    const dialogue = planOpts.dialogueRecord;
    if (!planOpts.preserveStage) this.setStageActive(beat.stage);
    this.board.prepareLessonVisual(beat);

    let t = performance.now();
    ui.markPipeline('context');
    engine.buildContext(this.lesson, this.session);
    const dtCtx = performance.now() - t;
    if (!dialogue) await wait(80);
    if (runId !== this._runId) return;
    ui.markPipeline('context', dtCtx);

    t = performance.now();
    ui.markPipeline('intent');
    this.session.turn++;
    const dtIntent = performance.now() - t;
    if (!dialogue) await wait(70);
    if (runId !== this._runId) return;
    ui.markPipeline('intent', dtIntent);

    t = performance.now();
    ui.markPipeline('plan');
    const recording = 'recording' in planOpts ? planOpts.recording : await this.prepareRecording(beat.text);
    if (runId !== this._runId) {
      recording?.release?.();
      return;
    }
    const useNarrationGestures = isInstructionStage(beat.stage);
    const speechPlan = recording || useNarrationGestures ? planSpeech(beat.text, this.voice.rate, recording) : null;
    const plan = engine.planBeat({
      lesson: this.lesson, beat, session: this.session, board: this.board,
      teacher: this.teacher, turn: this.session.turn,
      strategy: planOpts.strategy || 'teach', intentType: planOpts.intentType || null,
      exprOverride: planOpts.exprOverride || null, textSource: dialogue?.source,
      rate: this.voice.rate, speechPlan,
      narrationCues: useNarrationGestures ? waterNarrationCues(speechPlan) : []
    });
    const dtPlan = performance.now() - t;
    ui.renderTBIR(plan.tbir, plan.tbir.tbir_id);
    ui.pushValidation(plan.validation);
    if (!dialogue) await wait(60);
    if (runId !== this._runId) {
      recording?.release?.();
      return;
    }
    ui.markPipeline('plan', dtPlan);

    const target = plan.tbir.target_entities[0];
    const executable = !dialogue || plan.validation.ok;
    if (target && executable) this.board.setActive(target.id);
    if (dialogue) {
      Object.assign(dialogue.behavior, {
        status: 'playing', tbir: plan.tbir.tbir_id, target: target || null, validation_ok: plan.validation.ok,
        planned: plan.tbir.gesture_plan.map(({ gesture, label, target, start }) => ({ gesture, label, target, start }))
      });
      ui.renderDialogueTrace(this.session.records);
    }

    const utter = plan.tbir.utterances[0].text;
    t = performance.now();
    ui.markPipeline('generate');
    const speech = this.startLine(utter, plan.speech, executable ? plan.tbir : undefined, recording);
    speech.dialogueRecord = dialogue;
    if (executable) this.board.startLessonVisual(speech);
    const dtGen = performance.now() - t;
    ui.markPipeline('generate', dtGen);
    // 提问时先把题干显示出来，被试可以边听边读（选项等讲完再出现）
    if (planOpts.pendingQuestion) {
      this._quizIndex = this.lesson.quiz.indexOf(planOpts.pendingQuestion);
      this._refreshQuizHud(this._quizIndex);
      ui.setQuizVisible(true);
      ui.setAnswerPrompt(`<b>课堂提问</b>　${planOpts.pendingQuestion.stem}`, '听完题目后即可作答。');
    }

    const rec = {
      type: 'beat', ts: Date.now(), turn: this.session.turn, stage: beat.stage,
      instructional: !!planOpts.instructional, dialogue: Boolean(dialogue),
      intent: plan.tbir.intent.type, confidence: plan.tbir.intent.confidence,
      tbir: plan.tbir.tbir_id, gestures: plan.tbir.gesture_plan.map((g) => g.gesture),
      target: plan.tbir.target_entities[0]?.id || null,
      validation_ok: plan.validation.ok, conflicts: plan.validation.conflicts.length,
      duration: plan.tbir.timing.total, text: utter,
      text_source: plan.tbir.utterances[0].source
    };
    this.session.records.push(rec);

    const actualSec = await speech.promise;
    if (dialogue) {
      dialogue.behavior.status = runId === this._runId && speech.elapsed >= speech.plan.total ? 'completed' : 'interrupted';
      ui.renderDialogueTrace(this.session.records);
    }
    if (rec.instructional) rec.instruction_seconds = speech.spokenSeconds;
    if (runId !== this._runId) return;
    // 同步自检：实际语音时长 / 预估时长，越接近 1 说明时间轴越准（论文里用作同步误差代理指标）
    const ratio = plan.tbir.timing.speech?.[0]?.end ? actualSec / plan.tbir.timing.speech[0].end : null;
    if (ratio) {
      rec.speech_ratio = +ratio.toFixed(3);
      rec.speech_actual = +actualSec.toFixed(2);
      rec.speech_estimated = +plan.tbir.timing.speech[0].end.toFixed(2);
    }
    this.endLine(speech);
    ui.markPipeline('execute');
    await wait(200);
  }

  /** 跳到某个教学环节（点左侧列表） */
  async jumpToStage(stageId) {
    if (stageId === 'feedback') {
      this.stop();
      const runId = this._runId;
      await Promise.resolve();
      if (runId === this._runId) this.finish();
      return;
    }
    const idx = this.lesson.beats.findIndex((b) => b.stage === stageId);
    if (idx < 0) { this.ui.toast('本课暂无该环节的内容。', 'warn'); return; }
    this.stop();
    this.start(idx, { restart: false });
    this.ui.toast(`已进入${this.lesson.stages.find((s) => s.id === stageId)?.name || stageId}环节`, 'ok');
  }

  resetLessonProgress() {
    this._completedBeats.clear();
    this._quizResults = [];
    this._quizIndex = 0;
    this.ui.hideKnowledgeCards();
    this.ui.setQuizVisible(false);
    this.ui.setStage(null);
    this.ui.setNowTeaching('等待上课');
  }

  async prepareRecording(text, options = {}) {
    const ready = this.classroomVoiceReady;
    await ready;
    if (ready !== this.classroomVoiceReady) return this.prepareRecording(text, options);
    const voice = this.classroomVoice;
    const clip = voice?.clip(text);
    if (clip || this.voice.muted || !voice) return clip;
    try {
      const recording = await synthesizeClassroomLine(voice.speechId ?? voice.id, text, options.timeout);
      if (ready !== this.classroomVoiceReady) {
        recording.release();
        return this.prepareRecording(text, options);
      }
      recording.onError = () => this.ui.toast('所选声音暂时无法播放，请查看字幕。', 'warn');
      return recording;
    } catch (error) {
      if (ready !== this.classroomVoiceReady) return this.prepareRecording(text, options);
      console.warn('Could not synthesize classroom speech', error);
      if (!options.quiet && !this.voice.muted) this.ui.toast('所选声音暂时无法生成，请查看字幕。', 'warn');
    }
  }

  startLine(text, plan, tbir, recording) {
    const speech = this.voice.speak(text, plan, recording, { allowBrowserSpeech: !this.classroomVoice });
    if (recording?.release) void speech.promise.then(recording.release);
    return this.attachSpeech(speech, tbir);
  }

  attachSpeech(speech, tbir) {
    this.currentSpeech = speech;
    const reference = tbir?.gaze?.[0]?.target;
    const pointed = tbir?.gesture_plan.find(g => /^(point|sweep)$/.test(g.gesture));
    const pointTarget = tbir?.target_entities.find(entity => reference?.endsWith(`:${entity.id}`));
    this.pointLook = pointTarget && pointed ? {
      world: this.stage.camera.position.clone().set(pointTarget.world.x, pointTarget.world.y, pointTarget.world.z),
      start: Math.max(0, pointed.start - 0.16),
      end: pointed.start + pointed.dur * 0.67
    } : null;
    this.ui.setSubtitle(speech.plan.text);
    if (tbir) this.executor.schedule(tbir, speech);
    return speech;
  }

  endLine(speech) {
    if (this.currentSpeech !== speech) return;
    if (speech.elapsed >= speech.plan.total) this.ui.setSubtitleProgress(speech.plan.text.length);
    this.teacher.gazeTarget.copy(this.stage.camera.position);
    this.currentSpeech = null;
  }

  async previewExperiment(kind, audition) {
    const source = this.lesson.beats.find(item => item.visual?.kind === kind);
    if (!source) return;
    const beat = audition ? {
      ...source,
      text: audition.text,
      visual: { ...source.visual, change: '有小水珠了' }
    } : source;
    return this.previewNarration(beat, audition?.recording);
  }

  async previewNarration(beat, recording) {
    if (recording && this.voice.muted) {
      this.ui.toast('请关闭静音后试听录音。', 'info');
      return;
    }
    this.ui.hideKnowledgeCards();
    if (this.busy) this.pause();
    const runId = this._runId;
    const clip = recording ?? await this.prepareRecording(beat.text);
    if (runId !== this._runId) {
      clip?.release?.();
      return;
    }
    if (beat.visual) this.stage.focusBoard(this.board.screen);
    this.board.setActive(beat.target);
    this.board.prepareLessonVisual(beat);
    const speechPlan = planSpeech(beat.text, this.voice.rate, clip);
    const plan = engine.planBeat({
      lesson: this.lesson, beat, session: this.session, board: this.board, teacher: this.teacher,
      turn: ++this.session.turn, rate: this.voice.rate, speechPlan, narrationCues: waterNarrationCues(speechPlan)
    });
    this.ui.renderTBIR(plan.tbir);
    this.ui.pushValidation(plan.validation);
    const speech = this.startLine(beat.text, plan.speech, plan.tbir, clip);
    this.previewSpeech = speech;
    this.board.startLessonVisual(speech);
    try {
      await speech.promise;
      this.endLine(speech);
    } finally {
      if (this.previewSpeech === speech) this.previewSpeech = null;
    }
  }

  /** 更新学生可见的答题 HUD */
  _refreshQuizHud(activeIndex) {
    const quiz = this.lesson.quiz || [];
    this.ui.updateQuizHud({
      index: activeIndex ?? this._quizIndex ?? 0,
      total: quiz.length,
      results: this._quizResults || [],
      mastery: this.session ? this.session.mastery : 0
    });
  }

  clearQuestions() {
    this._asking = null;
    this.questionThread = null;
    this.ui.clearChat();
    this.ui.renderDialogueTrace([]);
    this.ui.dom.askInput.value = '';
    this.ui.setAskState();
  }

  onTeachingGesture(unit, at) {
    this.activeUnit = unit;
    const record = this.currentSpeech?.dialogueRecord;
    if (!record || this.executor.lastTBIR?.tbir_id !== record.behavior.tbir) return;
    record.behavior.actual.push({ gesture: unit.gesture, label: unit.label, target: unit.target, start: +at.toFixed(2) });
    this.ui.renderDialogueTrace(this.session.records);
  }

  recordDialogue(thread, question, turn, quiz = false, answer = encourageBeforeQuestion(question, turn, { quiz, previousTurns: thread.history.length, language: this.language })) {
    thread.history.push({ question, answer: turn.text });
    const record = { type: 'qa', ts: Date.now(), stage: this.session.stage, topic: thread.topic, question, answer,
      decision: turn.decision, reason: turn.reason, source: turn.source, behavior: { status: 'pending', actual: [] } };
    this.session.records.push(record);
    this.ui.renderDialogueTrace(this.session.records);
    this.ui.pushChat('teacher', answer);
    if (!this.ui.dom.knowledgeFeedback.hidden) this.renderKnowledgeFeedback();
    return record;
  }

  async playGuidance(record, options = {}) {
    const { decision } = record;
    const predict = decision === 'predict';
    const confirm = decision === 'confirm';
    const gesture = predict ? 'point' : confirm ? 'nod' : decision === 'compare' ? 'compare' : 'invite';
    if (predict) this.ui.hideKnowledgeCards();
    await this.playBeat({
      stage: 'ask', text: record.answer, gesture, expr: confirm ? 'praise' : 'warm',
      target: predict ? 'kp3' : null,
      visual: predict ? { kind: 'empty-cup', anchorV: .58, object: { id: 'cold-cup', label: '冷空杯' } } : undefined,
      interaction: confirm ? { expect: 'new_question' } : { expect: 'student_reasoning', on_reply: 'socratic_follow_up',
        ...(options.preserveStage ? {} : { on_retry: 'reselect_answer', on_review: 'show_explanation' }) }
    }, { ...options, strategy: decision, intentType: confirm ? 'encourage' : 'question', dialogueRecord: record });
    if (record.behavior.status === 'pending') {
      record.behavior.status = 'interrupted';
      this.ui.renderDialogueTrace(this.session.records);
    }
  }

  /** 自由提问保留当前话题，直到学生完成解释或主动换题。 */
  async askTeacher(text) {
    const q = String(text || '').trim();
    if (!q || this._asking) return;
    const request = {};
    this._asking = request;
    const thread = this.questionThread ??= { topic: q, history: [] };
    const { ui } = this;
    ui.pushChat('student', q);
    ui.setAskState({ continuing: thread.history.length > 0, busy: true });
    try {
      const turn = await guideTurn(this.lesson, { ...thread, student: q, useModel: !this.llm.available || this.llm.enabled });
      if (this._asking !== request) return;
      const record = this.recordDialogue(thread, q, turn);
      if (turn.complete) this.questionThread = null;
      ui.setAskState({ continuing: !turn.complete, busy: true, busyLabel: this.language === 'en' ? 'Preparing audio…' : '正在准备语音…' });
      while (this._asking === request) {
        const voiceReady = this.classroomVoiceReady;
        const recording = await this.prepareRecording(record.answer);
        if (this._asking === request) {
          if (this.busy && isInstructionStage(this.session.stage)) this.pause();
          await this.currentSpeech?.promise;
        }
        if (this._asking !== request || voiceReady !== this.classroomVoiceReady) {
          recording?.release?.();
          continue;
        }
        if (this.currentSpeech) {
          recording?.release?.();
          break;
        }
        ui.setAskState({ continuing: !turn.complete, busy: true });
        await this.playGuidance(record, { preserveStage: true, recording });
        break;
      }
      if (record.behavior.status === 'pending' && this._asking === request) {
        record.behavior.status = 'text_only';
        ui.renderDialogueTrace(this.session.records);
      }
    } finally {
      if (this._asking === request) {
        this._asking = null;
        ui.setAskState({ continuing: !!this.questionThread });
      }
    }
  }

  async guideQuiz(question, selection, thread, runId, autoAction) {
    const { ui } = this;
    const selected = question.options?.find(option => option.key === selection)?.text;
    let student = selected ? `我选了${selected}` : selection;
    while (runId === this._runId && !this.stopped) {
      ui.clearChoices();
      ui.pushChat('student', student);
      ui.setAnswerPrompt('老师正在准备追问…');
      let turn = await guideTurn(this.lesson, {
        ...thread, student, quiz: { question, selection },
        useModel: !this.autoDemo && (!this.llm.available || this.llm.enabled)
      });
      if (runId !== this._runId) return null;
      this.session.hintLevel++;
      ui.updateStats(this.session);
      let answer = encourageBeforeQuestion(student, turn, { quiz: true, previousTurns: thread.history.length, language: this.language });
      const fallback = this.language === 'en' ? null : recordedQuizPrompt(question, selection, thread.history, turn);
      const localClip = !this.voice.muted && fallback && this.classroomVoice?.clip(fallback.answer);
      let recording = await this.prepareRecording(answer, localClip ? { timeout: 5500, quiet: true } : undefined);
      if (runId !== this._runId) {
        recording?.release?.();
        return null;
      }
      if (!recording && localClip && !this.voice.muted) {
        ({ answer, turn } = fallback);
        recording = localClip;
      }
      const record = this.recordDialogue(thread, student, turn, true, answer);
      ui.setFollowUp(record.answer);
      await this.playGuidance(record, { runId, recording });
      if (runId !== this._runId) return null;
      student = await ui.ask({ type: 'text', placeholder: '说说你的观察或猜想' }, {
        actions: [
          { label: question.type === 'choice' ? '重新选答案' : '重新作答', value: RETRY_QUIZ },
          { label: '查看解析', value: REVIEW_QUIZ }
        ],
        auto: this.autoDemo, autoAction
      });
      if (typeof student !== 'string') return student;
    }
    return null;
  }

  async handleQuestion(q, runId = this._runId) {
    const { ui } = this;
    const thread = { topic: q.stem, history: [] };
    let attempts = 0;
    while (true) {
      if (runId !== this._runId || this.stopped) return;
      ui.setAnswerPrompt(`<b>课堂提问</b>　${q.stem}`);
      ui.clearChoices();
      // 自动作答：默认答对；?answer=wrong 第一次故意答错（提示分支）；
      // ?answer=always 连续答错并查看解析。
      let autoVal;
      if (this.autoDemo) {
        const forceWrong = this.answerMode === 'wrong' ? attempts === 0 : this.answerMode === 'always';
        if (forceWrong) {
          autoVal = q.type === 'choice'
            ? (q.options.find((o) => o.key !== q.answer)?.key || q.answer)
            : '我不太确定';
        } else {
          autoVal = q.type === 'choice' ? q.answer : (q.accept?.[0] || '');
        }
      }
      const ans = await ui.ask(q, { auto: this.autoDemo, value: autoVal, autoDelay: 1400 });
      const rtMs = Math.round(ui.lastAnswerRT || 0);
      if (runId !== this._runId || ans === null) return;
      this.session.attempts++;
      attempts++;
      let judgment = engine.judgeAnswer(q, ans);
      // 开放性作答：关键词判定为主，大模型做复核（只在"没判对"时介入，避免误杀）
      if (this.llm.enabled && this.llm.available && q.type === 'text' && judgment.result !== 'correct') {
        const jr = await this.llm.judgeOpen({
          stem: q.stem,
          reference: (q.accept || []).join(' / '),
          answer: ans
        });
        if (runId !== this._runId) return;
        judgment.llm = jr;
        if (jr.used && (jr.result === 'correct' || (judgment.result === 'wrong' && jr.result === 'partial'))) {
          judgment = { ...judgment, result: jr.result, reason: `关键词未命中，大模型复核：${jr.reason}` };
        } else if (jr.used) {
          judgment.reason += `；大模型复核：${jr.result}（${jr.reason}）`;
        }
      }
      this.session.latency.push(judgment.latency);
      const step = engine.strategyStep(this.session, q, judgment);

      this.session.records.push({
        type: 'answer', ts: Date.now(), turn: this.session.turn, stage: 'ask',
        subject: this.subjectId || null,
        question: q.id, answer: ans, result: judgment.result, reason: judgment.reason,
        strategy: step.action, label: step.label, attempts: this.session.attempts,
        attempt_index: attempts, first_attempt: attempts === 1,
        rt_ms: rtMs, judge_ms: +judgment.latency.toFixed(1),
        mastery: +this.session.mastery.toFixed(3), latency_ms: +judgment.latency.toFixed(1),
        llm_review: judgment.llm ? { used: !!judgment.llm.used, result: judgment.llm.result, reason: judgment.llm.reason } : null
      });

      // 学生可见的学习效果：答题卡 + 结果闪示
      this._quizIndex = (this.lesson.quiz || []).findIndex((x) => x.id === q.id);
      if (!this._quizResults) this._quizResults = [];
      this._quizResults[this._quizIndex] = judgment.result;
      this._refreshQuizHud(this._quizIndex);
      ui.flashResult(judgment.result);
      if (q.type === 'choice') ui.markChoiceAnswer(ans, q.answer, false);
      ui.pushValidation({
        ok: true, errors: [], warnings: [], conflicts: [],
        stats: { gestures: 0, targets: 0, duration: 0, channels: 0 }
      });

      let feedbackKey = step.feedbackKey;
      if (!step.advance) {
        const autoAction = this.answerMode === 'always' && attempts >= 2 ? REVIEW_QUIZ : RETRY_QUIZ;
        const next = await this.guideQuiz(q, ans, thread, runId, autoAction);
        if (runId !== this._runId || next === null) return;
        if (next === RETRY_QUIZ) continue;
        ui.clearChoices();
        feedbackKey = judgment.result === 'partial' ? 'partial' : 'wrong';
      }

      await this.playAnswerExplanation(q, judgment, feedbackKey, runId);
      if (runId !== this._runId) return;
      engine.updateMastery(this.session, judgment.result);
      ui.updateStats(this.session);
      this.session.attempts = 0;
      this.session.hintLevel = 0;
      return;
    }
  }

  async playAnswerExplanation(q, judgment, key, runId = this._runId) {
    this.board.prepareLessonVisual({ slide: 'answer' });
    const text = (q.feedback[key] ?? q.feedback.wrong).text;
    const recording = await this.prepareRecording(text);
    if (runId !== this._runId) {
      recording?.release?.();
      return;
    }
    const plan = engine.planFeedback({
      lesson: this.lesson, question: q, judgment, feedbackKey: key,
      session: this.session, board: this.board, teacher: this.teacher, turn: this.session.turn,
      rate: this.voice.rate, speechPlan: recording && planSpeech(text, this.voice.rate, recording)
    });
    const { ui } = this;
    ui.markPipeline('execute');
    ui.renderTBIR(plan.tbir, plan.tbir.tbir_id);
    ui.pushValidation(plan.validation);
    const t = plan.tbir.target_entities[0];
    if (t) this.board.setActive(t.id);
    this.session.turn++;
    const speech = this.startLine(plan.tbir.utterances[0].text, plan.speech, plan.tbir, recording);
    ui.setAnswerPrompt(`<b>答案解析</b>　${judgment.result === 'correct' ? '回答正确' : judgment.result === 'partial' ? '部分正确' : '一起看看正确答案'}`);
    await speech.promise;
    this.endLine(speech);
    await wait(220);
  }

  finish() {
    const { ui } = this;
    this.setStageActive('feedback');
    ui.markPipeline('feedback');
    ui.setSubtitleIdle('');
    ui.setAnswerPrompt('查看学习反馈，也可以继续向老师提问。');
    ui.clearChoices();
    ui.setQuizVisible(false);
    this.renderKnowledgeFeedback();
    this.ui.dom.btnStart.textContent = this.transportCopy.again;
    if (this.openStatsOnFinish) this.ui.openStats(this.session);
    this.busy = false;
    this.stopped = true;
    this.autoDemo = false;
    this.teacher.gazeTarget.copy(this.stage.camera.position);
  }

  renderKnowledgeFeedback() {
    const points = engine.knowledgeProgress(this.lesson, this._completedBeats, this._quizResults);
    this.ui.showKnowledgeCards(points, this.lesson.quiz, this.session.records);
  }

  /* ---------------- 自然语言 → 行为（大模型解析，规则兜底） ---------------- */
  async runPrompt(text) {
    if (!text.trim()) {
      this.ui.toast('请先写下试讲要求。', 'info');
      this.ui.dom.promptInput.focus();
      return;
    }
    if (this.busy) this.stop();
    this.ui.hideKnowledgeCards();
    const runId = ++this._runId;
    this.busy = true;
    this.stopped = false;
    this.ui.markPipeline('intent');

    let intentName = null, targetId = null, utterance = null;
    if (this.llm.enabled && this.llm.available) {
      const r = await this.llm.parseInstruction({ text, bullets: this.lesson.board.bullets });
      if (runId !== this._runId) return;
      if (r.used) {
        intentName = r.intent;
        targetId = this.lesson.board.bullets[r.kpIndex]?.id || null;
        utterance = r.utterance;
        this.ui.pushValidation({ ok: true, errors: [], warnings: [], conflicts: [], stats: { gestures: 0, targets: 0, duration: 0, channels: 0 } });
      }
    }

    if (!utterance) {
      // 规则兜底：引号里的词 + 序数词
      const term = (text.match(/[“"]([^”"]+)[”"]/) || [])[1] || (text.match(/强调(.{2,8})/) || [])[1] || '这个知识点';
      const idxMap = { 一: 0, 二: 1, 三: 2, 四: 3, 1: 0, 2: 1, 3: 2, 4: 3 };
      const m = text.match(/第([一二三四1234])个|第([一二三四1234])条|([①②③④])/);
      if (m) {
        const ch = m[1] || m[2] || m[3];
        const i = idxMap[ch] ?? Math.max(0, [...'①②③④'].indexOf(ch));
        targetId = this.lesson.board.bullets[i]?.id || null;
      }
      if (!targetId) targetId = this.lesson.board.bullets.find((b) => text.includes(b.label.replace(/[①-⑨]\s*/, '')))?.id || 'kp2';
      const isQuestion = /提问|问一问|提问一下/.test(text);
      intentName = isQuestion ? 'question' : 'emphasize';
      utterance = isQuestion
        ? `想一想，你能用自己的话解释${term}吗？`
        : `请看板书，我们一起来认识${term}。`;
    }

    const isQuestion = intentName === 'question';
    const beat = {
      stage: isQuestion ? 'ask' : 'explain',
      text: utterance,
      target: targetId,
      gesture: isQuestion ? 'invite' : intentName === 'explain' ? 'explain' : 'point',
      expr: isQuestion ? 'question' : 'focus'
    };
    this.ui.dom.promptInput.value = text;
    this.ui.toast('老师正在试讲。', 'info');
    try {
      await this.playBeat(beat, { strategy: 'prompt', intentType: intentName, runId });
    } finally {
      if (runId === this._runId) {
        this.busy = false;
        this.ui.dom.btnStart.textContent = this.transportCopy.start;
      }
    }
  }

  /* ---------------- 调试：固定姿势（用于截图 / 现场演示单个动作） ---------------- */
  debugPose(name = 'point') {
    const target = this.board.anchorWorld('kp2');
    const isPoint = name === 'point' || name === 'sweep';
    this.teacher.gazeTarget.copy(isPoint ? target : this.stage.camera.position);
    this.board.setActive('kp2');
    const clip = makeClip(name, { aim: (s, p) => this.teacher.aimArm(s, p), target, teacher: this.teacher });
    // 截图/演示用：直接锁定到"保持段"的姿势，避免受帧率影响
    const held = clip.evaluate(0.6);
    clip.evaluate = () => held;
    const tbir = {
      tbir_id: 'TBIR-DEBUG-' + name.toUpperCase(),
      gesture_plan: [{
        id: 'g-debug', gesture: name, label: GESTURE_META[name]?.label || name,
        channel: GESTURE_META[name]?.channel || 'armR', target: 'kp2',
        start: 0, dur: 18, priority: 8, clip
      }],
      facial_expression: [{ expr: isPoint ? 'focus' : 'warm', intensity: 0.9 }],
      timing: { total: 26 }
    };
    this.executor.schedule(tbir);
    this.ui.setNowTeaching(`动作示范 · ${GESTURE_META[name]?.label || name}`);
  }

  /* ---------------- 渲染循环 ---------------- */
  /** 连续低帧率时自动降一档画质（只降一次，避免抖动） */
  _autoDegrade(now) {
    if (!this.autoQuality || this.stage.quality === 'low') return;
    if (now - this._lastFpsCheck < 3000) {
      this._fpsSamples.push(this.fps);
      return;
    }
    const avg = this._fpsSamples.length
      ? this._fpsSamples.reduce((a, b) => a + b, 0) / this._fpsSamples.length
      : this.fps;
    this._fpsSamples = [];
    this._lastFpsCheck = now;
    if (avg < 26) {
      this.stage.setQuality('low');
      this.ui.toast('已调整画面设置，使课堂播放更流畅。', 'warn');
    }
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - (this._last || now)) / 1000);
    this._last = now;

    this.stage.update(dt);
    this.showcase?.update();
    this.board.update(dt);
    // 语音 → 口型 + 字幕进度
    if (this.lockViseme && VISEME_LOCK[this.lockViseme]) {
      this.teacher.setViseme(VISEME_LOCK[this.lockViseme]);
    } else if (this.currentSpeech) {
      const { plan, elapsed, visemeAt, dialogueRecord } = this.currentSpeech;
      const frame = speechFrame(plan, elapsed);
      this.teacher.setViseme(visemeAt ? visemeAt(elapsed) : frame.viseme, !visemeAt);
      this.ui.setSubtitleProgress(frame.index);
      const glance = this.pointLook;
      const looksAtTarget = glance && elapsed >= glance.start && elapsed < glance.end;
      this.teacher.gazeTarget.copy(looksAtTarget ? glance.world : this.stage.camera.position);
      const behavior = dialogueRecord?.behavior;
      if (behavior && elapsed > 0) {
        const lookedAt = looksAtTarget ? behavior.target?.label : behavior.looked_at || '学生';
        if (lookedAt && lookedAt !== behavior.looked_at) {
          behavior.looked_at = lookedAt;
          this.ui.renderDialogueTrace(this.session.records);
        }
      }
    } else {
      this.teacher.setViseme(null);
    }

    if (this.executor.running) this.executor.update(dt);
    else {
      this.executor.animT += dt;
      this.teacher.applyPose(this.teacher.computeIdle(this.executor.animT), dt);
    }

    // 帧率
    this._frames++;
    this._fpsT += dt;
    if (this._fpsT >= 0.5) {
      this.fps = this._frames / this._fpsT;
      this._frames = 0; this._fpsT = 0;
      this.ui.setFps(this.fps, this.executor.activeCount || 0);
      this._autoDegrade(now);
    }

    this.board.renderLessonVisual(this.stage.renderer);
    this.stage.render();
    requestAnimationFrame(this._loop);
  }
}

async function boot() {
  // WebGL 兜底：不支持时给明确提示，而不是白屏
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) throw new Error('当前浏览器未启用 WebGL');
  } catch (e) {
    const mask = document.getElementById('loadingMask');
    if (mask) {
      mask.classList.remove('hide');
      mask.innerHTML = `<div style="max-width:600px;text-align:center">
        <div class="loader-title">当前浏览器无法显示三维课堂</div>
        <div class="loader-sub">请使用 Edge 或 Chrome，在浏览器设置中启用硬件加速后重试。</div></div>`;
    }
    return;
  }
  try {
    const app = new App();
    window.__app = app;
    // 调试/自动演示：?autoplay=1&auto=1&view=close
    const q = new URLSearchParams(location.search);
    if (q.get('showcase') === 'water') {
      let voicePreview;
      if (q.has('compareMotion')) {
        q.delete('compareMotion');
        q.delete('voicePreview');
        q.delete('face');
        history.replaceState(null, '', `?${q}`);
      }
      if (q.get('voicePreview') === 'condensation' && app.language === 'zh') {
        try {
          const response = await fetch('./audio/teacher/condensation.json?v=20261213-intonation');
          if (!response.ok) throw new Error(`Voice preview status ${response.status}`);
          voicePreview = { ...await response.json(), url: './audio/teacher/condensation.wav?v=20261213-intonation' };
        } catch (error) {
          console.warn('Could not load the lesson voice preview', error);
          app.ui.toast('本课配音暂时无法试听，已打开实验课堂。', 'warn');
        }
      }
      app.showcase = await setupWaterShowcase(app, { voicePreview });
      return;
    }
    if (q.has('view')) app.stage.setView(q.get('view'), true);
    if (q.get('mode') === 'subject') app.setSubjectMode(true);
    if (q.get('sid')) app.setSubjectId(q.get('sid'));
    if (q.get('viseme')) app.lockViseme = q.get('viseme');
    if (q.get('safe') === '1') {
      app.stage.setQuality('low', true);
      app.ui.toast('已开启流畅播放模式', 'info');
    }
    if (q.get('stats') === '1') app.openStatsOnFinish = true;
    if (q.has('pose')) setTimeout(() => app.debugPose(q.get('pose')), 600);
    if (q.has('autoplay')) {
      app.autoDemo = q.get('auto') === '1';
      const am = q.get('answer');
      app.answerMode = am === 'always' ? 'always' : (am === 'wrong' ? 'wrong' : 'correct');
      setTimeout(() => app.start(), 500);
    }
  } catch (e) {
    console.error(e);
    const mask = document.getElementById('loadingMask');
    if (mask) {
      mask.classList.remove('hide');
      mask.innerHTML = `<div style="max-width:560px;text-align:center"><div class="loader-title">暂时无法打开课堂</div><div class="loader-sub">请刷新页面，或使用 Edge 或 Chrome 重新打开。</div></div>`;
    }
  }
}

window.addEventListener('error', (e) => {
  const mask = document.getElementById('loadingMask');
  if (mask && !mask.classList.contains('hide')) {
    mask.innerHTML = `<div style="max-width:640px;text-align:center"><div class="loader-title">暂时无法打开课堂</div><div class="loader-sub">请刷新页面后重试。</div></div>`;
  }
});

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}

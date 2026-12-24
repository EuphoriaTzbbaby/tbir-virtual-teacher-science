import * as THREE from 'three';
import { createCondensationScene } from './condensation.js';
import { WATER_SHOWCASE_CHAPTERS, showcaseSections } from './data/water-showcase.js';
import { englishNarration, englishShowcaseChapter, ENGLISH_TOPICS } from './data/water-localization.js';
import { classroomUrl } from './classroom-preferences.js';
import { waterNarrationCues } from './data/water-gestures.js?v=20261213-sentence-gestures';
import { planBeat } from './engine.js?v=20261213-sentence-gestures';
import { makeObservationGesture } from './gestures.js?v=20261213-sentence-gestures';
import { openLessonAudio, preferredVoiceOrder, readLessonVoices, rememberLessonVoice } from './lesson-voices.js?v=20261213-bilingual';
import { planSpeech } from './tts.js';
import { el, formatDuration } from './util.js';
import { addBoilingBubbles } from './water-lab.js';

const FRAMES = [
  { position: [1.62, 1.63, 4.55], target: [-.26, 1.43, -.25] },
  { position: [.53, 1.57, 3.72], target: [-.36, 1.37, -.08] },
  { position: [-.77, 1.83, 2.62], target: [-.57, 1.42, .19] },
  { position: [-1.61, 1.38, 2.59], target: [-.54, 1.44, .19] },
  { position: [.45, 1.62, 4.39], target: [-.36, 1.43, -.31] }
];
const cameraTrack = key => new THREE.CatmullRomCurve3(FRAMES.map(frame => new THREE.Vector3(...frame[key])));
const TEACHER_START = new THREE.Vector3(1.32, 0, -.69);
const TEACHER_AT_TABLE = new THREE.Vector3(.46, 0, .03);

function lessonSections(beat) {
  const sections = showcaseSections(beat);
  if (beat.language !== 'en') return sections;
  return sections.map(section => ({
    ...section,
    title: ENGLISH_TOPICS[section.title] ?? section.title,
    lines: section.lines.map(englishNarration)
  }));
}

function matchingRecordings(beats, recording) {
  const lines = recording?.lines;
  if (!Array.isArray(lines)) return null;
  const text = beats.flatMap(beat => lessonSections(beat).flatMap(section => section.lines));
  if (lines.length !== text.length || !lines.every((line, i) =>
    line?.text === text[i] && Number.isFinite(line.duration) && line.duration > 0)) return null;
  const duration = lines.reduce((sum, line) => sum + line.duration, 0);
  return Math.abs(duration - recording.duration) < .05 ? lines : null;
}

function buildTimeline(beats, rate, recordings) {
  let duration = 0;
  const lines = [];
  const topics = [];
  const chapters = beats.map((beat, index) => {
    const start = duration;
    const chapterLines = lessonSections(beat).flatMap(section => {
      topics.push({ title: section.title, slide: section.slide, start: duration, chapter: index });
      return section.lines.map((sentence, lineIndex) => {
        const speechPlan = planSpeech(sentence, rate, recordings?.[lines.length] ?? beat.recording);
        const line = {
          start: duration, speechPlan, chapter: index,
          gesture: (lineIndex === 0 && section.gesture) || 'explain'
        };
        duration += speechPlan.total;
        lines.push(line);
        return line;
      });
    });
    const wordTime = word => {
      if (!word) return 0;
      for (const line of chapterLines) {
        const offset = line.speechPlan.text.indexOf(word);
        if (offset < 0) continue;
        const char = line.speechPlan.chars.find(item => item.ch && item.index === offset);
        return line.start - start + (char?.t || 0);
      }
      return 0;
    };
    const actionAt = wordTime(beat.start);
    return { ...beat, start, duration: duration - start, actionAt, changeAt: Math.max(actionAt + .30, wordTime(beat.change)) };
  });
  return { chapters, topics, lines, duration };
}

function makeTable(scene, x, z) {
  const table = new THREE.Group();
  const top = new THREE.MeshStandardMaterial({ color: '#dab08c', roughness: .62 });
  const legs = new THREE.MeshStandardMaterial({ color: '#52796e', roughness: .69 });
  const box = (size, material, y, dx = 0, dz = 0) => {
    const object = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    object.position.set(dx, y, dz);
    object.castShadow = true;
    object.receiveShadow = true;
    table.add(object);
  };
  box([1.72, .07, 1.04], top, .74);
  for (const dx of [-.61, .61]) for (const dz of [-.36, .36]) box([.07, .71, .07], legs, .355, dx, dz);
  table.position.set(x, .012, z);
  scene.add(table);
}

function detailVessel(lab, apparatus) {
  const ticks = [];
  for (let i = 0; i < 7; i++) {
    const y = .43 + i * .13;
    const radius = .687 + i * .004;
    for (const angle of [.36, .36 + (i % 2 === 0 ? .34 : .17)]) {
      ticks.push(radius * Math.sin(angle), y, radius * Math.cos(angle));
    }
  }
  const ink = new THREE.LineBasicMaterial({ color: '#d5f8ff', transparent: true, opacity: .72, depthWrite: false });
  const marks = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(ticks, 3)), ink);
  marks.renderOrder = 4;
  lab.vessel.add(marks);

  const indicator = new THREE.Mesh(
    new THREE.TorusGeometry(1.04, .024, 10, 80),
    new THREE.MeshBasicMaterial({ color: '#ffad61', transparent: true, opacity: 0, depthWrite: false })
  );
  indicator.rotation.x = -Math.PI / 2;
  indicator.position.y = .154;
  apparatus.add(indicator);
  return indicator;
}

export async function setupWaterShowcase(app, { voicePreview } = {}) {
  const { board, stage, teacher, ui, lesson } = app;
  const english = app.language === 'en';
  const previewChapter = WATER_SHOWCASE_CHAPTERS.find(beat => beat.visual?.kind === 'condensation');
  const chapters = voicePreview ? [{
    ...previewChapter, sceneIndex: 2, topics: [],
    text: voicePreview.text, recording: voicePreview, start: '把冷盖', change: '有小水珠了',
    note: '观察冷盖下的小水珠，想一想它们从哪里来。'
  }] : english ? WATER_SHOWCASE_CHAPTERS.map(englishShowcaseChapter) : WATER_SHOWCASE_CHAPTERS;
  const voices = voicePreview ? [] : (await readLessonVoices('water-lesson', app.language)).flatMap(voice => {
    const recordings = matchingRecordings(chapters, voice);
    return recordings ? [{ ...voice, timeline: buildTimeline(chapters, app.voice.rate, recordings) }] : [];
  });
  let selectedVoice;
  let lessonAudio = voicePreview ? new Audio(voicePreview.url) : null;
  for (const voice of preferredVoiceOrder(voices, app.preferredTeacher)) {
    try {
      const audio = await openLessonAudio(voice);
      await app.setTeacherAvatar(voice.avatar);
      lessonAudio = audio;
      selectedVoice = voice;
      break;
    } catch (error) {
      console.warn('Could not load the experiment teacher', error);
    }
  }
  app.teacherReady = selectedVoice ? Promise.resolve() : app.loadInitialTeacher();

  document.body.classList.add('water-showcase');
  stage.controls.enabled = false;
  board.group.position.set(-1.34, 2.04, -1.13);
  board.group.rotation.y = .21;
  board.group.scale.setScalar(.93);
  teacher.root.position.copy(TEACHER_START);
  teacher.root.rotation.y = -.09;

  const lab = createCondensationScene({ apparatusOnly: true });
  const apparatus = new THREE.Group();
  apparatus.name = '水的三态实验台';
  lab.lid.name = '冷盖';
  lab.vessel.name = '水杯';
  apparatus.add(...lab.scene.children.slice());
  apparatus.scale.setScalar(.42);
  apparatus.position.set(-.74, .852, .40);
  stage.scene.add(apparatus);
  makeTable(stage.scene, apparatus.position.x, apparatus.position.z);
  const bubbles = addBoilingBubbles(lab.vessel);
  const indicator = detailVessel(lab, apparatus);

  let timeline = selectedVoice?.timeline ?? buildTimeline(chapters, app.voice.rate);
  const title = el('h1', {}, voicePreview ? '液化实验 · 教师配音试听'
    : english ? 'Water and Its Changing States' : '水的三态变化实验课');
  const readyText = () => voicePreview ? `${voicePreview.label ? `${voicePreview.label} · ` : '片段时长 '}${formatDuration(timeline.duration)}`
    : selectedVoice ? `${selectedVoice.teacherLabel} · ${formatDuration(timeline.duration)}`
    : `预计学习时长 ${Math.round(timeline.duration / 60)} 分钟`;
  const playLabel = voicePreview ? '播放讲解片段' : english ? 'Start the lab' : '开始实验课';
  const status = el('p', { role: 'status' }, readyText());
  const back = el('a', {
    class: 'btn ghost', href: classroomUrl(app.language, selectedVoice?.id ?? app.preferredTeacher)
  }, english ? 'Main classroom' : '返回主课堂');
  const settings = el('a', {
    class: 'btn ghost', href: `./settings.html?lang=${app.language}&teacher=${selectedVoice?.id ?? app.preferredTeacher}`
  }, english ? 'Classroom settings' : '课堂设置');
  const play = el('button', { class: 'btn primary', type: 'button', disabled: true }, playLabel);
  const note = el('p', { class: 'showcase-note', hidden: true });
  const voiceSelect = el('select', { id: 'showcaseVoice', 'aria-label': '选择老师', disabled: true },
    voices.map(voice => el('option', { value: voice.id }, voice.teacherLabel)));
  voiceSelect.value = selectedVoice?.id ?? '';
  const voicePicker = voices.length > 1 ? el('label', { class: 'lesson-voice-picker' }, english ? 'Teacher' : '选择老师', voiceSelect) : null;
  const header = el('header', { class: 'showcase-header' }, el('div', {}, title, status),
    el('div', { class: 'showcase-actions' }, voicePicker, settings, back));
  const seekBar = el('input', {
    class: 'showcase-progress', type: 'range', min: '0', max: timeline.duration, step: 'any', value: '0',
    'aria-label': '实验课进度', disabled: true
  });
  const clock = el('span', { class: 'showcase-time' });
  const ticks = timeline.topics.slice(1).map(topic => el('i', { style: `left: ${topic.start / timeline.duration * 100}%` }));
  const progressTrack = el('div', { class: 'showcase-track' }, seekBar,
    el('div', { class: 'showcase-ticks', 'aria-hidden': 'true' }, ticks));
  const topicButtons = timeline.topics.map(topic => el('button', { type: 'button', disabled: true },
    el('span', {}, formatDuration(topic.start)), el('span', {}, topic.title)));
  const markers = el('nav', { class: 'showcase-topics', 'aria-label': '按知识点查看' }, topicButtons);
  const footer = el('div', { class: 'showcase-footer' },
    el('div', { class: 'showcase-transport' }, play, progressTrack, clock), markers, note);
  const stageLayout = document.getElementById('stageLayout');
  stageLayout.prepend(header);
  stageLayout.append(footer);
  const idleText = voicePreview ? '点击「播放讲解片段」，观察冷盖下的小水珠。'
    : english ? 'Start the lab and watch water change state.' : '点击「开始实验课」，跟着老师观察水的变化。';
  ui.setSubtitleIdle(idleText);

  let run = 0;
  let active = null;
  let playing = false;
  let position = 0;
  let currentTopic = -1;
  let spokenSeconds = 0;
  let completed = false;
  let scrubbing = null;
  const positions = cameraTrack('position');
  const targets = cameraTrack('target');

  function camera(trackTime) {
    const moment = trackTime / (FRAMES.length - 1);
    const pos = positions.getPoint(moment, stage.camera.position);
    const target = targets.getPoint(moment, stage.controls.target);
    const aspect = stage.camera.aspect;
    if (aspect < 1.40) {
      const padding = 1.40 / Math.max(.64, aspect) - 1;
      pos.z += padding * 2.95;
      target.x -= Math.min(.46, padding * .56);
    }
    stage.controls.update();
  }

  function teacherAt(progress) {
    const canWalk = Boolean(teacher.personalBody);
    const distance = THREE.MathUtils.smoothstep(progress, .14, .76);
    const stride = canWalk ? THREE.MathUtils.smoothstep(progress, .12, .27) * (1 - THREE.MathUtils.smoothstep(progress, .65, .79)) : 0;
    const phase = distance * 4 * Math.PI;
    teacher.root.position.lerpVectors(canWalk ? TEACHER_START : TEACHER_AT_TABLE, TEACHER_AT_TABLE, distance);
    teacher.root.position.y = .019 * stride * Math.abs(Math.sin(phase));
    teacher.root.rotation.y = -.09 - .79 * stride;
    teacher.personalBody?.setStride(phase, stride);
  }

  function slide(name) {
    board.prepareLessonVisual({ slide: name });
  }

  function experiment(index, time, actionAt, changeAt, endAt) {
    const heating = index === 1;
    const cooling = index === 2;
    const heat = heating ? THREE.MathUtils.smoothstep(time, actionAt, changeAt + .2) : 0;
    const hot = cooling ? 1 - THREE.MathUtils.smoothstep(time, 0, .8) : heat;
    const lid = cooling ? THREE.MathUtils.smoothstep(time, actionAt, changeAt) : index > 2 ? 1 : 0;
    const drops = cooling ? THREE.MathUtils.smoothstep(time, changeAt, Math.min(endAt, changeAt + 4)) : index > 2 ? 1 : 0;
    const level = index > 1 ? .51 : .61 - .10 * heat;
    lab.setLevel(level);
    indicator.visible = hot > .01;
    indicator.material.opacity = hot * (.84 + .1 * Math.sin(time * 7));
    bubbles(level, hot, time);
    lab.update(heat > .30 || cooling, lid, drops, time * 1000);
  }

  function renderAt(seconds) {
    position = isEnd(seconds) ? timeline.duration : Math.max(0, seconds);
    const index = timeline.topics.findLastIndex(topic => topic.start <= position);
    const topic = timeline.topics[index];
    const chapter = timeline.chapters[topic.chapter];
    const elapsed = position - chapter.start;
    const sceneIndex = chapter.sceneIndex ?? topic.chapter;
    const progress = THREE.MathUtils.clamp(elapsed / Math.min(chapter.duration, sceneIndex ? 9 : 11), 0, 1);
    camera(sceneIndex + THREE.MathUtils.smoothstep(progress, 0, 1));
    teacherAt(sceneIndex ? 1 : progress);
    experiment(sceneIndex, elapsed, chapter.actionAt, chapter.changeAt, chapter.duration);
    if (active?.lidTarget) lidPoint(active.lidTarget);
    if (board.waterSlide !== topic.slide) slide(topic.slide);

    if (currentTopic !== index) {
      topicButtons[currentTopic]?.removeAttribute('aria-current');
      topicButtons[index].setAttribute('aria-current', 'true');
      currentTopic = index;
      note.textContent = topic.start === chapter.start ? chapter.note || '' : '';
      note.hidden = !note.textContent;
    }
    const titleText = position >= timeline.duration
      ? completed && !lessonAudio ? `实验讲解已结束 · 用时 ${formatDuration(spokenSeconds)}` : '实验讲解结束'
      : position === 0 && !playing ? readyText() : topic.title;
    if (status.textContent !== titleText) status.textContent = titleText;
    seekBar.value = position;
    seekBar.style.setProperty('--played', `${position / timeline.duration * 100}%`);
    const time = `${formatDuration(position)} / ${formatDuration(timeline.duration)}`;
    if (clock.textContent !== time) clock.textContent = time;
    const accessibleTime = `${topic.title}，${time}`;
    if (seekBar.getAttribute('aria-valuetext') !== accessibleTime) seekBar.setAttribute('aria-valuetext', accessibleTime);
  }

  function update() {
    if (lessonAudio && playing) {
      if (lessonAudio.seeking) return;
      if (lessonAudio.ended) {
        finishPresentation();
        return;
      }
      if (lessonAudio.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
      const seconds = lessonAudio.currentTime;
      const line = timeline.lines[lineAt(seconds)];
      if (active?.line !== line) {
        const playback = {
          plan: line.speechPlan,
          get elapsed() { return THREE.MathUtils.clamp(lessonAudio.currentTime - line.start, 0, line.speechPlan.total); }
        };
        scheduleLine(line, playback);
      }
      renderAt(seconds);
      return;
    }
    renderAt(active ? active.line.start + active.speech.elapsed : position);
  }

  function halt() {
    run++;
    const speech = active?.speech;
    lessonAudio?.pause();
    app.stop();
    if (speech && !lessonAudio) spokenSeconds += speech.spokenSeconds;
    playing = false;
    active = null;
    header.classList.remove('is-playing');
  }

  function lineAt(seconds) {
    return timeline.lines.findLastIndex(line => line.start <= seconds + 0.000001);
  }

  function isEnd(seconds) {
    return timeline.duration - seconds < 0.001;
  }

  function preview(seconds) {
    renderAt(seconds);
    play.textContent = position === 0 ? playLabel : position >= timeline.duration
      ? (english ? 'Replay' : '再看一遍') : (english ? 'Resume' : '继续观看');
    ui.setSubtitleIdle(position === 0 ? idleText : timeline.lines[lineAt(position)].speechPlan.text);
  }

  function beginPresentation() {
    playing = true;
    header.classList.add('is-playing');
    play.textContent = english ? 'Pause' : '暂停';
  }

  function finishPresentation() {
    if (active) app.endLine(active.speech);
    active = null;
    playing = false;
    app.executor.stop();
    header.classList.remove('is-playing');
    completed = true;
    renderAt(timeline.duration);
    play.textContent = english ? 'Replay' : '再看一遍';
  }

  function playbackFailed(error) {
    console.error('water showcase failed', error);
    halt();
    preview(position);
    ui.toast('实验讲解暂时中断，请再次点击播放按钮。', 'warn');
  }

  function lidPoint(vector) {
    return lab.lid.localToWorld(vector.set(0, -.05, .25));
  }

  function scheduleLine(line, playback) {
    const beat = timeline.chapters[line.chapter];
    const { speechPlan } = line;
    const target = beat.target && line.start - beat.start <= beat.changeAt ? beat.target : null;
    const gesture = target ? beat.gesture : line.gesture;
    const cooling = (beat.sceneIndex ?? line.chapter) === 2;
    const cue = target ? apparatus.localToWorld(new THREE.Vector3(0, cooling ? 1.75 : 1.2, .18)) : null;
    const useNarrationGestures = !voicePreview;
    const pointAtStart = useNarrationGestures && beat.visual?.kind === 'vaporization';
    const cuePhrase = target ? (pointAtStart ? beat.start : beat.change)
      : gesture === 'invite' ? (english ? 'Follow me' : '请跟我到实验台') : null;
    const cueIndex = cuePhrase ? speechPlan.text.indexOf(cuePhrase) : -1;
    const gestureCue = speechPlan.chars.find(char => char.ch && char.index === cueIndex)?.t;
    let lidTarget;
    let continuousGesture;
    if (cooling && target) {
      const timeAt = phrase => speechPlan.chars.find(char => char.ch && char.index === speechPlan.text.indexOf(phrase))?.t;
      const marks = english
        ? { lid: timeAt('cool lid'), observe: timeAt('Look underneath'), drops: timeAt('Tiny droplets'), explain: timeAt('The water vapor') }
        : { lid: timeAt('冷盖'), observe: timeAt('盖子底下'), drops: timeAt('有小水珠'), explain: timeAt('水蒸气') };
      if (Object.values(marks).every(Number.isFinite)) {
        const liveTarget = lidPoint(new THREE.Vector3());
        continuousGesture = makeObservationGesture(() => teacher.aimArm('r', liveTarget), target, { ...marks, total: speechPlan.total });
        if (continuousGesture) lidTarget = liveTarget;
      }
    }
    const plan = planBeat({
      lesson, beat: { ...beat, text: speechPlan.text, target, gesture }, board, teacher,
      session: app.session, turn: ++app.session.turn, rate: app.voice.rate, targetWorld: cue, speechPlan, gestureCue,
      narrationCues: waterNarrationCues(speechPlan), continuousGesture
    });
    ui.renderTBIR(plan.tbir);
    const speech = playback ? app.attachSpeech(playback, plan.tbir)
      : app.startLine(speechPlan.text, speechPlan, plan.tbir, beat.recording);
    if (lidTarget && app.pointLook) app.pointLook.world = lidTarget;
    active = { speech, line, lidTarget };
    return speech;
  }

  function presentRecording(seconds) {
    const token = run;
    beginPresentation();
    renderAt(seconds);
    lessonAudio.currentTime = seconds;
    lessonAudio.muted = app.voice.muted;
    lessonAudio.play().catch(error => {
      if (token === run) playbackFailed(error);
    });
  }

  function watchRecording(audio) {
    audio?.addEventListener('error', () => {
      if (audio === lessonAudio && playing) playbackFailed(audio.error);
    });
  }

  function setControlsEnabled(enabled) {
    play.disabled = seekBar.disabled = voiceSelect.disabled = !enabled;
    topicButtons.forEach(button => { button.disabled = !enabled; });
  }

  async function switchRecording() {
    const next = voices.find(voice => voice.id === voiceSelect.value);
    if (!next || next === selectedVoice) return;
    const resume = playing;
    const time = playing && !lessonAudio?.seeking ? lessonAudio?.currentTime ?? position : position;
    const lineIndex = lineAt(time);
    const previousLine = timeline.lines[lineIndex];
    const finished = isEnd(time);
    const fraction = THREE.MathUtils.clamp((time - previousLine.start) / previousLine.speechPlan.total, 0, 1);
    halt();
    setControlsEnabled(false);
    try {
      const audio = await openLessonAudio(next);
      await app.setTeacherAvatar(next.avatar);
      lessonAudio = audio;
      watchRecording(audio);
      selectedVoice = next;
      timeline = next.timeline;
      seekBar.max = timeline.duration;
      for (const [i, topic] of timeline.topics.entries()) {
        topicButtons[i].firstChild.textContent = formatDuration(topic.start);
        if (i) ticks[i - 1].style.left = `${topic.start / timeline.duration * 100}%`;
      }
      rememberLessonVoice(next.id);
      app.preferredTeacher = next.id;
      back.href = classroomUrl(app.language, next.id);
      settings.href = `./settings.html?lang=${app.language}&teacher=${next.id}`;
      const line = timeline.lines[lineIndex];
      seek(finished ? timeline.duration : line.start + fraction * line.speechPlan.total, resume);
    } catch (error) {
      console.warn('Could not switch the experiment teacher', error);
      voiceSelect.value = selectedVoice?.id ?? '';
      seek(time, resume);
      ui.toast('这位老师暂时无法加载，请稍后重试。', 'warn');
    } finally {
      setControlsEnabled(true);
    }
  }

  async function present(firstLine) {
    const token = run;
    beginPresentation();
    try {
      for (const line of timeline.lines.slice(firstLine)) {
        renderAt(line.start);
        const speech = scheduleLine(line);
        const actual = await speech.promise;
        if (token !== run) return;
        spokenSeconds += actual;
        update();
        app.endLine(speech);
        active = null;
      }
      finishPresentation();
    } catch (error) {
      if (token === run) playbackFailed(error);
    } finally {
      if (token === run) {
        active = null;
        playing = false;
      }
    }
  }

  function seek(seconds, resume = playing) {
    halt();
    completed = false;
    if (seconds === 0) spokenSeconds = 0;
    if (isEnd(seconds)) {
      preview(timeline.duration);
    } else if (lessonAudio) {
      if (resume) presentRecording(seconds);
      else preview(seconds);
    } else {
      const firstLine = lineAt(seconds);
      if (resume) void present(firstLine);
      else preview(timeline.lines[firstLine].start);
    }
  }

  play.addEventListener('click', () => {
    if (playing) {
      const seconds = lessonAudio?.currentTime ?? (active ? active.line.start + active.speech.elapsed : position);
      halt();
      preview(seconds);
    } else {
      seek(position >= timeline.duration ? 0 : position, true);
    }
  });
  for (const [index, button] of topicButtons.entries()) {
    button.addEventListener('click', () => seek(timeline.topics[index].start));
  }
  seekBar.addEventListener('input', () => {
    const seconds = seekBar.valueAsNumber;
    if (!scrubbing) {
      scrubbing = { resume: playing };
      halt();
    }
    preview(seconds);
  });
  const commitSeek = () => {
    const resume = scrubbing?.resume ?? playing;
    scrubbing = null;
    seek(seekBar.valueAsNumber, resume);
  };
  seekBar.addEventListener('change', commitSeek);
  seekBar.addEventListener('pointercancel', commitSeek);
  seekBar.addEventListener('keydown', event => {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = THREE.MathUtils.clamp(lineAt(position) + step, 0, timeline.lines.length - 1);
    seek(timeline.lines[index].start);
  });
  watchRecording(lessonAudio);
  voiceSelect.addEventListener('change', switchRecording);
  app.teacherReady.then(() => {
    renderAt(position);
    setControlsEnabled(true);
  });
  stage.resize();
  preview(0);
  return { update };
}

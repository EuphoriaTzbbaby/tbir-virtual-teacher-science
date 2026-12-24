/**
 * 语音与时间轴：
 * 先按拼音规划字幕、口型和手势共用的时间轴，再用浏览器朗读的词边界校准。
 */

import { pinyin } from '../vendor/pinyin-pro.js';
import { clamp, lerp, smoothstep } from './util.js';

const PAUSE = { '，': 0.20, '、': 0.14, '。': 0.42, '！': 0.42, '？': 0.42, '；': 0.32, '：': 0.16, '—': 0.18, '…': 0.3, ',': 0.16, '.': 0.3, '?': 0.3 };
const SENT_END = '。！？；\n';

/* ============================================================
   口型系统：中文按"声母 + 韵母"生成口型
   ------------------------------------------------------------
   参数含义（全部 0–1，width 为 -1–1）：
     aperture 张口度：a 最大，i/u 小
     width    展唇/圆唇：i 展（正），u/o 圆（负）
     lipClose 双唇闭合：b p m
     teeth    露齿：f z c s
   说明：真实口型需要音素时间戳；这里用"拼音音节切分 + 协同发音"近似，
   比按字符随机张嘴准确得多，且完全离线。
   ============================================================ */

const INITIAL_SHAPE = {
  b: { lipClose: 1.0 },
  p: { lipClose: 1.0 },
  m: { lipClose: 1.0 },
  f: { teeth: 0.85, lipClose: 0.45 },
  d: { aperture: 0.22 },
  t: { aperture: 0.25 },
  n: { aperture: 0.20 },
  l: { aperture: 0.24 },
  g: { aperture: 0.30 },
  k: { aperture: 0.34 },
  h: { aperture: 0.28 },
  j: { width: 0.5, aperture: 0.16 },
  q: { width: 0.5, aperture: 0.20 },
  x: { width: 0.55, aperture: 0.16 },
  zh: { width: 0.28, aperture: 0.30, lipClose: 0.15 },
  ch: { width: 0.28, aperture: 0.32, lipClose: 0.15 },
  sh: { width: 0.30, aperture: 0.28, lipClose: 0.15 },
  r: { width: 0.30, aperture: 0.30, lipClose: 0.15 },
  z: { teeth: 0.7, width: 0.45, aperture: 0.12 },
  c: { teeth: 0.7, width: 0.45, aperture: 0.16 },
  s: { teeth: 0.7, width: 0.5, aperture: 0.12 },
  y: { width: 0.55, aperture: 0.18 },
  w: { width: -0.5, aperture: 0.30 }
};

/** 韵母 → 口型（取韵腹） */
function finalShape(final) {
  const f = (final || '').replace('ü', 'v');
  if (!f) return { aperture: 0.30, width: 0 };
  if (f.includes('a')) return { aperture: 0.95, width: 0.06 };     // a ia ua ao an ang…
  if (f.startsWith('iu')) return { aperture: 0.52, width: -0.45 };  // iu → ou
  if (f.startsWith('ui')) return { aperture: 0.38, width: 0.05 };
  if (f.includes('o')) return { aperture: 0.68, width: -0.52 };     // o uo ong
  if (f.includes('e')) return { aperture: 0.55, width: 0.12 };      // e en eng
  if (f.includes('i')) return { aperture: 0.26, width: 0.60 };      // i in ing
  if (f.includes('u')) return { aperture: 0.34, width: -0.62 };     // u un
  if (f.includes('v')) return { aperture: 0.30, width: -0.50 };     // ü
  return { aperture: 0.40, width: 0 };
}

const VOWEL_START = 'aoeiuv';
const TWO_LETTER_INITIAL = new Set(['zh', 'ch', 'sh']);

/** 切分拼音：'guang' → {initial:'g', final:'uang'} */
function splitSyllable(py) {
  if (!py) return { initial: '', final: '' };
  const low = py.toLowerCase();
  if (TWO_LETTER_INITIAL.has(low.slice(0, 2))) return { initial: low.slice(0, 2), final: low.slice(2) };
  if (VOWEL_START.includes(low[0])) return { initial: '', final: low };
  return { initial: low[0], final: low.slice(1) };
}

/** 组合一个音节的"起始形状"与"韵腹形状" */
function syllableShapes(ch, reading) {
  if (!ch || PAUSE[ch] !== undefined || SENT_END.includes(ch)) return null;
  const digits = { '0': 'ling', '1': 'yi', '2': 'er', '3': 'san', '4': 'si', '5': 'wu', '6': 'liu', '7': 'qi', '8': 'ba', '9': 'jiu' };
  const py = (digits[ch] || reading || '').replaceAll('ü', 'v');
  if (!/^[a-z]+$/.test(py)) return null;
  const { initial, final } = splitSyllable(py);
  const onset = INITIAL_SHAPE[initial] || {};
  const roundedFrontVowel = /^[jqxy]$/.test(initial) && final.startsWith('u');
  const nucleus = finalShape(roundedFrontVowel ? `v${final.slice(1)}` : final);
  const glide = /^[iuv][aoe]/.test(final) ? finalShape(final[0]) : null;
  const tail = /[iuo]$/.test(final) && final.length > 1 ? finalShape(final.at(-1)) : null;
  return {
    onset: { aperture: onset.lipClose === 1 ? 0.02 : 0.22, width: 0, lipClose: 0, teeth: 0, ...onset },
    nucleus: { aperture: 0.4, width: 0, lipClose: 0, teeth: 0, ...nucleus },
    glide, tail
  };
}

const mixShape = (a, b, k) => ({
  aperture: a.aperture + (b.aperture - a.aperture) * k,
  width: a.width + (b.width - a.width) * k,
  lipClose: a.lipClose + (b.lipClose - a.lipClose) * k,
  teeth: a.teeth + (b.teeth - a.teeth) * k
});

const closedShape = { aperture: 0, width: 0, lipClose: 1, teeth: 0 };

/** 生成逐字时间轴（含口型） */
export function planSpeech(text, rate = 1, recording) {
  const charsPerSec = 4.55 * rate;
  const charDur = 1 / charsPerSec;
  const chars = [];
  let t = 0;
  const segments = [];
  let segText = '', segStart = 0;
  const readings = pinyin(text, { toneType: 'none', type: 'all', nonZh: 'consecutive' }).flatMap(entry =>
    entry.isZh ? [entry] : (entry.origin.match(/[a-z]+|[0-9]+|./gisu) || []).map(origin => ({ origin }))
  );
  let offset = 0;
  for (const entry of readings) {
    // 一个英文单词或数字串也只作为一句话里的一个发音单位。
    const ch = entry.origin;
    const index = offset;
    offset += ch.length;
    if (PAUSE[ch] !== undefined) {
      t += PAUSE[ch] / rate;
      if (segText.trim()) { segments.push({ text: segText.trim(), start: segStart, end: t }); }
      segText = ''; segStart = t;
      chars.push({ ch, index, t: t - PAUSE[ch] / rate, d: PAUSE[ch] / rate, shapes: null });
      continue;
    }
    if (!segText) segStart = t;
    segText += ch;
    if (/^[\s“”"‘’()（）]+$/.test(ch)) continue;
    const d = charDur * clamp(ch.length * 0.60 + 0.40, 1, 3);
    const shapes = syllableShapes(ch, entry.isZh ? entry.pinyin : ch) || {
      onset: { ...closedShape, lipClose: 0.12, aperture: 0.20 },
      nucleus: { ...closedShape, lipClose: 0, aperture: 0.47 }
    };
    chars.push({ ch, index, t, d, shapes });
    t += d;
  }
  if (segText.trim()) segments.push({ text: segText.trim(), start: segStart, end: t });
  const total = t + 0.14;
  const duration = recording?.duration;
  if (!(duration > 0)) return { text, chars, segments, total, charDur };

  const scale = duration / total;
  let marks = recording.times;
  // 有些录音按原稿逐字保存时间，包含不发音的引号和空格。
  if (marks?.length === Array.from(text).length && marks.length !== chars.length) {
    let offset = 0;
    const byIndex = new Map(Array.from(text, (ch, index) => {
      const entry = [offset, marks[index]];
      offset += ch.length;
      return entry;
    }));
    marks = chars.map(char => byIndex.get(char.index));
  }
  const hasMarks = marks?.length === chars.length && marks.every((mark, index) =>
    Number.isFinite(mark) && mark >= (marks[index - 1] ?? 0) && mark < duration);
  const timedChars = chars.map((char, index) => ({
    ...char,
    t: hasMarks ? marks[index] : char.t * scale,
    d: hasMarks ? (marks[index + 1] ?? duration) - marks[index] : char.d * scale
  }));
  let segmentOffset = 0;
  const timedSegments = segments.map(segment => {
    const startIndex = text.indexOf(segment.text, segmentOffset);
    segmentOffset = startIndex + segment.text.length;
    const start = timedChars.find(char => char.index === startIndex)?.t ?? segment.start * scale;
    const end = timedChars.find(char => char.index >= segmentOffset)?.t ?? duration;
    return { ...segment, start, end };
  });
  if (timedChars[0]?.t > 0) {
    timedChars.unshift({ ch: '', index: 0, t: 0, d: timedChars[0].t, shapes: null });
  }
  return { text, chars: timedChars, segments: timedSegments, total: duration, charDur: charDur * scale };
}

export function isInstructionStage(stage) {
  return stage === 'intro' || stage === 'explain';
}

export function estimateInstructionSeconds(beats, rate = 1) {
  return beats.filter(beat => isInstructionStage(beat.stage))
    .reduce((seconds, beat) => seconds + planSpeech(beat.text, rate).total, 0);
}

/** 第 i 个字的局部口型（0–1 为音节内进度） */
function charShapeAt(c, p) {
  if (!c?.shapes) return closedShape;
  const { onset, nucleus, glide, tail } = c.shapes;
  const middle = { ...nucleus, ...glide };
  if (p < 0.28) return mixShape(onset, middle, smoothstep(p / 0.28));
  const vowel = mixShape(middle, nucleus, smoothstep((p - 0.28) / 0.28));
  return mixShape(vowel, { ...nucleus, aperture: nucleus.aperture * 0.74, ...tail }, smoothstep((p - 0.69) / 0.31));
}

function coarticulatedShape(previous, current, next, elapsed) {
  const local = clamp(elapsed - current.t, 0, current.d);
  const p = local / current.d;
  const close = current.shapes?.onset.lipClose >= .95;
  const blend = Math.min(.052, current.d * .25);
  let shape;
  if (close) {
    const hold = Math.min(.026, current.d * .18);
    const release = Math.min(.065, current.d * .39);
    shape = local < hold + release
      ? mixShape(current.shapes.onset, { ...current.shapes.nucleus, ...current.shapes.glide }, smoothstep((local - hold) / release))
      : charShapeAt(current, .28 + .72 * smoothstep((local - hold - release) / Math.max(.001, current.d - hold - release)));
  } else {
    shape = charShapeAt(current, p);
    if (local < blend) {
      shape = mixShape(charShapeAt(previous, 1), shape, smoothstep(local / blend));
    }
  }
  if (next?.shapes?.onset.lipClose >= .95) {
    const lead = Math.min(.061, current.d * .48);
    shape = mixShape(shape, next.shapes.onset, smoothstep((local - current.d + lead) / lead));
  }
  return shape;
}

/** 按音频时钟取出口型与字幕进度。 */
export function speechFrame(plan, elapsed) {
  const { chars, text } = plan;
  const i = chars.findIndex(c => elapsed < c.t + c.d);
  if (i < 0) return { viseme: closedShape, index: text.length };
  const c = chars[i];
  const local = Math.max(0, elapsed - c.t);
  const p = local / c.d;
  const viseme = coarticulatedShape(chars[i - 1], c, chars[i + 1], elapsed);
  return { viseme, index: p < 0.58 ? c.index : c.index + c.ch.length };
}

export class Voice {
  constructor() {
    this.muted = false;
    this.rate = 1;
    this.supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
    this.calib = 1;
    this.playback = null;
    this.voiceName = '';
    if (this.supported) {
      const pick = () => {
        const voices = speechSynthesis.getVoices().filter(voice => /^zh|Chinese/i.test(voice.lang));
        this._voice = voices.find(voice => /Xiaoxiao|Huihui|Yaoyao|Kangkang|Ting|Mei/i.test(voice.name)) || voices[0];
        this.voiceName = this._voice?.name || '';
      };
      speechSynthesis.addEventListener?.('voiceschanged', pick);
      pick();
    }
  }

  get elapsed() { return this.playback?.elapsed ?? 0; }

  /** 用音频开始/词边界校准时间。无词边界的语音和静音模式继续按音节估时。 */
  speak(text, plan, recording, { allowBrowserSpeech = true } = {}) {
    this.stop();
    plan ??= planSpeech(text, this.rate, recording);
    let anchorAt = performance.now();
    let anchorTime = 0;
    let pace = 1 / this.calib;
    let time = 0;
    let frameAt = anchorAt;
    let startedAt = null;
    let lastBoundary = null;
    let timer;
    let utterance;
    let audio;
    let resolve;
    let settled = false;
    let spokenSeconds = 0;

    const begin = () => {
      if (startedAt !== null) return;
      startedAt = anchorAt = frameAt = performance.now();
    };
    const playback = {
      plan,
      promise: new Promise(done => { resolve = done; }),
      get done() { return settled; },
      get spokenSeconds() { return spokenSeconds; },
      get elapsed() {
        if (startedAt === null || settled) return time;
        if (audio && Number.isFinite(audio.duration) && audio.duration > 0) {
          time = clamp(audio.currentTime / audio.duration * plan.total, time, plan.total);
          return time;
        }
        const now = performance.now();
        const delta = Math.max(0, (now - frameAt) / 1000);
        const expected = anchorTime + (now - anchorAt) / 1000 * pace;
        const advance = time + delta * pace;
        // 时钟只往前走，逐帧追赶词边界，避免动作和字幕跳帧。
        time = clamp(advance + clamp(expected - advance, -delta * pace * 0.65, delta * pace * 0.85), 0, plan.total);
        frameAt = now;
        return time;
      },
      stop: () => finish(0, false),
      silence: () => {
        if ((!utterance && !audio) || settled) return;
        const spoken = playback.elapsed;
        const usingBrowserVoice = Boolean(utterance);
        detach();
        fallback(spoken);
        if (usingBrowserVoice) speechSynthesis.cancel();
      }
    };
    const detach = () => {
      if (audio) {
        audio.onplaying = audio.onended = audio.onerror = null;
        audio.pause();
        audio = null;
      }
      if (utterance) {
        utterance.onstart = utterance.onboundary = utterance.onend = utterance.onerror = null;
        utterance = null;
      }
    };
    const finish = (seconds, complete = true) => {
      if (settled) return;
      spokenSeconds = complete ? seconds : startedAt === null ? 0 : (performance.now() - startedAt) / 1000;
      clearTimeout(timer);
      detach();
      settled = true;
      if (complete) time = plan.total;
      resolve(seconds);
    };
    const fallback = (from = playback.elapsed) => {
      begin();
      time = anchorTime = from;
      anchorAt = frameAt = performance.now();
      pace = recording?.adjustable ? this.rate : 1;
      clearTimeout(timer);
      timer = setTimeout(() => finish((performance.now() - startedAt) / 1000), (plan.total - anchorTime) * 1000 / pace);
    };

    const speakInBrowser = () => {
      if (this.muted || !this.supported) {
        fallback();
        return;
      }

      utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'zh-CN';
      if (this._voice) utterance.voice = this._voice;
      utterance.rate = Math.min(1.6, 0.95 * this.rate);
      utterance.pitch = 1.02;
      const beginAudible = () => {
        if (startedAt !== null) return;
        begin();
        clearTimeout(timer);
        timer = setTimeout(() => {
          finish((performance.now() - startedAt) / 1000);
          speechSynthesis.cancel();
        }, (Math.max(plan.total * 1.9, 3) + 1.5) * 1000);
      };
      utterance.onstart = beginAudible;
      utterance.onboundary = event => {
        const char = plan.chars.find(c => c.index + c.ch.length > event.charIndex);
        if (!char || (lastBoundary && char.t <= lastBoundary.time)) return;
        beginAudible();
        const now = performance.now();
        const seconds = Number.isFinite(event.elapsedTime) ? event.elapsedTime : (now - startedAt) / 1000;
        if (lastBoundary && seconds - lastBoundary.seconds > 0.08) {
          pace = lerp(pace, clamp((char.t - lastBoundary.time) / (seconds - lastBoundary.seconds), 0.55, 1.75), 0.38);
        }
        anchorTime = char.t;
        anchorAt = now;
        lastBoundary = { time: char.t, seconds };
      };
      utterance.onend = event => {
        const actual = event.elapsedTime || (performance.now() - (startedAt ?? anchorAt)) / 1000;
        if (actual > 0.4 && plan.total > 0.4) {
          this.calib = lerp(this.calib, clamp(actual / plan.total, 0.6, 1.8), 0.38);
        }
        finish(actual);
      };
      utterance.onerror = () => { detach(); fallback(); };
      timer = setTimeout(playback.silence, 2200);
      try { speechSynthesis.speak(utterance); } catch { detach(); fallback(); }
    };
    this.playback = playback;
    if (recording && !this.muted) {
      const clip = new Audio(recording.url);
      audio = clip;
      if (recording.adjustable) clip.playbackRate = this.rate;
      const fail = () => {
        if (audio !== clip || settled) return;
        clearTimeout(timer);
        const spoken = playback.elapsed;
        detach();
        recording.onError?.();
        fallback(spoken);
      };
      clip.onplaying = () => {
        clearTimeout(timer);
        begin();
      };
      clip.onended = () => finish(clip.duration / clip.playbackRate);
      clip.onerror = fail;
      timer = setTimeout(fail, 8000);
      clip.play().catch(fail);
    } else if (allowBrowserSpeech) {
      speakInBrowser();
    } else {
      fallback();
    }
    return playback;
  }

  silence() { this.playback?.silence(); }

  stop() {
    const playback = this.playback;
    if (!playback) return;
    this.playback = null;
    playback.stop();
    if (this.supported) speechSynthesis.cancel();
  }
}

import { rememberTeacher } from './classroom-preferences.js';

const VOICES = {
  zh: [
    { id: 'gentle', teacherLabel: '女老师 · 沉稳讲解', label: '女老师 · 沉稳讲解', suffix: '-gentle' },
    { id: 'calm', teacherLabel: '男老师 · 沉稳声线', label: '沉稳男声', suffix: '-calm', avatar: 'male' }
  ],
  en: [
    { id: 'gentle', teacherLabel: 'Female teacher', label: 'English · Female teacher', suffix: '-en-female', speechId: 'english-female' },
    { id: 'calm', teacherLabel: 'Male teacher', label: 'English · Male teacher', suffix: '-en-male', speechId: 'english-male', avatar: 'male' }
  ]
};
const openedUrls = new Set();

export async function readLessonVoices(track, language) {
  const options = await Promise.all((VOICES[language] ?? VOICES.zh).map(async voice => {
    const asset = `./audio/teacher/${track}${voice.suffix}`;
    try {
      const response = await fetch(`${asset}.json`, { cache: 'no-cache', signal: AbortSignal.timeout(4000) });
      if (!response.ok) return null;
      const manifest = await response.json();
      if (!Array.isArray(manifest.lines) || !manifest.lines.length) return null;
      return { ...voice, ...manifest, asset };
    } catch (error) {
      console.warn('Could not load narration options', error);
      return null;
    }
  }));
  return options.filter(Boolean);
}

export function preferredVoiceOrder(options, selected) {
  const match = options.find(voice => voice.id === selected);
  return match ? [match, ...options.filter(voice => voice !== match)] : options;
}

export const rememberLessonVoice = rememberTeacher;

async function fetchVoiceAudio(voice) {
  if (voice.audio) return voice.audio;
  const response = await fetch(`${voice.asset}.wav`, { cache: 'no-cache', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Lesson audio status ${response.status}`);
  voice.audio = await response.blob();
  return voice.audio;
}

function audioUrl(blob) {
  const url = URL.createObjectURL(blob);
  openedUrls.add(url);
  return url;
}

export async function openLessonAudio(voice) {
  // Loading the complete recording permits seeks on simple local servers.
  voice.url ??= audioUrl(await fetchVoiceAudio(voice));
  return new Audio(voice.url);
}

export async function openClassroomVoice(voice) {
  if (voice.clip) return voice;
  const audio = await fetchVoiceAudio(voice);
  const header = await audio.slice(0, 44).arrayBuffer();
  const view = new DataView(header);
  const tag = start => new TextDecoder().decode(header.slice(start, start + 4));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || tag(36) !== 'data') {
    throw new Error('Unsupported classroom audio file');
  }
  const rate = view.getUint32(24, true);
  const stride = view.getUint16(32, true);
  let offset = 44;
  const lines = new Map(voice.lines.map(line => {
    const size = Math.round(line.duration * rate) * stride;
    const start = offset;
    offset += size;
    return [line.text, { ...line, start, size, adjustable: true }];
  }));
  if (!rate || !stride || offset !== audio.size) throw new Error('Classroom audio and captions have different lengths');
  voice.clip = text => {
    const line = lines.get(text);
    if (!line) return undefined;
    if (!line.url) {
      const clipHeader = header.slice(0);
      const clipView = new DataView(clipHeader);
      clipView.setUint32(4, line.size + 36, true);
      clipView.setUint32(40, line.size, true);
      line.url = audioUrl(new Blob([clipHeader, audio.slice(line.start, line.start + line.size)], { type: 'audio/wav' }));
    }
    return line;
  };
  return voice;
}

export async function synthesizeClassroomLine(voice, text, timeout = voice === 'teacher' || voice === 'gentle' ? 50000 : 20000) {
  const response = await fetch('./api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ voice, text }),
    signal: AbortSignal.timeout(timeout)
  });
  if (!response.ok) throw new Error(`Speech status ${response.status}`);
  const blob = await response.blob();
  const decoder = new OfflineAudioContext(1, 1, 24000);
  const audio = await decoder.decodeAudioData(await blob.arrayBuffer());
  const url = audioUrl(blob);
  return {
    url, duration: audio.duration, adjustable: true,
    release() {
      URL.revokeObjectURL(url);
      openedUrls.delete(url);
    }
  };
}

window.addEventListener('pagehide', event => {
  if (event.persisted) return;
  for (const url of openedUrls) URL.revokeObjectURL(url);
  openedUrls.clear();
});

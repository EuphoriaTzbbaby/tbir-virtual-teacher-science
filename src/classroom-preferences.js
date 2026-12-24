const LANGUAGE_KEY = 'water-classroom-language';
const TEACHER_KEY = 'water-classroom-voice';
const languages = ['zh', 'en'];
const teachers = ['gentle', 'calm'];

function remembered(key) {
  try { return localStorage.getItem(key); }
  catch { return null; }
}

function remember(key, value) {
  try { localStorage.setItem(key, value); }
  catch { /* URL parameters still work when storage is unavailable. */ }
}

export function classroomPreferences(query = new URLSearchParams(location.search)) {
  const pick = (name, key, values) => {
    const requested = query.get(name);
    if (values.includes(requested)) {
      remember(key, requested);
      return requested;
    }
    const saved = remembered(key);
    return values.includes(saved) ? saved : values[0];
  };
  return {
    language: pick('lang', LANGUAGE_KEY, languages),
    teacher: pick('teacher', TEACHER_KEY, teachers)
  };
}

export function rememberTeacher(teacher) {
  remember(TEACHER_KEY, teacher);
  const url = new URL(location.href);
  if (url.searchParams.has('teacher')) {
    url.searchParams.set('teacher', teacher);
    history.replaceState(history.state, '', url);
  }
}

export function classroomUrl(language, teacher, showcase = false) {
  const query = new URLSearchParams({ lang: language, teacher });
  if (showcase) query.set('showcase', 'water');
  return `./index.html?${query}`;
}

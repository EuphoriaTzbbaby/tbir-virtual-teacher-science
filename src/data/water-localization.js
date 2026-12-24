import { ENGLISH_WATER_SCRIPT } from './water-english-script.js';

export const englishNarration = text => ENGLISH_WATER_SCRIPT.get(text) ?? text;

export const ENGLISH_EXPERIMENTS = {
  melting: 'Melting',
  freezing: 'Freezing',
  vaporization: 'Vaporization',
  condensation: 'Condensation'
};

const ENGLISH_CHANGES = {
  melting: 'turns into liquid water',
  freezing: 'turns into ice',
  vaporization: 'turns into water vapor',
  condensation: 'turns back into liquid water'
};

export function englishWaterLesson(lesson) {
  const [question] = lesson.quiz;
  const beats = lesson.beats.map(beat => ({
    ...beat,
    text: englishNarration(beat.text),
    visual: beat.visual && { ...beat.visual, change: ENGLISH_CHANGES[beat.visual.kind] }
  }));
  return {
    ...lesson,
    language: 'en',
    title: 'Water and Its Changing States',
    subject: 'Science',
    grade: 'Grade 4',
    goals: ['Name the three states of water', 'Compare melting, freezing, vaporization and condensation',
      'Explain mist around an ice pop and droplets on a cold bottle'],
    board: {
      ...lesson.board,
      title: 'Water and Its Changing States',
      subtitle: 'Solid · Liquid · Gas',
      bullets: lesson.board.bullets.map((bullet, i) => ({
        ...bullet,
        label: ['Three states', 'Melting and freezing', 'Vaporization and condensation', 'How mist forms'][i],
        text: [
          'Ice is solid, water is liquid, and water vapor is a gas.',
          'Ice absorbs heat when it melts. Water releases heat when it freezes.',
          'Water absorbs heat to become vapor. Vapor releases heat when it condenses.',
          'Mist is tiny liquid droplets formed when water vapor cools.'
        ][i]
      }))
    },
    stages: lesson.stages.map((stage, i) => ({
      ...stage, name: ['Introduction', 'Explanation', 'Question', 'Feedback'][i]
    })),
    beats,
    quiz: [{
      ...question,
      stem: 'Which change forms the droplets on the outside of a cold drink bottle?',
      options: question.options.map((option, i) => ({
        ...option, text: ['Vaporization', 'Condensation', 'Melting'][i]
      })),
      hint: { ...question.hint, text: englishNarration(question.hint.text) },
      feedback: Object.fromEntries(Object.entries(question.feedback).map(([key, feedback]) => [
        key, { ...feedback, text: englishNarration(feedback.text) }
      ]))
    }]
  };
}

export const ENGLISH_TOPICS = {
  导入: 'Introduction', 汽化: 'Vaporization', 蒸发与沸腾: 'Evaporation and boiling',
  水的三种状态: 'Three states of water', 液化: 'Condensation', 白气的形成: 'How mist forms',
  吸热与放热: 'Adding and releasing heat', 熔化与凝固: 'Melting and freezing',
  四种变化对比: 'Compare the four changes'
};

export function englishShowcaseChapter(chapter) {
  const id = chapter.visual?.kind;
  const phrases = id === 'vaporization'
    ? { start: 'Look at the bottom', change: 'bubbles rise', note: 'Watch the bubbles rise through the water.' }
    : id === 'condensation'
      ? { start: 'Move the cool lid', change: 'Tiny droplets', note: 'Look for droplets forming under the lid.' }
      : { start: 'Follow me', note: '' };
  return { ...chapter, ...phrases, language: 'en' };
}

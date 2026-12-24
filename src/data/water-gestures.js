// Match short phrases that describe something a teacher can demonstrate.
const GESTURE_PHRASES = [
  { gesture: 'countThree', phrase: /三种状态|three states/gi },
  { gesture: 'rise', phrase: /往上冒|水蒸气向上|气泡升起|液体内部也会不断产生气泡|bubbles rise/gi },
  { gesture: 'surface', phrase: /水的表面|薄薄一层水|surface of water|thin layer of water/gi },
  { gesture: 'pour', phrase: /把水倒进|把杯子倾斜|Pour water|tilt the cup/gi },
  { gesture: 'spread', phrase: /散到周围|向四周扩散|接触空气的湿布面积更大|spread into|surface exposed to the air/gi },
  { gesture: 'gather', phrase: /有小水珠|小水滴聚在一起|凝成肉眼看得见的小水滴|形成的小水滴|droplets collect|Tiny droplets/gi },
  { gesture: 'compare', phrase: /一块摊开|两两成对|方向正好相反|方向反过来|变化前是什么状态|opposite directions|spread one out|compare melting and freezing/gi },
  { gesture: 'heatIn', phrase: /吸收热量|吸热变|要吸热|吸热时|absorbs? heat|heat is added|adding heat/gi },
  { gesture: 'heatOut', phrase: /放出热量|放热变|要放热|放热时|热量从水传到周围|把热量传给冷盖|releases? heat|heat is released|releasing heat|gives up heat/gi }
];

export function waterNarrationCues(speech) {
  return GESTURE_PHRASES.flatMap(({ gesture, phrase }) =>
    Array.from(speech.text.matchAll(phrase), match => {
      const char = speech.chars.find(item => item.ch && item.index === match.index);
      return char && { gesture, index: match.index, time: char.t + char.d * .45 };
    }).filter(Boolean)
  ).sort((a, b) => a.time - b.time);
}

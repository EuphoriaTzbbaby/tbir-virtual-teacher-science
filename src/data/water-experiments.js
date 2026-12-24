export const WATER_EXPERIMENTS = {
  melting: {
    title: '熔化', thermal: 'warm', transition: '固态 → 液态', process: '冰吸热变成水',
    observe: '冰块缩小，液态水增多', note: '从冰变成水，物质仍然是水。'
  },
  freezing: {
    title: '凝固', thermal: 'cold', transition: '液态 → 固态', process: '水放热变成冰',
    observe: '表面开始结冰，冰层逐渐扩大', note: '水在冷却过程中向周围放热。'
  },
  vaporization: {
    title: '汽化', thermal: 'warm', transition: '液态 → 气态', process: '水吸热变成水蒸气',
    observe: '观察沸腾时的气泡与水位', note: '沸腾是汽化的一种方式，虚线箭头表示水蒸气的路径。'
  },
  condensation: {
    title: '液化', thermal: 'cold', transition: '气态 → 液态', process: '水蒸气遇冷，变成小水滴',
    observe: '观察盖底的小水滴', note: '虚线箭头表示水蒸气的路径。'
  }
};

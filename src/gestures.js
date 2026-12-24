/**
 * 动作库：每个手势是"从静止到目标姿势再回位"的参数化片段。
 * 与论文方案对应：动作单元 = {适用意图, 目标对象, 骨骼通道, 时长, 强度, 优先级}
 *
 * 左右约定：角色面向 +Z，其右手在 -X（世界坐标），板书也在 -X 侧，
 * 所以"指向板书"用右臂（armR），"开掌解释/邀请/托腮"用左臂（armL）。
 */
import { envelope, clamp, lerp, smoothstep } from './util.js';

const REST_R = -0.075;  // 右臂

export const GESTURE_META = {
  point:     { channel: 'armR', priority: 8, dur: 2.4, label: '指向目标' },
  sweep:     { channel: 'armR', priority: 8, dur: 2.6, label: '横向扫过' },
  explain:   { channel: 'both', priority: 5, dur: 2.6, label: '开掌解释' },
  openHand:  { channel: 'armL', priority: 5, dur: 1.7, label: '单手开掌示意' },
  compare:   { channel: 'both', priority: 6, dur: 3.5, label: '双手分开对比' },
  count:     { channel: 'armL', priority: 6, dur: 2.2, label: '数点强调' },
  countThree: { channel: 'armL', priority: 6, dur: 2.25, label: '伸出三指' },
  rise:      { channel: 'armR', priority: 6, dur: 2.15, label: '沿气泡上升方向抬手' },
  surface:   { channel: 'armR', priority: 6, dur: 2.2, label: '沿水面水平划过' },
  pour:      { channel: 'both', priority: 6, dur: 2.2, label: '比划倾倒与承接' },
  spread:    { channel: 'both', priority: 6, dur: 2.35, label: '双手由近向外展开' },
  gather:    { channel: 'both', priority: 6, dur: 2.3, label: '双手合拢示意水滴汇聚' },
  heatIn:    { channel: 'both', priority: 6, dur: 2.15, label: '掌心向内示意吸热' },
  heatOut:   { channel: 'both', priority: 6, dur: 2.15, label: '双掌向外示意放热' },
  emphasize: { channel: 'both', priority: 7, dur: 1.8, label: '双手强调' },
  invite:    { channel: 'armL', priority: 6, dur: 2.4, label: '邀请作答' },
  think:     { channel: 'armL', priority: 6, dur: 2.6, label: '托腮思考' },
  thumbsup:  { channel: 'armL', priority: 7, dur: 1.8, label: '肯定点赞' },
  nod:       { channel: 'head', priority: 4, dur: 1.2, label: '点头' },
  relax:     { channel: 'both', priority: 2, dur: 1.6, label: '收势' },
  // —— 以下对应数字人平台的标准动作库（挥手 / 有请 / 加油 / 摊开 / 介绍 / 自我介绍）——
  hello:     { channel: 'armR', priority: 7, dur: 2.2, label: '挥手你好' },
  please:    { channel: 'armR', priority: 7, dur: 2.2, label: '右手向前有请' },
  fist:      { channel: 'armR', priority: 7, dur: 1.8, label: '右手加油' },
  openBoth:  { channel: 'both', priority: 6, dur: 2.2, label: '双手摊开' },
  present:   { channel: 'armR', priority: 6, dur: 2.4, label: '右手向右上介绍' },
  chest:     { channel: 'armL', priority: 5, dur: 2.2, label: '左手自我介绍' }
};

const zeros = () => ({
  torso: { x: 0, y: 0, z: 0 },
  head: { x: 0, y: 0, z: 0 },
  armL: { x: 0, y: 0, z: 0, el: 0, wr: { x: 0, y: 0, z: 0 } },
  armR: { x: 0, y: 0, z: 0, el: 0, wr: { x: 0, y: 0, z: 0 } },
  fingers: {
    l: { index: 0, middle: 0, ring: 0, pinky: 0, thumb: 0 },
    r: { index: 0, middle: 0, ring: 0, pinky: 0, thumb: 0 }
  },
  face: { browRaise: 0, browKnit: 0, browTilt: 0, smile: 0, squint: 0, eyeWide: 0 }
});

const scaleDelta = (d, k) => {
  const o = zeros();
  for (const key of ['torso', 'head']) for (const ax of ['x', 'y', 'z']) o[key][ax] = d[key][ax] * k;
  for (const side of ['armL', 'armR']) {
    for (const ax of ['x', 'y', 'z', 'el']) o[side][ax] = d[side][ax] * k;
    for (const ax of ['x', 'y', 'z']) o[side].wr[ax] = d[side].wr[ax] * k;
  }
  for (const side of ['l', 'r']) for (const f of Object.keys(o.fingers[side])) o.fingers[side][f] = d.fingers[side][f] * k;
  for (const f of Object.keys(o.face)) o.face[f] = d.face[f] * k;
  return o;
};

/** 把"指向角"写成相对静止姿势的增量 */
function armTo(aim, restZ, el, wr = { x: 0, y: 0, z: 0 }) {
  return { x: aim.x, y: aim.y, z: aim.z - restZ, el, wr };
}

export function makeObservationGesture(aim, target, { lid, observe, drops, explain, total }) {
  const start = Math.max(0, lid - .34);
  const release = Math.min(Math.max(drops + .45, explain), total - .85, start + 7.05);
  const dur = release + .82 - start;
  if (release <= observe || dur <= .8) return null;

  const liftEnd = Math.min(lid + .57, observe - .25);
  const extendAt = Math.max(liftEnd, observe - .29);
  const fade = (time, from, to) => smoothstep((time - from) / Math.max(.001, to - from));
  return {
    id: 'condensation-observe',
    gesture: 'point',
    label: '示意观察冷盖和水滴',
    channel: 'armR',
    target,
    start,
    dur,
    priority: GESTURE_META.point.priority,
    intensity: 1,
    clip: {
      evaluate(local) {
        const time = start + clamp(local, 0, 1) * dur;
        const lift = fade(time, start, liftEnd);
        const unreach = fade(time, release, release + .82);
        const reach = lift * (1 - unreach);
        const point = fade(time, extendAt, observe + .20) * (1 - fade(time, release - .10, release + .36));
        const flex = reach * (1 - point);
        const direction = aim();
        const shoulder = reach * (.58 + .24 * point);
        const pose = zeros();
        pose.armR = {
          x: clamp(direction.x * shoulder, 0, 1.20), y: clamp(direction.y * reach, -2.35, 2.35), z: (direction.z - REST_R) * shoulder,
          el: .36 * reach + .23 * flex,
          wr: { x: -.06 * flex + .02 * point, y: -.045 * flex - .07 * point, z: .04 * flex }
        };
        pose.torso.y = -.08 * reach;
        pose.fingers.r = { index: -.13 * point, middle: .43 * point, ring: .48 * point, pinky: .46 * point, thumb: .34 * point };
        return pose;
      }
    }
  };
}

/**
 * @param {string} name
 * @param {{aim:(side:string, p:any)=>{x,y,z}, target?:any, onlyLeft?:boolean}} ctx
 */
export function makeClip(name, ctx) {
  const d = zeros();
  const aimR = ctx.target ? ctx.aim('r', ctx.target) : { x: 0, y: 0, z: REST_R };
  let dur = GESTURE_META[name]?.dur || 2.0;
  let dyn = null;

  switch (name) {
    case 'point': {
      // 右臂伸向板书目标点，食指指出；身体略向板书侧转
      d.armR = armTo(aimR, REST_R, 0.09, { x: 0.02, y: -0.12, z: 0 });
      d.fingers.r = { index: -0.16, middle: 0.43, ring: 0.48, pinky: 0.46, thumb: 0.34 };
      d.torso.y = -0.16;
      d.torso.x = 0.04;
      // 左手自然下垂、略前摆
      d.armL = { x: -0.08, y: 0, z: -0.02, el: 0.16, wr: { x: 0, y: 0, z: 0 } };
      d.face.browRaise = 0.3;
      dyn = (t, out) => {
        const aim = ctx.target ? ctx.aim('r', ctx.target) : aimR;
        const reach = smoothstep(t / 0.34);
        out.armR.x = aim.x - 0.34 * (1 - reach);
        out.armR.y = aim.y + 0.16 * (1 - reach);
        out.armR.el += 0.48 * (1 - reach);
      };
      break;
    }
    case 'sweep': {
      d.armR = armTo(aimR, REST_R, 0.16, { x: 0.05, y: -0.1, z: 0 });
      d.fingers.r = { index: -0.14, middle: 0.39, ring: 0.44, pinky: 0.42, thumb: 0.30 };
      d.torso.y = -0.10;
      dyn = (t, out) => {
        const direction = smoothstep(t) - 0.5;
        out.armR.y += direction * 0.50;
        out.armR.x += Math.sin(t * Math.PI) * 0.13;
        out.torso.y += direction * 0.15;
      };
      dur = 3.0;
      break;
    }
    case 'openHand': {
      d.armL = { x: -.46, y: .15, z: .32, el: .60, wr: { x: -.10, y: -.42, z: .04 } };
      d.fingers.l = { index: -.06, middle: -.04, ring: 0, pinky: .02, thumb: .06 };
      break;
    }
    case 'explain': {
      // 左臂开掌，前臂抬起，掌心朝学生
      d.armL = { x: -0.68, y: 0.24, z: 0.61, el: 0.84, wr: { x: -0.22, y: -0.66, z: 0.12 } };
      d.fingers.l = { index: -0.16, middle: -0.13, ring: -0.06, pinky: 0.04, thumb: 0.06 };
      d.armR = { x: -0.20, y: -0.08, z: -0.23, el: 0.34, wr: { x: -0.16, y: 0.28, z: 0 } };
      d.torso.y = 0.10;
      d.face.browRaise = 0.35;
      dyn = (t, out) => {
        const extension = Math.sin(t * Math.PI);
        out.armL.z += 0.18 * extension;
        out.armL.el -= 0.23 * extension;
        out.armL.wr.y += (smoothstep(t) - 0.5) * 0.24;
      };
      break;
    }
    case 'compare': {
      d.armL = { x: -0.62, y: 0.14, z: 0.79, el: 0.56, wr: { x: -0.38, y: -0.58, z: 0 } };
      d.armR = { x: -0.62, y: -0.14, z: -0.79, el: 0.56, wr: { x: -0.38, y: 0.58, z: 0 } };
      d.fingers.l = { index: -0.15, middle: -0.15, ring: -0.10, pinky: -0.08, thumb: 0.04 };
      d.fingers.r = { ...d.fingers.l };
      d.face.browRaise = 0.34;
      dyn = (t, out) => {
        const shift = smoothstep((t - 0.16) / 0.56);
        out.armR.z *= lerp(0.22, 1.14, shift);
        out.armR.x *= lerp(0.32, 1, shift);
        out.armR.el *= lerp(0.45, 1, shift);
        out.armL.z *= lerp(1.14, 0.65, shift);
        out.armL.x *= lerp(1, 0.58, shift);
        out.torso.y = lerp(0.16, -0.16, shift);
        out.head.y = lerp(0.12, -0.12, shift);
      };
      break;
    }
    case 'count':
    case 'countThree': {
      // 左手在胸前数点：食指 → 食指+中指
      d.armL = { x: -0.50, y: 0.22, z: 0.20, el: 1.35, wr: { x: -0.1, y: -1.05, z: 0 } };
      d.fingers.l = { index: 0.0, middle: 0.9, ring: 0.95, pinky: 0.95, thumb: 0.5 };
      d.armR = { x: -0.10, y: 0, z: 0.02, el: 0.32, wr: { x: 0, y: 0, z: 0 } };
      dyn = (t, out) => {
        const k = smoothstep((t - 0.22) / 0.34);
        out.fingers.l.middle = 0.9 - k * 0.88;
        if (name === 'countThree') {
          out.fingers.l.ring = lerp(0.95, -0.22, smoothstep((t - .32) / .20));
          out.fingers.l.index = -.23;
          out.fingers.l.middle -= k * .25;
        }
        out.armL.x += Math.sin(t * Math.PI * 3) * 0.04;
      };
      break;
    }
    case 'rise': {
      d.armR = { x: -.46, y: -.08, z: -.23, el: .44, wr: { x: -.12, y: .36, z: 0 } };
      d.fingers.r = { index: -.14, middle: -.12, ring: -.07, pinky: .06, thumb: .08 };
      dyn = (t, out) => {
        out.armR.x -= .64 * t;
        out.armR.el += .29 * t;
        out.head.x = lerp(.07, -.09, t);
        out.torso.x = .07 * (1 - t);
      };
      break;
    }
    case 'surface': {
      d.armR = { x: -.68, y: -.15, z: -.27, el: .72, wr: { x: .12, y: .20, z: .08 } };
      d.fingers.r = { index: -.16, middle: -.16, ring: -.10, pinky: -.04, thumb: .12 };
      d.head.x = .10;
      dyn = (t, out) => {
        out.armR.y = lerp(.15, -.36, t);
        out.armR.z -= .22 * t;
        out.armR.el -= .20 * t;
        out.torso.y = lerp(.035, -.09, t);
      };
      break;
    }
    case 'pour': {
      d.armL = { x: -.60, y: -.08, z: .22, el: .92, wr: { x: -.16, y: -.65, z: .06 } };
      d.armR = { x: -.72, y: .14, z: -.25, el: 1.18, wr: { x: .05, y: .21, z: -.05 } };
      d.fingers.r = { index: .32, middle: .44, ring: .46, pinky: .42, thumb: .22 };
      d.head.x = .13;
      d.torso.x = .045;
      dyn = (t, out) => {
        out.armR.wr.z += .48 * t;
        out.armR.wr.x += .22 * t;
        out.armR.x -= .16 * t;
      };
      break;
    }
    case 'spread':
    case 'gather':
    case 'heatIn':
    case 'heatOut': {
      const inward = name === 'gather' || name === 'heatIn';
      const heat = name === 'heatIn' || name === 'heatOut';
      d.armL = { x: -.58, y: .12, z: .26, el: .89, wr: { x: -.17, y: -.44, z: 0 } };
      d.armR = { x: -.51, y: -.12, z: -.26, el: .84, wr: { x: -.17, y: .44, z: 0 } };
      d.head.x = inward ? .095 : -.04;
      d.torso.x = inward ? .05 : 0;
      dyn = (t, out) => {
        const width = inward ? 1 - t : t;
        const reach = (heat ? .37 : .59) * width;
        out.armL.z += reach;
        out.armR.z -= reach;
        out.armL.el -= width * .39;
        out.armR.el -= width * .39;
        out.armL.wr.y -= width * .30;
        out.armR.wr.y += width * .30;
      };
      break;
    }
    case 'emphasize': {
      d.armL = { x: -0.40, y: 0.12, z: 0.12, el: 0.92, wr: { x: -0.1, y: -1.0, z: 0 } };
      d.armR = { x: -0.40, y: -0.12, z: -0.12, el: 0.92, wr: { x: -0.1, y: 1.0, z: 0 } };
      d.fingers.l = { index: 0.15, middle: 0.18, ring: 0.2, pinky: 0.22, thumb: 0.5 };
      d.fingers.r = { index: 0.15, middle: 0.18, ring: 0.2, pinky: 0.22, thumb: 0.5 };
      d.torso.x = 0.06;
      d.face.browRaise = 0.55; d.face.browTilt = 0.2;
      dyn = (t, out) => { const p = Math.sin(t * Math.PI * 2.4); out.torso.x += p * 0.02; out.head.x += p * 0.03; };
      break;
    }
    case 'invite': {
      d.armL = { x: -0.84, y: 0.32, z: 0.55, el: 0.62, wr: { x: -0.30, y: -0.92, z: 0 } };
      d.fingers.l = { index: 0.08, middle: 0.1, ring: 0.12, pinky: 0.14, thumb: 0.3 };
      d.armR = { x: -0.08, y: 0, z: -0.01, el: 0.28, wr: { x: 0, y: 0, z: 0 } };
      d.head.x = -0.05; d.head.z = -0.04;
      d.face.browRaise = 0.6; d.face.smile = 0.5;
      break;
    }
    case 'think': {
      d.armL = { x: -0.30, y: 0.55, z: 0.32, el: 1.95, wr: { x: 0.2, y: -1.0, z: 0 } };
      d.fingers.l = { index: 0.45, middle: 0.5, ring: 0.55, pinky: 0.6, thumb: 0.35 };
      d.head.x = 0.06; d.head.z = 0.10; d.head.y = 0.1;
      d.face.browRaise = 0.1; d.face.browKnit = 0.55; d.face.squint = 0.2;
      break;
    }
    case 'thumbsup': {
      d.armL = { x: -0.38, y: 0.05, z: 0.28, el: 1.5, wr: { x: 0, y: -0.2, z: 0 } };
      d.fingers.l = { index: 0.95, middle: 0.98, ring: 1.0, pinky: 1.0, thumb: 0.0 };
      d.armR = { x: -0.1, y: 0, z: 0, el: 0.28, wr: { x: 0, y: 0, z: 0 } };
      d.face.smile = 0.9; d.face.browRaise = 0.6; d.face.squint = 0.25;
      d.head.y = -0.04;
      break;
    }
    case 'nod': {
      d.head.x = 0.06;
      dyn = (t, out) => { out.head.x += Math.sin(t * Math.PI * 2) * 0.10; };
      d.face.smile = 0.6;
      break;
    }
    /* ---------- 标准动作库（对应数字人平台的那一套） ---------- */
    case 'hello': {
      // 挥手你好：右臂抬起，手掌朝前，手腕左右摆
      d.armR = { x: -0.42, y: -0.10, z: -1.92, el: 0.62, wr: { x: -0.2, y: 0.9, z: 0 } };
      d.fingers.r = { index: 0.05, middle: 0.06, ring: 0.08, pinky: 0.1, thumb: 0.3 };
      d.armL = { x: -0.10, y: 0, z: 0.02, el: 0.30, wr: { x: 0, y: 0, z: 0 } };
      d.torso.y = 0.05;
      d.face.smile = 0.8; d.face.browRaise = 0.5;
      dyn = (t, out) => { out.armR.wr.z = Math.sin(t * Math.PI * 4.4) * 0.30 * Math.min(1, t * 3); };
      dur = 2.4;
      break;
    }
    case 'please': {
      // 向前有请：掌心向上，向前伸出
      d.armR = { x: -1.22, y: -0.16, z: -0.10, el: 0.50, wr: { x: -0.35, y: 1.25, z: 0 } };
      d.fingers.r = { index: 0.08, middle: 0.1, ring: 0.12, pinky: 0.14, thumb: 0.25 };
      d.armL = { x: -0.08, y: 0, z: 0.02, el: 0.28, wr: { x: 0, y: 0, z: 0 } };
      d.torso.x = 0.03;
      d.face.browRaise = 0.55; d.face.smile = 0.55;
      break;
    }
    case 'fist': {
      // 加油：右拳握紧在胸前，小幅上下
      d.armR = { x: -0.52, y: -0.02, z: -0.26, el: 1.58, wr: { x: 0, y: 0.1, z: 0 } };
      d.fingers.r = { index: 1.0, middle: 1.0, ring: 1.0, pinky: 1.0, thumb: 0.9 };
      d.armL = { x: -0.10, y: 0, z: 0, el: 0.30, wr: { x: 0, y: 0, z: 0 } };
      d.face.smile = 0.75; d.face.browRaise = 0.55;
      dyn = (t, out) => { out.armR.el += Math.sin(t * Math.PI * 3.2) * 0.12; };
      dur = 1.9;
      break;
    }
    case 'openBoth': {
      // 双手摊开：双臂向外、掌心向上，像"这就像……"
      d.armL = { x: -0.34, y: 0.12, z: 1.16, el: 0.38, wr: { x: -0.55, y: -0.5, z: 0 } };
      d.armR = { x: -0.34, y: -0.12, z: -1.16, el: 0.38, wr: { x: -0.55, y: 0.5, z: 0 } };
      d.fingers.l = { index: 0.1, middle: 0.12, ring: 0.14, pinky: 0.16, thumb: 0.3 };
      d.fingers.r = { index: 0.1, middle: 0.12, ring: 0.14, pinky: 0.16, thumb: 0.3 };
      d.torso.y = 0;
      d.face.smile = 0.6; d.face.browRaise = 0.4;
      dyn = (t, out) => {
        const k = Math.min(1, t * 2.2);
        out.armL.z += Math.sin(t * Math.PI * 1.6) * 0.06 * k;
        out.armR.z -= Math.sin(t * Math.PI * 1.6) * 0.06 * k;
      };
      dur = 2.3;
      break;
    }
    case 'present': {
      // 向右上介绍：右臂斜向上展开，掌心朝上
      d.armR = { x: -0.45, y: -0.20, z: -1.55, el: 0.38, wr: { x: -0.3, y: 0.9, z: 0 } };
      d.fingers.r = { index: 0.06, middle: 0.1, ring: 0.12, pinky: 0.14, thumb: 0.25 };
      d.armL = { x: -0.10, y: 0, z: 0.02, el: 0.30, wr: { x: 0, y: 0, z: 0 } };
      d.torso.y = -0.05;
      d.head.y = -0.06;
      d.face.browRaise = 0.45; d.face.smile = 0.5;
      break;
    }
    case 'chest': {
      // 自我介绍：左手放在胸口
      d.armL = { x: -0.30, y: 0.58, z: 0.34, el: 1.78, wr: { x: 0.3, y: -0.55, z: 0 } };
      d.fingers.l = { index: 0.15, middle: 0.18, ring: 0.2, pinky: 0.22, thumb: 0.3 };
      d.armR = { x: -0.06, y: 0, z: 0.02, el: 0.26, wr: { x: 0, y: 0, z: 0 } };
      d.head.x = -0.03;
      d.face.smile = 0.55; d.face.browRaise = 0.3;
      break;
    }
    case 'relax':
    default: {
      d.torso.x = 0.02;
      d.head.x = 0.03;
      d.face.smile = 0.45;
      d.face.browRaise = 0.2;
      break;
    }
  }

  const hold = name === 'compare' ? 0.80 : ['point', 'explain', 'invite'].includes(name) ? 0.73 : 0.62;
  return {
    name,
    dur,
    channels: [GESTURE_META[name]?.channel || 'armL'],
    label: GESTURE_META[name]?.label || name,
    evaluate(t, stroke = 0.32, intensity = 1) {
      const out = scaleDelta(d, 1);
      if (dyn) dyn(smoothstep((t - stroke * 0.5) / 0.63), out);
      const weight = (delay, reach, release) => intensity * envelope(t, delay, reach, release, 1);
      const lead = weight(0, stroke * 0.79, hold - 0.07);
      const arm = weight(0.03, stroke * 0.93, hold);
      const elbow = weight(0.08, stroke, hold + 0.06);
      const wrist = weight(0.13, stroke + 0.055, hold + 0.09);
      const hand = weight(0.15, stroke + 0.075, hold + 0.12);
      for (const part of ['torso', 'head']) for (const axis of ['x', 'y', 'z']) out[part][axis] *= lead;
      for (const side of ['armL', 'armR']) {
        const limb = out[side];
        for (const axis of ['x', 'y', 'z']) {
          limb[axis] *= arm;
          limb.wr[axis] *= wrist;
        }
        limb.el *= elbow;
      }
      for (const fingers of Object.values(out.fingers)) for (const finger of Object.keys(fingers)) fingers[finger] *= hand;
      for (const k of Object.keys(out.face)) out.face[k] *= lead;
      if (ctx.onlyLeft) {
        const { armR } = out;
        armR.x = armR.y = armR.z = armR.el = 0;
        armR.wr.x = armR.wr.y = armR.wr.z = 0;
        for (const finger of Object.keys(out.fingers.r)) out.fingers.r[finger] = 0;
      }
      return out;
    }
  };
}

/** 面部表情（独立于手势，可叠加） */
export const EXPRESSIONS = {
  neutral: { browRaise: 0.2, browKnit: 0, browTilt: 0, smile: 0.3, squint: 0, eyeWide: 0 },
  focus: { browRaise: 0.35, browKnit: 0.15, browTilt: 0.05, smile: 0.15, squint: 0.18, eyeWide: 0.05 },
  warm: { browRaise: 0.35, browKnit: 0, browTilt: 0.1, smile: 0.65, squint: 0.12, eyeWide: 0.02 },
  question: { browRaise: 0.75, browKnit: 0, browTilt: 0.15, smile: 0.35, squint: 0, eyeWide: 0.15 },
  think: { browRaise: 0.1, browKnit: 0.6, browTilt: -0.15, smile: 0.1, squint: 0.22, eyeWide: 0 },
  praise: { browRaise: 0.8, browKnit: 0, browTilt: 0.2, smile: 0.95, squint: 0.3, eyeWide: 0.1 },
  concern: { browRaise: 0.25, browKnit: 0.55, browTilt: -0.2, smile: 0.05, squint: 0.1, eyeWide: 0.05 }
};

export function expressionDelta(name) {
  const e = EXPRESSIONS[name] || EXPRESSIONS.neutral;
  const d = zeros();
  d.face = { ...e };
  return d;
}

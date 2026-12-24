/**
 * 程序化虚拟教师：不依赖外部模型/骨骼文件，全部用基础几何 + 关节层级构建。
 * 好处：断网可用、可换色换装、每个关节都能被 TBIR 直接驱动（可解释、可复现）。
 *
 * 关节约定（面向 +Z，右手边为 -X）：
 *   root -> hips -> torso -> { neck -> head, shoulderL/R -> elbowL/R -> wristL/R -> hand }
 * 每个关节的旋转都以"相对父级的欧拉角"表达，行为层只输出角度增量。
 */
import * as THREE from 'three';
import { clamp, lerp } from './util.js';
import { loadMetaPerson } from './metaperson.js?v=20261213-classroom-review';

function mat(color, opt = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opt.roughness ?? 0.62,
    metalness: opt.metalness ?? 0.02,
    ...opt
  });
}

/**
 * 球冠发片：方位角 0 = 正前方，thetaFront 控制前额发际线高度，thetaBack 控制后颈长度。
 * 这样发际线能沿头型自然变化，而不是一圈等高（像头盔）。
 */
function hairCapGeometry(R, thetaFront, thetaBack, segU = 48, segV = 12) {
  const pos = [];
  const idx = [];
  for (let i = 0; i <= segU; i++) {
    const u = (i / segU) * Math.PI * 2;
    const tmax = thetaFront + (thetaBack - thetaFront) * (1 - Math.cos(u)) / 2;
    for (let j = 0; j <= segV; j++) {
      const th = (j / segV) * tmax;
      const st = Math.sin(th), ct = Math.cos(th);
      pos.push(R * st * Math.sin(u), R * ct, R * st * Math.cos(u));
    }
  }
  for (let i = 0; i < segU; i++) {
    for (let j = 0; j < segV; j++) {
      const a = i * (segV + 1) + j;
      const b = a + segV + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export class Teacher {
  constructor() {
    this.root = new THREE.Group();
    this.root.position.set(0.50, 0, 0.18);
    this.root.rotation.y = -0.20;

    this.joints = {};
    this.avatarModels = new Map();
    this.gazeTarget = new THREE.Vector3(0.2, 1.35, 3.2);
    this.gazeWeight = 1;
    this.viseme = { aperture: 0, width: 0, lipClose: 0.6, teeth: 0 };
    this._visemeSm = { aperture: 0, width: 0, lipClose: 0.6, teeth: 0 };
    this._faceSm = { browRaise: .15, browKnit: 0, smile: .25, squint: 0, eyeWide: 0 };
    this._saccade = { x: 0, y: 0, timer: 1.2 };
    this.blink = 0;
    this._blinkTimer = 2.5;
    this._t = 0;
    this.headSize = 0.105;

    this.mats = {
      skin: mat(0xf4d0b4, { roughness: 0.62 }),
      skinDark: mat(0xe8bb9c, { roughness: 0.68 }),
      hair: mat(0x38251d, { roughness: 0.32, metalness: 0.10 }),
      brow: mat(0x33221b, { roughness: 0.5 }),
      blazer: mat(0xcabca7, { roughness: 0.82 }),        // 浅米色西装
      blazerDark: mat(0xb9a992, { roughness: 0.8 }),
      blouse: mat(0xfafbfc, { roughness: 0.55 }),        // 白衬衫
      skirt: mat(0xcdc2b3, { roughness: 0.84 }),         // 同色长裤
      lip: mat(0xc98a80, { roughness: 0.38 }),
      mouth: mat(0x4a1c1e, { roughness: 0.5 }),
      teeth: mat(0xfbfbf6, { roughness: 0.3 }),
      eyeWhite: mat(0xfdfeff, { roughness: 0.16 }),
      iris: mat(0x3a2a1e, { roughness: 0.22 }),
      pupil: mat(0x0a0705, { roughness: 0.2 }),
      frame: mat(0x2a2530, { roughness: 0.35, metalness: 0.55 }),  // 眼镜框
      shine: new THREE.MeshBasicMaterial({ color: 0xffffff })
    };

    this._build();
  }

  _add(parent, geo, material, pos = [0, 0, 0], rot = [0, 0, 0], scale = null, shadow = true) {
    const m = new THREE.Mesh(geo, material);
    m.position.set(...pos);
    m.rotation.set(...rot);
    if (scale) m.scale.set(...scale);
    m.castShadow = shadow;
    m.receiveShadow = false;
    parent.add(m);
    return m;
  }

  _build() {
    const J = this.joints;
    const R = this.root;

    // ---------- 髋 / 躯干 ----------
    const hips = new THREE.Group();
    hips.position.y = 0.90;
    R.add(hips);
    J.hips = hips;

    // 腿 + 鞋
    for (const s of [-1, 1]) {
      this._add(hips, new THREE.CylinderGeometry(0.060, 0.046, 0.86, 14), this.mats.skirt, [s * 0.072, -0.44, 0]);
      this._add(hips, new THREE.BoxGeometry(0.085, 0.055, 0.17), mat(0x14161d, { roughness: 0.6 }), [s * 0.072, -0.875, 0.028]);
    }
    this._add(hips, new THREE.CylinderGeometry(0.138, 0.128, 0.16, 20), this.mats.skirt, [0, -0.02, 0], [0, 0, 0], [1, 1, 0.72]);

    const torso = new THREE.Group();
    torso.position.y = 0;
    hips.add(torso);
    J.torso = torso;

    // 上身外轮廓
    const body = new THREE.CylinderGeometry(0.152, 0.132, 0.50, 26, 1, false);
    const bodyMesh = this._add(torso, body, this.mats.blazer, [0, 0.25, 0], [0, 0, 0], [1, 1, 0.66]);
    this.bodyMesh = bodyMesh;

    // 衬衫前襟（V 领）
    this._add(torso, new THREE.BoxGeometry(0.062, 0.17, 0.018), this.mats.blouse, [0, 0.375, 0.092], [0.12, 0, 0]);
    this._add(torso, new THREE.BoxGeometry(0.048, 0.03, 0.026), this.mats.blouse, [0, 0.452, 0.062]);
    // 西装翻领
    for (const s of [-1, 1]) {
      this._add(torso, new THREE.BoxGeometry(0.038, 0.22, 0.02), this.mats.blazerDark, [s * 0.058, 0.375, 0.086], [0.1, s * 0.22, s * 0.14]);
    }
    // 腰带线
    this._add(torso, new THREE.CylinderGeometry(0.138, 0.138, 0.026, 20), this.mats.skirt, [0, 0.012, 0], [0, 0, 0], [1, 1, 0.7]);

    // ---------- 颈 / 头 ----------
    const neck = new THREE.Group();
    neck.position.y = 0.49;
    torso.add(neck);
    J.neck = neck;
    this._add(neck, new THREE.CylinderGeometry(0.042, 0.048, 0.10, 14), this.mats.skin, [0, 0.04, 0]);

    const head = new THREE.Group();
    head.position.y = 0.118;
    neck.add(head);
    J.head = head;
    // 程序化头部整体放进一个子组，换成真人扫描头时可以一键隐藏
    this.cartoonHead = new THREE.Group();
    head.add(this.cartoonHead);
    this._buildHead(this.cartoonHead);

    // ---------- 手臂 ----------
    for (const side of ['l', 'r']) {
      const s = side === 'l' ? 1 : -1;
      const shoulder = new THREE.Group();
      shoulder.position.set(s * 0.166, 0.432, 0);
      shoulder.rotation.order = 'YXZ';
      torso.add(shoulder);
      J['shoulder' + side.toUpperCase()] = shoulder;

      // 肩垫
      this._add(shoulder, new THREE.SphereGeometry(0.044, 16, 12), this.mats.blazer, [s * 0.004, -0.004, 0], [0, 0, 0], [1.0, 0.80, 0.84]);

      this._add(shoulder, new THREE.CylinderGeometry(0.048, 0.042, 0.25, 14), this.mats.blazer, [0, -0.13, 0]);
      const elbow = new THREE.Group();
      elbow.position.y = -0.255;
      shoulder.add(elbow);
      J['elbow' + side.toUpperCase()] = elbow;
      this._add(elbow, new THREE.CylinderGeometry(0.042, 0.036, 0.23, 14), this.mats.blazer, [0, -0.115, 0]);
      // 袖口
      this._add(elbow, new THREE.CylinderGeometry(0.037, 0.037, 0.018, 14), this.mats.blouse, [0, -0.216, 0]);

      const wrist = new THREE.Group();
      wrist.position.y = -0.235;
      elbow.add(wrist);
      J['wrist' + side.toUpperCase()] = wrist;
      this._buildHand(wrist, side);
    }
  }

  _buildHead(head) {
    const M = this.mats;
    const R = this.headSize; // 0.105

    // 头骨（椭球） + 下颌
    this._add(head, new THREE.SphereGeometry(R, 44, 32), M.skin, [0, 0.058, 0], [0, 0, 0], [1.04, 1.02, 1.03]);
    this._add(head, new THREE.SphereGeometry(R * 0.9, 26, 20), M.skin, [0, 0.004, 0.004], [0, 0, 0], [0.86, 0.78, 0.94]);
    // 耳朵
    for (const s of [-1, 1]) {
      this._add(head, new THREE.SphereGeometry(0.02, 14, 12), M.skin, [s * 0.100, 0.050, 0.004], [0, 0, 0], [0.55, 1.05, 0.85]);
    }
    // 鼻
    this._add(head, new THREE.SphereGeometry(0.0115, 16, 12), M.skin, [0, 0.026, 0.1015], [0, 0, 0], [0.85, 1.2, 0.95]);

    // 眼睛（贴在面部曲面上，稍微外凸）
    this.eyes = [];
    for (const s of [-1, 1]) {
      const eye = new THREE.Group();
      eye.position.set(s * 0.0375, 0.054, 0.0945);
      head.add(eye);
      this._add(eye, new THREE.SphereGeometry(0.0205, 24, 18), this.mats.eyeWhite, [0, 0, 0], [0, 0, 0], [1, 0.92, 0.5]);
      const iris = new THREE.Group();
      eye.add(iris);
      this._add(iris, new THREE.SphereGeometry(0.0138, 20, 16), this.mats.iris, [0, 0, 0.0072], [0, 0, 0], [1, 1, 0.32], false);
      this._add(iris, new THREE.SphereGeometry(0.0068, 16, 12), this.mats.pupil, [0, 0, 0.0096], [0, 0, 0], [1, 1, 0.3], false);
      this._add(iris, new THREE.SphereGeometry(0.0036, 10, 8), this.mats.shine, [s * -0.0042, 0.0050, 0.0116], [0, 0, 0], null, false);
      // 上睫毛（深色细弧），让眼睛有"神"
      const lash = new THREE.Mesh(
        new THREE.TorusGeometry(0.0195, 0.0016, 6, 16, Math.PI * 1.0),
        this.mats.brow
      );
      lash.position.set(0, 0.001, 0.0105);
      lash.rotation.z = Math.PI * 0.02;
      eye.add(lash);
      // 上眼睑：贴在眼球前方的"百叶"片，靠上下位移实现开合（比球壳更稳，不会挡住整只眼）
      const lid = new THREE.Mesh(new THREE.SphereGeometry(0.0225, 20, 14), this.mats.skin);
      lid.scale.set(1, 0.50, 0.30);
      lid.position.set(0, 0.0155, 0.0078);
      eye.add(lid);
      this.eyes.push({ group: eye, iris, lid, side: s });
    }

    // 眼镜：圆框 + 鼻梁 + 镜腿（参考形象最显著的特征）
    const glasses = new THREE.Group();
    head.add(glasses);
    for (const s of [-1, 1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0235, 0.0019, 8, 28), this.mats.frame);
      ring.position.set(s * 0.0375, 0.054, 0.1125);
      ring.scale.set(1, 0.92, 1);
      glasses.add(ring);

    }
    const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.0017, 0.0017, 0.030, 6), this.mats.frame);
    bridge.position.set(0, 0.058, 0.1135);
    bridge.rotation.z = Math.PI / 2;
    glasses.add(bridge);
    this.glasses = glasses;

    // 眉毛
    this.brows = [];
    for (const s of [-1, 1]) {
      const brow = new THREE.Group();
      brow.position.set(s * 0.039, 0.084, 0.0935);
      brow.rotation.z = s * -0.10;
      head.add(brow);
      this._add(brow, new THREE.CapsuleGeometry(0.0034, 0.022, 6, 10), this.mats.brow, [0, 0, 0], [0, 0, Math.PI / 2], null, false);
      this.brows.push({ group: brow, baseY: 0.084, side: s });
    }

    // 嘴（贴面口腔片 + 上下唇 + 嘴角）
    const mouth = new THREE.Group();
    mouth.position.set(0, -0.004, 0.0915);
    head.add(mouth);
    this.mouth = mouth;
    this._mouthBase = { y: -0.004, z: 0.0915 };
    // 口腔：贴在面部曲面外侧的深色圆片，用纵向缩放表现开合（比椭球腔体更稳定、不会陷进脸里）
    this.mouthOpen = new THREE.Mesh(new THREE.CircleGeometry(1, 28), this.mats.mouth.clone());
    this.mouthOpen.material.side = THREE.DoubleSide;
    this.mouthOpen.position.set(0, -0.0015, 0.0028);
    this.mouthOpen.scale.set(0.021, 0.004, 1);
    mouth.add(this.mouthOpen);
    this.teeth = this._add(mouth, new THREE.BoxGeometry(0.026, 0.0055, 0.003), this.mats.teeth, [0, 0.0032, 0.0030], [0, 0, 0], null, false);
    this.upperLip = this._add(mouth, new THREE.SphereGeometry(1, 18, 12), this.mats.lip, [0, 0.0045, 0.0035], [0, 0, 0], [0.024, 0.0032, 0.0045], false);
    this.lowerLip = this._add(mouth, new THREE.SphereGeometry(1, 18, 12), this.mats.lip, [0, -0.0048, 0.0035], [0, 0, 0], [0.023, 0.0040, 0.0048], false);
    this.corners = [];
    for (const s of [-1, 1]) {
      const c = this._add(mouth, new THREE.SphereGeometry(0.005, 12, 10), this.mats.lip, [s * 0.0205, -0.001, 0.0036], [0, 0, 0], [1, 0.72, 0.7], false);
      this.corners.push({ mesh: c, side: s });
    }

    // ---------- 头发 ----------
    const hair = new THREE.Group();
    head.add(hair);
    const hairMat = this.mats.hair.clone();
    hairMat.side = THREE.DoubleSide;
    hairMat.flatShading = false;

    // 主发团：自定义球冠，前额发际线高、后颈低（沿方位角变化）
    const cap = new THREE.Mesh(hairCapGeometry(R * 1.068, 1.02, 2.06, 56, 14), hairMat);
    cap.position.set(0, 0.055, 0);
    cap.scale.set(1.05, 1.10, 1.08);
    cap.castShadow = true;
    hair.add(cap);

    // 侧分刘海（参考形象的"斜分 + 蓬松"，压在发际线上缘，不遮眼）
    const bang = new THREE.Mesh(new THREE.SphereGeometry(0.088, 28, 18), hairMat);
    bang.position.set(-0.030, 0.122, 0.020);
    bang.rotation.set(-0.30, 0.20, 0.40);
    bang.scale.set(0.92, 0.34, 0.88);
    bang.castShadow = true;
    hair.add(bang);
    const bang2 = new THREE.Mesh(new THREE.SphereGeometry(0.062, 22, 16), hairMat);
    bang2.position.set(0.050, 0.120, 0.032);
    bang2.rotation.set(-0.30, -0.25, -0.45);
    bang2.scale.set(0.85, 0.30, 0.80);
    hair.add(bang2);
    // 头顶发量
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.086, 26, 18), hairMat);
    crown.position.set(0, 0.112, -0.020);
    crown.scale.set(1.10, 0.62, 1.06);
    crown.castShadow = true;
    hair.add(crown);

    // 后脑体积
    const backVol = new THREE.Mesh(new THREE.SphereGeometry(0.086, 24, 18), hairMat);
    backVol.position.set(0, 0.038, -0.062);
    backVol.scale.set(1.05, 1.15, 0.86);
    backVol.castShadow = true;
    hair.add(backVol);

    // 说明：曾尝试用球体切片做刘海，特写下会出现"黑块压眼"，已移除；
    // 发际线由上面的球冠发片保证。

    // 低马尾
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.020, -0.100),
      new THREE.Vector3(0, -0.020, -0.138),
      new THREE.Vector3(0, -0.098, -0.132),
      new THREE.Vector3(0, -0.162, -0.100)
    ]);
    const pony = new THREE.Mesh(new THREE.TubeGeometry(curve, 26, 0.029, 10, false), hairMat);
    pony.castShadow = true;
    hair.add(pony);
    const tail = new THREE.Mesh(new THREE.SphereGeometry(0.032, 16, 12), hairMat);
    tail.position.set(0, -0.166, -0.100);
    tail.scale.set(0.9, 1.15, 0.85);
    hair.add(tail);
    // 发圈
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.030, 0.0072, 8, 18), mat(0x4a3f52, { roughness: 0.5 }));
    band.position.set(0, -0.012, -0.132);
    band.rotation.x = Math.PI / 2 - 0.25;
    hair.add(band);
  }

  _buildHand(wrist, side) {
    const s = side === 'l' ? 1 : -1;
    const hand = new THREE.Group();
    wrist.add(hand);
    this.joints['hand' + side.toUpperCase()] = hand;
    // 手掌
    this._add(hand, new THREE.SphereGeometry(0.043, 18, 14), this.mats.skin, [0, -0.030, 0], [0, 0, 0], [0.72, 1.05, 0.46]);
    const fingers = [];
    const xs = [-0.0215, -0.0072, 0.0072, 0.0215];
    const lens = [0.036, 0.040, 0.037, 0.030];
    xs.forEach((x, i) => {
      const root = new THREE.Group();
      root.position.set(x, -0.058, 0.002);
      hand.add(root);
      this._add(root, new THREE.CapsuleGeometry(0.0082, lens[i] * 0.55, 4, 8), this.mats.skin, [0, -lens[i] * 0.32, 0]);
      const tip = new THREE.Group();
      tip.position.y = -lens[i] * 0.62;
      root.add(tip);
      this._add(tip, new THREE.CapsuleGeometry(0.0072, lens[i] * 0.42, 4, 8), this.mats.skin, [0, -lens[i] * 0.24, 0]);
      fingers.push({ root, tip, index: i });
    });
    // 拇指
    const thumb = new THREE.Group();
    thumb.position.set(s * -0.030, -0.040, 0.008);
    thumb.rotation.z = s * 0.9;
    thumb.rotation.x = -0.3;
    hand.add(thumb);
    this._add(thumb, new THREE.CapsuleGeometry(0.0092, 0.030, 4, 8), this.mats.skin, [0, -0.018, 0]);
    this.joints['fingers' + side.toUpperCase()] = { list: fingers, thumb };
  }

  async loadMetaPerson(avatar = 'default') {
    let model = this.avatarModels.get(avatar);
    if (!model) {
      model = await loadMetaPerson(this.joints, avatar);
      this.avatarModels.set(avatar, model);
    }
    const { body, face } = model;
    if (body === this.personalBody) return;
    if (this.personalBody) {
      this.root.remove(this.personalBody.root);
    } else {
      this.root.traverse(object => { if (object.isMesh) object.visible = false; });
      this.cartoonHead.visible = false;
    }
    this.root.add(body.root);
    this.personalBody = body;
    this.real = face;
  }

  /** 用 blendshape 驱动 MetaPerson 面部：口型 + 眨眼 + 表情 + 眼球 */
  _driveRealFace(pose, look, lidK, dt) {
    const v = this._visemeSm, f = this._faceSm, r = this.real;
    // 连续保留表情权重，讲解结束切回待机时也能自然回落。
    const faceBlend = 1 - Math.exp(-dt * 6);
    for (const key of Object.keys(f)) f[key] = lerp(f[key], pose.face[key], faceBlend);
    const aperture = Math.pow(v.aperture, 0.90) * (1 - v.lipClose * 0.94);
    const smile = clamp(f.smile, 0, 1) * (1 - aperture * 0.55);
    const round = Math.max(0, -v.width);
    const spread = Math.max(0, v.width);

    r.set('jawOpen', aperture * .70);
    r.set('mouthClose', v.lipClose * (this.preciseViseme ? .74 : .55));
    r.set('mouthPucker', round * 0.72 * (1 - v.lipClose));
    r.set('mouthFunnel', round * aperture * 0.32);
    r.set('mouthLowerDown_L', aperture * 0.17);
    r.set('mouthLowerDown_R', aperture * 0.17);
    r.set('mouthStretch_L', spread * 0.43);
    r.set('mouthStretch_R', spread * 0.43);
    r.set('mouthSmile_L', smile * 0.39);
    r.set('mouthSmile_R', smile * 0.39);
    r.set('mouthUpperUp_L', spread * 0.15 + v.teeth * 0.20);
    r.set('mouthUpperUp_R', spread * 0.15 + v.teeth * 0.20);

    r.set('browInnerUp', clamp(f.browRaise, 0, 1) * 0.48);
    r.set('browOuterUp_L', clamp(f.browRaise, 0, 1) * 0.24);
    r.set('browOuterUp_R', clamp(f.browRaise, 0, 1) * 0.24);
    r.set('browDown_L', clamp(f.browKnit, 0, 1) * 0.35);
    r.set('browDown_R', clamp(f.browKnit, 0, 1) * 0.35);

    r.set('eyeBlink_L', lidK);
    r.set('eyeBlink_R', lidK);
    r.set('eyeSquint_L', clamp(f.squint, 0, 1) * 0.55 + smile * 0.18);
    r.set('eyeSquint_R', clamp(f.squint, 0, 1) * 0.55 + smile * 0.18);
    r.set('eyeWide_L', clamp(f.eyeWide, 0, 1) * 0.24);
    r.set('eyeWide_R', clamp(f.eyeWide, 0, 1) * 0.24);
    r.set('cheekSquint_L', smile * 0.3);
    r.set('cheekSquint_R', smile * 0.3);

    // 眼球看方向（小幅，避免翻白眼）
    const ex = clamp(look.yaw * 0.5, -0.45, 0.45);
    const ey = clamp(-look.pitch * 0.5, -0.35, 0.35);
    r.set('eyeLookOut_L', Math.max(0, ex) * 0.6);
    r.set('eyeLookIn_R', Math.max(0, ex) * 0.6);
    r.set('eyeLookIn_L', Math.max(0, -ex) * 0.6);
    r.set('eyeLookOut_R', Math.max(0, -ex) * 0.6);
    r.set('eyeLookUp_L', Math.max(0, ey) * 0.6);
    r.set('eyeLookUp_R', Math.max(0, ey) * 0.6);
    r.set('eyeLookDown_L', Math.max(0, -ey) * 0.5);
    r.set('eyeLookDown_R', Math.max(0, -ey) * 0.5);
  }

  /** 让某条手臂的"指向轴"对准世界坐标点（只求肩部两角，肘/腕由姿势层叠加） */
  aimArm(side, targetWorld) {    const sh = this.joints['shoulder' + side.toUpperCase()];
    const S = new THREE.Vector3();
    const shoulder = this.personalBody?.shoulders?.[side.toLowerCase()] || sh;
    shoulder.getWorldPosition(S);
    const q = new THREE.Quaternion();
    sh.parent.getWorldQuaternion(q);
    const dir = targetWorld.clone().sub(S).normalize().applyQuaternion(q.clone().invert());
    const x = Math.acos(clamp(-dir.y, -1, 1));
    const y = Math.atan2(-dir.x, -dir.z);
    return { x, y, z: 0 };
  }

  setViseme(shape, precise = false) {
    const v = shape || {};
    this.preciseViseme = Boolean(shape && precise);
    this.viseme.aperture = clamp(v.aperture ?? 0, 0, 1);
    this.viseme.width = clamp(v.width ?? 0, -1, 1);
    this.viseme.lipClose = clamp(v.lipClose ?? 0.6, 0, 1);
    this.viseme.teeth = clamp(v.teeth ?? 0, 0, 1);
  }

  computeIdle(t) {
    const breathe = Math.sin(t * 1.55) * 0.012;
    const sway = Math.sin(t * 0.42);
    return {
      torso: { x: Math.sin(t * 0.85) * 0.010, y: sway * 0.035, z: Math.sin(t * 0.55) * 0.008 },
      head: { x: Math.sin(t * 0.72 + 1.1) * 0.020, y: Math.sin(t * 0.46 + 0.4) * 0.055, z: Math.sin(t * 0.62) * 0.014 },
      armL: { x: Math.sin(t * 0.8) * 0.020, y: 0, z: 0.075 + Math.sin(t * 0.66) * 0.012, el: 0.10, wr: { x: 0, y: 0, z: 0 } },
      armR: { x: Math.sin(t * 0.8 + 0.9) * 0.020, y: 0, z: -0.075 - Math.sin(t * 0.66 + 0.5) * 0.012, el: 0.10, wr: { x: 0, y: 0, z: 0 } },
      fingers: { l: { index: 0.25, middle: 0.28, ring: 0.30, pinky: 0.32, thumb: 0.2 }, r: { index: 0.25, middle: 0.28, ring: 0.30, pinky: 0.32, thumb: 0.2 } },
      face: { browRaise: 0.15, browKnit: 0, browTilt: 0, smile: 0.25, squint: 0, eyeWide: 0 },
      breathe
    };
  }

  /** 把最终姿势写进关节 */
  applyPose(pose, dt) {
    const J = this.joints;
    this._t += dt;
    const jointBlend = 1 - Math.exp(-dt * 16);
    const rotate = (joint, x, y, z, blend = jointBlend) => {
      const prev = joint.rotation;
      prev.set(lerp(prev.x, x, blend), lerp(prev.y, y, blend), lerp(prev.z, z, blend));
    };
    rotate(J.torso, pose.torso.x, pose.torso.y, pose.torso.z);
    this.bodyMesh.scale.set(1 + pose.breathe * 0.35, 1 + pose.breathe * 0.5, 0.66);

    // 双唇音要及时闭合，其余通道用独立的缓冲速度消化低帧率。
    const v = this.viseme;
    const sm = this._visemeSm;
    sm.aperture = lerp(sm.aperture, v.aperture, 1 - Math.exp(-dt * (v.lipClose > 0.55 ? 44 : 27)));
    sm.lipClose = lerp(sm.lipClose, v.lipClose, 1 - Math.exp(-dt * 42));
    sm.width = lerp(sm.width, v.width, 1 - Math.exp(-dt * 22));
    sm.teeth = lerp(sm.teeth, v.teeth, 1 - Math.exp(-dt * 28));

    // 头：姿势 + 视线带动 + 说话时的微动（避免"木头人"）
    const sp = this._visemeSm.aperture;
    let hx = pose.head.x, hy = pose.head.y, hz = pose.head.z;
    hx += Math.sin(this._t * 7.4) * 0.011 * sp + Math.sin(this._t * 3.1 + 0.4) * 0.005;
    hy += Math.sin(this._t * 2.7 + 0.7) * 0.013 * sp;
    hz += Math.sin(this._t * 4.3) * 0.009 * sp;
    const look = this._computeLook();
    const headYaw = look.yaw * .60;
    hx += look.pitch * 0.55 * this.gazeWeight;
    hy += headYaw * this.gazeWeight;
    hz += clamp(-headYaw * .16, -.06, .06);
    const gazeBlend = 1 - Math.exp(-dt * 8);
    rotate(J.head, clamp(hx, -0.42, 0.42), clamp(hy, -0.62, 0.62), clamp(hz, -0.28, 0.28), gazeBlend);
    rotate(J.neck, hx * 0.25, hy * 0.22, 0, gazeBlend);

    // 手臂
    for (const side of ['l', 'r']) {
      const S = side.toUpperCase();
      const a = pose['arm' + S];
      const sh = J['shoulder' + S], el = J['elbow' + S], wr = J['wrist' + S];
      rotate(sh, a.x, a.y, a.z);
      if (this.personalBody) {
        const roll = clamp(a.wr.y, -1.12, 1.12);
        const forearmRoll = roll * .42;
        rotate(el, -a.el, forearmRoll, 0);
        rotate(wr, clamp(a.wr.x, -.48, .48), roll - forearmRoll, clamp(a.wr.z, -.30, .30));
      } else {
        rotate(el, -a.el, 0, 0);
        rotate(wr, a.wr.x, a.wr.y, a.wr.z);
      }
      const f = pose.fingers[side];
      const grp = J['fingers' + S];
      grp.list.forEach((finger) => {
        const c = f[['index', 'middle', 'ring', 'pinky'][finger.index]] ?? 0;
        finger.root.rotation.x = lerp(finger.root.rotation.x, -c * 1.75, jointBlend);
        finger.tip.rotation.x = lerp(finger.tip.rotation.x, -c * 1.15, jointBlend);
      });
      grp.thumb.rotation.x = lerp(grp.thumb.rotation.x, -0.3 - f.thumb, jointBlend);
    }
    this.personalBody?.update(pose, jointBlend);

    // 表情
    const face = pose.face;
    this.brows.forEach((b) => {
      const s = b.side;
      b.group.position.y = b.baseY + face.browRaise * 0.011;
      b.group.position.x = s * (0.039 - face.browKnit * 0.007);
      b.group.rotation.z = s * (-0.06 + face.browTilt * 0.28 + face.browKnit * 0.20);
    });

    // 眨眼 / 眼球（含微扫视）
    this._blinkTimer -= dt;
    if (this._blinkTimer <= 0) { this.blink = 1; this._blinkTimer = 2.2 + Math.random() * 3.4; }
    this.blink = Math.max(0, this.blink - dt * 7.5);
    const lidK = this.blink > 0 ? Math.sin(Math.min(1, this.blink) * Math.PI) : 0;

    this._saccade.timer -= dt;
    if (this._saccade.timer <= 0) {
      this._saccade = { x: (Math.random() - 0.5) * 0.9, y: (Math.random() - 0.5) * 0.5, timer: 0.7 + Math.random() * 1.6 };
    }
    this._saccade.x *= 1 - Math.min(1, dt * 6);
    this._saccade.y *= 1 - Math.min(1, dt * 6);

    this.eyes.forEach((e) => {
      const gx = clamp(look.yaw - J.head.rotation.y * 0.6, -0.45, 0.45) * 0.022 + this._saccade.x * 0.0018;
      const gy = clamp(-look.pitch - J.head.rotation.x * 0.5, -0.35, 0.35) * 0.016 + this._saccade.y * 0.0014;
      e.iris.position.x = lerp(e.iris.position.x, gx, 0.35);
      e.iris.position.y = lerp(e.iris.position.y, gy, 0.35);
      // 眼睑：上缘在 0.0125，眨眼前下压到 -0.007；眯眼再低一点
      const lidDrop = lidK * 0.0195 + clamp(face.squint, 0, 1) * 0.0035 - clamp(face.eyeWide, 0, 1) * 0.0018;
      e.lid.position.y = 0.0152 - lidDrop;
      e.lid.scale.y = 0.50 + lidK * 0.95;
    });

    // 真人扫描头：用 blendshape 驱动（口型 / 眨眼 / 表情 / 眼球）
    if (this.real) this._driveRealFace(pose, look, lidK, dt);

    // 口型（拼音驱动）+ 微笑
    const smile = face.smile;
    const openK = Math.max(0, sm.aperture * (1 - sm.lipClose * 0.92));   // 闭合优先
    const wide = sm.width;
    const pucker = Math.max(0, -wide);
    const gapY = openK * 0.024;                                          // 张口高度（米）
    // 口腔：纵向拉伸的深色圆片
    this.mouthOpen.scale.set(0.0215 * (1 + wide * 0.25 - pucker * 0.12), Math.max(0.0016, gapY * 0.60), 1);
    this.mouthOpen.position.y = -0.0015 - gapY * 0.18;
    this.teeth.visible = openK > 0.18 || sm.teeth > 0.30;
    this.teeth.position.y = 0.0032 - gapY * 0.10;
    this.teeth.scale.set(1 + wide * 0.09, 1, 1);
    // 上下唇分开/合上；圆唇时略微前突
    this.upperLip.position.y = 0.0045 + gapY * 0.10;
    this.upperLip.position.z = 0.0035 + pucker * 0.004;
    this.upperLip.scale.set(0.0235 * (1 + wide * 0.18 + smile * 0.06), 0.0032, 0.0045);
    this.lowerLip.position.y = -0.0048 - gapY * 0.82 - smile * 0.0012;
    this.lowerLip.position.z = 0.0035 + pucker * 0.004;
    this.lowerLip.scale.set(0.0225 * (1 + wide * 0.16 + smile * 0.10), 0.0040, 0.0048);
    this.corners.forEach((c) => {
      c.mesh.position.x = c.side * (0.0205 + wide * 0.0035);
      c.mesh.position.y = -0.001 + smile * 0.0045 - gapY * 0.18;
      c.mesh.position.z = 0.0036 + pucker * 0.003;
    });
    this.mouth.position.y = this._mouthBase.y + smile * 0.0015 + gapY * 0.06;
    this.mouth.position.z = this._mouthBase.z + pucker * 0.005;
  }

  /** 计算"看向哪里"的偏航/俯仰（弧度），供头部与眼球共用 */
  _computeLook() {
    const head = this.joints.head;
    const q = new THREE.Quaternion();
    head.parent.getWorldQuaternion(q);
    const p = new THREE.Vector3();
    head.getWorldPosition(p);
    const dir = this.gazeTarget.clone().sub(p).normalize().applyQuaternion(q.clone().invert());
    const horiz = Math.hypot(dir.x, dir.z);
    return {
      yaw: Math.atan2(dir.x, dir.z),
      pitch: -Math.atan2(dir.y, Math.max(1e-4, horiz))
    };
  }

  wristWorld(side) {
    const wrist = this.personalBody?.wrists[side.toLowerCase()] || this.joints['wrist' + side.toUpperCase()];
    return wrist.getWorldPosition(new THREE.Vector3());
  }
}

/**
 * 板书 / 教学大屏：Canvas 绘制 → 纹理贴到平面。
 * 同时提供"语义锚点"（每一条板书要点的世界坐标），
 * 供行为规划器把 target_entities 变成"指向哪里、看哪里、高亮哪里"。
 */
import * as THREE from 'three';
import { createWaterExperiment } from './phase-experiments.js';
import { WATER_EXPERIMENT, drawWaterSlide, waterSlideAnchor, waterSlideForBeat } from './water-slides.js?v=20261213-classroom-review';

const W = 1600, H = 1000;
const BOARD_W = 2.72, BOARD_H = 1.70;

export class Board {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W; this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    this.group = new THREE.Group();
    this.group.position.set(-1.05, 1.76, -1.86);
    this.group.rotation.y = 0.30;

    // 屏幕
    const screenMat = new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false });
    this.screen = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_W, BOARD_H), screenMat);
    this.group.add(this.screen);

    // 外框
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x456d5e, roughness: 0.68 });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(BOARD_W + 0.08, BOARD_H + 0.08, 0.05), frameMat);
    frame.position.z = -0.032;
    this.group.add(frame);

    this.lesson = null;
    this.active = null;
    this._t = 0;
    this._lastDraw = 0;
    this._dirty = true;
  }

  setLesson(lesson) {
    this.prepareLessonVisual();
    this.lesson = lesson;
    this.waterSlide = 'intro';
    this.active = null;
    this._dirty = true;
    if (this._t === 0) this.draw();
  }

  /** 语义目标 → 世界坐标（供手臂指向 / 视线） */
  anchorWorld(id) {
    const [u, v] = this.visual && this.visual.target === id
      ? [(WATER_EXPERIMENT.x + WATER_EXPERIMENT.width / 2) / W, this.visual.anchorV ?? .51]
      : waterSlideAnchor(this.waterSlide);
    const point = new THREE.Vector3((u - .5) * BOARD_W, (.5 - v) * BOARD_H, .04);
    return this.group.localToWorld(point);
  }

  setActive(id) {
    if (this.active === id) return;
    this.active = id;
    this._dirty = true;
  }

  prepareLessonVisual(beat) {
    if (this.experiment?.panel.visible) {
      this.experiment.panel.visible = false;
      this._dirty = true;
    }
    this.visual = beat?.visual ? { ...beat.visual, target: beat.target } : null;
    const slide = waterSlideForBeat(beat);
    if (slide !== this.waterSlide) {
      this.waterSlide = slide;
      this._dirty = true;
    }
  }

  startLessonVisual(speech) {
    const visual = this.visual;
    if (!visual) return;
    if (visual.kind === 'empty-cup') {
      visual.speech = speech;
      this._updateLessonVisual();
      return;
    }
    const { text, chars, charDur, total } = speech.plan;
    const wordTime = word => chars.find(char => char.index === text.indexOf(word))?.t;
    const changeAt = wordTime(visual.change);
    if (!Number.isFinite(changeAt)) {
      this.visual = null;
      return;
    }
    const actionStart = visual.start ? wordTime(visual.start) ?? 0 : 0;
    Object.assign(visual, { speech, changeAt, actionStart, actionAt: Math.max(actionStart + charDur, changeAt), endAt: total });
  }

  _updateLessonVisual() {
    const visual = this.visual;
    if (!visual?.speech) return;
    const elapsed = visual.speech.elapsed;
    if (elapsed === visual.lastElapsed) return;
    if (!this.experiment) {
      const { x, y, width, height } = WATER_EXPERIMENT;
      const target = new THREE.WebGLRenderTarget(768, Math.round(768 * height / width));
      const material = new THREE.MeshBasicMaterial({ map: target.texture, alphaMap: experimentEdgeFade(), transparent: true, depthWrite: false });
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(width / W * BOARD_W, height / H * BOARD_H), material);
      panel.position.set((x + width / 2) / W * BOARD_W - BOARD_W / 2, BOARD_H / 2 - (y + height / 2) / H * BOARD_H, .002);
      this.group.add(panel);
      panel.visible = false;
      this.experiment = { panel, target, views: new Map() };
    }
    const experiment = this.experiment;
    if (!experiment.views.has(visual.kind)) {
      const view = createWaterExperiment(visual.kind);
      view.camera.aspect = WATER_EXPERIMENT.width / WATER_EXPERIMENT.height;
      view.camera.updateProjectionMatrix();
      experiment.views.set(visual.kind, view);
    }
    experiment.view = experiment.views.get(visual.kind);
    const staticCup = visual.kind === 'empty-cup';
    if (staticCup && experiment.panel.visible) return;
    const step = elapsed >= visual.changeAt ? 'result' : 'process';
    const show = !experiment.panel.visible;
    if (!show && step === visual.step && elapsed !== visual.endAt && this._t - visual.lastRender < 1 / 25) return;
    if (show || step !== visual.step) this._dirty = true;
    visual.step = step;
    visual.lastElapsed = elapsed;
    visual.lastRender = this._t;
    experiment.panel.visible = true;
    experiment.panel.material.opacity = staticCup ? 1 : THREE.MathUtils.smoothstep(elapsed, 0, .17);
    if (!staticCup) experiment.view.update(
      THREE.MathUtils.smoothstep(elapsed, visual.actionStart, visual.actionAt),
      THREE.MathUtils.smoothstep(elapsed, visual.changeAt, visual.endAt), elapsed);
    experiment.needsRender = true;
  }

  renderLessonVisual(renderer) {
    const experiment = this.experiment;
    if (!experiment?.panel.visible || !experiment.needsRender) return;
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(experiment.target);
      renderer.render(experiment.view.scene, experiment.view.camera);
      experiment.needsRender = false;
    } finally {
      renderer.setRenderTarget(previous);
    }
  }

  update(dt) {
    this._t += dt;
    this._updateLessonVisual();
    if (this._dirty && this._t - this._lastDraw > 1 / 30) {
      this.draw();
      this._lastDraw = this._t;
      this._dirty = false;
    }
  }

  draw() {
    const ctx = this.ctx, L = this.lesson;
    if (!L) return;
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#fff9eb'); g.addColorStop(0.60, '#fafff8'); g.addColorStop(1, '#e4f3ea');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    // 浅色方格衬底
    ctx.strokeStyle = 'rgba(43,96,77,0.06)'; ctx.lineWidth = 1.5;
    for (let x = 0; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    const visual = this.experiment?.panel.visible ? this.visual : null;
    drawWaterSlide(ctx, this.waterSlide, visual, L.quiz[0]?.options || [], L.language);

    this.texture.needsUpdate = true;
  }
}

function experimentEdgeFade() {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const edge = Math.min(x, y, size - 1 - x, size - 1 - y);
      const offset = (y * size + x) * 4;
      pixels[offset + 1] = Math.round(255 * THREE.MathUtils.smoothstep(edge, 0, 6));
      pixels[offset + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

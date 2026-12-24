/**
 * 行为执行器：把 TBIR 里的动作单元排到时间轴上，按通道播放，
 * 负责通道冲突消解、权重叠加、表情平滑与板书高亮联动。
 */
import { EXPRESSIONS } from './gestures.js?v=20261213-classroom-review';
import { clamp, lerp } from './util.js';

export class BehaviorExecutor {
  constructor(teacher, board, hooks = {}) {
    this.teacher = teacher;
    this.board = board;
    this.hooks = hooks;
    this.units = [];
    this.time = 0;
    this.animT = 0;
    this.running = false;
    this.face = { ...EXPRESSIONS.neutral };
    this.faceTarget = { ...EXPRESSIONS.neutral };
    this.resolutions = [];
    this.lastTBIR = null;
    this.speech = null;
  }

  stop() {
    this.units = [];
    this.running = false;
    this.time = 0;
    this.speech = null;
    this.activeCount = 0;
  }

  /** 排程：处理通道冲突（高优先级抢占 / 低优先级延后） */
  schedule(tbir, speech = null) {
    const units = [];
    (tbir.gesture_plan || []).forEach((g, i) => {
      units.push({
        id: g.id || `g${i}`,
        clip: g.clip,
        start: g.start,
        dur: g.dur,
        priority: g.priority ?? 5,
        channels: g.channel === 'both' ? ['armL', 'armR'] : [g.channel],
        target: g.target,
        gesture: g.gesture,
        label: g.label || g.gesture,
        stroke: g.stroke,
        intensity: g.intensity
      });
    });
    units.sort((a, b) => a.start - b.start || b.priority - a.priority);

    const last = {};
    const out = [];
    this.resolutions = [];
    for (const u of units) {
      const busy = u.channels.map(ch => [ch, last[ch]]).filter(([, prev]) => prev && u.start < prev.start + prev.dur - 1e-3);
      for (const [ch, prev] of busy) {
        if (u.priority >= prev.priority) continue;
        u.start = Math.max(u.start, prev.start + prev.dur + 0.08);
        this.resolutions.push({ type: 'delay', text: `通道 ${ch}：${u.label} 延后至 ${u.start.toFixed(2)}s`, at: u.start.toFixed(2) });
      }
      for (const [ch, prev] of busy) {
        if (u.start >= prev.start + prev.dur - 1e-3) continue;
        prev.dur = Math.max(0, u.start - prev.start);
        this.resolutions.push({ type: 'preempt', text: `通道 ${ch}：${u.label} 抢占 ${prev.label}`, at: u.start.toFixed(2) });
      }
      for (const ch of u.channels) last[ch] = u;
      out.push(u);
    }

    this.units = out;
    this.time = 0;
    this.speech = speech;
    this.running = true;
    this.lastTBIR = tbir;
    // 表情基线
    const fe = (tbir.facial_expression || [])[0];
    if (fe) this.faceTarget = { ...EXPRESSIONS[fe.expr] || EXPRESSIONS.neutral };
    return { units: out, resolutions: this.resolutions };
  }

  update(dt) {
    if (!this.running) return;
    const elapsed = this.speech?.elapsed;
    this.time = Number.isFinite(elapsed) ? Math.max(this.time, elapsed) : this.time + dt;
    this.animT += dt;
    const t = this.time;
    const pose = this.teacher.computeIdle(this.animT);

    // 表情基线平滑
    for (const k of Object.keys(this.face)) {
      this.face[k] = lerp(this.face[k] ?? 0, this.faceTarget[k] ?? 0, clamp(dt * 4.5, 0, 1));
    }
    for (const k of Object.keys(this.face)) pose.face[k] = this.face[k];

    let active = 0;
    for (const u of this.units) {
      if (!u.dur) continue;
      const local = (t - u.start) / Math.max(0.001, u.dur);
      if (local < 0 || local > 1) continue;
      if (!u._started) {
        u._started = true;
        if (u.target) this.board.setActive(u.target);
        this.hooks.onUnitStart?.(u, t);
      }
      active++;
      const d = u.clip.evaluate(local, u.stroke, u.intensity);
      // 叠加（角度增量）
      for (const key of ['torso', 'head']) for (const ax of ['x', 'y', 'z']) pose[key][ax] += d[key][ax];
      for (const side of ['armL', 'armR']) {
        for (const ax of ['x', 'y', 'z', 'el']) pose[side][ax] += d[side][ax];
        for (const ax of ['x', 'y', 'z']) pose[side].wr[ax] += d[side].wr[ax];
      }
      for (const side of ['l', 'r']) for (const f of Object.keys(pose.fingers[side])) pose.fingers[side][f] += d.fingers[side][f];
      for (const f of Object.keys(pose.face)) pose.face[f] += d.face[f] * 0.35;
    }
    // 限幅
    for (const side of ['l', 'r']) for (const f of Object.keys(pose.fingers[side])) pose.fingers[side][f] = clamp(pose.fingers[side][f], 0, 1);
    for (const f of Object.keys(pose.face)) pose.face[f] = clamp(pose.face[f], 0, 1.2);
    for (const side of ['armL', 'armR']) {
      pose[side].x = clamp(pose[side].x, -2.6, 2.6);
      pose[side].y = clamp(pose[side].y, -2.6, 2.6);
      pose[side].z = clamp(pose[side].z, -1.6, 1.6);
      pose[side].el = clamp(pose[side].el, 0, 2.5);
    }

    this.teacher.applyPose(pose, dt);
    this.activeCount = active;
    if (this.speech?.done && t >= elapsed - 0.015) this.speech = null;
    if (!this.speech && t > (this.lastTBIR?.timing?.total || 3) + 1.2) this.running = false;
  }
}

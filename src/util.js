/* 通用工具：数学、缓动、DOM、格式化 */
export const PI = Math.PI;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
export const easeInOutCubic = (t) => {
  t = clamp(t, 0, 1);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
};
/** 梯形包络：0 → 1 (a..b) → 1 (b..c) → 0 (c..d) */
export const envelope = (t, a = 0, b = 0.3, c = 0.7, d = 1) => {
  if (t <= a || t >= d) return 0;
  if (t < b) return easeInOutCubic((t - a) / Math.max(1e-6, b - a));
  if (t <= c) return 1;
  return 1 - easeInOutCubic((t - c) / Math.max(1e-6, d - c));
};
/** 角度差归一化到 [-PI, PI]，用于关节角插值 */
export const shortAngle = (a) => {
  while (a > PI) a -= PI * 2;
  while (a < -PI) a += PI * 2;
  return a;
};
export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null) n.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c == null) continue;
    n.append(c.nodeType ? c : document.createTextNode(c));
  }
  return n;
}

export const fmt = (n, d = 2) => Number(n).toFixed(d);
export const nowMs = () => performance.now();

export function formatDuration(seconds) {
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function toast(msg, kind = 'info') {
  const wrap = document.getElementById('toastWrap');
  if (!wrap) return;
  // 被试模式下只保留错误/警告提示，避免打扰被试
  if (document.body.classList.contains('subject') && (kind === 'info' || kind === 'ok')) return;
  const color = kind === 'ok' ? 'var(--green)' : kind === 'warn' ? 'var(--amber)' : kind === 'err' ? 'var(--rose)' : 'var(--teal)';
  const t = el('div', { class: 'toast' },
    el('span', { class: 'dot', style: `background:${color};box-shadow:0 0 8px ${color}` }),
    el('span', {}, msg));
  wrap.append(t);
  setTimeout(() => { t.style.transition = 'opacity .4s, transform .4s'; t.style.opacity = '0'; t.style.transform = 'translateY(-6px)'; }, 2600);
  setTimeout(() => t.remove(), 3100);
}

/** 简易语法高亮（TBIR JSON 面板用） */
export function highlightJSON(obj, maxLen = 5200) {
  let s = JSON.stringify(obj, null, 1);
  if (s.length > maxLen) s = s.slice(0, maxLen) + '\n … (省略)';
  return s
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g, (m) => {
      let cls = 'j-num';
      if (/^"/.test(m)) cls = /:$/.test(m) ? 'j-key' : 'j-str';
      else if (/true|false/.test(m)) cls = 'j-bool';
      else if (/null/.test(m)) cls = 'j-null';
      return `<span class="${cls}">${m}</span>`;
    });
}

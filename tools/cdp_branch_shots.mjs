/**
 * 跑一遍"故意答错"的课堂，在关键分支（hint / reteach / praise）各截一张图。
 * 用法：node tools/cdp_branch_shots.mjs <outDir> [timeoutSec]
 */
import fs from 'node:fs';
import path from 'node:path';

const [outDir, timeoutSec = '150'] = process.argv.slice(2);
const PORT = process.env.CDP_PORT || '9222';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const WANT = [
  { key: 'hint', expr: `window.__app.session.records.some(r => r.type==='answer' && r.strategy==='hint')`, name: '140_hint.jpg' },
  { key: 'reteach', expr: `window.__app.session.records.some(r => r.type==='answer' && r.strategy==='reteach')`, name: '141_reteach.jpg' },
  { key: 'praise', expr: `window.__app.session.records.some(r => r.type==='answer' && r.strategy==='praise')`, name: '142_praise.jpg' }
];

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  let page = null;
  for (let i = 0; i < 60 && !page; i++) {
    const list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).catch(() => []);
    page = list.find((t) => t.type === 'page' && t.url.startsWith('http'));
    if (!page) await sleep(300);
  }
  if (!page) throw new Error('no page');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const msgId = ++id;
    pending.set(msgId, { resolve, reject });
    ws.send(JSON.stringify({ id: msgId, method, params }));
  });
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
    }
  };
  await send('Page.enable');
  await send('Runtime.enable');

  const asked = new Map();
  const t0 = Date.now();
  let done = 0;
  while ((Date.now() - t0) / 1000 < Number(timeoutSec) && done < WANT.length) {
    for (const w of WANT) {
      if (asked.has(w.key)) continue;
      const r = await send('Runtime.evaluate', { expression: w.expr, returnByValue: true }).catch(() => null);
      if (r && r.result && r.result.value === true) {
        asked.set(w.key, true);
        await sleep(450);
        const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
        fs.writeFileSync(path.join(outDir, w.name), Buffer.from(shot.data, 'base64'));
        // 记录当时的策略与作答，便于核对
        const info = await send('Runtime.evaluate', {
          expression: `JSON.stringify(window.__app.session.records.filter(r=>r.type==='answer').slice(-2))`,
          returnByValue: true
        }).catch(() => null);
        const file = path.join(outDir, w.name.replace('.jpg', '.json'));
        fs.writeFileSync(file, info?.result?.value || '{}');
        console.log(`shot ${w.name} @${((Date.now() - t0) / 1000).toFixed(0)}s`);
        done++;
      }
    }
    await sleep(400);
  }
  console.log(`done ${done}/${WANT.length}`);
  await send('Browser.close').catch(() => {});
  ws.close();
}

main().catch((e) => { console.error('BRANCH SHOT ERROR:', e.message); process.exit(1); });

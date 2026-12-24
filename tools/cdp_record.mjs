/**
 * 用 CDP 连续截帧：录一段"讲课"过程，供演示 GIF 用。
 * 用法：node tools/cdp_record.mjs <url> <outDir> [seconds] [intervalMs] [startExpr]
 */
import fs from 'node:fs';
import path from 'node:path';

const [url, outDir, seconds = '18', intervalMs = '130', startExpr = 'window.__app && (window.__app.start(), true)'] = process.argv.slice(2);
const PORT = process.env.CDP_PORT || '9222';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  let page = null;
  for (let i = 0; i < 50 && !page; i++) {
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
  await sleep(1500);
  await send('Runtime.evaluate', { expression: startExpr, returnByValue: true });

  const total = Number(seconds) * 1000;
  const interval = Number(intervalMs);
  const t0 = Date.now();
  let i = 0;
  const stamps = [];
  while (Date.now() - t0 < total) {
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
    const name = `f${String(i).padStart(4, '0')}.jpg`;
    fs.writeFileSync(path.join(outDir, name), Buffer.from(shot.data, 'base64'));
    stamps.push({ name, t: Date.now() - t0 });
    i++;
    const wait = interval - ((Date.now() - t0) - (stamps[stamps.length - 1].t));
    if (wait > 0) await sleep(wait);
  }
  fs.writeFileSync(path.join(outDir, 'frames.json'), JSON.stringify(stamps, null, 1));
  console.log(`captured ${i} frames in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${outDir}`);
  await send('Browser.close').catch(() => {});
  ws.close();
}

main().catch((e) => { console.error('RECORD ERROR:', e.message); process.exit(1); });

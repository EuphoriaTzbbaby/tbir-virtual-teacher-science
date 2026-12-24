/**
 * 用 CDP 的 Page.startScreencast 录帧（比逐个 captureScreenshot 快得多），
 * 录完把帧写到目录，交给 tools/make_gif.py 合成 GIF。
 *
 * 用法：node tools/cdp_screencast.mjs <outDir> [seconds] [maxWidth]
 */
import fs from 'node:fs';
import path from 'node:path';

const [outDir, seconds = '16', maxWidth = '960'] = process.argv.slice(2);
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

  let frameCount = 0;
  const stamps = [];
  const t0 = Date.now();

  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Page.screencastFrame') {
      const { data, metadata, sessionId } = m.params;
      const name = `f${String(frameCount).padStart(4, '0')}.jpg`;
      fs.writeFileSync(path.join(outDir, name), Buffer.from(data, 'base64'));
      stamps.push({ name, t: Date.now() - t0, ts: metadata.timestamp });
      frameCount++;
      ws.send(JSON.stringify({ id: ++id, method: 'Page.screencastFrameAck', params: { sessionId } }));
      return;
    }
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
    }
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.startScreencast', { format: 'jpeg', quality: 80, maxWidth: Number(maxWidth), maxHeight: 600, everyNthFrame: 1 });
  await sleep(800);
  await send('Runtime.evaluate', { expression: 'window.__app && window.__app.start(), true', returnByValue: true });

  await sleep(Number(seconds) * 1000);
  await send('Page.stopScreencast').catch(() => {});
  fs.writeFileSync(path.join(outDir, 'frames.json'), JSON.stringify(stamps, null, 1));
  console.log(`screencast ${frameCount} frames in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${outDir}`);
  await send('Browser.close').catch(() => {});
  ws.close();
}

main().catch((e) => { console.error('SCREENCAST ERROR:', e.message); process.exit(1); });

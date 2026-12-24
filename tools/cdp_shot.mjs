/**
 * 用 CDP 截图：等到页面里某个条件成立（例如真人头加载完成）再拍，
 * 避免 --virtual-time-budget 在异步加载完成前就截到"加载中"。
 *
 * 用法：node tools/cdp_shot.mjs <url> <out.png> [waitExpr] [timeoutMs]
 */
const [url, out, waitExpr = 'true', timeoutMs = '60000'] = process.argv.slice(2);
const PORT = process.env.CDP_PORT || '9222';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function listTargets() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
  return res.json();
}

async function main() {
  let page = null;
  const deadline = Date.now() + 15000;
  while (!page && Date.now() < deadline) {
    const list = await listTargets().catch(() => []);
    page = list.find((t) => t.type === 'page' && t.url.startsWith('http'));
    if (!page) await sleep(300);
  }
  if (!page) throw new Error('no page target');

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
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  };

  await send('Page.enable');
  await send('Runtime.enable');

  const start = Date.now();
  let ready = false;
  while (Date.now() - start < Number(timeoutMs)) {
    const r = await send('Runtime.evaluate', { expression: `!!(${waitExpr})`, returnByValue: true });
    if (r.result && r.result.value === true) { ready = true; break; }
    await sleep(400);
  }

  // 让渲染多跑几帧
  await sleep(1200);
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const fs = await import('node:fs');
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
  console.log(`saved ${out} ready=${ready} after ${Date.now() - start}ms`);

  await send('Browser.close').catch(() => {});
  ws.close();
}

main().catch((e) => { console.error('CDP ERROR:', e.message); process.exit(1); });

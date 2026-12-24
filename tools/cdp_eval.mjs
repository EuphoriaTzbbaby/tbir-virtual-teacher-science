/** 在页面里求值并打印结果（调试用） */
const [url, expr, waitExpr = 'window.__app'] = process.argv.slice(2);
const PORT = process.env.CDP_PORT || '9222';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  let page = null;
  for (let i = 0; i < 60 && !page; i++) {
    const list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).catch(() => []);
    page = list.find((t) => t.type === 'page' && t.url.startsWith('http'));
    if (!page) await sleep(300);
  }
  if (!page) throw new Error('no page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  const send = (m, p = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } };
  await send('Runtime.enable');
  const evalJS = async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result?.value;

  for (let i = 0; i < 90; i++) { if (await evalJS(`!!(${waitExpr})`)) break; await sleep(500); }
  await sleep(1500);
  console.log(JSON.stringify(await evalJS(expr), null, 1));
  await send('Browser.close').catch(() => {});
  ws.close();
}
main().catch((e) => { console.error('ERR', e.message); process.exit(1); });

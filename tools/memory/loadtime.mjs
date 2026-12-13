// Times a first visit (empty cache) over a slowed connection: from opening the address to standing on loaded streets.
// Usage: node tools/memory/loadtime.mjs <url> <megabits per second>   (the separate Chrome is started as dump.mjs says)
const url = process.argv[2], mbit = Number(process.argv[3] ?? 20), port = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const target = await (await fetch(`http://localhost:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const waiting = new Map(); let bytes = 0, requests = 0;
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } else if (m.method === 'Network.loadingFinished') { bytes += m.params.encodedDataLength; requests++; } };
const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; waiting.set(n, (m) => (m.error ? reject(new Error(method + ': ' + m.error.message)) : resolve(m.result))); ws.send(JSON.stringify({ id: n, method, params })); });
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Network.emulateNetworkConditions', { offline: false, latency: 30, downloadThroughput: (mbit * 1e6) / 8, uploadThroughput: 5e6 / 8 });
const t0 = Date.now();
await send('Page.navigate', { url });
let ready = 0, game = 0;
for (;;) {
  await sleep(250);
  const s = (await send('Runtime.evaluate', { expression: `(() => { const g = window.game; if (!g) return 'no'; const p = g.character.position; return g.taxi && g.world.groundState(p.x, p.z) === 'ready' ? 'ready' : 'game'; })()`, returnByValue: true })).result.value;
  if (s !== 'no' && !game) game = Date.now() - t0;
  if (s === 'ready') { ready = Date.now() - t0; break; }
  if (Date.now() - t0 > 400000) break;
}
const atReady = bytes;
console.log(`${url} at ${mbit} Mbit/s: the game appears after ${(game / 1000).toFixed(1)} s, in the taxi on loaded streets after ${(ready / 1000).toFixed(1)} s; ${(atReady / 1048576).toFixed(1)} MB in ${requests} files by then`);
await fetch(`http://localhost:${port}/json/close/${target.id}`); ws.close();

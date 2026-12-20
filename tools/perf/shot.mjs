// Pictures of the game from the separate Chrome (started as tools/memory/dump.mjs says), to compare by eye.
// Usage: node tools/perf/shot.mjs <url> <folder> <name>=<script> [<name>=<script> …]
//   each script runs in the page (window.game is there, a game is begun), then after 4 s the picture <folder>/<name>.png is taken.
const [url, folder, ...shots] = process.argv.slice(2), port = 9333;
const { writeFileSync } = await import('node:fs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const target = await (await fetch(`http://localhost:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const waiting = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; waiting.set(n, (m) => (m.error ? reject(new Error(method + ': ' + m.error.message)) : resolve(m.result))); ws.send(JSON.stringify({ id: n, method, params })); });
const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); return r.result.value ?? r.exceptionDetails?.exception?.description; };
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url });
for (let i = 0; i < 60 && !(await evaluate('!!window.game')); i++) await sleep(1000);
await evaluate(`(() => { const g = window.game; g.save.begin(g.save.newGame()); })()`);
await sleep(10000);
for (const shot of shots) {
  const at = shot.indexOf('='), name = shot.slice(0, at);
  console.log(name + ':', await evaluate(shot.slice(at + 1)));
  await sleep(4000);
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${folder}/${name}.png`, Buffer.from(data, 'base64'));
  console.log('  ', await evaluate(`document.getElementById('perf').textContent`));
}
await fetch(`http://localhost:${port}/json/close/${target.id}`); ws.close();

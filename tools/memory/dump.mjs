// Opens the game in the separate Chrome and asks Chrome itself what the page's process holds, allocator by allocator.
// Usage: node tools/memory/dump.mjs <url> [seconds] [script to run in the page before measuring]
//   GPU=1 also lists the graphics process; START=<script> runs a script 25 s after the page opens (a trip: START="$(cat tools/memory/trip.js)").
// These tools drive a separate Chrome with its own empty profile, so nothing else is counted. Start it first:
//   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --remote-debugging-port=9333 \
//     --user-data-dir=/tmp/game-chrome --enable-unsafe-webgpu --window-size=1600,900 about:blank
// and serve a built game for them to open: npx vite build --outDir /tmp/game && node tools/memory/raw-server.mjs /tmp/game 5182
const url = process.argv[2], seconds = Number(process.argv[3] ?? 45), port = 9333, before = process.argv[4];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const waiting = new Map(), listeners = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } else for (const l of listeners) l(m); };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; waiting.set(n, (m) => (m.error ? reject(new Error(method + ': ' + m.error.message)) : resolve(m.result))); ws.send(JSON.stringify({ id: n, method, params })); });
  return new Promise((r) => (ws.onopen = () => r({ send, on: (l) => listeners.push(l), close: () => ws.close() })));
}
const version = await (await fetch(`http://localhost:${port}/json/version`)).json();
const target = await (await fetch(`http://localhost:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const page = await connect(target.webSocketDebuggerUrl), browser = await connect(version.webSocketDebuggerUrl);
await page.send('Page.enable');
await page.send('Runtime.enable');
await page.send('Page.navigate', { url });
if (process.env.START) {
  await sleep(25000);
  const r = await page.send('Runtime.evaluate', { expression: process.env.START, returnByValue: true, awaitPromise: true });
  console.log('started:', r.result.value ?? r.exceptionDetails?.text);
  await sleep(Math.max(0, seconds - 25) * 1000);
} else await sleep(seconds * 1000);
const evaluate = async (expression) => (await page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
if (before) { console.log('ran:', await evaluate(before)); await sleep(4000); }
console.log('page:', await evaluate(`(() => { const g = window.game; if (!g) return 'no game: ' + document.getElementById('msg')?.textContent; return (g.renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL') + ', level ' + g.quality.level + ', tiles ' + g.world.loadedTiles + ', heap ' + Math.round(performance.memory.usedJSHeapSize / 1048576) + ' MB, ' + document.getElementById('perf').textContent; })()`));
const info = await browser.send('SystemInfo.getProcessInfo').catch(() => null);
const events = [];
browser.on((m) => { if (m.method === 'Tracing.dataCollected') events.push(...m.params.value); });
const done = new Promise((r) => browser.on((m) => { if (m.method === 'Tracing.tracingComplete') r(); }));
await browser.send('Tracing.start', { traceConfig: { includedCategories: ['disabled-by-default-memory-infra'], excludedCategories: ['*'], memoryDumpConfig: { triggers: [] } } });
await sleep(500);
await browser.send('Tracing.requestMemoryDump', { levelOfDetail: 'detailed' });
await browser.send('Tracing.end');
await done;
const MB = (n) => (n / 1048576).toFixed(1).padStart(8);
const hex = (v) => (v ? parseInt(v.value, 16) : 0);
// One dump per process; the game's is the renderer with the largest total.
const perProcess = new Map();
for (const e of events) {
  if (e.ph !== 'v' && e.ph !== 'V') continue;
  const d = e.args?.dumps;
  if (!d) continue;
  const p = perProcess.get(e.pid) ?? { allocators: {}, totals: null };
  if (d.allocators) Object.assign(p.allocators, d.allocators);
  if (d.process_totals) p.totals = d.process_totals;
  perProcess.set(e.pid, p);
}
const names = new Map((info?.processInfo ?? []).map((p) => [p.id, p.type]));
const rows = [...perProcess].map(([pid, p]) => {
  const top = {};
  for (const [name, a] of Object.entries(p.allocators)) {
    const size = hex(a.attrs?.size), eff = hex(a.attrs?.effective_size);
    if (!name.includes('/')) top[name] = { size, eff };
  }
  const v8 = Object.keys(p.allocators).some((n) => n.startsWith('v8/main'));
  return { pid, type: names.get(pid) ?? '?', top, allocators: p.allocators, total: p.totals ? hex({ value: p.totals.private_footprint_bytes ?? p.totals.resident_set_bytes }) : 0, v8 };
});
for (const r of rows.sort((a, b) => b.total - a.total)) console.log(`process ${r.pid} (${r.type}): ${MB(r.total)} MB private`);
const game = rows.filter((r) => r.type === 'renderer' || r.v8).sort((a, b) => (b.top.v8?.size ?? 0) - (a.top.v8?.size ?? 0))[0];
console.log(`\nthe game's process ${game.pid}: ${MB(game.total)} MB. By allocator (sizes overlap: malloc and partition_alloc hold some of the others):`);
for (const [n, s] of Object.entries(game.top).sort((a, b) => b[1].size - a[1].size)) if (s.size > 1048576) console.log(`${MB(s.size)} MB  ${n}`);
const detail = (prefix, depth, min = 3) => {
  const out = [];
  for (const [name, a] of Object.entries(game.allocators)) {
    if (!name.startsWith(prefix) || name.split('/').length !== depth) continue;
    const size = hex(a.attrs?.size);
    if (size > min * 1048576) out.push([size, name]);
  }
  return out.sort((a, b) => b[0] - a[0]).map(([s, n]) => `${MB(s)} MB  ${n}`).join('\n');
};
for (const [prefix, depth] of [['v8/', 2], ['v8/main/', 3], ['v8/main/heap/', 4], ['partition_alloc/', 2], ['partition_alloc/partitions/', 3], ['malloc/', 2], ['blink_gc/', 2], ['gpu/', 2], ['gpu/', 3], ['skia/', 2], ['web_cache/', 2], ['discardable/', 2], ['cc/', 2], ['canvas/', 2], ['dawn/', 2], ['shared_memory/', 2], ['font_caches/', 2]]) {
  const d = detail(prefix, depth);
  if (d) console.log(`-- ${prefix}\n${d}`);
}
if (process.env.GPU) {
  const gpu = rows.find((r) => r.type === 'GPU') ?? rows.sort((a, b) => (b.top.gpu?.size ?? 0) - (a.top.gpu?.size ?? 0))[0];
  console.log(`\nthe graphics process ${gpu.pid}: ${MB(gpu.total)} MB`);
  for (const [n, s] of Object.entries(gpu.top).sort((a, b) => b[1].size - a[1].size)) if (s.size > 1048576) console.log(`${MB(s.size)} MB  ${n}`);
}
await fetch(`http://localhost:${port}/json/close/${target.id}`);
page.close(); browser.close();

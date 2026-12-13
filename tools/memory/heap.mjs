// Opens the game in a separate Chrome (its own empty profile) and says what holds the JavaScript memory.
// Usage: node tools/memory/heap.mjs <url> [seconds] [port]   (the development server gives readable names)
// The separate Chrome is started as dump.mjs says.
const url = process.argv[2], seconds = Number(process.argv[3] ?? 45), port = Number(process.argv[4] ?? 9333);
const origin = new URL(url).origin;
const target = await (await fetch(`http://localhost:${port}/json/new?${encodeURIComponent(origin + '/credits-none.txt')}`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const waiting = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; waiting.set(n, (m) => (m.error ? reject(new Error(method + ': ' + m.error.message)) : resolve(m.result))); ws.send(JSON.stringify({ id: n, method, params })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await send('Page.enable');
await send('Runtime.enable');
await send('HeapProfiler.enable');
await sleep(500);
await send('HeapProfiler.startSampling', { samplingInterval: 8192, includeObjectsCollectedByMajorGC: false, includeObjectsCollectedByMinorGC: false });
await send('Page.navigate', { url });
await sleep(seconds * 1000);
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
console.log('page:', await evaluate(`(() => { const g = window.game; if (!g) return 'no game: ' + document.getElementById('msg')?.textContent; const m = g.renderer.info.memory; return (g.renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL') + ', level ' + g.quality.level + ', tiles ' + g.world.loadedTiles + ', heap ' + Math.round(performance.memory.usedJSHeapSize / 1048576) + ' MB, ' + document.getElementById('perf').textContent; })()`));
await send('HeapProfiler.collectGarbage');
await sleep(1000);
const usage = await send('Runtime.getHeapUsage');
const MB = (n) => (n / 1048576).toFixed(1);
console.log(`after a clean-up: objects ${MB(usage.usedSize)} MB (of ${MB(usage.totalSize)}), embedder ${MB(usage.embedderHeapUsedSize ?? 0)} MB, array buffers ${MB(usage.backingStorageSize ?? 0)} MB`);
const { profile } = await send('HeapProfiler.getSamplingProfile');
const byFn = new Map();
let total = 0;
const walk = (node, path) => {
  const f = node.callFrame, file = f.url.replace(origin, '').replace(/\?.*$/, '').replace('/node_modules/.vite/deps/', 'dep:');
  const name = `${f.functionName || '(anonymous)'} ${file}:${f.lineNumber + 1}`;
  if (node.selfSize) {
    total += node.selfSize;
    // Three.js and other libraries are charged to the nearest function of the game above them.
    const own = [...path, name].reverse().find((p) => p.includes('/src/')) ?? name;
    for (const [key, map] of [[name, byFn], [own, byOwner]]) map.set(key, (map.get(key) ?? 0) + node.selfSize);
  }
  for (const c of node.children ?? []) walk(c, [...path, name]);
};
const byOwner = new Map();
walk(profile.head, []);
const top = (map, n) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `  ${MB(v).padStart(7)} MB  ${k}`).join('\n');
console.log(`sampled live objects: ${MB(total)} MB\n-- by the function that made them\n${top(byFn, 28)}\n-- by the nearest function of the game\n${top(byOwner, 28)}`);
await send('HeapProfiler.stopSampling');
await fetch(`http://localhost:${port}/json/close/${target.id}`);
ws.close();

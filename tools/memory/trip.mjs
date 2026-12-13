// A scripted trip through the streets, with a clean-up before every reading, to tell held memory from litter.
// Usage: node tools/memory/trip.mjs <url> <minutes> [seconds between hops]
// Held memory that rises from one reading to the next is a leak: on 2026-12-13 the count of uniform buffers gave away
// the renderer's records of streets already unloaded (see src/game/forget.ts). The separate Chrome is started as dump.mjs says.
const url = process.argv[2], minutes = Number(process.argv[3] ?? 5), every = Number(process.argv[4] ?? 2), port = 9333;
const { readFileSync } = await import('node:fs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const target = await (await fetch(`http://localhost:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const waiting = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; waiting.set(n, (m) => (m.error ? reject(new Error(method + ': ' + m.error.message)) : resolve(m.result))); ws.send(JSON.stringify({ id: n, method, params })); });
const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); return r.result.value ?? r.exceptionDetails?.exception?.description; };
await send('Page.enable'); await send('Runtime.enable'); await send('HeapProfiler.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { window.__wasm = []; const keep = (r) => { const i = r.instance ?? r; for (const v of Object.values(i.exports ?? {})) if (v instanceof WebAssembly.Memory) window.__wasm.push(v); return r; }; const a = WebAssembly.instantiate, b = WebAssembly.instantiateStreaming; WebAssembly.instantiate = (...x) => a.apply(WebAssembly, x).then(keep); if (b) WebAssembly.instantiateStreaming = (...x) => b.apply(WebAssembly, x).then(keep); })()` });
await send('Page.navigate', { url });
await sleep(25000);
console.log('trip:', await evaluate(readFileSync(new URL('./trip.js', import.meta.url), 'utf8').replace('}, 3000);', `}, ${every * 1000});`)));
const reading = `(() => { const g = window.game, m = g.renderer.info.memory, MB = (n) => Math.round(n / 1048576); let objects = 0, canvases = 0; g.scene.traverse(() => objects++); const T = g.renderer._textures; for (const ref of T._tracked) { const k = ref.deref(); if (k?.image instanceof HTMLCanvasElement) canvases++; } return { hops: window.T.hops, tiles: g.world.loadedTiles, sceneObjects: objects, colliders: g.physics.world.colliders.len(), bodies: g.physics.world.bodies.len(), geometries: m.geometries, geometryMB: MB(m.attributesSize + m.indexAttributesSize), textures: m.textures, canvasTextures: canvases, programs: m.programs, uniformBuffers: m.uniformBuffers, wasmMB: window.__wasm.map((w) => MB(w.buffer.byteLength)).join('+'), errors: window.T.errors }; })()`;
const MB = (n) => Math.round(n / 1048576);
for (let t = 0; t <= minutes * 2; t++) {
  await send('HeapProfiler.collectGarbage');
  await sleep(500);
  const u = await send('Runtime.getHeapUsage'), r = await evaluate(reading);
  console.log(`${(t / 2).toFixed(1)} min: objects ${MB(u.usedSize)} MB, array buffers ${MB(u.backingStorageSize ?? 0)} MB | ${typeof r === 'string' ? r : Object.entries(r).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  if (t < minutes * 2) await sleep(29500);
}
await fetch(`http://localhost:${port}/json/close/${target.id}`); ws.close();

// Where the processor's time goes in a frame: opens the game in the separate Chrome (started as tools/memory/dump.mjs
// says), begins a game, and lists the functions and the source files that took the most time over some seconds of play.
// Usage: node tools/perf/profile.mjs <url> [seconds] [slowdown]
//   slowdown: how many times slower the processor is made (4 is about an old two-core laptop against the MacBook).
//   DRIVE=1 hops along the long streets as tools/memory/trip.js does, so that streets load and unload meanwhile.
// It says nothing about the graphics chip: that is measured on the slow computer itself (the report of the F9 key).
const url = process.argv[2], seconds = Number(process.argv[3] ?? 20), slowdown = Number(process.argv[4] ?? 1), port = 9333;
const { readFileSync } = await import('node:fs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const target = await (await fetch(`http://localhost:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const waiting = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; waiting.set(n, (m) => (m.error ? reject(new Error(method + ': ' + m.error.message)) : resolve(m.result))); ws.send(JSON.stringify({ id: n, method, params })); });
const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); return r.result.value ?? r.exceptionDetails?.exception?.description; };
await send('Page.enable'); await send('Runtime.enable'); await send('Profiler.enable');
await send('Page.navigate', { url });
for (let i = 0; i < 60 && !(await evaluate('!!window.game')); i++) await sleep(1000);
console.log('begun:', await evaluate(`(() => { const g = window.game; if (!g) return 'no game: ' + document.getElementById('msg')?.textContent; g.save.begin(g.save.newGame()); return 'level ' + g.quality.level; })()`));
await sleep(12000);
if (process.env.DRIVE) console.log('trip:', await evaluate(readFileSync(new URL('../memory/trip.js', import.meta.url), 'utf8')));
if (slowdown > 1) await send('Emulation.setCPUThrottlingRate', { rate: slowdown });
await sleep(3000);
// The time from one frame to the next, as the page sees it.
await evaluate(`(() => { const F = window.__frames = []; let last = performance.now(); const tick = (t) => { F.push(t - last); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick); })()`);
await send('Profiler.setSamplingInterval', { interval: 500 });
await send('Profiler.start');
await sleep(seconds * 1000);
const { profile } = await send('Profiler.stop');
const frames = await evaluate(`(() => { const F = window.__frames.slice(2).sort((a, b) => a - b); const at = (q) => F[Math.min(F.length - 1, Math.floor(F.length * q))]; return { n: F.length, mean: F.reduce((a, b) => a + b, 0) / F.length, median: at(0.5), p95: at(0.95), worst: F[F.length - 1] }; })()`);
console.log('page:', await evaluate(`document.getElementById('perf').textContent`));
await send('Emulation.setCPUThrottlingRate', { rate: 1 });

// Each sample belongs to the function running at that moment; the time between samples is its own time.
const self = new Map(profile.nodes.map((n) => [n.id, 0]));
for (let i = 0; i < profile.samples.length; i++) self.set(profile.samples[i], self.get(profile.samples[i]) + (profile.timeDeltas[i] ?? 0) / 1000);
const total = (profile.endTime - profile.startTime) / 1000;
const byFunction = new Map(), byFile = new Map();
let idle = 0;
for (const n of profile.nodes) {
  const ms = self.get(n.id), c = n.callFrame;
  if (c.functionName === '(idle)' || c.functionName === '(program)') { if (c.functionName === '(idle)') idle += ms; else byFile.set('(the browser itself)', (byFile.get('(the browser itself)') ?? 0) + ms); continue; }
  const file = c.url ? c.url.replace(/^https?:\/\/[^/]+\//, '').replace(/\?.*$/, '').replace(/^node_modules\/\.vite\/deps\//, 'dep: ') : c.functionName;
  const name = `${c.functionName || '(anonymous)'}  ${file}:${c.lineNumber + 1}`;
  byFunction.set(name, (byFunction.get(name) ?? 0) + ms);
  byFile.set(file, (byFile.get(file) ?? 0) + ms);
}
const perFrame = (ms) => (ms / frames.n).toFixed(2).padStart(6);
const busy = total - idle;
console.log(`\n${seconds} s at ${slowdown}× slower: ${frames.n} frames, ${(1000 / frames.mean).toFixed(0)} a second (frame ${frames.mean.toFixed(1)} ms mean, ${frames.median.toFixed(1)} median, ${frames.p95.toFixed(1)} at the slow 5%, ${frames.worst.toFixed(0)} worst)`);
console.log(`the processor was busy ${(busy / frames.n).toFixed(2)} ms a frame (${((busy / total) * 100).toFixed(0)}% of the time)\n`);
console.log('ms a frame, by source file:');
for (const [k, v] of [...byFile].sort((a, b) => b[1] - a[1]).slice(0, 22)) console.log(perFrame(v), k);
console.log('\nms a frame, by function (its own time, not what it calls):');
for (const [k, v] of [...byFunction].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(perFrame(v), k);
// Who called the browser's own functions that took the most (CALLERS=writeBuffer,drawImage): the chain of callers above each.
if (process.env.CALLERS) {
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n);
  for (const wanted of process.env.CALLERS.split(',')) {
    const chains = new Map();
    for (const n of profile.nodes) {
      if (n.callFrame.functionName !== wanted || !self.get(n.id)) continue;
      const chain = [];
      for (let q = parent.get(n.id); q && chain.length < Number(process.env.DEPTH ?? 7); q = parent.get(q.id)) chain.push(`${q.callFrame.functionName || '(anonymous)'}:${q.callFrame.lineNumber + 1}`);
      const key = chain.join(' < ');
      chains.set(key, (chains.get(key) ?? 0) + self.get(n.id));
    }
    console.log(`\n${wanted}, by who called it:`);
    for (const [k, v] of [...chains].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(perFrame(v), k);
  }
}
if (process.env.AFTER) console.log('after:', JSON.stringify(await evaluate(process.env.AFTER), null, 1));
await fetch(`http://localhost:${port}/json/close/${target.id}`); ws.close();

// What the measuring tools share: a built game served as the hosting serves it, and a separate Chrome with an
// empty profile of its own, started and stopped by the tool.
import { spawn, execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { freemem, tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

export const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const MB = (n) => n / 1048576;

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.glb': 'model/gltf-binary', '.gz': 'application/gzip', '.jpg': 'image/jpeg', '.png': 'image/png', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };
const TEXT = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt']);

/** Serves a folder as the hosting does: text files packed on the way, everything else as it is. */
export async function serve(folder) {
  const root = resolve(folder), packed = new Map();
  const server = createServer((req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = resolve(join(root, path));
    if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end('not found'); return; }
    const ext = extname(file), head = { 'Content-Type': TYPES[ext] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' };
    let body = packed.get(file);
    if (!body) { body = readFileSync(file); if (TEXT.has(ext)) { body = gzipSync(body); packed.set(file, body); } }
    if (TEXT.has(ext)) head['Content-Encoding'] = 'gzip';
    res.writeHead(200, { ...head, 'Content-Length': body.length });
    res.end(body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://localhost:${server.address().port}/`, close: () => { server.closeAllConnections(); server.close(); } };
}

const CHROMES = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'];

async function connect(url) {
  const ws = new WebSocket(url), waiting = new Map(), listeners = new Set();
  let id = 0;
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); } else for (const l of listeners) l(m); };
  ws.onclose = () => { for (const f of waiting.values()) f({ error: { message: 'the browser closed' } }); waiting.clear(); };
  await new Promise((r, no) => { ws.onopen = r; ws.onerror = () => no(new Error('no answer from the browser')); });
  return {
    send: (method, params = {}) => new Promise((ok, no) => { const n = ++id; waiting.set(n, (m) => (m.error ? no(new Error(`${method}: ${m.error.message}`)) : ok(m.result))); ws.send(JSON.stringify({ id: n, method, params })); }),
    on: (f) => { listeners.add(f); return () => listeners.delete(f); },
    close: () => ws.close(),
  };
}

/** How many games may be open at once: each takes some 2 GB, and as much again is left for everything else. */
export const atOnce = () => (freemem() > 7 * 2 ** 30 ? 2 : 1);

/** Waits (ten minutes at the most) until the computer has room for one more game. */
async function room() {
  for (let i = 0; freemem() < 4 * 2 ** 30; i++) {
    if (i === 0) console.error(`(waiting: only ${(freemem() / 2 ** 30).toFixed(1)} GB of memory is free)`);
    if (i > 120) throw new Error('Too little free memory to measure: close something and run it again.');
    await sleep(5000);
  }
}

/** Starts a Chrome of the tool's own. `free`: pictures as fast as they can be drawn, not at the screen's pace. */
export async function chrome({ free = false } = {}) {
  const exe = CHROMES.find((p) => p && existsSync(p));
  if (!exe) throw new Error('Chrome was not found: set CHROME to its path.');
  await room();
  const profile = mkdtempSync(join(tmpdir(), 'tbilisi-measure-'));
  const child = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--enable-unsafe-webgpu', '--window-size=1600,900', '--force-device-scale-factor=1',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--mute-audio',
    ...(free ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : []), 'about:blank'], { stdio: 'ignore' });
  const said = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(said); i++) await sleep(100);
  await sleep(200);
  const [port, path] = readFileSync(said, 'utf8').trim().split('\n');
  const browser = await connect(`ws://127.0.0.1:${port}${path}`);
  const close = async () => {
    const ended = new Promise((r) => child.once('exit', r));
    await browser.send('Browser.close').catch(() => {});
    await Promise.race([ended, sleep(5000)]);
    if (child.exitCode === null) child.kill();
    for (let i = 0; i < 10; i++) { try { rmSync(profile, { recursive: true, force: true }); break; } catch { await sleep(300); } }
  };
  /** Opens an empty page, with the counting script in it. */
  const open = async () => {
    const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(), page = await connect(t.webSocketDebuggerUrl);
    await page.send('Page.enable'); await page.send('Runtime.enable'); await page.send('HeapProfiler.enable');
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: readFileSync(new URL('./page.js', import.meta.url), 'utf8') });
    page.errors = [];
    page.on((m) => { if (m.method === 'Runtime.exceptionThrown') page.errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); });
    page.run = async (expression) => {
      const r = await page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    return page;
  };
  return { browser, open, close, pid: child.pid };
}

/** Waits until the game stands on loaded streets and nothing more arrives. Returns how long it took, ms. */
export async function settled(page, { tiles = true, limit = 120000 } = {}) {
  const from = Date.now();
  let same = 0, was = '';
  while (Date.now() - from < limit) {
    await sleep(500);
    const now = await page.run(`(() => { const g = window.game; if (!g) return ''; const p = g.character.position; if (${tiles} && !(g.taxi && g.world.groundState(p.x, p.z) === 'ready')) return ''; if (g.arrivals && (!g.arrivals.opened || g.arrivals.left)) return ''; const c = window.__measure.chip(); return [g.world.loadedTiles, c.textureCount, g.sound.lineBuffers.size, g.sound.decoded.size].join(); })()`);
    same = now && now === was ? same + 1 : 0;
    was = now;
    if (same >= 6) return Date.now() - from;
  }
  throw new Error(`The game was not ready after ${limit / 1000} s: ${was || (await page.run("document.getElementById('msg')?.textContent ?? ''"))}`);
}

/** Memory of the page's process and of the graphics process, as Chrome itself counts it (private bytes and allocators). */
export async function raw(browser) {
  const events = [], off = browser.on((m) => { if (m.method === 'Tracing.dataCollected') events.push(...m.params.value); if (m.method === 'Tracing.tracingComplete') done(); });
  let done; const finished = new Promise((r) => (done = r));
  await browser.send('Tracing.start', { traceConfig: { includedCategories: ['disabled-by-default-memory-infra'], excludedCategories: ['*'], memoryDumpConfig: { triggers: [] } } });
  await sleep(300);
  await browser.send('Tracing.requestMemoryDump', { levelOfDetail: 'detailed' });
  await browser.send('Tracing.end');
  await finished; off();
  const types = new Map((await browser.send('SystemInfo.getProcessInfo')).processInfo.map((p) => [p.id, p.type])), all = new Map();
  for (const e of events) {
    const d = e.args?.dumps;
    if (!d) continue;
    const p = all.get(e.pid) ?? { pid: e.pid, type: types.get(e.pid) ?? '?', total: 0, allocators: {} };
    for (const [name, x] of Object.entries(d.allocators ?? {})) p.allocators[name] = parseInt(x.attrs?.size?.value ?? '0', 16);
    if (d.process_totals) p.total = parseInt(d.process_totals.private_footprint_bytes ?? d.process_totals.resident_set_bytes, 16);
    all.set(e.pid, p);
  }
  const of = (type) => [...all.values()].filter((p) => p.type === type).sort((a, b) => b.total - a.total)[0];
  return { page: of('renderer'), chip: of('GPU') };
}

/** On Windows: the graphics card's memory held by a process (its own memory, and the computer's lent to it). */
async function card(pid) {
  if (process.platform !== 'win32') return null;
  const out = await new Promise((r) => execFile('powershell', ['-NoProfile', '-Command', `(Get-Counter '\\GPU Process Memory(pid_${pid}*)\\Dedicated Usage','\\GPU Process Memory(pid_${pid}*)\\Shared Usage').CounterSamples | % { $_.Path + '=' + $_.CookedValue }`], (e, s) => r(s ?? '')));
  const add = (w) => [...out.matchAll(new RegExp(`${w} usage=(\\d+)`, 'gi'))].reduce((n, m) => n + Number(m[1]), 0);
  return { own: add('dedicated'), lent: add('shared') };
}

/** Every memory figure at this moment, in bytes, after a clean-up. */
export async function memory(browser, page) {
  for (let i = 0; i < 2; i++) { await page.send('HeapProfiler.collectGarbage'); await sleep(400); }
  await sleep(1500);
  const u = await page.send('Runtime.getHeapUsage');
  const inPage = await page.run(`(() => { const M = window.__measure, g = window.game; const pcm = (map) => { let n = 0; for (const v of map.values()) for (const b of Array.isArray(v) ? v : [v]) n += b.length * b.numberOfChannels * 4; return n; }; return { ...M.chip(), wasm: M.wasm.reduce((n, w) => n + w.buffer.byteLength, 0), voices: pcm(g.sound.lineBuffers), sounds: pcm(g.sound.decoded) + pcm(g.sound.buffers), tiles: g.world.loadedTiles }; })()`);
  const d = await raw(browser), c = await card(d.chip.pid);
  return { page: d.page.total, chipProcess: d.chip.total, card: c, objects: u.usedSize, arrays: u.backingStorageSize ?? 0, ...inPage, allocators: { page: d.page.allocators, chip: d.chip.allocators } };
}

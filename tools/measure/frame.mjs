// Where a frame's time goes (step O0.4): a minute's drive along Chavchavadze Avenue with the processor slowed.
//   node tools/measure/frame.mjs [--level low] [--slow 4] [--seconds 60] [--json <file>]
// The taxi is carried along its lane at 40 km/h, so every run sees the same streets. The game is built with its
// names kept, so that the functions can be told apart. Then, standing, each group of things is hidden for a moment
// and what is missing from the count is its share of the triangles and draw calls.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT, chrome, serve, settled, sleep } from './lib.mjs';
import { address } from './measure.mjs';

const arg = (name, usual) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? usual : process.argv[i + 1]; };
const level = arg('level', 'low'), slow = Number(arg('slow', 4)), seconds = Number(arg('seconds', 60));
const dir = join(tmpdir(), 'tbilisi-measure-named');
execFileSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', dir, '--emptyOutDir', '--logLevel', 'error', '--minify', 'false', '--sourcemap'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });

/** Which source file each line of a built file came from (the first one its source map names there). */
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', regions = new Map();
for (const f of readdirSync(join(dir, 'assets')).filter((f) => f.endsWith('.js.map'))) {
  const map = JSON.parse(readFileSync(join(dir, 'assets', f), 'utf8')), names = map.sources.map((p) => (p.includes('node_modules/') ? `library: ${p.replace(/^.*node_modules\//, '')}` : p.replace(/^(\.\.\/)+/, '').replace(/^.*?(src\/)/, '$1')));
  let source = 0, last = f;
  regions.set(f.slice(0, -4), map.mappings.split(';').map((line) => {
    let first = null;
    for (const piece of line.split(',')) {
      const v = []; let n = 0, shift = 0;
      for (const ch of piece) { const d = DIGITS.indexOf(ch); n |= (d & 31) << shift; if (d & 32) shift += 5; else { v.push(n & 1 ? -(n >> 1) : n >> 1); n = shift = 0; } }
      if (v.length > 1) { source += v[1]; first ??= names[source]; }
    }
    return (last = first ?? last);
  }));
}

const DRIVE = `(async () => {
  const g = window.game, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const avenue = g.world.overview.streets.filter((s) => s.kind === 'drive' && /Chavchavadze Avenue/.test(s.nameEn ?? '')), ends = [];
  for (const s of avenue) for (let i = 0; i + 1 < s.pts.length; i += 2) if (g.world.groundState(s.pts[i], -s.pts[i + 1]) !== 'none') ends.push([s.pts[i], s.pts[i + 1]]);
  ends.sort((a, b) => a[0] - b[0]);
  let way = null, k = 0.2;
  // From a fifth of the way along the avenue towards its other end, whichever way its lanes run there.
  for (; !way && k < 0.8; k += 0.1) for (const [a, b] of [[k, 0.98], [k, 0.02]]) {
    const from = ends[Math.floor(ends.length * a)], to = ends[Math.floor(ends.length * b)], lane = g.router.lane(...from);
    if (!lane) continue;
    const w = g.router.find(lane.x, lane.y, ...to, true, lane.heading);
    if (!w) continue;
    let d = 0; for (let i = 3; i < w.pts.length; i += 3) d += Math.hypot(w.pts[i] - w.pts[i - 3], w.pts[i + 1] - w.pts[i - 2]);
    if (d > ${seconds} * 11.1) { way = w.pts; g.place(lane.x, lane.y, (lane.heading * 180) / Math.PI); break; }
  }
  if (!way) return 'no way along the avenue was found (' + avenue.length + ' pieces, ' + ends.length + ' points)';
  window.__way = way;
  await sleep(500);
  return 'ok';
})()`;
const GLIDE = `(() => {
  const g = window.game, P = window.__way, v = 11.1; let i = 3, s = 0, last = performance.now(); window.__driven = 0;
  const step = () => {
    const now = performance.now(), dt = Math.min(0.2, (now - last) / 1000); last = now;
    s += v * dt; window.__driven += v * dt;
    let len; while (i < P.length - 3 && s > (len = Math.hypot(P[i] - P[i - 3], P[i + 1] - P[i - 2]))) { s -= len; i += 3; }
    const dx = P[i] - P[i - 3], dy = P[i + 1] - P[i - 2], l = Math.hypot(dx, dy) || 1, x = P[i - 3] + (dx / l) * s, y = P[i - 2] + (dy / l) * s, b = g.taxi.body, o = b.translation(), lv = b.linvel(), h = Math.atan2(dx, dy), w = b.angvel();
    b.setLinvel({ x: (dx / l) * v + (x - o.x) * 3, y: lv.y, z: -((dy / l) * v + (y + o.z) * 3) }, true);
    const turn = Math.atan2(Math.sin(h - g.taxi.heading), Math.cos(h - g.taxi.heading));
    b.setAngvel({ x: w.x, y: -turn * 5, z: w.z }, true);
    window.__glide = requestAnimationFrame(step);
  };
  window.__glide = requestAnimationFrame(step);
})()`;
const GROUPS = `(async () => {
  const g = window.game, W = g.world, L = W.life, frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  /** The things drawn that an object of the game holds. */
  const held = (root) => { const out = new Set(), seen = new Set(); const walk = (v, d) => { if (!v || typeof v !== 'object' || d > 6 || seen.has(v) || ArrayBuffer.isView(v)) return; seen.add(v); if (v.isObject3D) { if (!v.isScene) out.add(v); return; } if (v.isMaterial || v.isTexture || v.isBufferGeometry || v === g.world || v === g.physics) return; for (const x of v instanceof Map ? v.values() : v instanceof Set ? v : Object.values(v)) walk(x, d + 1); }; walk(root, 0); return [...out].filter((o) => o.parent === g.scene); };
  const top = g.scene.children, farRoot = top.find((o) => o.getObjectByName('far_terrain')), terrain = farRoot.getObjectByName('far_terrain');
  const groups = {
    'trees, near': L.trees.near.map((p) => p.mesh), 'trees, middle': L.trees.mid.map((p) => p.mesh), 'trees, far lumps': top.filter((o) => o.isMesh && o.geometry.isInstancedBufferGeometry && o.frustumCulled),
    'far ground': [terrain], 'buildings of the whole district': farRoot.children.filter((o) => o !== terrain && !o.getObjectByName('far_terrain')),
    'street tiles': [...W.tiles.values()].map((t) => t.group).filter(Boolean), 'signs and road paint': [...L.boards.values(), ...L.paint.values()],
    cars: [...held(L.cars), g.taxi.object], people: held(g.population.crowd), animals: [...held(g.population.dogPacks), ...held(g.population.catPacks)], lamps: held(L.lamps),
  };
  const used = new Set(Object.values(groups).flat());
  groups['everything else'] = top.filter((o) => o !== farRoot && !used.has(o) && !o.isLight);
  const read = async () => { await frame(); await frame(); let t = 0, d = 0; for (let i = 0; i < 4; i++) { await frame(); t += g.renderer.info.render.triangles; d += g.renderer.info.render.drawCalls; } return [t / 4, d / 4]; };
  const out = {};
  for (const [name, list] of Object.entries(groups)) {
    const a = await read(), was = list.map((o) => o.visible);
    list.forEach((o, i) => Object.defineProperty(o, 'visible', { get: () => false, set: (v) => { was[i] = v; }, configurable: true }));
    let b; try { b = await read(); } finally { list.forEach((o, i) => Object.defineProperty(o, 'visible', { value: was[i], configurable: true, writable: true, enumerable: true })); }
    out[name] = { triangles: a[0] - b[0], draws: a[1] - b[1] };
  }
  const all = await read();
  return { all: { triangles: all[0], draws: all[1] }, groups: out };
})()`;

const site = await serve(dir), c = await chrome();
try {
  const page = await c.open();
  await page.send('Page.navigate', { url: address(site.url, level) });
  await settled(page);
  const said = await page.run(DRIVE);
  if (said !== 'ok') throw new Error(said);
  await settled(page);
  // The groups are counted at the drive's start, middle and end: their mean is given.
  const counts = [await page.run(GROUPS)];
  await page.send('Emulation.setCPUThrottlingRate', { rate: slow });
  await page.send('Profiler.enable');
  await page.send('Profiler.setSamplingInterval', { interval: 500 });
  await page.run(GLIDE);
  await sleep(1500);
  const profiles = [], frames = [];
  for (const half of [0, 1]) {
    await page.run('window.__measure.watch()');
    await page.send('Profiler.start');
    await sleep((seconds * 1000) / 2);
    profiles.push((await page.send('Profiler.stop')).profile);
    frames.push(await page.run('window.__measure.read()'));
    if (half === 0) { await page.send('Emulation.setCPUThrottlingRate', { rate: 1 }); counts.push(await page.run(GROUPS)); await page.send('Emulation.setCPUThrottlingRate', { rate: slow }); }
  }
  await page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const driven = await page.run('cancelAnimationFrame(window.__glide), window.__driven'), at = await page.run("document.getElementById('street-en').textContent");
  counts.push(await page.run(GROUPS));
  const byFunction = new Map(), byFile = new Map(), byPart = new Map(), add = (map, k, v) => map.set(k, (map.get(k) ?? 0) + v);
  let busy = 0, whole = 0;
  for (const p of profiles) {
    const self = new Map();
    p.samples.forEach((s, i) => self.set(s, (self.get(s) ?? 0) + (p.timeDeltas[i] ?? 0) / 1000));
    whole += (p.endTime - p.startTime) / 1000;
    // The parts of the frame: everything done inside each call that the game's own loop (src/main.ts) makes.
    const node = new Map(p.nodes.map((x) => [x.id, x])), inside = (x) => (self.get(x.id) ?? 0) + (x.children ?? []).reduce((s, k) => s + inside(node.get(k)), 0);
    const fileOf = (f) => regions.get(f.url.split('/').pop())?.[f.lineNumber] ?? '';
    const find = (x) => { const kids = (x.children ?? []).map((k) => node.get(k)); if (x.callFrame.functionName === '_animationLoop' || (fileOf(x.callFrame) === 'src/main.ts' && kids.some((k) => k.callFrame.functionName === 'render'))) for (const k of kids) { if (fileOf(k.callFrame) === 'src/main.ts') find(k); else add(byPart, `${k.callFrame.functionName}  ${fileOf(k.callFrame)}`, inside(k)); } else kids.forEach(find); };
    find(p.nodes[0]);
    for (const node of p.nodes) {
      const ms = self.get(node.id) ?? 0, f = node.callFrame;
      if (!ms || f.functionName === '(idle)') continue;
      busy += ms;
      const file = f.url ? (regions.get(f.url.split('/').pop())?.[f.lineNumber] ?? f.url.split('/').pop()) : f.functionName === '(program)' ? 'the browser itself' : f.functionName === '(garbage collector)' ? 'clearing up (garbage collector)' : 'the browser\'s own functions';
      add(byFile, file, ms); add(byFunction, `${f.functionName || '(no name)'}  ${file}${f.url ? '' : ''}`, ms);
    }
  }
  const count = frames[0].frames + frames[1].frames, mean = (frames[0].mean * frames[0].frames + frames[1].mean * frames[1].frames) / count, per = (ms) => (ms / count).toFixed(2).padStart(7);
  const rank = (map, k) => [...map].sort((a, b) => b[1] - a[1]).slice(0, k);
  console.log(`${level}, processor ${slow}× slower, ${driven.toFixed(0)} m driven, ending on ${at || '?'}: ${(1000 / mean).toFixed(0)} frames a second (${mean.toFixed(1)} ms; slow ones ${Math.max(frames[0].slow, frames[1].slow).toFixed(0)}, worst ${Math.max(frames[0].worst, frames[1].worst).toFixed(0)}); the processor busy ${(busy / count).toFixed(1)} ms a frame, ${((busy / whole) * 100).toFixed(0)}% of the time`);
  console.log('\nms a frame, by function (its own time):'); for (const [k, v] of rank(byFunction, 25)) console.log(per(v), k);
  console.log('\nms a frame, by part of the frame (with all it calls):'); for (const [k, v] of rank(byPart, 14)) console.log(per(v), k);
  console.log('\nms a frame, by file:'); for (const [k, v] of rank(byFile, 18)) console.log(per(v), k);
  console.log('\nDrawn, mean of three places on the way:   triangles   draw calls');
  const of = (pick) => counts.reduce((s, x) => s + pick(x), 0) / counts.length;
  for (const name of Object.keys(counts[0].groups).sort((a, b) => of((x) => x.groups[b].triangles) - of((x) => x.groups[a].triangles))) console.log(`${name.padEnd(38)} ${of((x) => x.groups[name].triangles).toFixed(0).padStart(12)} ${of((x) => x.groups[name].draws).toFixed(0).padStart(12)}`);
  console.log(`${'all'.padEnd(38)} ${of((x) => x.all.triangles).toFixed(0).padStart(12)} ${of((x) => x.all.draws).toFixed(0).padStart(12)}`);
  if (page.errors.length) console.log('ERRORS:', page.errors[0]);
  if (arg('json')) writeFileSync(arg('json'), JSON.stringify({ level, slow, frames, mean, busy: busy / count, driven, counts, parts: rank(byPart, 40).map(([k, v]) => [k, v / count]), functions: rank(byFunction, 60).map(([k, v]) => [k, v / count]), files: rank(byFile, 40).map(([k, v]) => [k, v / count]) }, null, 1));
} finally { await c.close(); site.close(); }

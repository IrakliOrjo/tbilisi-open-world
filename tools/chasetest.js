// Untracked test helper (step 13.4): drives the player's car to and fro along Chavchavadze by script, and logs the police.
// In the page: const t = await import('/tools/chasetest.js'); await t.car(); t.drive(15); t.log();
const g = window.game;
const ENDS = [[-4380, 2000], [-2800, 1827]];
let end = 0, way = null, next = 3, asked = 0;
export let lines = [];
export async function car(x = -2784, y = 1827, heading = 275, quiet = true) {
  const P = g.police;
  if (quiet && P) { P.sent = 9999; P.wait = 9999; for (const w of P.patrols) g.population.people.remove(w); }
  const p = g.character.position, c = g.world.life.cars.nearest(p.x, p.z, 200);
  const s = Math.sin(c.heading), co = Math.cos(c.heading);
  g.character.teleport(c.x - co * 1.6, c.ground + 1.2, -c.y - s * 1.6, 0);
  await new Promise((r) => setTimeout(r, 400));
  g.driving.toggle();
  await new Promise((r) => setTimeout(r, 3500));
  g.place(x, y, heading);
  return g.driving.stage;
}
export function drive(top = 15) {
  clearInterval(window.FV);
  if (!top) { g.auto.forward = g.auto.right = 0; return; }
  window.FV = setInterval(() => {
    const c = g.driving.car;
    if (!c) { g.auto.forward = g.auto.right = 0; return; }
    const o = c.object.position, x = o.x, y = -o.z, h = c.heading;
    if (Math.hypot(ENDS[end][0] - x, ENDS[end][1] - y) < 60) { end = 1 - end; way = null; }
    if (!way || performance.now() - asked > 1500) { way = g.router.find(x, y, ENDS[end][0], ENDS[end][1], true, h)?.pts ?? null; asked = performance.now(); next = 3; }
    if (!way) { g.auto.forward = 0; return; }
    while (next < way.length - 3 && Math.hypot(way[next] - x, way[next + 1] - y) < 9) next += 3;
    const a = Math.atan2(way[next] - x, way[next + 1] - y) - h, an = Math.atan2(Math.sin(a), Math.cos(a));
    g.auto.right = Math.max(-1, Math.min(1, an * 1.7));
    g.auto.forward = c.speed < top * Math.max(0.3, 1 - Math.abs(an)) ? 0.8 : 0;
  }, 100);
}
export function log(every = 2000) {
  clearInterval(window.IV);
  lines = [];
  window.IV = setInterval(() => {
    const p = g.character.position, P = g.police;
    lines.push([Math.round(performance.now() / 1000), 'L' + g.heat.level, 'kmh' + Math.round(g.driving.kmh || 0), 'hp' + Math.round(g.health.value), 'rams' + P.rams,
      'blk' + P.blocksSet + '/' + P.blocks.map((b) => b.cars.length + '@' + Math.round(Math.hypot(b.x - p.x, b.y + p.z))).join(';'), 'jam' + P.jams, 'sent' + P.carsSent, 'arr' + g.health.arrests, 'off' + P.officers.length,
      ...P.chasers.map((c) => Math.round(Math.hypot(c.car.object.position.x - p.x, c.car.object.position.z - p.z)) + 'm/' + c.car.speed.toFixed(0) + (c.unmarked ? 'U' : ''))].join(','));
  }, every);
}

// Frame times: start with frames(), read with stats(). Both the time from frame to frame and the work done on the main
// thread inside each frame are kept: the tab may be held to 30 frames a second by the browser, and then only the work says anything.
let times = [], work = [], last = 0, timing = false, patched = false;
export function frames() {
  times = []; work = []; last = 0; timing = true;
  if (!patched) {
    patched = true;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => raf((t) => { const a = performance.now(); cb(t); if (timing) { work.push(performance.now() - a); if (last) times.push(t - last); last = t; } });
  }
}
const sum = (a) => a.reduce((x, y) => x + y, 0);
const of = (list) => { const a = list.slice().sort((x, y) => x - y), n = a.length; return n ? { mean: +(sum(a) / n).toFixed(2), p95: +a[Math.floor(n * 0.95)].toFixed(1), p99: +a[Math.floor(n * 0.99)].toFixed(1), max: +a[n - 1].toFixed(1) } : null; };
export function stats() {
  timing = false;
  return { frames: times.length, fps: +(1000 * times.length / sum(times)).toFixed(1), between: of(times), work: of(work), workOver16: work.filter((x) => x > 16.7).length };
}
// A long run at a level: keeps the heat there, gets back into a car after every arrest or death, and counts what goes wrong.
export const soakLog = [];
export const errors = [];
export function soak(level = 4, top = 13) {
  window.addEventListener('error', (e) => errors.push(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => errors.push('rejection: ' + String(e.reason)));
  const was = console.error; console.error = (...a) => { errors.push(a.map(String).join(' ').slice(0, 200)); was(...a); };
  let busy = false; const began = performance.now(); let worst = 0, lastT = 0, n = 0, sum = 0;
  const tick = (t) => { if (lastT) { const d = t - lastT; worst = Math.max(worst, d); sum += d; n++; } lastT = t; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  drive(top);
  clearInterval(window.SK);
  window.SK = setInterval(async () => {
    const P = g.police;
    if (!g.driving.car && !busy && !g.health.out) { busy = true; try { await car(-2784, 1827, 275, false); } finally { busy = false; } }
    if (g.heat.level < level && !g.health.out) g.heat.set(level);
  }, 3000);
  clearInterval(window.SL);
  window.SL = setInterval(() => {
    const P = g.police, p = g.character.position;
    soakLog.push([Math.round((performance.now() - began) / 1000) + 's', 'L' + g.heat.level, 'fps' + (n ? (1000 * n / sum).toFixed(0) : '-'), 'worst' + worst.toFixed(0), 'sent' + P.carsSent, 'cars' + P.chasers.length, 'blk' + P.blocksSet, 'rams' + P.rams, 'jam' + P.jams, 'hops' + P.hops, 'off' + P.officers.length, 'fig' + g.fighters.sim.fighters.length, 'left' + g.driving.left.length, 'arr' + g.health.arrests, 'dead' + (g.health.restarts - g.health.arrests), 'err' + errors.length, 'heap' + Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1048576), 'geo' + (g.renderer.info?.memory?.geometries ?? '?'), 'tex' + (g.renderer.info?.memory?.textures ?? '?'), 'scene' + g.scene.children.length, 'bodies' + (g.physics.world?.bodies?.len?.() ?? '?'), Math.round(p.x) + ',' + Math.round(-p.z)].join(' '));
    try { localStorage.setItem('soak', JSON.stringify({ log: soakLog, errors })); } catch { /* full */ }
    worst = 0; n = 0; sum = 0;
  }, 30000);
}

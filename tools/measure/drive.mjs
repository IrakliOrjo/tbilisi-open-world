// Does memory stay level on a long drive (step O4.4)? The taxi is carried along the lanes at 45 km/h, from one end of
// the district to another by the ways the game itself finds, with the traffic and the people about. Memory is read
// at the start, on the way, and at last back at the starting place, at the same spot.
//   node tools/measure/drive.mjs [--minutes 20] [--levels high,medium] [--dir <built game>] [--json <file>]
// It takes as long as the drive. Two levels are driven at once when there is memory to spare: only memory is read.
import { writeFileSync } from 'node:fs';
import { MB, atOnce, chrome, memory, serve, settled, sleep } from './lib.mjs';
import { address, build, total } from './measure.mjs';

const arg = (name, usual) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? usual : process.argv[i + 1]; };
const minutes = Number(arg('minutes', 20)), levels = arg('levels', 'high,medium').split(',');

const DRIVE = `(() => {
  const g = window.game, v = 12.5, D = (window.__drive = { metres: 0, ways: 0, lost: 0, failed: 0, stop: false });
  const length = (s) => { let d = 0; for (let i = 2; i < s.pts.length; i += 2) d += Math.hypot(s.pts[i] - s.pts[i - 2], s.pts[i + 1] - s.pts[i - 1]); return d; };
  // The middles of the forty longest streets, visited in an order that crosses the district again and again.
  const goals = g.world.overview.streets.filter((s) => s.kind === 'drive' && s.name).sort((a, b) => length(b) - length(a)).slice(0, 40)
    .map((s) => { const i = (s.pts.length >> 2) * 2; return [s.pts[i], s.pts[i + 1]]; }).filter(([x, y]) => g.world.groundState(x, -y) !== 'none');
  let P = null, i = 3, s = 0, next = 0, last = performance.now();
  const at = () => { const o = g.taxi.body.translation(); return [o.x, -o.z]; };
  const choose = () => {
    for (let n = 0; n < goals.length; n++) {
      const [x, y] = at(), goal = goals[(next += 7) % goals.length], w = g.router.find(x, y, ...goal, true, g.taxi.heading);
      if (w && w.length > 300) { P = w.pts; i = 3; s = 0; D.ways++; return; }
      D.failed++;
    }
  };
  const step = () => {
    if (D.stop) return;
    requestAnimationFrame(step);
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!P) choose();
    if (!P) return;
    s += v * dt; D.metres += v * dt;
    let len = 0;
    while (i < P.length && s > (len = Math.hypot(P[i] - P[i - 3], P[i + 1] - P[i - 2]))) { s -= len; i += 3; }
    if (i >= P.length) { P = null; return; }
    const dx = P[i] - P[i - 3], dy = P[i + 1] - P[i - 2], l = Math.hypot(dx, dy) || 1, x = P[i - 3] + (dx / l) * s, y = P[i - 2] + (dy / l) * s, b = g.taxi.body, o = b.translation(), lv = b.linvel(), h = Math.atan2(dx, dy), w = b.angvel();
    // Held up (another car, a kerb cut at a corner): set down again on the way.
    if (Math.hypot(x - o.x, y + o.z) > 12) { D.lost++; g.place(x, y, (h * 180) / Math.PI); return; }
    b.setLinvel({ x: (dx / l) * v + (x - o.x) * 3, y: lv.y, z: -((dy / l) * v + (y + o.z) * 3) }, true);
    b.setAngvel({ x: w.x, y: -Math.atan2(Math.sin(h - g.taxi.heading), Math.cos(h - g.taxi.heading)) * 5, z: w.z }, true);
  };
  requestAnimationFrame(step);
})()`;

async function drive(base, level) {
  const c = await chrome();
  try {
    const page = await c.open(), rows = [], seen = new Set();
    await page.send('Page.navigate', { url: address(base, level) });
    await settled(page);
    // A player's first key starts the sound. Without it the browser keeps the sound paused and stores every change of
    // volume and place asked of it, 700 a second: 80 MB in twenty minutes, which no player would see.
    await page.send('Runtime.evaluate', { expression: 'void window.game.sound.ctx.resume()', userGesture: true });
    await sleep(1500);
    if (!(await page.run('window.game.sound.on'))) throw new Error('the sound did not start');
    const home = await page.run('(() => { const g = window.game, p = g.character.position; return [p.x, -p.z, (g.taxi.heading * 180) / Math.PI]; })()');
    const read = async (when) => {
      const m = await memory(c.browser, page), d = await page.run('window.__drive ? { ...window.__drive } : { metres: 0, ways: 0, lost: 0 }');
      rows.push({ when, memory: m, drive: d });
      console.log(`${level.padEnd(7)} ${when.padEnd(9)} ${MB(total(m)).toFixed(0).padStart(6)} MB  page ${MB(m.page).toFixed(0)}  graphics ${MB(m.chipProcess).toFixed(0)}  objects ${MB(m.objects).toFixed(0)}  physics ${MB(m.wasm).toFixed(0)}  streets ${m.tiles}  ${(d.metres / 1000).toFixed(1)} km${d.lost ? `, set down again ${d.lost}×` : ''}`);
    };
    await read('start');
    await page.run(DRIVE);
    const from = Date.now(), every = minutes / 4;
    for (let k = 1; k <= 4; k++) {
      while (Date.now() - from < k * every * 60000) { await sleep(2000); seen.add(await page.run('window.game.world.streets.nearest(window.game.taxi.body.translation().x, -window.game.taxi.body.translation().z)?.nameEn ?? ""')); }
      await read(`${Math.round(k * every * 10) / 10} min`);
    }
    await page.run(`window.__drive.stop = true; window.game.place(${home.join()})`);
    await sleep(3000);
    await settled(page);
    await sleep(3000);
    await read('back');
    console.log(`${level.padEnd(7)} rose by ${MB(total(rows.at(-1).memory) - total(rows[0].memory)).toFixed(0)} MB, by ${MB(total(rows.at(-1).memory) - total(rows[1].memory)).toFixed(0)} since the first reading on the way (the goal: 50 at the most); ${seen.size} streets seen${page.errors.length ? `; ERRORS: ${page.errors[0]}` : ''}`);
    return { level, rows, streets: [...seen], errors: page.errors };
  } finally { await c.close(); }
}

const site = await serve(arg('dir') ?? build()), out = [], queue = [...levels];
// Written after each level: a long drive that is cut short keeps what it has.
const save = () => { if (arg('json')) writeFileSync(arg('json'), JSON.stringify(out, null, 1)); };
try {
  await Promise.all(Array.from({ length: atOnce() }, async () => { for (let level; (level = queue.shift()); ) { out.push(await drive(site.url, level)); save(); } }));
} finally { site.close(); }

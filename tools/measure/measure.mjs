// The one measuring routine (step O0.1): the same figures, read the same way, every time.
//   npm run measure                         builds the game into a scratch folder, then every level, standing and after the trip
//   npm run measure -- --levels low         only some levels             --parts stand   only the standing figures (or trip)
//   npm run measure -- --dir <folder>       a game already built         --off voices    with a part left out (src/game/off.ts)
//   npm run measure -- --hops 100           how long the trip is         --json <file>   also writes every figure there
// Standing figures are read one level at a time, with nothing else running, pictures drawn as fast as they can be:
// the frame time is the usual (median) one and that of the slowest twentieth.
// The trip is the route of tools/memory/trip.js: 100 hops of 120 m, each made as soon as the streets there have
// loaded, and back to the start, so that "before" and "after" are read at the same spot. Two trips run at once
// when there is memory to spare: they are read for memory only.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MB, ROOT, atOnce, chrome, memory, serve, settled, sleep } from './lib.mjs';

/** Builds the game into a scratch folder outside the project. */
export function build() {
  const dir = join(tmpdir(), 'tbilisi-measure-game');
  execFileSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', dir, '--emptyOutDir', '--logLevel', 'error'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
  return dir;
}

export const address = (base, level, off = '', more = '') => `${base}?quality=${level}&start=new&t=15&hails=0&rain=0${off ? `&off=${off}` : ''}${more}`;

/**
 * The game's total: the page's process and the browser's graphics process. (On Windows the second holds the graphics
 * card's memory as well, in its private bytes; on a Mac there is one memory for both. An empty page has some 100 MB.)
 */
export const total = (m) => m.page + m.chipProcess;

/** Standing at the start: memory, then ten seconds of frames. */
export async function stand(base, level, { off = '', frames = 10, more = '', keep } = {}) {
  const c = await chrome({ free: frames > 0 });
  try {
    const page = await c.open();
    await page.send('Page.navigate', { url: address(base, level, off, more) });
    const ready = await settled(page, { tiles: !off.split(',').includes('tiles') });
    const m = await memory(c.browser, page);
    let f = null;
    if (frames) {
      await page.run('window.__measure.watch()');
      await sleep(frames * 1000);
      f = await page.run('window.__measure.read()');
    }
    const kept = keep ? await keep(page, c) : undefined;
    return { level, off, ready, memory: m, frames: f, errors: page.errors, kept };
  } finally { await c.close(); }
}

/** The trip and back: memory at the start, after it at the same spot, and the most the game's own count reached. */
export async function trip(base, level, { off = '', hops = 100, wait = 0, keep } = {}) {
  const c = await chrome();
  try {
    const page = await c.open();
    await page.send('Page.navigate', { url: address(base, level, off) });
    await settled(page);
    const before = await memory(c.browser, page), keptBefore = keep ? await keep(page, c) : undefined, from = Date.now();
    const done = await page.run(`(async () => {
      const g = window.game, M = window.__measure, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), home = { x: g.character.position.x, y: -g.character.position.z, h: (g.follow.heading * 180) / Math.PI };
      const length = (s) => { let d = 0; for (let i = 2; i < s.pts.length; i += 2) d += Math.hypot(s.pts[i] - s.pts[i - 2], s.pts[i + 1] - s.pts[i - 1]); return d; };
      const stops = [];
      for (const s of g.world.overview.streets.filter((s) => s.kind === 'drive' && s.name).sort((a, b) => length(b) - length(a)).slice(0, 12)) {
        let since = 1e9;
        for (let i = 0; i + 3 < s.pts.length; i += 2) {
          const dx = s.pts[i + 2] - s.pts[i], dy = s.pts[i + 3] - s.pts[i + 1];
          since += Math.hypot(dx, dy);
          if (since >= 120) { since = 0; if (g.world.groundState(s.pts[i], -s.pts[i + 1]) !== 'none') stops.push([s.pts[i], s.pts[i + 1], (Math.atan2(dx, dy) * 180) / Math.PI]); }
        }
      }
      let peak = 0, peakPage = 0, late = 0;
      const arrive = async (x, y, h) => {
        g.place(x, y, h);
        const t = performance.now();
        // On until the ground is there and the streets round it have stopped arriving, a second at the least.
        for (let was = -1, same = 0; same < 3; ) { await sleep(150); const n = g.world.groundState(x, -y) === 'ready' ? g.world.loadedTiles : -1; same = n === was && n > 0 ? same + 1 : 0; was = n; if (performance.now() - t > 20000) { late++; break; } }
        await sleep(${wait} || Math.max(0, 600 - (performance.now() - t)));
        const k = M.chip(); peak = Math.max(peak, k.textures + k.buffers); peakPage = Math.max(peakPage, performance.memory.usedJSHeapSize);
      };
      for (let i = 0; i < ${hops}; i++) await arrive(...stops[i % stops.length]);
      await arrive(home.x, home.y, home.h);
      return { hops: ${hops}, stops: stops.length, peak, peakPage, late };
    })()`);
    done.seconds = (Date.now() - from) / 1000;
    await settled(page);
    await sleep(3000);
    const after = await memory(c.browser, page), keptAfter = keep ? await keep(page, c) : undefined;
    return { level, off, before, after, trip: done, errors: page.errors, keptBefore, keptAfter };
  } finally { await c.close(); }
}

const arg = (name, usual) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? usual : process.argv[i + 1]; };
const n = (v, w = 7, d = 0) => v.toFixed(d).padStart(w);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const levels = arg('levels', 'high,medium,low').split(','), parts = arg('parts', 'stand,trip').split(','), off = arg('off', ''), hops = Number(arg('hops', 100));
  const site = await serve(arg('dir') ?? build()), out = { at: new Date().toISOString(), off, stand: [], trip: [] };
  try {
    if (parts.includes('stand')) {
      console.log('Standing at the start (MB)\nlevel     total    page  graphics | textures  buffers  card | triangles  draws  frame ms  slow ones');
      for (const level of levels) {
        const r = await stand(site.url, level, { off }), m = r.memory, f = r.frames;
        out.stand.push(r);
        console.log(`${level.padEnd(7)} ${n(MB(total(m)))} ${n(MB(m.page))} ${n(MB(m.chipProcess), 9)} | ${n(MB(m.textures), 8)} ${n(MB(m.buffers), 8)} ${n(m.card ? MB(m.card.own + m.card.lent) : 0, 5)} | ${n(f.triangles, 9)} ${n(f.draws, 6)} ${n(f.median, 9, 1)} ${n(f.slow, 10, 1)}${r.errors.length ? `  ERRORS: ${r.errors[0]}` : ''}`);
      }
    }
    if (parts.includes('trip')) {
      console.log(`\nThe trip of ${hops} hops and back to the start (MB)\nlevel    before   after    more | most on the chip meanwhile  took`);
      const queue = [...levels], work = async () => {
        for (let level; (level = queue.shift()); ) {
          const r = await trip(site.url, level, { off, hops, wait: Number(arg('wait', 0)) }), a = MB(total(r.before)), b = MB(total(r.after));
          out.trip.push(r);
          console.log(`${level.padEnd(7)} ${n(a)} ${n(b)} ${n(b - a)} | ${n(MB(r.trip.peak), 25)}  ${n(r.trip.seconds, 4)} s${r.trip.late ? `  ${r.trip.late} stops did not load in time` : ''}${r.errors.length ? `  ERRORS: ${r.errors[0]}` : ''}`);
        }
      };
      await Promise.all(Array.from({ length: atOnce() }, work));
    }
  } finally { site.close(); }
  if (arg('json')) writeFileSync(arg('json'), JSON.stringify(out, null, 1));
}

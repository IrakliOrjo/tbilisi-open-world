// Runs the traffic and the pedestrians with nobody watching, for ten simulated
// minutes at each named place of a district, and reports what would look wrong
// in the game: cars standing for a long time, cars overlapping, a moving car
// touching a walker. Use it after changing pipeline/lib/nav.ts or the two
// simulations.   node pipeline/check-traffic.ts [minutes] [cars] [people]
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BusService } from '../src/game/buses.ts';
import { Nav } from '../src/game/nav.ts';
import type { NavFile } from '../src/game/nav.ts';
import { PeopleSim, WAIT } from '../src/game/peopleSim.ts';
import { TrafficSim } from '../src/game/trafficSim.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const district = process.env.DISTRICT ?? 'vake', W = resolve(ROOT, 'public/world', district);
const manifest = JSON.parse(readFileSync(resolve(W, 'manifest.json'), 'utf8')) as { nav: { file: string; points: string }; places: { name: string; x: number; y: number }[] };
const buf = readFileSync(resolve(W, manifest.nav.points));
const nav = new Nav(JSON.parse(readFileSync(resolve(W, manifest.nav.file), 'utf8')) as NavFile, new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4));
let seed = 7;
const random = (): number => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const places = manifest.places.map((p): [string, number, number] => [p.name, p.x, p.y]);
const minutes = Number(process.argv[2] ?? 10), CARS = Number(process.argv[3] ?? 45), PEOPLE = Number(process.argv[4] ?? 80);
for (const [name, px, py] of places) {
  const traffic = new TrafficSim(nav, random), people = new PeopleSim(nav, traffic, random), buses = new BusService(nav, traffic, random);
  buses.update(0, px, py, 12, () => true);
  traffic.populate(px, py, CARS, () => true, 4000);
  people.populate(px, py, PEOPLE, 1, () => true, 4000);
  const dt = 1 / 30, frames = minutes * 60 * 30;
  let speedSum = 0, n = 0, stuckFrames = 0, overlaps = 0, nan = 0, maxStuck = 0, hits = 0, waitSum = 0, wn = 0, maxCars = 0, removedStuck = 0, crossed = 0;
  let ms = 0, halts = 0, busFrames = 0, busSpeed = 0, busStuck = 0, redFrames = 0, maxRed = 0;
  const seen = new Set<number>(), lines = new Set<string>();
  // The first few vehicles to stand for two minutes are traced: what each waits for, back to the root of it.
  const traced = new Set<number>(), traces: string[] = [];
  const WHY = ['nothing', 'the car in front', 'a junction', 'a car further on', 'a car joining', 'people crossing', 'the player', 'its bus stop'];
  const worst = new Map<number, number>();
  const whys = new Map<string, number>();
  for (let f = 0; f < frames; f++) {
    const t0 = performance.now();
    const before = traffic.cars.filter((c) => c.stuck > 45).length;
    buses.update(dt, px, py, 12, (x, y) => Math.hypot(x - px, y - py) > 60);
    traffic.populate(px, py, CARS, (x, y) => Math.hypot(x - px, y - py) > 60);
    removedStuck += before - traffic.cars.filter((c) => c.stuck > 45).length;
    people.populate(px, py, PEOPLE, 1, (x, y) => Math.hypot(x - px, y - py) > 40);
    traffic.update(dt);
    people.update(dt);
    ms += performance.now() - t0;
    for (const c of traffic.cars) if (c.arrived) halts++;
    maxCars = Math.max(maxCars, traffic.cars.length);
    if (f % 15) continue;
    for (const c of traffic.cars) {
      if (!Number.isFinite(c.x + c.y + c.z + c.heading + c.v)) nan++;
      speedSum += c.v; n++;
      if (c.stuck > 20) { stuckFrames++; worst.set(c.lane, (worst.get(c.lane) ?? 0) + 1); if (process.env.WHY && c.lane === Number(process.env.WHY)) { const k = `why ${c.why} refused ${c.refused} by ${c.by} s ${c.s.toFixed(0)} route ${c.route.slice(0, 3).join('>')} blocked ${c.blocked} id ${c.id} body ${c.body}`; whys.set(k, (whys.get(k) ?? 0) + 1); } }
      maxStuck = Math.max(maxStuck, c.stuck);
      if (c.held && c.v < 0.25) redFrames++;
      maxRed = Math.max(maxRed, c.redFor);
      if (c.stuck > 120 && !traced.has(c.id) && traces.length < 3) {
        const byId = new Map(traffic.cars.map((q) => [q.id, q])), chain: string[] = [];
        for (let q: typeof c | undefined = c; q && !traced.has(q.id) && chain.length < 8; q = byId.get(q.by)) {
          traced.add(q.id);
          chain.push(`${q.line ? 'bus ' + q.line.ref : 'car'} #${q.id} on lane ${q.lane}${nav.laneJunction[q.lane] >= 0 ? ' (in a junction)' : ''} at ${q.x.toFixed(0)},${q.y.toFixed(0)}, stood ${q.stuck.toFixed(0)} s for ${WHY[q.why]}${q.why === 2 ? ['', ' (no room beyond)', ' (a crossing way is taken)', ' (another has the right)', ' (a red light)'][q.refused] : ''}`);
        }
        traces.push(`at ${(f / 30).toFixed(0)} s: ` + chain.join(' <- '));
      }
      if (c.line) {
        seen.add(c.id); lines.add(c.line.ref); busFrames++; busSpeed += c.v;
        if (c.stuck > 20) busStuck++;
      }
    }
    for (let i = 0; i < traffic.cars.length; i++) for (let j = i + 1; j < traffic.cars.length; j++) {
      const a = traffic.cars[i], b = traffic.cars[j];
      if (Math.hypot(a.x - b.x, a.y - b.y) < 1.7 && Math.abs(a.z - b.z) < 2) overlaps++;
    }
    for (const w of people.walkers) {
      if (!Number.isFinite(w.x + w.y + w.z + w.heading)) nan++;
      if (w.state === WAIT) { waitSum++; }
      wn++;
      if (w.crossing >= 0) crossed++;
      for (const c of traffic.cars) if (c.v > 1.5 && Math.hypot(c.x - w.x, c.y - w.y) < 1.1) hits++;
    }
  }
  for (const [k, v] of [...whys].sort((x, y) => y[1] - x[1]).slice(0, 8)) console.log(`    ${v} × ${k}`);
  const top = [...worst].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([lane, k]) => `${lane}${nav.laneJunction[lane] >= 0 ? 'j' : ''}×${k}`).join(' ');
  console.log(`${name.padEnd(24)} cars ${traffic.cars.length}/${maxCars} mean ${(speedSum / n * 3.6).toFixed(1)} km/h · stuck>20s ${(100 * stuckFrames / n).toFixed(2)}% (max ${maxStuck.toFixed(0)} s, ${removedStuck} removed) · overlaps ${overlaps} · walkers ${people.walkers.length}, waiting ${(100 * waitSum / wn).toFixed(1)}%, crossing ${(100 * crossed / wn).toFixed(1)}% · hits ${hits} · NaN ${nan} · ${(ms / frames).toFixed(3)} ms/frame ${top ? '· worst lanes ' + top : ''}`);
  console.log(`${''.padEnd(24)} lights: cars stood at red ${(100 * redFrames / n).toFixed(1)}% of the time, the longest wait ${maxRed.toFixed(0)} s`);
  for (const t of traces) console.log(`${''.padEnd(24)} stood long: ${t}`);
  console.log(`${''.padEnd(24)} buses: ${seen.size} on ${lines.size} lines, ${(busFrames / (frames / 15)).toFixed(1)} there at a time, mean ${busFrames ? (busSpeed / busFrames * 3.6).toFixed(1) : '–'} km/h, ${halts} halts at stops, stuck>20s ${busFrames ? (100 * busStuck / busFrames).toFixed(2) : '0'}%, ${people.boarded} people got on, ${people.alighted} off`);
}

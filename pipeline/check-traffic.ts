// Runs the traffic and the pedestrians with nobody watching, for ten simulated
// minutes at each named place of a district, and reports what would look wrong
// in the game: cars standing for a long time, cars overlapping, a moving car
// touching a walker. Then it leaves a car in the road at each place and
// watches the others go round it. Use it after changing pipeline/lib/nav.ts or
// the two simulations.   node pipeline/check-traffic.ts [minutes] [cars] [people]
// PANIC=20 fires a shot beside one of the walkers every 20 simulated seconds, so that the people round it run (step 8.4)
// and the drivers near it speed off; the nearest car is struck as well, and if it is standing its driver leaves it in the road (step 8.7).
// CALM=1 with PANIC leaves the drivers out of it, to compare. SHOW=1 lists every overlap, walker hit and miscounted crossing.
// Stray dogs (pets) sit on the walkways as in the game: it reports how often a walker is inside one, and any dog put down
// near a lane, where cars would run through it. DOGS=0 leaves them out.
// FIGHT=60 (step 12.6) puts a fight of three against three in the road on the busiest lane near the place every 60 simulated
// seconds, with fists and with pistols in turn. The cars must stop for anyone standing in it and go round anyone down.
// CHASE=2 (step 13.7) runs a chase through each place: a car that drives from lane to lane at 47 km/h with that many patrol
// cars after it at up to 61 km/h, re-routed to it every second and a half. They are given to the traffic and to the people
// as the game gives real cars. They are not solid here and keep to their routes whatever is in the way, so the check is
// of everybody else: no car of the traffic may overlap another or touch a walker because of them.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BusService } from '../src/game/buses.ts';
import { FIGHTER_ROOM, FightSim, OUT as FIGHTER_OUT } from '../src/game/fightSim.ts';
import { Nav } from '../src/game/nav.ts';
import { Router } from '../src/game/route.ts';
import type { NavFile } from '../src/game/nav.ts';
import { ALIGHT, BOARD, DOWN, PeopleSim, WAIT } from '../src/game/peopleSim.ts';
import { Strays } from '../src/game/strays.ts';
import { BODY_MINIBUS, BODY_MODEL, TrafficSim, addModelBody } from '../src/game/trafficSim.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const district = process.env.DISTRICT ?? 'vake', W = resolve(ROOT, 'public/world', district);
const manifest = JSON.parse(readFileSync(resolve(W, 'manifest.json'), 'utf8')) as { nav: { file: string; points: string }; places: { name: string; x: number; y: number }[] };
const buf = readFileSync(resolve(W, manifest.nav.points));
const nav = new Nav(JSON.parse(readFileSync(resolve(W, manifest.nav.file), 'utf8')) as NavFile, new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4));
let seed = Number(process.env.SEED ?? 7);
const random = (): number => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const places = manifest.places.map((p): [string, number, number] => [p.name, p.x, p.y]);
const PANIC = Number(process.env.PANIC ?? 0), FIGHT = Number(process.env.FIGHT ?? 0), CHASE = Number(process.env.CHASE ?? 0);
const lanePoint = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
/** The busiest lane near (cx, cy) that is not in a junction nor a bus lane, at least `long` metres, and its middle; null if none. */
const busiestNear = (cx: number, cy: number, long: number, beside: boolean): { lane: number; at: number } | null => {
  let lane = -1, score = 0;
  for (let i = 0; i < nav.lanes.count; i++) {
    if (nav.laneJunction[i] >= 0 || nav.laneBus[i] || nav.lanes.length[i] < long || (beside && nav.laneLeft[i] === 0 && nav.laneRight[i] === 0)) continue;
    const p = nav.lanes.at(i, nav.lanes.length[i] / 2, lanePoint), d = Math.hypot(p.x - cx, p.y - cy);
    if (d < 150 && nav.laneWeight[i] / (30 + d) > score) { score = nav.laneWeight[i] / (30 + d); lane = i; }
  }
  return lane < 0 ? null : { lane, at: nav.lanes.length[lane] / 2 };
};
// The cars made from model files go into the traffic as in the game (VEHICLES=0 leaves them out, to compare).
const vehicleList = resolve(ROOT, 'public/vehicles/vehicles.json');
if (process.env.VEHICLES !== '0' && existsSync(vehicleList)) {
  (JSON.parse(readFileSync(vehicleList, 'utf8')) as string[]).forEach((id, k) => {
    const c = JSON.parse(readFileSync(resolve(ROOT, 'public/vehicles', id, 'vehicle.json'), 'utf8')) as { length: number; halfWidth: number; axles: [number, number]; share: number; replaces?: string };
    addModelBody(c.replaces === 'minibus' ? BODY_MINIBUS : BODY_MODEL + k, c.length / 2, c.halfWidth, c.axles[1] - c.axles[0], c.share);
  });
}
const minutes = Number(process.argv[2] ?? 10), CARS = Number(process.argv[3] ?? 45), PEOPLE = Number(process.argv[4] ?? 80), DOGS = Number(process.env.DOGS ?? 12);
for (const [name, px, py] of places) {
  const traffic = new TrafficSim(nav, random), people = new PeopleSim(nav, traffic, random), buses = new BusService(nav, traffic, random), strays = new Strays(nav, random);
  // As in the game (population.ts): people step round the dogs lying still; the dogs cross behind people and chase marshrutkas.
  people.others = strays.still;
  strays.walkers = people.walkers;
  strays.cars = traffic.cars;
  let dogsPut = 0, dogsInRoad = 0, nearestLane = Infinity, intoDogs = 0, intoMoving = 0, dogLooks = 0, movingLooks = 0, dogsHit = 0, dogFrames = 0, dogsMoving = 0;
  const dogsHitBy = new Set<string>(), dogInRoadSince = new Map<number, number>();
  let dogRoadFrames = 0, dogRoadLongest = 0;
  const dogsSeen = new Set<number>();
  // ---- step 12.6: a fight in the road
  const fight = new FightSim(random);
  fight.selfMoving = true;
  fight.onBlow = (x, y) => people.alarm(x, y, 7, 18);
  const ring = FIGHT > 0 ? busiestNear(px, py, 40, false) : null;
  let nextFight = 0, began = 0, longest = 0, waited = 0;
  if (ring) nav.lanes.at(ring.lane, ring.at, lanePoint);
  let fights = 0, fightHits = 0, fightPushes = 0, fightOver = 0, firedBefore = 0, decided = -1;
  // ---- step 13.7: a chase. The first car is the one chased.
  const router = CHASE > 0 ? new Router(nav) : null;
  const chase: { x: number; y: number; heading: number; v: number; way: number[] | null; next: number; plan: number; tx: number; ty: number }[] = [];
  let chaseMetres = 0, chaseNear = 0, chaseFrames = 0;
  if (router) for (let i = 0; i <= CHASE; i++) for (let k = 0; k < 400; k++) {
    const at = nav.randomSpot(true, px, py, 20 + i * 30, 60 + i * 30, random, lanePoint);
    if (!at || nav.laneJunction[at.line] >= 0) continue;
    chase.push({ x: lanePoint.x, y: lanePoint.y, heading: Math.atan2(lanePoint.dx, lanePoint.dy), v: 0, way: null, next: 3, plan: 0, tx: lanePoint.x, ty: lanePoint.y });
    break;
  }
  if (process.env.NOSTEP) people.stepRound = false;
  let through = 0, uprights = 0;
  buses.update(0, px, py, 12, () => true);
  traffic.populate(px, py, CARS, () => true, 4000);
  people.populate(px, py, PEOPLE, 1, () => true, 4000);
  const dt = 1 / 30, frames = minutes * 60 * 30;
  let speedSum = 0, n = 0, stuckFrames = 0, overlaps = 0, nan = 0, maxStuck = 0, hits = 0, waitSum = 0, wn = 0, maxCars = 0, removedStuck = 0, crossed = 0;
  let running = 0, over = 0, fled = 0, drivers = 0, fleeing = 0;
  let miscounts = 0;
  const driversIds = new Set<number>();
  const leaving: { doors: [number, number][]; z: number; fx: number; fy: number; until: number }[] = [];
  // Cars whose drivers have left them (step 8.7): the game makes them real cars, which the traffic goes round. Here they stand for a minute.
  const abandoned: { x: number; y: number; heading: number; reach: number; until: number }[] = [];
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
    if (PANIC > 0 && f > 0 && f % Math.round(PANIC * 30) === 0 && people.walkers.length) {
      // Beside somebody, wherever they are: the middle of the place soon has nobody left to frighten.
      const w = people.walkers[Math.floor(random() * people.walkers.length)];
      people.alarm(w.x + 2, w.y);
      strays.alarm(w.x + 2, w.y);
      // Every other time that walker is hit as well (step 8.5): in the body, so they fall, or in a leg. The cars go
      // round whoever lies in the road; a body is taken away after a minute, as it is in the game once out of sight.
      if (Math.floor(f / Math.round(PANIC * 30)) % 2 === 0) people.hit(w, random() < 0.6 ? 'torso' : 'leg', w.x + 2, w.y);
      if (!process.env.CALM) traffic.alarm(w.x + 2, w.y);
      let car = null, best = process.env.CALM ? 0 : 30;
      for (const c of traffic.cars) { const d = Math.hypot(c.x - w.x - 2, c.y - w.y); if (d < best) { best = d; car = c; } }
      if (car && traffic.struck(car)) fled++;
      else if (car) {
        const sin = Math.sin(car.heading), cos = Math.cos(car.heading), out = car.halfWidth + 0.55;
        traffic.remove(car);
        abandoned.push({ x: car.x, y: car.y, heading: car.heading, reach: car.halfLength - 0.9, until: f + 60 * 30 });
        leaving.push({ doors: [[car.x - cos * out, car.y + sin * out], [car.x + cos * out, car.y - sin * out]], z: car.z, fx: w.x + 2, fy: w.y, until: f + 9 * 30 });
      }
    }
    // (A fight that is due starts once no car is within ten metres of the spot: in the game nobody starts one under a car.)
    if (ring && f >= nextFight && !fight.fighters.some((q) => q.state !== FIGHTER_OUT) && !traffic.cars.some((c) => Math.hypot(c.x - lanePoint.x, c.y - lanePoint.y) < 10 + c.halfLength)) {
      nextFight += Math.round(FIGHT * 30);
      // Three on each side, six metres either way along the lane from its middle, facing each other; every other one with pistols.
      const o = lanePoint, armed = fights % 2 === 1, h = Math.atan2(o.dx, o.dy);
      for (const side of ['foe', 'friend'] as const) for (let k = 0; k < 3; k++) {
        const along = (side === 'foe' ? 6 : -6) + (k - 1) * 0.8, across = (k - 1) * 1.4;
        const q = fight.add(side, o.x + o.dx * along + o.dy * across, o.y + o.dy * along - o.dx * across, o.z, side === 'foe' ? h + Math.PI : h);
        q.armed = armed;
      }
      fights++;
      decided = -1;
      began = f;
    }
    if (ring) {
      fight.update(dt);
      // Their shots are heard, as the player's are.
      if (fight.fired > firedBefore) {
        const shooter = fight.fighters.find((q) => q.firedNow) ?? fight.fighters[0];
        for (const q of fight.fighters) q.firedNow = false;
        people.alarm(shooter.x, shooter.y);
        strays.alarm(shooter.x, shooter.y);
        if (!process.env.CALM) traffic.alarm(shooter.x, shooter.y);
        firedBefore = fight.fired;
      }
      // A car that runs into someone in the fight, as in the game. (Every one of these is a fault of the traffic.)
      for (const q of fight.fighters) {
        if (q.state === FIGHTER_OUT) continue;
        for (const c of traffic.cars) {
          if (c.v < 1 || Math.abs(c.x - q.x) > 9 || Math.abs(c.y - q.y) > 9) continue;
          const ox = q.x - c.x, oy = q.y - c.y, sin = Math.sin(c.heading), cos = Math.cos(c.heading);
          if (Math.abs(ox * sin + oy * cos) < c.halfLength + 0.5 && Math.abs(ox * cos - oy * sin) < c.halfWidth + 0.5) {
            if (fight.car(q, c.v, sin, cos, null)) { if (c.v >= 3) fightHits++; else fightPushes++; if (process.env.SHOW) console.log(`    fighter #${q.id} (${q.side}, state ${q.state}) hit at ${(f / 30).toFixed(0)} s by car #${c.id} on lane ${c.lane} at ${c.v.toFixed(1)} m/s, held by '${WHY[c.why]}'`); }
            break;
          }
        }
      }
      // Once one side is all down the others walk off (here: are gone ten seconds later); those down are taken away after a minute.
      const up = fight.fighters.filter((q) => q.state !== FIGHTER_OUT);
      if (decided < 0 && fight.fighters.length && (!up.some((q) => q.side === 'foe') || !up.some((q) => q.side === 'friend'))) { decided = f; longest = Math.max(longest, (f - began) / 30); }
      if (decided < 0 && up.length) longest = Math.max(longest, (f - began) / 30);
      if (f >= nextFight && !up.length) waited++;
      for (const q of [...fight.fighters]) if ((q.state === FIGHTER_OUT && q.since > 60) || (decided >= 0 && f - decided > 10 * 30 && q.state !== FIGHTER_OUT)) fight.remove(q);
    }
    if (PANIC > 0 || ring || chase.length) {
      for (let i = people.walkers.length - 1; i >= 0; i--) if (people.walkers[i].state === DOWN && people.walkers[i].since > 60) people.remove(people.walkers[i]);
      traffic.obstacles = people.walkers.filter((w) => w.state === DOWN || people.inRoad(w)).map((w) => ({ x: w.x, y: w.y, r: 0.7, vx: 0, vy: 0, brief: w.state !== DOWN }));
      // As in the game (population.ts): they wait for anyone standing in a fight, and go round anyone down.
      for (const q of fight.fighters) traffic.obstacles.push(q.state === FIGHTER_OUT ? { x: q.x, y: q.y, r: 0.7, vx: 0, vy: 0 } : { x: q.x, y: q.y, r: FIGHTER_ROOM, vx: 0, vy: 0, brief: true });
      while (abandoned.length && abandoned[0].until < f) abandoned.shift();
      // Each driver gets out as soon as nothing is driving past the door, as in the game; after nine seconds they are given up on.
      for (let i = leaving.length - 1; i >= 0; i--) {
        const l = leaving[i], who = people.driver(l.doors, l.z, l.fx, l.fy, true);
        if (who) { drivers++; driversIds.add(who.id); }
        if (who || l.until < f) leaving.splice(i, 1);
      }
      for (const a of abandoned) for (let k = -1; k <= 1; k++) traffic.obstacles.push({ x: a.x + Math.sin(a.heading) * a.reach * k, y: a.y + Math.cos(a.heading) * a.reach * k, r: 1, vx: 0, vy: 0 });
    }
    if (router && chase.length) {
      const lead = chase[0], hazards = [];
      for (let i = 0; i < chase.length; i++) {
        const c = chase[i], toLead = Math.hypot(lead.x - c.x, lead.y - c.y);
        if (i === 0) {
          // On to another lane within 260 m of the place, when this one is reached or cannot be.
          if (!c.way || Math.hypot(c.tx - c.x, c.ty - c.y) < 25 || c.next >= c.way.length - 3) for (let k = 0; k < 60; k++) {
            if (!nav.randomSpot(true, px, py, 60, 260, random, lanePoint)) continue;
            const way = router.find(c.x, c.y, lanePoint.x, lanePoint.y, true, c.heading)?.pts ?? null;
            if (!way || way.length < 9) continue;
            c.way = way; c.next = 3; c.tx = lanePoint.x; c.ty = lanePoint.y;
            break;
          }
        } else if (--c.plan <= 0 || !c.way) {
          c.plan = 45;
          c.way = router.find(c.x, c.y, lead.x, lead.y, true, c.heading)?.pts ?? null;
          c.next = 3;
        }
        // The chased car at 13 m/s; those after it at 17, and no nearer than ten metres behind.
        c.v = i === 0 ? 13 : toLead < 10 ? 0 : Math.min(17, 13 + (toLead - 10));
        let go = c.v * dt;
        const way = c.way;
        while (way && go > 0 && c.next <= way.length - 3) {
          const dx = way[c.next] - c.x, dy = way[c.next + 1] - c.y, d = Math.hypot(dx, dy);
          if (d > 1e-3) c.heading = Math.atan2(dx, dy);
          if (d <= go) { c.x = way[c.next]; c.y = way[c.next + 1]; go -= d; c.next += 3; } else { c.x += (dx / d) * go; c.y += (dy / d) * go; go = 0; }
        }
        if (go > 0) c.v = 0;
        const sin = Math.sin(c.heading), cos = Math.cos(c.heading);
        // As the game gives a real car (population.ts): three discs along its length to the traffic, a box to the people.
        for (let k = -1; k <= 1; k++) traffic.obstacles.push({ x: c.x + sin * 1.6 * k, y: c.y + cos * 1.6 * k, r: 1, vx: sin * c.v, vy: cos * c.v });
        if (c.v > 1.5) hazards.push({ x: c.x, y: c.y, heading: c.heading, speed: c.v, halfLength: 2.25, halfWidth: 0.9, others: i > 0 });
        if (i === 0) chaseMetres += c.v * dt; else { chaseFrames++; if (toLead < 30) chaseNear++; }
      }
      people.hazards = hazards;
      strays.dangers = hazards;
    }
    // As in the game: nobody drives round something over the people a bus has let off on an island.
    traffic.bystanders = people.walkers.filter((w) => w.state === ALIGHT || w.state === BOARD).map((w) => ({ x: w.x, y: w.y, r: 0.6, vx: 0, vy: 0 }));
    traffic.crossers = people.inTheRoad();
    // Step 14.2: a dog crossing behind somebody is stopped for as they are.
    if (!(PANIC > 0 || ring || chase.length)) traffic.obstacles = [];
    const dogsOut = strays.inTheRoad();
    for (const o of dogsOut) { traffic.obstacles.push(o); traffic.crossers.push(o); }
    // How long each dog is out in the road at a stretch: only then can it hold a car up.
    dogRoadFrames += dogsOut.length;
    for (const d of strays.dogs) {
      const out = dogsOut.some((o) => o.x === d.x && o.y === d.y);
      if (!out) dogInRoadSince.delete(d.id);
      else { if (!dogInRoadSince.has(d.id)) dogInRoadSince.set(d.id, f); dogRoadLongest = Math.max(dogRoadLongest, (f - dogInRoadSince.get(d.id)!) / 30); }
    }
    strays.populate(px, py, DOGS, (x, y) => Math.hypot(x - px, y - py) > 40);
    strays.update(dt);
    traffic.update(dt);
    people.update(dt);
    ms += performance.now() - t0;
    for (const d of strays.dogs) if (!dogsSeen.has(d.id)) {
      dogsSeen.add(d.id);
      dogsPut++;
      const lane = nav.fromLanes(d.x, d.y, d.z, 50);
      nearestLane = Math.min(nearestLane, lane);
      // Half a lane is about 1.6 m, and a car's side mirror reaches a little past it.
      if (lane < 2.2) { dogsInRoad++; if (process.env.SHOW) console.log(`    dog #${d.id} put down ${lane.toFixed(1)} m from the middle of a lane, at ${d.x.toFixed(0)}, ${d.y.toFixed(0)}`); }
    }
    // Step 14.2: no car of the traffic may touch a dog (one about 0.3 m across).
    for (const d of strays.dogs) {
      dogFrames++;
      if (d.speed > 0.3) dogsMoving++;
      for (const c of traffic.cars) {
        if (c.v < 0.5 || Math.abs(c.x - d.x) > 6 || Math.abs(c.y - d.y) > 6) continue;
        const ox = d.x - c.x, oy = d.y - c.y, sin = Math.sin(c.heading), cos = Math.cos(c.heading);
        if (Math.abs(ox * sin + oy * cos) < c.halfLength + 0.15 && Math.abs(ox * cos - oy * sin) < c.halfWidth + 0.15 && !dogsHitBy.has(`${c.id}:${d.id}`)) {
          dogsHitBy.add(`${c.id}:${d.id}`);
          dogsHit++;
          if (process.env.SHOW) console.log(`    dog #${d.id} (state ${d.state}, on walkway ${d.path} kind ${d.path >= 0 ? nav.pathKind[d.path] : -1}${d.lead ? ', following' : ''}) touched by car #${c.id} at ${c.v.toFixed(1)} m/s, ${(f / 30).toFixed(0)} s, at ${d.x.toFixed(0)}, ${d.y.toFixed(0)}`);
        }
      }
    }
    for (const c of traffic.cars) if (c.arrived) halts++;
    maxCars = Math.max(maxCars, traffic.cars.length);
    if (f % 15) continue;
    for (const c of traffic.cars) {
      if (!Number.isFinite(c.x + c.y + c.z + c.heading + c.v)) nan++;
      speedSum += c.v; n++;
      if (c.flee > 0) fleeing++;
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
      if (Math.hypot(a.x - b.x, a.y - b.y) < 1.7 && Math.abs(a.z - b.z) < 2) {
        overlaps++;
        if (process.env.SHOW) for (const q of [a, b]) console.log(`    overlap f ${f} #${q.id} body ${q.body}${q.line ? ' bus' : ''} lane ${q.lane}${nav.laneJunction[q.lane] >= 0 ? 'j' : ''} s ${q.s.toFixed(1)}/${nav.lanes.length[q.lane].toFixed(0)} v ${q.v.toFixed(1)} why ${q.why} by ${q.by} going round ${q.passLane >= 0} hurrying ${q.flee > 0} route ${q.route.slice(0, 2).join('>')}`);
      }
    }
    // The count of people on each crossing, which the cars go by, must agree with where the walkers say they are.
    {
      const on = new Uint8Array(traffic.crossingBusy.length), waiting = new Uint8Array(traffic.crossingBusy.length);
      for (const w of people.walkers) { if (w.crossing >= 0) on[w.crossing]++; if (w.waitingAt >= 0) waiting[w.waitingAt]++; }
      for (let c = 0; c < on.length; c++) if (on[c] !== traffic.crossingBusy[c] || waiting[c] !== traffic.crossingWaiting[c]) { miscounts++; if (process.env.SHOW && miscounts < 4) console.log(`    miscount f ${f} crossing ${c}: walkers on it ${on[c]}, counted ${traffic.crossingBusy[c]}; waiting ${waiting[c]}, counted ${traffic.crossingWaiting[c]}`); }
    }
    if (process.env.SHOW && people.lastKnocked) {
      const k = people.lastKnocked, w = k.who;
      people.lastKnocked = null;
      const c = traffic.cars.reduce((a, b) => (Math.hypot(a.x - w.x, a.y - w.y) < Math.hypot(b.x - w.x, b.y - w.y) ? a : b));
      console.log(`    knocked at ${(f / 30).toFixed(0)} s: walker #${w.id} (was in state ${k.state}${driversIds.has(w.id) ? ', a driver who left a car' : ''}) ${Math.hypot(w.pushX, w.pushY).toFixed(1)} m off walkway ${w.path} (kind ${nav.pathKind[w.path]}, ${w.s.toFixed(1)} of ${nav.paths.length[w.path].toFixed(1)} m along, crossing ${nav.pathCrossing[w.path]}, signal ${nav.pathCrossing[w.path] >= 0 ? nav.crossingSignal[nav.pathCrossing[w.path]] : -1}); car #${c.id}${c.line ? ' (bus)' : ''} on lane ${c.lane}${nav.laneJunction[c.lane] >= 0 ? 'j' : ''} at ${k.speed.toFixed(1)} m/s, held by '${WHY[c.why]}'${c.flee > 0 ? ', hurrying' : ''}${c.passLane >= 0 ? `, going round something ${c.passSide.toFixed(1)} m aside` : ''}`);
    }
    // Step 8.10: how often is somebody on their feet inside somebody else (closer than 0.35 m)? People at a bus stop are left out.
    if (f % 15 === 0) for (const w of people.walkers) {
      if (w.state === DOWN || w.stop >= 0 || w.state === BOARD || w.state === ALIGHT) continue;
      uprights++;
      for (const o of people.walkers) if (o !== w && o.state !== DOWN && o.stop < 0 && Math.abs(o.x - w.x) < 0.35 && Math.abs(o.y - w.y) < 0.35 && Math.hypot(o.x - w.x, o.y - w.y) < 0.35) { through++; break; }
      // A sitting dog is about 0.3 m across: a walker's middle nearer than 0.35 m to it is walking through it. (Those
      // still are stepped round; those on the move are counted apart.)
      dogLooks++;
      for (const d of strays.still) if (Math.abs(d.z - w.z) < 1.5 && Math.hypot(d.x - w.x, d.y - w.y) < 0.35) { intoDogs++; break; }
      movingLooks++;
      for (const d of strays.dogs) if (d.speed > 0.3 && Math.abs(d.z - w.z) < 1.5 && Math.hypot(d.x - w.x, d.y - w.y) < 0.35) { intoMoving++; break; }
    }
    for (const q of fight.fighters) {
      if (!Number.isFinite(q.x + q.y + q.health)) nan++;
      if (q.state === FIGHTER_OUT) for (const c of traffic.cars) if (c.v > 0.5 && Math.hypot(c.x - q.x, c.y - q.y) < 1.1) fightOver++;
    }
    for (const w of people.walkers) {
      if (!Number.isFinite(w.x + w.y + w.z + w.heading)) nan++;
      if (w.fear > 0) running++;
      if (w.state === WAIT) { waitSum++; }
      wn++;
      if (w.crossing >= 0) crossed++;
      if (w.state === DOWN) { for (const c of traffic.cars) if (c.v > 0.5 && Math.hypot(c.x - w.x, c.y - w.y) < 1.1) over++; continue; }
      for (const c of traffic.cars) if (c.v > 1.5 && Math.hypot(c.x - w.x, c.y - w.y) < 1.1) {
        hits++;
        if (process.env.SHOW) console.log(`    hit at ${(f / 30).toFixed(0)} s: walker #${w.id} (state ${w.state}${driversIds.has(w.id) ? ', a driver who left a car' : ''}${w.fear > 0 ? ', running' : ''}) ${Math.hypot(w.pushX, w.pushY).toFixed(1)} m off walkway ${w.path} (kind ${nav.pathKind[w.path]}, ${w.s.toFixed(1)} of ${nav.paths.length[w.path].toFixed(1)} m along)${w.crossing >= 0 ? `, counted on crossing ${w.crossing}` : ''}; car #${c.id} on lane ${c.lane} at ${c.v.toFixed(1)} m/s, held by '${WHY[c.why]}'${c.flee > 0 ? ', hurrying' : ''}${c.passLane >= 0 ? `, going round something ${c.passSide.toFixed(1)} m aside` : ''}; nearest car left in the road ${Math.min(999, ...abandoned.map((a) => Math.hypot(a.x - c.x, a.y - c.y))).toFixed(0)} m`);
      }
    }
  }
  for (const [k, v] of [...whys].sort((x, y) => y[1] - x[1]).slice(0, 8)) console.log(`    ${v} × ${k}`);
  const top = [...worst].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([lane, k]) => `${lane}${nav.laneJunction[lane] >= 0 ? 'j' : ''}×${k}`).join(' ');
  console.log(`${name.padEnd(24)} cars ${traffic.cars.length}/${maxCars} mean ${(speedSum / n * 3.6).toFixed(1)} km/h · stuck>20s ${(100 * stuckFrames / n).toFixed(2)}% (max ${maxStuck.toFixed(0)} s, ${removedStuck} removed) · overlaps ${overlaps} · walkers ${people.walkers.length}, waiting ${(100 * waitSum / wn).toFixed(1)}%, crossing ${(100 * crossed / wn).toFixed(1)}% · hits ${hits} · crossing miscounts ${miscounts} · NaN ${nan} · ${(ms / frames).toFixed(3)} ms/frame ${top ? '· worst lanes ' + top : ''}`);
  console.log(`${''.padEnd(24)} going round: ${traffic.roundBus} times round a bus at its stop, ${traffic.roundOther} round something else`);
  console.log(`${''.padEnd(24)} lights: cars stood at red ${(100 * redFrames / n).toFixed(1)}% of the time, the longest wait ${maxRed.toFixed(0)} s`);
  // Step 8.8: a walker a traffic car runs into is pushed aside or knocked down. Every one of these is a fault of the traffic.
  console.log(`${''.padEnd(24)} walkers inside one another ${(100 * through / Math.max(1, uprights)).toFixed(2)}% of the time${people.stepRound ? '' : ' (stepping round switched off)'}`);
  if (DOGS > 0) console.log(`${''.padEnd(24)} dogs: ${dogsPut} put down, ${strays.dogs.length} at the end · in the road ${dogsInRoad} (nearest ${nearestLane.toFixed(1)} m from a lane's middle) · walkers inside a dog lying still ${(100 * intoDogs / Math.max(1, dogLooks)).toFixed(2)}%, one on the move ${(100 * intoMoving / Math.max(1, movingLooks)).toFixed(2)}% of the time · on the move ${(100 * dogsMoving / Math.max(1, dogFrames)).toFixed(0)}% · crossed behind someone ${strays.crossed} (finished alone ${strays.crossedAlone}), gave up at a kerb ${strays.gaveUp} · out in the road ${(dogRoadFrames / 30).toFixed(0)} s in all, the longest ${dogRoadLongest.toFixed(1)} s at once · marshrutkas chased ${strays.chased} · touched by a car ${dogsHit} · frightened ${strays.frightened}, gone after it ${strays.left}`);
  if (people.knocked > 0) console.log(`${''.padEnd(24)} knocked down by traffic cars: ${people.knocked}, of whom ${people.killed} did not get up`);
  if (chase.length) console.log(`${''.padEnd(24)} chase: ${chase.length - 1} patrol cars after one car for ${(chaseMetres / 1000).toFixed(1)} km, within 30 m of it ${(100 * chaseNear / Math.max(1, chaseFrames)).toFixed(0)}% of the time; people the chase cars knocked down ${people.knocked}, of whom ${people.killed} did not get up`);
  if (PANIC > 0) console.log(`${''.padEnd(24)} fright: a shot every ${PANIC} s; ${people.frightened} people set running, ${(100 * running / Math.max(1, wn)).toFixed(1)}% of walkers running at any time; ${people.fallen} fell, cars drove over a body ${over} times`);
  if (PANIC > 0) console.log(`${''.padEnd(24)} drivers: ${fled} cars struck on the move sped off (${(100 * fleeing / Math.max(1, n)).toFixed(1)}% of cars hurrying at any time); ${drivers} left their cars standing in the road and ran`);
  if (ring) console.log(`${''.padEnd(24)} fight in the road (lane ${ring.lane}): ${fights} fights, ${fight.thrown} punches thrown, ${fight.landed} landed, ${fight.fired} shots, ${fight.downed} fighters down · cars ran into someone standing in a fight ${fightHits} times (and crept into one, pushing him aside, ${fightPushes} times), drove over someone down ${fightOver} times · the longest fight ${longest.toFixed(0)} s; a fight that was due waited ${(waited / 30).toFixed(0)} s in all for the cars to clear the spot`);
  for (const t of traces) console.log(`${''.padEnd(24)} stood long: ${t}`);
  console.log(`${''.padEnd(24)} buses: ${seen.size} on ${lines.size} lines, ${(busFrames / (frames / 15)).toFixed(1)} there at a time, mean ${busFrames ? (busSpeed / busFrames * 3.6).toFixed(1) : '–'} km/h, ${halts} halts at stops, stuck>20s ${busFrames ? (100 * busStuck / busFrames).toFixed(2) : '0'}%, ${people.boarded} people got on, ${people.alighted} off`);
}

// ---- a car left in the road (step 7.6): at each place, on the busiest lane that has another beside it, for three
// simulated minutes. The others should go round it without touching it or each other.
type Box = [number, number][];
const boxOf = (c: { x: number; y: number; heading: number; halfLength: number; halfWidth: number }): Box => {
  const s = Math.sin(c.heading), k = Math.cos(c.heading);
  return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]): [number, number] => [c.x + s * c.halfLength * a + k * c.halfWidth * b, c.y + k * c.halfLength * a - s * c.halfWidth * b]);
};
/** Do two boxes overlap? (Each is tried against the edges of both.) */
const overlap = (A: Box, B: Box): boolean => {
  for (const P of [A, B]) for (let i = 0; i < 4; i++) {
    const nx = -(P[(i + 1) % 4][1] - P[i][1]), ny = P[(i + 1) % 4][0] - P[i][0];
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const p of A) { const d = p[0] * nx + p[1] * ny; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
    for (const p of B) { const d = p[0] * nx + p[1] * ny; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
    if (a1 < b0 + 0.02 || b1 < a0 + 0.02) return false;
  }
  return true;
};
const spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
for (const [name, cx, cy] of places) {
  if (FIGHT > 0 || CHASE > 0) break;
  const busiest = busiestNear(cx, cy, 70, true);
  if (!busiest) continue;
  seed = 11;
  const { lane, at } = busiest, o = { ...nav.lanes.at(lane, at, spot) }, px = o.x, py = o.y;
  const traffic = new TrafficSim(nav, random), people = new PeopleSim(nav, traffic, random), buses = new BusService(nav, traffic, random);
  // The game gives a car as three discs along its length.
  traffic.obstacles = [-1, 0, 1].map((k) => ({ x: o.x + o.dx * 1.6 * k, y: o.y + o.dy * 1.6 * k, r: 1, vx: 0, vy: 0 }));
  const left = boxOf({ x: o.x, y: o.y, heading: Math.atan2(o.dx, o.dy), halfLength: 2.25, halfWidth: 0.9 });
  traffic.populate(px, py, CARS, () => true, 4000);
  people.populate(px, py, 60, 1, () => true, 4000);
  const dt = 1 / 30, was = new Map<number, number>();
  let past = 0, longest = 0, touched = 0, scraped = 0;
  for (let f = 0; f < 3 * 60 * 30; f++) {
    buses.update(dt, px, py, 12, (x, y) => Math.hypot(x - px, y - py) > 60);
    traffic.populate(px, py, CARS, (x, y) => Math.hypot(x - px, y - py) > 60);
    people.populate(px, py, 60, 1, (x, y) => Math.hypot(x - px, y - py) > 40);
    traffic.bystanders = people.walkers.filter((w) => w.state === ALIGHT || w.state === BOARD).map((w) => ({ x: w.x, y: w.y, r: 0.6, vx: 0, vy: 0 }));
    traffic.crossers = people.inTheRoad();
    traffic.update(dt);
    people.update(dt);
    for (const c of traffic.cars) {
      if (c.lane !== lane) continue;
      const before = was.get(c.id);
      if (before !== undefined && before < at && c.s >= at) past++;
      was.set(c.id, c.s);
      if (c.s < at) longest = Math.max(longest, c.stuck);
    }
    if (f % 3) continue;
    const boxes = traffic.cars.map(boxOf);
    for (let i = 0; i < traffic.cars.length; i++) {
      const a = traffic.cars[i];
      if (Math.hypot(a.x - px, a.y - py) < 12 && overlap(boxes[i], left)) touched++;
      for (let j = i + 1; j < traffic.cars.length; j++) {
        const b = traffic.cars[j];
        if ((a.passLane < 0 && b.passLane < 0) || Math.abs(a.z - b.z) > 2 || Math.hypot(a.x - b.x, a.y - b.y) > a.halfLength + b.halfLength + 1) continue;
        if (overlap(boxes[i], boxes[j])) scraped++;
      }
    }
  }
  console.log(`${name.padEnd(24)} a car left in the road (lane ${lane}, ${nav.laneLeft[lane] === 2 ? 'oncoming traffic beside it' : 'a lane the same way beside it'}): ${past} cars got past, ` +
    `the longest wait behind it ${longest.toFixed(0)} s, touched it ${touched} times, touched each other going round ${scraped} times`);
}

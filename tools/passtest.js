// Untracked test helper: drive the taxi past a car without touching it and write down whether the game called it a crash.
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const corners = (x, z, h, hl, hw) => { const s = Math.sin(h), c = Math.cos(h); return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [x + s * hl * a + c * hw * b, z - c * hl * a + s * hw * b]); };
const gap = (px, pz, cx, cz, h, hw, hl) => { const dx = px - cx, dz = pz - cz, s = Math.sin(h), c = Math.cos(h); return Math.hypot(Math.max(0, Math.abs(dx * s - dz * c) - hl), Math.max(0, Math.abs(dx * c + dz * s) - hw)); };

/**
 * what: 'oncoming' (meet a moving car head on, one lane over), 'overtake' (pass it from behind), 'parked'.
 * side: how far the taxi's middle is from the other car's middle, across, m. kmh: the taxi's speed (for overtake: over the car's).
 */
export async function pass(what = 'oncoming', kmh = 50, side = 3, seconds = 4, straight = null) {
  const g = window.game, P = g.population, D = g.driving, taxi = D.car, o = taxi.object.position;
  g.health && (g.health.value = 100);
  let c = null, live = null;
  if (what === 'parked') {
    const p = g.world.life.cars.nearest(o.x, o.z, 120);
    if (!p) return { error: 'no parked car' };
    c = { x: p.x, y: p.y, heading: p.heading, halfLength: 2.2, halfWidth: 0.9, v: 0 };
  } else {
    let bd = 1e9;
    for (const k of P.traffic.cars) { if (k.line || k.v < 4 || (straight !== null && Math.cos(k.heading - (straight * Math.PI) / 180) ** 2 < 0.997)) continue; const d = Math.hypot(k.x - o.x, k.y + o.z); if (d < bd && d > 15 && d < 150) { bd = d; live = k; } }
    if (!live) return { error: 'no moving traffic car near' };
    c = live;
  }
  const sin = Math.sin(c.heading), cos = Math.cos(c.heading), v = kmh / 3.6;
  const lead = what === 'oncoming' ? 30 : -(what === 'parked' ? 22 : 16), dir = what === 'oncoming' ? -1 : 1;
  const x = c.x + sin * lead - cos * side, y = c.y + cos * lead + sin * side, speed = what === 'overtake' ? c.v + v : v;
  const heading = what === 'oncoming' ? c.heading + Math.PI : c.heading;
  D.place(x, g.world.heightAt(x, -y) + 0.35, -y, heading);
  await sleep(0.05);
  const made = P.madeReal, shoved = P.shoved, left0 = D.left.length, cond0 = taxi.condition, paid0 = g.damages ? g.damages.paid : 0, t0 = performance.now();
  let least = 1e9, passed = false, knock = null, rel = null, target = false;
  while (performance.now() - t0 < seconds * 1000) {
    // Held at speed and straight, as a driver holding the lane would.
    if (!passed) { taxi.body.setLinvel({ x: sin * speed * dir, y: taxi.body.linvel().y, z: -cos * speed * dir }, true); taxi.body.setAngvel({ x: 0, y: 0, z: 0 }, true); }
    await new Promise((r) => requestAnimationFrame(r));
    const q = live && live.alive ? live : c, h = taxi.heading;
    if (live && !live.alive) { if (!passed) { knock = cond0 - taxi.condition; target = true; } passed = true; continue; }
    if (!passed) { const qs = Math.sin(q.heading), qc = Math.cos(q.heading), dx = o.x - q.x, dy = -o.z - q.y; rel = { along: +(dx * qs + dy * qc).toFixed(2), across: +(dx * qc - dy * qs).toFixed(2), turn: +((((h - q.heading) * 180) / Math.PI) % 360).toFixed(0) }; }
    let apart = 1e9;
    for (const [cx, cz] of corners(q.x, -q.y, q.heading, q.halfLength, q.halfWidth)) apart = Math.min(apart, gap(cx, cz, o.x, o.z, h, taxi.shape.halfWidth, taxi.shape.halfLength));
    for (const [cx, cz] of corners(o.x, o.z, h, taxi.shape.halfLength, taxi.shape.halfWidth)) apart = Math.min(apart, gap(cx, cz, q.x, -q.y, q.heading, q.halfWidth, q.halfLength));
    least = Math.min(least, apart);
    // Past it: let go.
    if (!passed && (o.x - q.x) * sin * dir + (-o.z - q.y) * cos * dir > 8) { passed = true; knock = cond0 - taxi.condition; }
  }
  return { what, kmh, side, carKmh: +(c.v * 3.6).toFixed(0), nearest: +least.toFixed(2), calledACrash: P.madeReal - made + (P.shoved - shoved), madeReal: P.madeReal - made, shoved: P.shoved - shoved,
    targetCalled: target, last: rel, paid: g.damages ? g.damages.paid - paid0 : undefined, passed };
}

/**
 * Drives the taxi along a lane at a steady speed, as a careful driver would, and counts what the game called a crash
 * against what really knocked the taxi. Cars ahead in the same lane are taken away first, so nothing is run into.
 */
export async function cruise(lane = 648, kmh = 45, from = 8) {
  const g = window.game, P = g.population, D = g.driving, taxi = D.car, o = taxi.object.position, L = g.world.nav.lanes, v = kmh / 3.6;
  const spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 }, length = L.length[lane];
  for (const c of D.left.slice()) D.discard(c);
  for (const c of P.traffic.cars.slice()) if (c.lane === lane || c.route[0] === lane) P.traffic.remove(c);
  L.at(lane, from, spot);
  D.place(spot.x, g.world.heightAt(spot.x, -spot.y) + 0.35, -spot.y, Math.atan2(spot.dx, spot.dy));
  await sleep(0.4);
  const made = P.madeReal, shoved = P.shoved, t0 = performance.now(), near = new Map();
  let s = from, knocks = 0, armed = false, honks = 0;
  const was = taxi.onDamage, ram = P.onRam;
  taxi.onDamage = (a, cause) => { was?.(a, cause); if (armed && cause === 'crash') knocks++; };
  const calls = [];
  P.onRam = (car, parked) => {
    ram?.(car, parked); if (!parked) honks++;
    const q = car.object.position, h = taxi.heading, dx = q.x - o.x, dz = q.z - o.z, lv = car.body.linvel(), tv = taxi.body.linvel();
    calls.push({ parked, s: +s.toFixed(0), ahead: +(dx * Math.sin(h) - dz * Math.cos(h)).toFixed(2), right: +(dx * Math.cos(h) + dz * Math.sin(h)).toFixed(2), turn: +((((car.heading - h) * 180) / Math.PI) % 360).toFixed(0), carKmh: +(Math.hypot(lv.x, lv.z) * 3.6).toFixed(0), taxiKmh: +(Math.hypot(tv.x, tv.z) * 3.6).toFixed(0), movers: D.left.filter((v) => v.moving).length });
  };
  while (s < length - 6 && performance.now() - t0 < 60000) {
    // Where the taxi is along the lane: the nearest of a few points about where it was.
    let best = 1e9, at = s;
    for (let k = -2; k <= 6; k += 0.25) { L.at(lane, s + k, spot); const d = Math.hypot(spot.x - o.x, spot.y + o.z); if (d < best) { best = d; at = s + k; } }
    s = at;
    L.at(lane, s + 4, spot);
    const ax = spot.x - o.x, ay = spot.y + o.z, far = Math.hypot(ax, ay) || 1, heading = Math.atan2(ax, ay);
    taxi.body.setLinvel({ x: (ax / far) * v, y: taxi.body.linvel().y, z: (-ay / far) * v }, true);
    taxi.body.setRotation({ x: 0, y: Math.sin(-heading / 2), z: 0, w: Math.cos(-heading / 2) }, true);
    taxi.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    if (performance.now() - t0 > 600) armed = true;
    await new Promise((r) => requestAnimationFrame(r));
    const h = taxi.heading;
    for (const c of P.traffic.cars) {
      if (Math.abs(c.x - o.x) > 14 || Math.abs(c.y + o.z) > 14) continue;
      let apart = 1e9;
      for (const [cx, cz] of corners(c.x, -c.y, c.heading, c.halfLength, c.halfWidth)) apart = Math.min(apart, gap(cx, cz, o.x, o.z, h, taxi.shape.halfWidth, taxi.shape.halfLength));
      for (const [cx, cz] of corners(o.x, o.z, h, taxi.shape.halfLength, taxi.shape.halfWidth)) apart = Math.min(apart, gap(cx, cz, c.x, -c.y, c.heading, c.halfWidth, c.halfLength));
      const oncoming = Math.cos(c.heading - h) < -0.7;
      const was = near.get(c);
      if (!was || apart < was.apart) near.set(c, { apart, oncoming });
    }
  }
  taxi.onDamage = was; P.onRam = ram;
  const close = [...near.values()].filter((n) => n.apart < 3), parked = g.world.life.cars;
  return { lane, kmh, metres: +(s - from).toFixed(0), seconds: +((performance.now() - t0) / 1000).toFixed(1),
    carsPassedWithin3m: close.length, oncomingAmongThem: close.filter((n) => n.oncoming).length, closest: close.length ? +Math.min(...close.map((n) => n.apart)).toFixed(2) : null,
    calledACrash: P.madeReal - made + (P.shoved - shoved), traffic: P.madeReal - made, parked: P.shoved - shoved, honks, realKnocks: knocks, calls };
}

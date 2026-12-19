// Untracked test helper: ram the taxi into a car of the traffic or a parked car and write down what happens.
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
export async function ram(kmh, what = 'traffic', gapM = 8, seconds = 6) {
  const g = window.game, P = g.population, D = g.driving, taxi = D.car, o = taxi.object.position;
  g.health && (g.health.value = 100);
  let c = null, cv = 0;
  if (what === 'traffic') {
    let bd = 1e9;
    for (const k of P.traffic.cars) { if (k.line) continue; const d = Math.hypot(k.x - o.x, k.y + o.z); if (d < bd && d > 12 && d < 150) { bd = d; c = k; } }
    if (!c) return { error: 'no traffic car near' };
    cv = c.v;
  } else {
    const p = g.world.life.cars.nearest(o.x, o.z, 80);
    if (!p) return { error: 'no parked car' };
    c = { x: p.x, y: p.y, heading: p.heading, halfLength: 2.2, body: p.body };
  }
  const sin = Math.sin(c.heading), cos = Math.cos(c.heading), back = c.halfLength + 2.4 + gapM;
  const x = c.x - sin * back, y = c.y - cos * back, v = cv + kmh / 3.6;
  D.place(x, g.world.heightAt(x, -y) + 0.35, -y, c.heading);
  await sleep(0.05);
  taxi.body.setLinvel({ x: sin * v, y: 0, z: -cos * v }, true);
  const made = P.madeReal, left0 = D.left.length, cond0 = taxi.condition, t0 = performance.now();
  const S = { kmh, what, body: c.body, carV: +(cv * 3.6).toFixed(0), taxi: [], other: [] };
  let other = null, o0 = null, hitAt = null;
  const yaw = (b) => b.heading;
  const ty0 = o.y, th0 = taxi.heading;
  let tMaxY = 0, tMinUp = 1, oMaxY = 0, oMinUp = 1, oMaxV = 0, tAfter = null;
  while (performance.now() - t0 < seconds * 1000) {
    await sleep(0.03);
    const t = (performance.now() - t0) / 1000;
    if (!other && D.left.length > left0) { other = D.left[D.left.length - 1]; o0 = other.object.position.clone(); hitAt = t; S.madeAt = +t.toFixed(2); S.taxiBefore = +(taxi.speed * 3.6).toFixed(0); }
    tMaxY = Math.max(tMaxY, o.y - ty0); tMinUp = Math.min(tMinUp, taxi.upright);
    if (other) {
      const lv = other.body.linvel(), sp = Math.hypot(lv.x, lv.z);
      oMaxV = Math.max(oMaxV, sp); oMaxY = Math.max(oMaxY, other.object.position.y - o0.y); oMinUp = Math.min(oMinUp, other.upright);
      if (tAfter === null && t - hitAt > 0.5) tAfter = taxi.speed * 3.6;
      if (S.other.length < 14 && (S.other.length === 0 || t - S.lastT > 0.4)) { S.lastT = t; S.other.push(+(sp * 3.6).toFixed(0)); S.taxi.push(+(taxi.speed * 3.6).toFixed(0)); }
    }
  }
  delete S.lastT;
  S.taxiAfter = tAfter === null ? +(taxi.speed * 3.6).toFixed(0) : +tAfter.toFixed(0);
  S.taxiRise = +tMaxY.toFixed(2); S.taxiMinUpright = +tMinUp.toFixed(2); S.taxiTurn = +(((taxi.heading - th0) * 180) / Math.PI).toFixed(0);
  S.damage = +(cond0 - taxi.condition).toFixed(3);
  if (other) {
    const q = other.object.position;
    S.otherTop = +(oMaxV * 3.6).toFixed(0); S.otherMoved = +Math.hypot(q.x - o0.x, q.z - o0.z).toFixed(1); S.otherRise = +oMaxY.toFixed(2); S.otherMinUpright = +oMinUp.toFixed(2);
    S.otherEnd = +(Math.hypot(other.body.linvel().x, other.body.linvel().z) * 3.6).toFixed(0);
  } else S.note = 'nothing was made real: ' + (P.madeReal - made);
  S.drivers = P.driversOut;
  return S;
}

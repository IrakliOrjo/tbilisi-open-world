// Untracked test helper for phase S2: drive the taxi through a traffic light on red or on green, or past a camera.
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const g = () => window.game;

/** Lanes that end at a light, on detailed ground, long enough for a run-up, with no traffic in the way. */
export function lights(minLength = 45) {
  const G = g(), nav = G.world.nav, L = nav.lanes, out = [], spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  for (let l = 0; l < L.count; l++) {
    if (nav.laneJunction[l] >= 0 || L.length[l] < minLength) continue;
    const c = nav.laneNext[l].find((n) => nav.laneSignal[n] >= 0);
    if (c === undefined) continue;
    const p = { ...L.at(l, L.length[l], spot) };
    if (G.world.groundState(p.x, -p.y) === 'none') continue;
    out.push({ lane: l, controller: nav.laneSignal[c], phase: nav.lanePhase[c], x: p.x, y: p.y });
  }
  return out;
}

/** Puts the taxi `back` metres before a point on a lane and waits for the ground. */
async function put(lane, s) {
  const G = g(), L = G.world.nav.lanes, p = L.at(lane, s, { x: 0, y: 0, z: 0, dx: 0, dy: 0 });
  const heading = Math.atan2(p.dx, p.dy);
  G.driving.place(p.x, p.z + 1, -p.y, heading);
  for (let i = 0; i < 200 && G.world.groundState(p.x, -p.y) !== 'ready'; i++) { await sleep(0.1); G.driving.place(p.x, p.z + 1, -p.y, heading); }
  G.driving.place(p.x, p.z + 0.5, -p.y, heading);
  G.follow.heading = heading;
  await sleep(0.6);
  return { ...p, heading };
}

/** Drives the taxi along a lane from `from` to `to` metres at `kmh` (held to the lane: a check, not driving). */
async function along(lane, from, to, kmh) {
  const G = g(), L = G.world.nav.lanes, taxi = G.taxi, v = kmh / 3.6, spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  let s = from, t = performance.now();
  while (s < to) {
    await sleep(0.016);
    const now = performance.now(), dt = Math.min(0.05, (now - t) / 1000);
    t = now;
    s += v * dt;
    const p = L.at(lane, Math.min(s, L.length[lane]), spot), over = Math.max(0, s - L.length[lane]);
    const x = p.x + p.dx * over, y = p.y + p.dy * over, o = taxi.object.position;
    // Pulled to the lane's line, and pushed along it.
    taxi.body.setLinvel({ x: p.dx * v + (x - o.x) * 4, y: taxi.body.linvel().y, z: -(p.dy * v + (y - (-o.z)) * 4) }, true);
  }
  taxi.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
}

/**
 * Drives through a light. `want`: 'red' waits for red and goes through 2 s into it; 'green' goes on green;
 * 'amber' goes on amber; 'stop' drives up on red and stops with the nose over the line, waits, and goes on green.
 */
export async function light(want = 'red', kmh = 40, pick = 0) {
  const G = g(), nav = G.world.nav, R = G.rules, T = G.population.traffic, NAME = ['red', 'amber', 'green'];
  const free = lights().filter((c) => !T.cars.some((k) => Math.hypot(k.x - c.x, k.y - c.y) < 70));
  const c = free[pick % free.length];
  if (!c) return { error: 'no free light' };
  const len = nav.lanes.length[c.lane], from = Math.max(0, len - 35);
  await put(c.lane, from);
  const state = () => NAME[nav.light(c.controller, c.phase, T.time)];
  const need = want === 'stop' ? 'red' : want;
  // The light as wanted, and for a second already (so that it holds while the taxi drives up).
  let held = 0;
  for (let i = 0; i < 1500; i++) {
    await sleep(0.1);
    held = state() === need ? held + 0.1 : 0;
    if (held >= (need === 'amber' ? 0.1 : 1.5)) break;
  }
  const before = { caught: R.caught.length, money: G.money.value, debt: G.money.debt };
  const out = { want, lane: c.lane, kmh, at: state() };
  if (want === 'stop') {
    // Up to the line, the nose over it (the middle 1 m short of the gate), wait for green, go.
    await along(c.lane, from, len - 1, 30);
    out.stoppedAt = state();
    out.caughtStopped = R.caught.length - before.caught;
    for (let i = 0; i < 1200 && state() !== 'green'; i++) await sleep(0.1);
    await sleep(0.5);
    await along(c.lane, len - 1, len + 20, kmh);
  } else await along(c.lane, from, len + 20, kmh);
  out.through = state();
  out.caught = R.caught.slice(before.caught);
  out.pending = R.pending.length;
  // The message takes up to nine seconds.
  for (let i = 0; i < 110 && R.pending.length; i++) await sleep(0.1);
  await sleep(0.3);
  out.paid = +(before.money - G.money.value).toFixed(2);
  out.owed = +(G.money.debt - before.debt).toFixed(2);
  out.message = G.words.messages?.at(-1) ?? null;
  out.costs = { ...G.day.costs };
  return out;
}

/** Starts a run in the page and keeps its result in window.T (a tool call may not wait that long). */
export function start(name, f) {
  window.T = window.T ?? {};
  window.T[name] = 'running';
  f().then((r) => { window.T[name] = r; }, (e) => { window.T[name] = { error: String(e), stack: e?.stack }; });
}

/** The lane a camera stands by (the kerb lane it was put on), and how far along it. */
export function cameraLane(n) {
  const G = g(), nav = G.world.nav, L = nav.lanes, c = G.rules.cameras[n], spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  const x = c.x, y = c.y;
  let best = { d: 16, lane: -1, s: 0 };
  for (let l = 0; l < L.count; l++) {
    if (nav.laneJunction[l] >= 0) continue;
    for (let s = 0; s <= L.length[l]; s += 2) { const p = L.at(l, s, spot), d = Math.hypot(p.x - x, p.y - y); if (d < best.d && p.dx * Math.sin(c.heading) + p.dy * Math.cos(c.heading) > 0.9) best = { d, lane: l, s }; }
  }
  return best;
}

/** Drives past camera `n` at `kmh`. */
export async function camera(n, kmh) {
  const G = g(), R = G.rules, c = R.cameras[n], at = cameraLane(n);
  if (at.lane < 0) return { error: 'no lane' };
  const from = Math.max(0, at.s - 60);
  await put(at.lane, from);
  const before = { caught: R.caught.length, money: G.money.value };
  await along(at.lane, from, at.s + 15, kmh);
  const out = { n, street: c.street, limit: c.limit, kmh, caught: R.caught.slice(before.caught) };
  for (let i = 0; i < 110 && R.pending.length; i++) await sleep(0.1);
  await sleep(0.3);
  out.paid = +(before.money - G.money.value).toFixed(2);
  out.message = G.words.messages?.at(-1)?.text ?? null;
  return out;
}

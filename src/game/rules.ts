// Phase S2: the rules of the road. The taxi is watched at every traffic light: driving over the stop line while the
// light is red is noticed (a flash, as from a camera), and a few seconds later the fine comes as a text message and is
// taken from the driver's money, or becomes debt.
//
// How a light is watched: across the end of every lane that ends at a light, and across every lane just before a
// signalled crossing away from a junction, lies a gate. The taxi "runs the light" when the middle of the car passes
// the gate, in the lane's direction, while the light is red (not amber). The middle, not the nose: stopping a little
// over the line costs nothing.
//
// Step S2.2: speed cameras stand on the main streets (drawn by speedCameras.ts, marked on the map). Each watches
// every lane that passes it, both ways. Going past one faster than the limit and the tolerance is a fine too.
import { LIGHT_RED } from './nav.ts';
import type { Nav, Spot } from './nav.ts';
import { lari } from './money.ts';
import type { Money } from './money.ts';
import type { Vehicle } from './vehicle.ts';
import type { Words } from './words.ts';

/**
 * The fines, lari, on the game's scale of money (a day earns 100 to 150 ₾): a red light; and how long the message
 * takes to come, s, from and to. The sums are a proposal: the user has not set them.
 */
export const FINES = { red: 100, speed: 50, speedHigh: 150, sms: [5, 9] };
/**
 * Step S2.2: a camera lets this many km/h over the limit pass, as the real ones do; from `high` km/h over, the fine is
 * the dearer one. Where they stand: on streets of at least `rank` with a limit of at least `limit` m/s,
 * `along` of the way down a lane at least `length` m long, no nearer to each other than `apart` m and no more than `most` in all, spread
 * as far from each other as they go. The pole stands `aside` m to the right of the last lane on its side; lanes within `reach` m running
 * the same way or the other are watched.
 */
export const CAMERA = { tolerance: 15, high: 40, rank: 9, limit: 11, length: 60, along: 0.55, apart: 500, most: 10, aside: 4.8, reach: 16 };
/** A gate reaches this far to either side of the middle of its lane, m; the light must have been red this long, s; and the same gate fines again only after this long, s. */
const GATE = { half: 2, red: 0.4, again: 20, cell: 32 };
/** At a signalled crossing the gate lies this far before the middle of the crossing, m (the stop line is 2.6 m before it). */
const CROSSING_BEFORE = 0.6;

export type OffenceKind = 'red' | 'speed';
/** Something the driver was caught at: what, the fine, where, and how fast they were going, km/h. */
export interface Offence { kind: OffenceKind; sum: number; street: string; kmh: number; /** For speeding: the limit there, km/h. */ limit?: number }
/** A speed camera: where its pole stands (map metres, height), the way the traffic it faces runs (radians clockwise from north), the limit, km/h, and the street. */
export interface SpeedCamera { x: number; y: number; z: number; heading: number; limit: number; street: string }
/** A lane's limit as the sign on the screen shows it, km/h. */
export const signLimit = (metresASecond: number): number => Math.max(20, Math.round((metresASecond * 3.6) / 10) * 10);

interface Gate {
  id: number;
  /** Where it lies (map metres, height) and the way its lane runs there. */
  x: number; y: number; z: number; dx: number; dy: number;
  /** The light that holds it. */
  controller: number; phase: number;
  /** For a camera's gate: which camera (-1: a light's gate), and the lane's limit, km/h. */
  camera: number; limit: number;
}

export class Rules {
  /** Everything the driver was caught at since the page opened, newest last: for the checks. */
  readonly caught: Offence[] = [];
  /** Fines noticed whose message has not come yet. */
  readonly pending: { left: number; offence: Offence }[] = [];
  /** How many gates watch the lights and the cameras: for the checks. */
  readonly gates: number;
  /** Step S2.2: the speed cameras. */
  readonly cameras: SpeedCamera[] = [];
  /** Told at the moment the driver is caught (before the message): for the passenger, and for a sound. */
  onCaught: ((o: Offence) => void) | null = null;

  private readonly nav: Nav;
  private readonly words: Words;
  private readonly money: Money;
  /** The traffic's clock, s (the lights run by it); null when there is no traffic. */
  private readonly clock: () => number | null;
  private readonly street: (x: number, y: number) => string;
  private readonly cells = new Map<string, Gate[]>();
  private readonly finedAt = new Map<number, number>();
  private readonly flashEl: HTMLElement;
  private time = 0;
  private was: { x: number; y: number } | null = null;

  /** `ground(x, y)`: is there detailed ground at this point of the map (a camera stands only where the player can drive)? */
  constructor(nav: Nav, words: Words, money: Money, clock: () => number | null, street: (x: number, y: number) => string, ground: (x: number, y: number) => boolean) {
    this.nav = nav;
    this.words = words;
    this.money = money;
    this.clock = clock;
    this.street = street;
    const L = nav.lanes, at: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
    let id = 0;
    const gate = (lane: number, s: number, controller: number, phase: number, camera = -1): void => {
      const p = L.at(lane, s, at), g: Gate = { id: id++, x: p.x, y: p.y, z: p.z, dx: p.dx, dy: p.dy, controller, phase, camera, limit: signLimit(nav.laneSpeed[lane]) };
      const key = `${Math.floor(p.x / GATE.cell)},${Math.floor(p.y / GATE.cell)}`;
      let list = this.cells.get(key);
      if (!list) this.cells.set(key, (list = []));
      list.push(g);
    };
    // The lanes that end at a light: every way on from them is held by it (the map's lights have one phase a lane).
    for (let l = 0; l < L.count; l++) {
      if (nav.laneJunction[l] >= 0) continue;
      const held = nav.laneNext[l].find((c) => nav.laneSignal[c] >= 0);
      if (held !== undefined) gate(l, L.length[l], nav.laneSignal[held], nav.lanePhase[held]);
    }
    // Signalled crossings away from a junction: the cars' light is the controller's first phase.
    nav.crossingLanes.forEach((list, crossing) => {
      const c = nav.crossingSignal[crossing];
      if (c < 0 || nav.signals.stop[crossing] !== 1) return;
      for (let i = 0; i + 1 < list.length; i += 2) gate(list[i], Math.max(0, list[i + 1] - CROSSING_BEFORE), c, 0);
    });
    // Step S2.2: the cameras.
    const spots: { lane: number; x: number; y: number; z: number; dx: number; dy: number; street: string; aside: number }[] = [];
    for (let l = 0; l < L.count; l++) {
      if (nav.laneJunction[l] >= 0 || nav.laneBus[l] || nav.laneExit[l] || nav.laneRank[l] < CAMERA.rank || nav.laneSpeed[l] < CAMERA.limit || L.length[l] < CAMERA.length) continue;
      // (Not at the very edge of the map: the whole lane lies on ground that can be driven.)
      const a = L.at(l, 0, at), whole = ground(a.x, a.y), b = L.at(l, L.length[l], at), driven = whole && ground(b.x, b.y);
      const p = L.at(l, L.length[l] * CAMERA.along, at);
      if (driven && ground(p.x, p.y)) spots.push({ lane: l, x: p.x, y: p.y, z: p.z, dx: p.dx, dy: p.dy, street: street(p.x, p.y), aside: 0 });
    }
    // The first is the longest stretch of the busiest street; each one after it is the spot furthest from all those chosen.
    spots.sort((a, b) => nav.laneRank[b.lane] - nav.laneRank[a.lane] || L.length[b.lane] - L.length[a.lane] || a.lane - b.lane);
    const chosen: typeof spots = spots.length ? [spots[0]] : [];
    while (chosen.length < CAMERA.most) {
      let best = CAMERA.apart, next: (typeof spots)[number] | null = null;
      for (const c of spots) {
        let d = Infinity;
        for (const k of chosen) d = Math.min(d, Math.hypot(k.x - c.x, k.y - c.y));
        if (d > best) { best = d; next = c; }
      }
      if (!next) break;
      chosen.push(next);
    }
    // Every street lane that passes a camera, either way, gets a gate where it comes nearest.
    if (chosen.length) for (let l = 0; l < L.count; l++) {
      if (nav.laneJunction[l] >= 0) continue;
      const near = chosen.map(() => ({ d: CAMERA.reach, s: -1, across: 0 }));
      for (let s = 0; s <= L.length[l]; s += 2) {
        const p = L.at(l, s, at);
        chosen.forEach((c, n) => {
          const d = Math.hypot(p.x - c.x, p.y - c.y), same = p.dx * c.dx + p.dy * c.dy;
          // (How far to the right of the camera's own lane it runs: the pole stands beyond the last lane on that side.)
          if (d < near[n].d && Math.abs(p.z - c.z) < 3 && Math.abs(same) > 0.9) near[n] = { d, s, across: same > 0 ? (p.x - c.x) * c.dy - (p.y - c.y) * c.dx : 0 };
        });
      }
      near.forEach((k, n) => { if (k.s >= 0) { gate(l, k.s, -1, 0, n); chosen[n].aside = Math.max(chosen[n].aside, k.across); } });
    }
    for (const c of chosen) {
      const aside = c.aside + CAMERA.aside;
      this.cameras.push({ x: c.x + c.dy * aside, y: c.y - c.dx * aside, z: c.z, heading: Math.atan2(c.dx, c.dy), limit: signLimit(nav.laneSpeed[c.lane]), street: c.street });
    }
    this.gates = id;
    this.flashEl = Object.assign(document.createElement('div'), { id: 'flash' });
    document.body.append(this.flashEl);
  }

  /**
   * Call every frame. `car` is the taxi while the player drives it (null otherwise). With `hurry` the messages
   * still to come arrive at once (the day is ending: its fines belong in its summary).
   */
  update(dt: number, car: Vehicle | null, hurry = false): void {
    this.time += dt;
    for (const p of this.pending) if ((p.left -= dt) <= 0 || hurry) this.deliver(p.offence);
    if (this.pending.length) for (let i = this.pending.length - 1; i >= 0; i--) if (this.pending[i].left <= 0 || hurry) this.pending.splice(i, 1);
    const t = this.clock();
    if (!car || t === null) { this.was = null; return; }
    const o = car.object.position, x = o.x, y = -o.z, was = this.was;
    this.was = { x, y };
    // (A car put somewhere by the game has not driven there.)
    if (!was || Math.hypot(x - was.x, y - was.y) > 8) return;
    const cx = Math.floor(x / GATE.cell), cy = Math.floor(y / GATE.cell);
    for (let a = cx - 1; a <= cx + 1; a++) for (let b = cy - 1; b <= cy + 1; b++) {
      const list = this.cells.get(`${a},${b}`);
      if (list) for (const g of list) {
        // Before the gate a frame ago, at it or past it now, within its width and on its level.
        if ((was.x - g.x) * g.dx + (was.y - g.y) * g.dy >= 0 || (x - g.x) * g.dx + (y - g.y) * g.dy < 0) continue;
        if (Math.abs(-(x - g.x) * g.dy + (y - g.y) * g.dx) > GATE.half || Math.abs(o.y - g.z) > 4) continue;
        // (The speed over the ground, as a camera measures it: a car that slides is no slower.)
        const v = car.body.linvel();
        this.passed(g, t, Math.hypot(v.x, v.z) * 3.6);
      }
    }
  }

  /** The taxi has driven through a gate. */
  private passed(g: Gate, t: number, kmh: number): void {
    const nav = this.nav;
    if (g.camera >= 0) {
      // A camera: every lane it watches is the one camera, so it fines once however many gates are passed.
      const over = kmh - g.limit, id = -1 - g.camera;
      if (over <= CAMERA.tolerance || this.time - (this.finedAt.get(id) ?? -1e9) < GATE.again) return;
      this.finedAt.set(id, this.time);
      this.catch({ kind: 'speed', sum: over >= CAMERA.high ? FINES.speedHigh : FINES.speed, street: this.cameras[g.camera].street, kmh: Math.round(kmh), limit: g.limit });
      return;
    }
    if (nav.light(g.controller, g.phase, t) !== LIGHT_RED || nav.light(g.controller, g.phase, t - GATE.red) !== LIGHT_RED) return;
    if (this.time - (this.finedAt.get(g.id) ?? -1e9) < GATE.again) return;
    this.finedAt.set(g.id, this.time);
    this.catch({ kind: 'red', sum: FINES.red, street: this.street(g.x, g.y), kmh: Math.round(kmh) });
  }

  private catch(o: Offence): void {
    this.caught.push(o);
    this.pending.push({ left: FINES.sms[0] + Math.random() * (FINES.sms[1] - FINES.sms[0]), offence: o });
    this.flashEl.animate([{ opacity: 0.6 }, { opacity: 0 }], { duration: 380, easing: 'ease-out' });
    this.onCaught?.(o);
  }

  /** The message comes, and the money goes. */
  private deliver(o: Offence): void {
    const where = o.street ? ` on ${o.street}` : '';
    if (o.kind === 'speed') this.words.message('Police', `Speed camera${where}: ${o.kmh} km/h where the limit is ${o.limit}. Fine: ${lari(o.sum)}.`);
    else this.words.message('Police', `You drove through a red light${where}. Fine: ${lari(o.sum)}.`);
    this.money.charge(o.sum, o.kind === 'speed' ? 'Fine: speeding' : 'Fine: red light');
  }
}

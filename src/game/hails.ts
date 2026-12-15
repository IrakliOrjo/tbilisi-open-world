// Step S5.4: street hails. Now and then, while the taxi drives about empty, somebody at the kerb ahead waves it
// down. Stop beside them and they name where they are going and what they will pay; the driver takes it, asks for
// more, or drives on. The price agreed is paid in cash at the end: the app has no part in it (no share, no rating),
// so it works offline too. And now and then one of them gets out at the end and runs for it: the driver can get out
// and run after them. Caught within a short way, they pay; otherwise the fare is lost. What is said is in
// stories/hails.ts.
import type { Actor } from './actor.ts';
import type { Driving } from './driving.ts';
import type { Marker, Markers } from './markers.ts';
import { lari } from './money.ts';
import { PASSERSBY } from './passersby.ts';
import { NAMES, fairFare } from './rides.ts';
import type { Debt, Kerb, Request, Rides } from './rides.ts';
import type { Router } from './route.ts';
import { HAGGLE, upTo } from './stories/hails.ts';
import { MANNER } from './stories/index.ts';
import type { Talk } from './talk.ts';
import type { Vehicle } from './vehicle.ts';
import type { Words } from './words.ts';

/**
 * The numbers (all of them a first guess).
 * - Somebody waves after `every` seconds (between the two) of driving about free, faster than `moving` m/s; they
 *   stand `ahead` metres on (between the two) on the taxi's side of the road, and wave for `patience` seconds, or
 *   until the taxi has passed them by `passed` metres.
 * - To talk, stop within `reach` metres of them; drive more than `leave` metres off while talking and it is over.
 * - They go `trip` metres by road. They offer `offer` of what the meter would say (between the two) and will pay
 *   at the most `most` of it; the driver can ask for the meter's price, or for `high` times it. Agreed above
 *   `grudge` times the meter's price, they ride in a worse mood.
 * - `runner` of them (never the old) run for it at the end, at `pace` m/s. They are caught within `catch` metres
 *   of the driver on foot; they have got away at `lost` metres, or after `seconds`.
 */
export const HAIL = {
  every: [45, 120], moving: 4, ahead: [55, 130], patience: 40, passed: 45,
  reach: 10, leave: 18,
  trip: [450, 2400], offer: [0.6, 0.9], most: [0.85, 1.5], high: 1.4, grudge: 1.2,
  runner: 0.12, pace: 4.5, catch: 2.3, lost: 75, seconds: 30,
};

const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
const between = (r: number[]): number => r[0] + Math.random() * (r[1] - r[0]);

interface Waving { who: Actor; q: Request; marker: Marker; left: number; nearest: number; talking: boolean }

export class Hails {
  /** Somebody waving at the kerb, if anybody is: who they are, the ride they want, and whether the price is being talked over. */
  waving: Waving | null = null;
  /** Somebody running off without paying: who, what they owe, and for how long yet they can be caught. */
  chase: { who: Actor; d: Debt; left: number } | null = null;
  /** Seconds of free driving until the next one waves. */
  wait = between(HAIL.every);
  /** For the checks: the next one to ride runs for it at the end (true), or does not (false); and what they will pay at the most, as a share of the meter's price. */
  forceRunner: boolean | null = null;
  forceMost: number | null = null;
  /** How many have waved, been taken, been left standing, run for it, and been caught: for the checks. */
  readonly count = { waved: 0, taken: 0, left: 0, ran: 0, caught: 0 };

  private runner = false;
  private grudging = false;
  private looking = false;
  private run = 0;

  private readonly rides: Rides;
  private readonly talk: Talk;
  private readonly words: Words;
  private readonly markers: Markers;
  private readonly router: Router;
  private readonly driving: Driving;
  private readonly taxi: () => Vehicle | null;
  private readonly player: () => { x: number; y: number; onFoot: boolean };

  constructor(rides: Rides, talk: Talk, words: Words, markers: Markers, router: Router, driving: Driving, taxi: () => Vehicle | null, player: () => { x: number; y: number; onFoot: boolean }) {
    this.rides = rides;
    this.talk = talk;
    this.words = words;
    this.markers = markers;
    this.router = router;
    this.driving = driving;
    this.taxi = taxi;
    this.player = player;
    // At the end of a street fare, the one who means to run does. (Whoever asked before is asked after.)
    const before = rides.arriving;
    rides.arriving = () => {
      const q = rides.request;
      if (!q?.hail || !this.runner) return before?.() ?? false;
      this.runner = false;
      const d = rides.bolt((who) => this.bolted(who, d!));
      return d !== null;
    };
  }

  /** True while the driver is after somebody on foot: they may leave the taxi behind. */
  get chasing(): boolean {
    return this.chase !== null;
  }

  /** Call every frame, after the rides and the talk. */
  update(dt: number): void {
    const R = this.rides, taxi = this.taxi();
    if (!taxi) return;
    const atWheel = this.driving.stage === 'driving' && this.driving.car === taxi, o = taxi.object.position;
    const W = this.waving;
    if (W) {
      const far = Math.hypot(W.who.x - o.x, W.who.y + o.z);
      W.nearest = Math.min(W.nearest, far);
      if (W.talking) {
        // Driven off in the middle of it.
        if (far > HAIL.leave) this.leave(false);
      } else if (R.stage !== 'free' && R.stage !== 'request') this.leave(false);
      else if ((W.left -= dt) <= 0 || (W.nearest < HAIL.passed * 0.6 && far > HAIL.passed) || far > 260) this.leave(true);
      else if (atWheel && R.stage === 'free' && !R.held && Math.abs(taxi.speed) < 1 && far < HAIL.reach) void this.haggle(W);
    } else if (!this.chase && !this.looking && R.stage === 'free' && !R.held && !R.closed && !R.blocked && atWheel && Math.abs(taxi.speed) > HAIL.moving && (this.wait -= dt * (R.demand?.().rate ?? 1)) <= 0) {
      void this.wave(o.x, -o.z, taxi.heading);
    }
    // A street fare taken above its price is ridden in a worse mood.
    if (this.grudging && R.stage === 'riding') { this.grudging = false; this.talk.mood--; }
    const C = this.chase;
    if (C) {
      const p = this.player(), far = Math.hypot(C.who.x - p.x, C.who.y - p.y);
      C.left -= dt;
      if (p.onFoot && far < HAIL.catch) this.caught(C);
      else if (far > HAIL.lost || C.left <= 0) this.away(C);
      else if (!C.who.walking) this.flee(C.who, p);
    }
  }

  /** The spot ahead being looked at for the next one to wave from (most spots are no good, so it takes a few frames). */
  private found: Kerb | null = null;

  /**
   * Somebody on the taxi's side of the road ahead wants a ride: where to, and for how much. A few tries a frame:
   * first for a spot at the kerb ahead, then for somewhere to go from it. (For the checks: true once somebody waves.)
   */
  async wave(x: number, y: number, heading: number): Promise<boolean> {
    const R = this.rides, sin = Math.sin(heading), cos = Math.cos(heading);
    // Ahead, and by a lane that runs the taxi's way.
    const good = (k: Kerb, least: number): boolean => (k.laneX - x) * sin + (k.laneY - y) * cos > least && Math.abs((k.laneX - x) * cos - (k.laneY - y) * sin) < 12 && Math.cos(k.heading - heading) > 0.7;
    if (this.found && !good(this.found, HAIL.ahead[0] * 0.6)) this.found = null;
    for (let tries = 0; tries < 8 && !this.found; tries++) {
      const d = between(HAIL.ahead), k = R.kerbside(x + sin * d, y + cos * d, 0, 30);
      if (k && good(k, HAIL.ahead[0] * 0.8)) this.found = k;
    }
    const at = this.found;
    if (!at) return false;
    let to: Kerb | null = null, trip = 0;
    for (let tries = 0; tries < 8 && !to; tries++) {
      const k = R.kerbside(at.x, at.y, HAIL.trip[0] * 0.7, HAIL.trip[1] * 0.8);
      if (!k || k.street === at.street) continue;
      const way = this.router.find(at.laneX, at.laneY, k.laneX, k.laneY, true, at.heading);
      if (way && way.length >= HAIL.trip[0] && way.length <= HAIL.trip[1]) { to = k; trip = way.length; }
    }
    if (!to) return false;
    this.found = null;
    const ids = PASSERSBY.filter((p) => !p.officer && NAMES[p.id]).map((p) => p.id).filter((id) => !R.walkingOff(id));
    if (!ids.length) return false;
    const id = pick(ids), called = pick(NAMES[id]), fair = fairFare(trip);
    this.looking = true;
    const who = await R.summon(id, at);
    this.looking = false;
    if (!who) return false;
    if (R.stage !== 'free' || R.held) { R.sendOff(who); return false; }
    who.gesture('wave-one-hand', { loop: true });
    const q: Request = {
      id, name: called[0], ka: called[1], rating: 5, rides: 0, pickup: at, destination: to, away: 0, trip, left: 0, hail: true,
      // What they offer; what it comes to in the end is agreed at the window.
      estimate: Math.max(4, Math.round(fair * between(HAIL.offer))),
    };
    const marker = this.markers.add({ x: at.laneX, y: at.laneY, colour: '#ffffff', letter: 'H', low: true });
    this.waving = { who, q, marker, left: HAIL.patience, nearest: Infinity, talking: false };
    this.wait = between(HAIL.every);
    this.count.waved++;
    this.words.message('Street', `Somebody is waving you down on ${at.street}. Stop beside them if you want the fare.`, 5);
    return true;
  }

  /** Nobody stopped for them, or the talk came to nothing: they go their way. */
  private leave(unseen: boolean): void {
    const W = this.waving;
    if (!W) return;
    this.run++;
    this.waving = null;
    this.markers.remove(W.marker);
    W.who.gesture(null);
    this.rides.sendOff(W.who);
    if (W.talking) { this.rides.held = false; this.talk.answer(-1); }
    if (unseen) this.count.left++;
  }

  /** The price, argued through the window. */
  private async haggle(W: Waving): Promise<void> {
    const R = this.rides, K = this.talk, q = W.q, my = ++this.run, alive = (): boolean => my === this.run && this.waving === W;
    W.talking = true;
    R.held = true;
    W.who.gesture(null);
    const manner = MANNER[q.id] ?? 'adult', fair = fairFare(q.trip), offer = q.estimate;
    const ask = Math.max(offer + 1, Math.round(fair)), high = Math.max(ask + 2, Math.round(fair * HAIL.high));
    const most = fair * (this.forceMost ?? between(HAIL.most));
    const fill = (text: string, p: number): string => text.replace('{p}', String(p)).replace('{to}', q.destination.ka ? upTo(q.destination.ka) : '');
    const line = fill(q.destination.ka ? HAGGLE.offer[manner] : HAGGLE.near[manner], offer);
    const shown = `${line}  (${q.destination.street}, ${(q.trip / 1000).toFixed(1)} km)`;
    const n = await K.put(q.ka, line, [{ text: HAGGLE.take }, { text: fill(HAGGLE.price, ask) }, { text: fill(HAGGLE.price, high) }, { text: HAGGLE.refuse }], shown);
    if (!alive()) return;
    let price = 0;
    if (n === 0) price = offer;
    else if (n === 1 || n === 2) {
      const wanted = n === 1 ? ask : high, last = Math.floor(most);
      if (wanted <= most) {
        price = wanted;
        await K.put(q.ka, fill(pick(wanted > fair * HAIL.grudge ? HAGGLE.grudging : HAGGLE.agreed), wanted));
      } else if (last > offer) {
        // Their last price: take it or leave it.
        const m = await K.put(q.ka, fill(pick(HAGGLE.counter), last), [{ text: HAGGLE.fine }, { text: HAGGLE.no }]);
        if (!alive()) return;
        if (m === 0) price = last;
      } else await K.put(q.ka, pick(HAGGLE.walks));
    } else if (n === 3) await K.put(q.ka, pick(HAGGLE.refused));
    if (!alive()) return;
    if (!price) { this.leave(false); return; }
    // In they get.
    this.waving = null;
    this.markers.remove(W.marker);
    R.held = false;
    q.agreed = q.estimate = price;
    if (!R.hailed(q, W.who)) { R.sendOff(W.who); return; }
    this.count.taken++;
    this.grudging = price > fair * HAIL.grudge;
    this.runner = this.forceRunner ?? (manner !== 'elder' && Math.random() < HAIL.runner);
    this.forceRunner = null;
  }

  // ---------------------------------------------------------------- the runner

  /** Out of the car and off down the pavement without paying. */
  private bolted(who: Actor, d: Debt): void {
    this.chase = { who, d, left: HAIL.seconds };
    this.rides.held = true;
    this.count.ran++;
    this.flee(who, this.player());
    this.words.message('Street', `${d.q.name} is running off without paying the ${lari(d.fare)}! Get out (G) and run after them (Shift).`, 6);
    this.words.objective(`Catch ${d.q.name}`);
  }

  /** Away from whoever is after them, along the pavements. */
  private flee(who: Actor, from: { x: number; y: number }): void {
    let dx = who.x - from.x, dy = who.y - from.y;
    const n = Math.hypot(dx, dy) || 1;
    dx /= n; dy /= n;
    for (let tries = 0; tries < 6; tries++) {
      // Somewhere ahead of them rather than back past the driver.
      const k = this.rides.kerbside(who.x + dx * 70, who.y + dy * 70, 0, 45 + tries * 10);
      if (k && (k.x - who.x) * dx + (k.y - who.y) * dy > 20 && who.walkTo(k.x, k.y, HAIL.pace)) return;
    }
    who.walkTo(who.x + dx * 60, who.y + dy * 60, HAIL.pace);
  }

  private caught(C: { who: Actor; d: Debt }): void {
    const R = this.rides, p = this.player();
    C.who.halt();
    C.who.face(() => this.player());
    C.who.place(C.who.x, C.who.y, Math.atan2(p.x - C.who.x, p.y - C.who.y));
    C.who.gesture('catching-breath');
    void this.talk.put(C.d.q.ka, pick(HAGGLE.caught));
    R.paidCash(C.d);
    this.count.caught++;
    this.words.message('Street', `You caught ${C.d.q.name}: they paid the ${lari(C.d.fare)}, in cash.`);
    this.over(C.who, 5);
  }

  private away(C: { who: Actor; d: Debt }): void {
    this.rides.unpaid(C.d, `${C.d.q.name} got away without paying the ${lari(C.d.fare)}.`);
    this.over(C.who, 0);
  }

  private over(who: Actor, after: number): void {
    this.chase = null;
    this.rides.held = false;
    this.words.objective(null);
    if (after > 0) setTimeout(() => this.rides.sendOff(who), after * 1000);
    else this.rides.sendOff(who);
  }
}

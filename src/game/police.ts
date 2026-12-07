// Step 13.2: the police on foot. Pairs of officers walk the streets as people
// of the street do (peopleSim.ts moves them, so they keep to the walkways and
// wait at the crossings), in uniform. What they see counts as heat at once
// (heat.ts). When there is heat, the officers near the player stop being part
// of the crowd and become full figures (fighters.ts) that this file sends
// about: at level 1 they come over and fine the player, and that is the end of
// it; if the player runs instead, the level goes up and they give chase.
//
// Positions are map metres (x east, y north), as in the two simulations.
import { OFFICER_LOOK } from './crowd.ts';
import { dressFromLook } from './fighters.ts';
import type { Fighters } from './fighters.ts';
import { OUT } from './fightSim.ts';
import type { Fighter } from './fightSim.ts';
import type { Heat, Onlooker } from './heat.ts';
import type { Nav, Spot } from './nav.ts';
import { DOWN, FLOORED, HURT, PeopleSim } from './peopleSim.ts';
import type { Walker } from './peopleSim.ts';
import type { Router } from './route.ts';

/** Pairs kept walking around the player, and how far off they are looked for and put down, metres. */
const PAIRS = 2, AROUND = 230, PUT_NEAR = 85, PUT_FAR = 135;
/** How far off an officer makes out what the player does; a shot is noticed from further. Metres. */
const SEES = 50, HEARS = 80;
/** Officers within this of the player answer when there is heat; with none that near, a pair is sent for. */
const ANSWER = 130;
/** The fine at level 1, in lari. */
export const FINE = 50;
/** An officer calls out from this far, stops this close, and the fine takes this long standing still, seconds. */
const HAIL = 10, STOP_AT = 1.9, FINE_REACH = 3.2, FINE_TIME = 2;
/** After being called to, the player has run when this far off, or driving faster than this (m/s), or still moving about after this many seconds. */
const RAN = 26, DROVE = 4, DAWDLED = 14;
/** Straight at the player within this distance; along the walkways from further off, asked for again every so often (seconds). */
const DIRECT = 22, REPLAN = 2.5;

/** The player as the police see them. `speed` is the car's when at the wheel. */
export interface Suspect { x: number; y: number; z: number; speed: number; onFoot: boolean; down: boolean }

/** An officer who has left the crowd to deal with the player. */
interface Officer {
  f: Fighter;
  /** The way along the walkways being followed, flat [x, y, z, …], and the next point of it. */
  way: number[] | null;
  next: number;
  replan: number;
  /** Where it was when last looked at, and for how many seconds it has got nowhere while trying to. */
  wasX: number;
  wasY: number;
  stuck: number;
  onlooker: Onlooker;
}

export interface PoliceLines { say: (speaker: string, text: string, seconds?: number) => void }

export class Police {
  /** Set by the game each frame. */
  suspect: Suspect | null = null;
  /** Set by the game: can eyes at the first spot see the second (map x, y and height each)? */
  sight: (ex: number, ey: number, ez: number, x: number, y: number, z: number) => boolean = () => true;
  /** Set by the game: may somebody appear at this spot unseen? */
  hidden: (x: number, y: number) => boolean = () => true;
  /** Set by the game: takes up to this much money for a fine; the answer is what was taken. */
  pay: (amount: number) => number = () => 0;
  /** Off (?police=0): no patrols. */
  on = true;
  /** For the checks: pairs put on the street, fines paid, times the player ran from one. */
  pairs = 0;
  fines = 0;
  ran = 0;
  /** How many times an officer who could get no further was put further along its way. */
  jumps = 0;
  /** Has an officer called to the player, and how long ago (seconds); how long the player has stood still by one. */
  hailed = false;
  private hailedFor = 0;
  private standing = 0;
  readonly officers: Officer[] = [];
  private readonly people: PeopleSim;
  private readonly fighters: () => Fighters | null;
  private readonly heat: Heat;
  private readonly nav: Nav;
  private readonly router: Router | null;
  private readonly lines: PoliceLines;
  private readonly random: () => number;
  private readonly spot: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  private readonly watchers = new Map<Walker, Onlooker>();
  private wait = 0;
  private sent = 0;

  constructor(people: PeopleSim, fighters: () => Fighters | null, heat: Heat, nav: Nav, router: Router | null, lines: PoliceLines, random: () => number = Math.random) {
    this.people = people;
    this.fighters = fighters;
    this.heat = heat;
    this.nav = nav;
    this.router = router;
    this.lines = lines;
    this.random = random;
  }

  /** The officers walking their rounds. */
  get patrols(): Walker[] {
    return this.people.walkers.filter((w) => w.officer);
  }

  /** Where every officer is, for the map. */
  get places(): { x: number; y: number }[] {
    const out: { x: number; y: number }[] = this.patrols.filter((w) => w.state !== DOWN);
    for (const o of this.officers) if (o.f.state !== OUT) out.push(o.f);
    return out;
  }

  /** Puts two officers on a walkway, one behind the other, walking the same way. */
  pair(path: number, s: number): Walker[] {
    const a = this.people.spawn(path, s), length = this.nav.paths.length[path];
    const b = this.people.spawn(path, Math.max(0, Math.min(length, s - a.dir * 0.35)));
    b.dir = a.dir;
    a.liking = -0.05; b.liking = 0.7;
    for (const w of [a, b]) {
      w.officer = true;
      w.pace = w.speed = 1.2;
      // The uniform, and a build that is neither slight nor heavy.
      w.look = (Math.floor(w.look / 256) % 4) * 256 + 8192 * (3 + Math.floor(this.random() * 3)) + OFFICER_LOOK;
    }
    this.pairs++;
    return [a, b];
  }

  /** Who of the police can see a spot: for `Heat.onlookers`. */
  seeing(x: number, y: number, z: number, loud: boolean): Onlooker[] {
    const out: Onlooker[] = [], reach = loud ? HEARS : SEES;
    const sees = (ox: number, oy: number, oz: number, heading: number): boolean => {
      const dx = x - ox, dy = y - oy, d = Math.hypot(dx, dy);
      if (d > reach) return false;
      if (!loud && d > 3) {
        const off = Math.atan2(dx, dy) - heading;
        if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > 1.9) return false;
      }
      return this.sight(ox, oy, oz + 1.6, x, y, z);
    };
    for (const w of this.people.walkers) {
      if (!w.officer || w.state === DOWN || w.state === FLOORED || !sees(w.x, w.y, w.z + w.lift, w.heading)) continue;
      let o = this.watchers.get(w);
      if (!o) this.watchers.set(w, (o = { key: w, patrol: true, gone: () => !w.alive || w.state === DOWN || w.state === FLOORED }));
      out.push(o);
    }
    for (const o of this.officers) if (o.f.state !== OUT && sees(o.f.x, o.f.y, o.f.z, o.f.heading)) out.push(o.onlooker);
    return out;
  }

  /** An officer walking a round leaves the crowd and becomes a full figure, standing where they were. Null until the figures are ready. */
  enlist(w: Walker): Fighter | null {
    const fighters = this.fighters();
    if (!fighters || !w.alive) return null;
    const f = fighters.spawn('foe', w.x, w.y, w.heading, dressFromLook(w.look), w.look, true);
    f.officer = true;
    this.people.remove(w);
    this.officers.push({ f, way: null, next: 0, replan: 0, wasX: f.x, wasY: f.y, stuck: 0, onlooker: { key: f, patrol: true, gone: () => f.state === OUT } });
    return f;
  }

  /** An officer with nothing more to do goes back to walking a round, if a walkway is close by. */
  private dismiss(o: Officer): boolean {
    const f = o.f, at = this.nav.nearestPath(f.x, f.y, 5, this.spot);
    if (!at) {
      // Make for the nearest walkway first.
      const near = this.nav.nearestPath(f.x, f.y, 28, this.spot);
      if (near) { f.goal = { x: this.spot.x, y: this.spot.y }; f.stroll = true; f.watch = null; return false; }
      if (!this.hidden(f.x, f.y)) return false;
    }
    if (at) {
      const w = this.people.spawn(at.line, at.s);
      w.officer = true;
      w.pace = w.speed = 1.2;
      w.look = f.look;
      w.heading = f.heading;
    }
    this.fighters()?.remove(f);
    return true;
  }

  /** Sends an officer toward a spot: straight when it is close, along the walkways when it is not. */
  private send(o: Officer, dt: number, x: number, y: number, run: boolean): void {
    const f = o.f, d = Math.hypot(x - f.x, y - f.y);
    f.stroll = !run;
    f.rush = run && d > 6;
    // Getting nowhere (a walkway that runs too close to a wall for a solid figure, a fence between): after a moment
    // the officer is put a little further along the way, where the player is not looking, or after a longer moment anyway.
    const moved = Math.hypot(f.x - o.wasX, f.y - o.wasY);
    if (moved > 0.6) { o.wasX = f.x; o.wasY = f.y; o.stuck = 0; } else o.stuck += dt;
    const direct = d < DIRECT && this.sight(f.x, f.y, f.z + 1.6, x, y, f.z);
    if (direct || !this.router) { o.way = null; f.goal = { x, y }; if (o.stuck > 2.5) o.stuck = 0; return; }
    if ((o.replan -= dt) <= 0 || !o.way) {
      o.replan = REPLAN + this.random();
      o.way = this.router.find(f.x, f.y, x, y, false)?.pts ?? null;
      o.next = 3;
    }
    const way = o.way;
    if (!way || way.length < 6) { f.goal = { x, y }; return; }
    while (o.next < way.length - 3 && Math.hypot(way[o.next] - f.x, way[o.next + 1] - f.y) < 1.5) o.next += 3;
    if (o.stuck > 1.5 && (o.stuck > 4 || this.hidden(f.x, f.y))) {
      // Up to six metres on along the way.
      let k = o.next, far = Math.hypot(way[k] - f.x, way[k + 1] - f.y);
      while (k < way.length - 3 && far < 6) { far += Math.hypot(way[k + 3] - way[k], way[k + 4] - way[k + 1]); k += 3; }
      this.fighters()?.move(f, way[k], way[k + 1]);
      o.next = Math.min(way.length - 3, k + 3);
      o.wasX = f.x; o.wasY = f.y; o.stuck = 0;
      this.jumps++;
    }
    f.goal = { x: way[o.next], y: way[o.next + 1] };
  }

  update(dt: number): void {
    const p = this.suspect, heat = this.heat, level = heat.level;
    if (!p || !this.on) return;
    // ---- the rounds: pairs kept walking around the player
    if ((this.wait -= dt) <= 0) {
      this.wait = 1.5;
      let near = 0;
      for (const w of this.people.walkers) if (w.officer && Math.hypot(w.x - p.x, w.y - p.y) < AROUND) near++;
      if (near + this.officers.length < PAIRS * 2) for (let k = 0; k < 12; k++) {
        const at = this.nav.randomSpot(false, p.x, p.y, PUT_NEAR, PUT_FAR, this.random, this.spot);
        if (!at || !this.hidden(this.spot.x, this.spot.y)) continue;
        this.pair(at.line, at.s);
        break;
      }
    }
    // ---- an officer on a round who is struck: it counts, and the pair turn on whoever did it
    for (const w of this.people.walkers) {
      if (!w.officer || (w.state !== HURT && w.state !== FLOORED && w.state !== DOWN) || this.struck.has(w)) continue;
      this.struck.add(w);
      if (Math.hypot(w.x - p.x, w.y - p.y) < 90) heat.raise(w.state === DOWN ? 'officerDown' : 'officer');
    }
    // ---- with heat, the officers near the player leave their rounds; with none near, a pair is sent for
    this.sent -= dt;
    if (level >= 1 && !p.down) {
      let near = this.officers.filter((o) => o.f.state !== OUT).length;
      for (const w of this.patrols) {
        if (w.state === DOWN || w.state === FLOORED || Math.hypot(w.x - p.x, w.y - p.y) > ANSWER) continue;
        if (this.enlist(w)) near++;
      }
      if (near === 0 && this.sent <= 0 && this.fighters()) for (let k = 0; k < 20; k++) {
        const at = this.nav.randomSpot(false, p.x, p.y, 55, 110, this.random, this.spot);
        if (!at || !this.hidden(this.spot.x, this.spot.y)) continue;
        for (const w of this.pair(at.line, at.s)) this.enlist(w);
        this.sent = 12;
        break;
      }
    }
    // ---- those who have left their rounds
    let nearest = Infinity;
    for (let i = this.officers.length - 1; i >= 0; i--) {
      const o = this.officers[i], f = o.f;
      if (!this.fighters()?.sim.fighters.includes(f)) { this.officers.splice(i, 1); continue; }
      if (f.state === OUT) continue;
      const d = Math.hypot(p.x - f.x, p.y - f.y);
      if (level < 1 || p.down) {
        // Nothing to do here any more: back to the round.
        if (this.dismiss(o)) this.officers.splice(i, 1);
        continue;
      }
      nearest = Math.min(nearest, d);
      f.watch = p;
      if (d > (level >= 2 ? 1.5 : STOP_AT)) this.send(o, dt, p.x, p.y, level >= 2 || d > 14);
      else { f.goal = null; o.way = null; o.stuck = 0; }
      if (level === 1 && !this.hailed && d < HAIL && this.sight(f.x, f.y, f.z + 1.6, p.x, p.y, p.z)) {
        this.hailed = true;
        this.hailedFor = this.standing = 0;
        this.lines.say('Officer', pick(this.random, ['You. Stand still. Documents.', 'Stop there. We want a word.', 'Do not move. Patrol police.']), 3.5);
      }
    }
    // ---- the fine, or running from it
    if (level !== 1 || p.down) { this.hailed = false; return; }
    if (!this.hailed) return;
    this.hailedFor += dt;
    const still = p.speed < 1.2;
    this.standing = still && nearest < FINE_REACH ? this.standing + dt : 0;
    if (this.standing >= FINE_TIME) {
      const paid = this.pay(FINE);
      this.fines++;
      this.hailed = false;
      heat.set(0);
      this.lines.say('Officer', paid >= FINE ? pick(this.random, [`${FINE} lari. No receipt, the printer is broken.`, `That is ${FINE} lari. Behave.`]) : paid > 0 ? `${paid} lari? That is all? Go home.` : 'Nothing at all? Then go home, and stay there.', 4);
      return;
    }
    if (nearest > RAN || (!p.onFoot && p.speed > DROVE) || (this.hailedFor > DAWDLED && !still)) {
      this.hailed = false;
      this.ran++;
      heat.raise('flee');
      this.lines.say('Officer', pick(this.random, ['Stop! Police!', 'He is running! After him!']), 3);
    }
  }

  private readonly struck = new WeakSet<Walker>();
}

const pick = <T>(random: () => number, list: T[]): T => list[Math.floor(random() * list.length)];

// Step 13.2: the police on foot. Pairs of officers walk the streets as people
// of the street do (peopleSim.ts moves them, so they keep to the walkways and
// wait at the crossings), in uniform. What they see counts as heat at once
// (heat.ts). When there is heat, the officers near the player stop being part
// of the crowd and become full figures (fighters.ts) that this file sends
// about: at level 1 they come over and fine the player, and that is the end of
// it; if the player runs instead, the level goes up and they give chase.
//
// Step 13.3: patrol cars. At level 2 a car with two officers is sent after the
// player. It is a real car (vehicle.ts) with somebody else at the wheel: this
// file works the pedals. It follows the lanes to where the player is, slows for
// what is in front of it, and pulls up by the player. Its crew get out when the
// player is on foot or has stopped. Stopped at the wheel with an officer beside
// the car, or caught on foot, the player is arrested.
//
// Step 13.4: the higher levels. Level 3 brings a second car, and they ram a
// player who is driving; once the player has fired a shot, officers on foot
// shoot. Level 4 brings a third car, and two or three patrol cars are stood
// across a wide street ahead of a player who is driving, with two officers
// behind them. Level 5 brings unmarked black four-by-fours, whose crews shoot
// whether the player has or not.
//
// Step 13.5: losing them. The police know where the player is only while one of
// them can see the player. Out of sight, they make for where the player was
// last seen (or reported), a search circle is drawn around that spot, and the
// heat ebbs: slowly inside the circle, twice as fast outside it.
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
import type { Car } from './trafficSim.ts';
import type { Vehicle } from './vehicle.ts';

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

/** Cars after the player at each level, and seconds between sending them. */
const CARS = [0, 0, 1, 2, 3, 4], CAR_EVERY = 10;
/** From this level they ram a player who is driving faster than this (m/s); from this one there are roadblocks; at this one the cars sent are unmarked. */
const RAM_LEVEL = 3, RAM_ABOVE = 4, BLOCK_LEVEL = 4, UNMARKED_LEVEL = 5;
/** A roadblock is set this far ahead of a player driving faster than this (m/s), no more often than this (seconds), and is cleared away when the player is this far from it. */
const BLOCK_AHEAD = 150, BLOCK_ABOVE = 6, BLOCK_EVERY = 20, BLOCK_GONE = 260;
/** Its crew stand by it until the player is this near. */
const BLOCK_CREW = 40;
/** Far off (beyond this, metres) and unseen, a car after the player is moved on this far along its way every so many seconds. */
const HOP_BEYOND = 75, HOP = 11, HOP_EVERY = 0.6;
/** Unseen for this long (seconds) the player is being searched for; for this long, the heat begins to ebb. */
const LOSE = 3, EBB_AFTER = 6;
/** The search circle's radius, metres: this, and this much more for each level. */
const SEARCH = 60, SEARCH_MORE = 25;
/** Seconds for one level to ebb inside the circle: this, and this much more for each level. Outside it, half. */
const EBB = 14, EBB_MORE = 8;
/** An officer who may shoot does so from within this, metres, when the player is in view. */
const SHOOTS = 24;
/** A patrol car is put on a lane this far from the player, metres. */
const CAR_NEAR = 80, CAR_FAR = 150;
/** Its top speed in a chase, m/s; straight at the player from within this many metres, when it can see them. */
const CHASE_SPEED = 24, CAR_DIRECT = 30;
/** The crew get out when the car has slowed to this (m/s) within this many metres of a player on foot, or of a player's car that has all but stopped. */
const CREW_SLOW = 2.4, CREW_OUT = 20, CREW_AT_CAR = 14, CREW_WALK = 55;
/** On foot the player is caught by an officer this near for this long; at the wheel, stopped with an officer this near for this long. */
const CATCH = 1.8, CATCH_TIME = 1, BOXED = 3.6, BOXED_TIME = 2;
/** At the wheel the player counts as stopped below this, m/s. */
const STOPPED = 2;

/** What the police need of the streets, given by the game. Game space where it says so. */
export interface Streets {
  /** Makes a patrol car standing on the road at a spot (map x, y, height), pointing along `heading`; null when it cannot. */
  car: (x: number, y: number, z: number, heading: number, pitch: number, unmarked: boolean) => Vehicle | null;
  /** Puts one down somewhere else on the road, pointing along `heading` and moving at `speed` m/s. */
  put: (car: Vehicle, x: number, y: number, z: number, heading: number, speed: number) => void;
  /** Takes one away for good. */
  scrap: (car: Vehicle) => void;
  /** How far a line from a point (game space) gets before it meets something solid that is not `but`; null when nothing within `max`. */
  ray: (x: number, y: number, z: number, dx: number, dy: number, dz: number, max: number, but: Vehicle) => number | null;
  /** The cars of the traffic. */
  traffic: () => readonly Car[];
  /** Has the ground at this spot been loaded? */
  ready: (x: number, y: number) => boolean;
}

/** A patrol car after the player, and the two in it. */
interface Chaser {
  car: Vehicle;
  crew: Fighter[];
  way: number[] | null;
  next: number;
  replan: number;
  /** Seconds it has wanted to move and has not; seconds left of backing out; how many times it has had to. */
  stuck: number;
  backing: number;
  jams: number;
  /** Seconds until the crew, just got in, are sitting. */
  settle: number;
  /** Seconds it has been held up by what is in front; seconds left of pushing on past it regardless. */
  held: number;
  pushing: number;
  /** Going round what is in front: how far to the right of its line it is making for (to the left when negative), metres, and for how much longer. */
  side: number;
  sideFor: number;
  /** With nothing more to chase: where it drives off to. */
  away: { x: number; y: number } | null;
  /** A black four-by-four (level 5): no beacons, and its crew shoot. */
  unmarked: boolean;
  /** Seconds before another knock against the player's car is counted. */
  rammed: number;
  /** Seconds until it may next make up ground out of sight. */
  hop: number;
}

/** Patrol cars stood across a street. */
interface Block { cars: Vehicle[]; x: number; y: number }

/** The player as the police see them. `speed` is the car's when at the wheel. */
export interface Suspect { x: number; y: number; z: number; speed: number; onFoot: boolean; down: boolean; /** Which way they are moving, m/s east and north. */ vx: number; vy: number }

/** An officer who has left the crowd to deal with the player. */
interface Officer {
  f: Fighter;
  /** The way along the walkways being followed, flat [x, y, z, …], and the next point of it. */
  way: number[] | null;
  next: number;
  replan: number;
  /** The patrol car it came in, if any. */
  ride: Chaser | null;
  /** The roadblock it stands at, if any. */
  post: Block | null;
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
  /** Set by the game: the streets, for the patrol cars (step 13.3). Without it there are none. */
  streets: Streets | null = null;
  /** Called when the player is arrested. */
  onArrest: (() => void) | null = null;
  /** For the checks: patrol cars sent, times one had to back out of where it was stuck, and arrests. */
  carsSent = 0;
  jams = 0;
  arrests = 0;
  readonly chasers: Chaser[] = [];
  /** Step 13.4. For the checks: knocks against the player's car, roadblocks set, shots fired by officers' leave. */
  rams = 0;
  blocksSet = 0;
  readonly blocks: Block[] = [];
  /** The player has fired since the heat began: from level 3 the officers shoot. */
  gunfight = false;
  /** For the checks: times a car far off and unseen was moved on along its way. */
  hops = 0;
  /** For the checks: this many cars after the player whatever the level. */
  forceCars: number | null = null;
  private blockWait = 0;
  private carWait = 0;
  private held = 0;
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

  /** Step 13.5. Can any of the police see the player now; for how long none has (seconds); where the player was last seen or reported. */
  seen = false;
  lost = 0;
  readonly last = { x: 0, y: 0 };
  /** The circle the police are searching, for the map; null while they can see the player, or there is no heat. */
  search: { x: number; y: number; r: number } | null = null;
  /** For the checks: how many times the heat has ebbed away to nothing. */
  shaken = 0;
  /** How much of the present level has ebbed, 0 to 1. */
  cool = 0;
  private look = 0;
  private wasLevel = 0;

  /** The player has fired a shot (told by the game). */
  fired(): void {
    if (this.on && this.heat.on) this.gunfight = true;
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
    this.officers.push({ f, way: null, next: 0, replan: 0, ride: null, post: null, wasX: f.x, wasY: f.y, stuck: 0, onlooker: { key: f, patrol: true, gone: () => f.state === OUT } });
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
    if (level === 0 && heat.value < 0.01) this.gunfight = false;
    const real = p;
    // ---- seen or not (step 13.5)
    if ((this.look -= dt) <= 0) { this.look = 0.25; this.seen = level >= 1 && !real.down && this.seeing(real.x, real.y, real.z, false).length > 0; }
    if (this.seen || level > this.wasLevel) { this.last.x = real.x; this.last.y = real.y; this.lost = 0; } else this.lost += dt;
    this.wasLevel = level;
    const hiding = level >= 1 && !real.down && this.lost > LOSE;
    this.search = hiding ? { x: this.last.x, y: this.last.y, r: SEARCH + SEARCH_MORE * level } : null;
    if (hiding && this.lost > EBB_AFTER) {
      const outside = Math.hypot(real.x - this.last.x, real.y - this.last.y) > this.search!.r;
      // (A whole level at a time, so that the level stands until its time is up; being seen starts the time again.)
      this.cool += (dt * (outside ? 2 : 1)) / (EBB + EBB_MORE * level);
      if (this.cool >= 1) {
        this.cool = 0;
        heat.set(level - 1);
        this.wasLevel = level - 1;
        if (level === 1) { this.shaken++; this.search = null; }
      }
    } else if (!hiding) this.cool = 0;
    // What the police go by: the player while they can see them, else a person on foot where the player was last seen.
    const k: Suspect = hiding ? { x: this.last.x, y: this.last.y, z: real.z, speed: 0, onFoot: true, down: false, vx: 0, vy: 0 } : real;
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
    let nearest = Infinity, afoot = Infinity, shooting = 0;
    this.drive(dt, k, level);
    for (let i = this.officers.length - 1; i >= 0; i--) {
      const o = this.officers[i], f = o.f;
      if (!this.fighters()?.sim.fighters.includes(f)) { this.officers.splice(i, 1); continue; }
      if (f.state === OUT) continue;
      const d = Math.hypot(p.x - f.x, p.y - f.y);
      if (f.riding) continue;
      // One who came by car goes back to it when the player has driven off, or when there is nothing more to do.
      if (o.ride && this.backToCar(o, dt, level < 2 || p.down || (!k.onFoot && d > 30))) continue;
      // One at a roadblock stands by it until the player is near.
      if (o.post) {
        if (!this.blocks.includes(o.post)) o.post = null;
        else if ((d > BLOCK_CREW || hiding) && level >= 2 && !p.down) { f.goal = null; f.target = null; f.watch = k; continue; }
      }
      afoot = Math.min(afoot, d);
      if (level < 1 || p.down) {
        f.target = null;
        // Nothing to do here any more: back to the round.
        if (this.dismiss(o)) this.officers.splice(i, 1);
        continue;
      }
      nearest = Math.min(nearest, d);
      f.watch = k;
      // Shooting (step 13.4): from level 3 once the player has fired, and the crews of the black cars always.
      f.lethal = (level >= RAM_LEVEL && this.gunfight) || (level >= UNMARKED_LEVEL && o.ride?.unmarked === true);
      // (No more than a few at once: two at level 3, one more with each level. The rest close in.)
      if (f.lethal && shooting < level - 1 && d < SHOOTS && this.sight(f.x, f.y, f.z + 1.6, p.x, p.y, p.z)) { shooting++; f.goal = null; o.way = null; f.target = 'player'; continue; }
      f.target = null;
      const dk = hiding ? Math.hypot(k.x - f.x, k.y - f.y) : d;
      if (dk > (hiding ? 6 : level >= 2 ? 1.5 : STOP_AT)) this.send(o, dt, k.x, k.y, level >= 2 || dk > 14);
      else { f.goal = null; o.way = null; o.stuck = 0; }
      if (level === 1 && !hiding && !this.hailed && d < HAIL && this.sight(f.x, f.y, f.z + 1.6, p.x, p.y, p.z)) {
        this.hailed = true;
        this.hailedFor = this.standing = 0;
        this.lines.say('Officer', pick(this.random, ['You. Stand still. Documents.', 'Stop there. We want a word.', 'Do not move. Patrol police.']), 3.5);
      }
    }
    // ---- arrest (step 13.3): caught on foot, or stopped at the wheel with an officer at the door
    if (level >= 2 && !p.down) {
      const caught = p.onFoot ? afoot < CATCH : p.speed < STOPPED && afoot < BOXED;
      this.held = caught ? this.held + dt * (p.onFoot && p.speed > 2.5 ? 0.5 : 1) : Math.max(0, this.held - dt * 2);
      if (this.held >= (p.onFoot ? CATCH_TIME : BOXED_TIME)) {
        this.held = 0;
        this.arrests++;
        this.lines.say('Officer', pick(this.random, ['That is enough. You are coming with us.', 'Hands. Slowly. You know how this goes.', 'Finished? Good. In the car.']), 4);
        this.onArrest?.();
      }
    } else this.held = 0;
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

  // ---------------------------------------------------------------- step 13.3: patrol cars

  /** Sends a patrol car with two officers in it, from a lane out of the player's sight. */
  private dispatch(p: Suspect, unmarked: boolean): boolean {
    const streets = this.streets, fighters = this.fighters();
    if (!streets || !fighters) return false;
    for (let k = 0; k < 30; k++) {
      const at = this.nav.randomSpot(true, p.x, p.y, CAR_NEAR, CAR_FAR, this.random, this.spot), s = this.spot;
      if (!at || this.nav.laneJunction[at.line] >= 0 || this.nav.laneBus[at.line] || !this.hidden(s.x, s.y) || !streets.ready(s.x, s.y)) continue;
      if (streets.traffic().some((c) => Math.hypot(c.x - s.x, c.y - s.y) < 10)) continue;
      const heading = Math.atan2(s.dx, s.dy), car = streets.car(s.x, s.y, s.z, heading, 0, unmarked);
      if (!car) return false;
      car.beacons = !unmarked;
      car.parked = false;
      const chaser: Chaser = { car, crew: [], way: null, next: 0, replan: 0, stuck: 0, backing: 0, jams: 0, settle: 0, held: 0, pushing: 0, side: 0, sideFor: 0, away: null, unmarked, rammed: 0, hop: 0 };
      for (const seat of [0, 1] as const) {
        const look = Math.floor(this.random() * 4) * 256 + 8192 * (3 + Math.floor(this.random() * 3)) + OFFICER_LOOK;
        const f = fighters.spawn('foe', s.x, s.y, heading, dressFromLook(look), look, true);
        f.officer = true;
        fighters.seat(f, car, seat);
        chaser.crew.push(f);
        this.officers.push({ f, way: null, next: 0, replan: 0, ride: chaser, post: null, wasX: f.x, wasY: f.y, stuck: 0, onlooker: { key: f, patrol: true, gone: () => f.state === OUT } });
      }
      this.chasers.push(chaser);
      this.carsSent++;
      return true;
    }
    return false;
  }

  /** An officer on foot who came by car makes for it and gets in, when `leave` says to. True while they are doing so. */
  private backToCar(o: Officer, dt: number, leave: boolean): boolean {
    const c = o.ride!, f = o.f, fighters = this.fighters();
    if (!leave || !fighters || !this.chasers.includes(c) || c.car.dead || c.car.upright < 0.5) return false;
    const seat = c.crew.indexOf(f) === 0 ? 0 : 1, door = fighters.doorOf(c.car, seat), d = Math.hypot(door.x - f.x, door.y - f.y);
    // Left far behind: it is a walk home.
    if (d > 90) { o.ride = null; return false; }
    if (d < 1.3 || (o.stuck > 3 && d < 4)) { fighters.getIn(f, c.car, seat); c.settle = 1.4; o.stuck = 0; return true; }
    f.watch = null;
    this.send(o, dt, door.x, door.y, true);
    return true;
  }

  /** The patrol cars: sent, driven, and given up. */
  private drive(dt: number, p: Suspect, level: number): void {
    const streets = this.streets, fighters = this.fighters();
    if (!streets || !fighters) return;
    this.carWait -= dt;
    if (!p.down && this.chasers.length < (this.forceCars ?? CARS[level]) && this.carWait <= 0) this.carWait = this.dispatch(p, level >= UNMARKED_LEVEL) ? CAR_EVERY : 1;
    this.roadblocks(dt, p, level);
    for (let i = this.chasers.length - 1; i >= 0; i--) {
      const c = this.chasers[i], car = c.car, o = car.object.position, x = o.x, y = -o.z;
      const crew = c.crew.filter((f) => f.state !== OUT && fighters.sim.fighters.includes(f));
      const aboard = crew.filter((f) => f.riding), d = Math.hypot(p.x - x, p.y - y);
      // (Taken by the player: it is theirs to drive now.)
      if (car.owned) car.pilot = null;
      const gone = !car.object.parent || car.owned;
      // Given up: the car is gone or taken, nobody is left to drive it, or the heat is off and it is out of sight.
      if (gone || !crew.length || ((level < 2 || p.down) && aboard.length === crew.length && (d > 150 || this.hidden(x, y)))) {
        if (!gone) {
          if (aboard.length === crew.length && crew.length) { for (const f of crew) fighters.remove(f); streets.scrap(car); }
          else { car.pilot = null; car.parked = true; car.abandoned = true; }
        }
        for (const q of this.officers) if (q.ride === c) q.ride = null;
        this.chasers.splice(i, 1);
        continue;
      }
      // Left a long way behind, or where the ground is no longer loaded: taken away. Left by its crew for good: it stands where it is.
      if (d > 330 || (d > 120 && !streets.ready(x, y))) {
        for (const f of aboard) fighters.remove(f);
        streets.scrap(car);
        for (const q of this.officers) if (q.ride === c) q.ride = null;
        this.chasers.splice(i, 1);
        this.carWait = Math.min(this.carWait, 2);
        continue;
      }
      if (!aboard.length && !this.officers.some((q) => q.ride === c)) {
        car.pilot = null; car.parked = true; car.abandoned = true;
        this.chasers.splice(i, 1);
        continue;
      }
      c.settle -= dt;
      // A knock against the player's car, counted.
      c.rammed -= dt;
      if (!p.onFoot && d < car.shape.halfLength + 3.2 && c.rammed <= 0 && Math.hypot(car.body.linvel().x - p.vx, -car.body.linvel().z - p.vy) > 3) { c.rammed = 2; this.rams++; }
      const driver = c.crew[0], driving = driver.riding && driver.state !== OUT && c.settle <= 0 && aboard.length === crew.length;
      if (!driving || car.dead || car.upright < 0.5) {
        car.pilot = BRAKE;
        // The car is finished, or on its roof: out, those who can.
        if ((car.dead || car.overturned > 1.5) && Math.abs(car.speed) < CREW_SLOW) for (const f of aboard) fighters.getOut(f);
        continue;
      }
      // ---- out to make the arrest
      const slow = Math.abs(car.speed) < CREW_SLOW;
      // (Held up short of a player who is going nowhere, a queue in the way: they walk the rest.)
      const heldUp = d < CREW_WALK && (c.backing > 0 || c.stuck > 1.2 || c.held > 0.8 || c.jams > 0) && (p.onFoot || p.speed < STOPPED);
      if (level >= 2 && !p.down && slow && (heldUp || (p.onFoot ? d < CREW_OUT : p.speed < STOPPED && d < CREW_AT_CAR))) {
        for (const f of aboard) fighters.getOut(f);
        car.pilot = BRAKE;
        continue;
      }
      car.pilot = this.pedals(c, dt, p, level, d);
      // Stuck for good where nobody is looking, or gone a long way off (the way round a divided avenue): taken away, and another is sent.
      if (((c.jams >= 4 || (level >= 2 && d > 250)) && this.hidden(x, y))) {
        for (const f of crew) fighters.remove(f);
        streets.scrap(car);
        for (const q of this.officers) if (q.ride === c) q.ride = null;
        this.chasers.splice(i, 1);
        this.carWait = 2;
      }
    }
  }

  /** What the driver of a patrol car does this frame. */
  private pedals(c: Chaser, dt: number, p: Suspect, level: number, d: number): { throttle: number; steer: number; handbrake: boolean } {
    const streets = this.streets!, car = c.car, o = car.object.position, x = o.x, y = -o.z, h = car.heading, v = car.speed;
    const sin = Math.sin(h), cos = Math.cos(h);
    if (!streets.ready(x, y)) return BRAKE;
    // ---- where to: the player when near and in view, else the next point of the way along the lanes
    let ax = p.x, ay = p.y;
    const chase = level >= 2 && !p.down;
    const direct = d < CAR_DIRECT && this.sight(x, y, o.y + 1.2, p.x, p.y, p.z);
    let top = CHASE_SPEED, tx = p.x, ty = p.y;
    if (!chase) {
      // Nothing to chase: it drives off, and is taken away once out of sight.
      if (!c.away) {
        c.away = { x, y };
        for (let k = 0; k < 20; k++) if (this.nav.randomSpot(true, x, y, 150, 260, this.random, this.spot)) { c.away = { x: this.spot.x, y: this.spot.y }; break; }
        c.way = null;
        car.beacons = false;
      }
      top = 11; tx = ax = c.away.x; ty = ay = c.away.y;
      if (Math.hypot(tx - x, ty - y) < 12) return BRAKE;
    } else if (c.away) { c.away = null; c.way = null; car.beacons = !c.unmarked; }
    if ((!direct || !chase) && this.router) {
      if ((c.replan -= dt) <= 0 || !c.way) {
        c.replan = 1.2 + this.random() * 0.4;
        c.way = this.router.find(x, y, tx, ty, true, h)?.pts ?? null;
        c.next = 3;
      }
      const way = c.way;
      if (way && way.length >= 6) {
        const reach = Math.max(6, Math.abs(v) * 0.6);
        while (c.next < way.length - 3 && Math.hypot(way[c.next] - x, way[c.next + 1] - y) < reach) c.next += 3;
        ax = way[c.next]; ay = way[c.next + 1];
        // Far off and out of the player's sight it makes up ground: it is moved on along its way, faster than the
        // traffic would let it drive, to a spot that is out of sight too and has nothing standing on it.
        if (chase && d > HOP_BEYOND && (c.hop -= dt) <= 0 && this.hidden(x, y)) {
          c.hop = HOP_EVERY;
          let k = c.next, gone = Math.hypot(ax - x, ay - y);
          while (k < way.length - 3 && gone < HOP) { gone += Math.hypot(way[k + 3] - way[k], way[k + 4] - way[k + 1]); k += 3; }
          const nx = way[k], ny = way[k + 1], from = Math.max(3, k - 3);
          const facing = k > from ? Math.atan2(nx - way[from], ny - way[from + 1]) : h;
          const free = (ox: number, oy: number): boolean => Math.hypot(ox - nx, oy - ny) > 8;
          if (gone >= HOP && Math.hypot(p.x - nx, p.y - ny) > HOP_BEYOND - 15 && this.hidden(nx, ny) && streets.ready(nx, ny)
            && streets.traffic().every((t) => free(t.x, t.y))
            && this.chasers.every((q) => q === c || free(q.car.object.position.x, -q.car.object.position.z))
            && this.blocks.every((b) => b.cars.every((q) => free(q.object.position.x, -q.object.position.z)))) {
            streets.put(car, nx, ny, way[k + 2], facing, 12);
            c.next = Math.min(way.length - 3, k + 3);
            c.stuck = c.backing = c.held = c.side = 0;
            this.hops++;
            return { throttle: 1, steer: 0, handbrake: false };
          }
        }
      }
    } else if (direct) {
      c.way = null;
      // A little ahead of a player on the move, so as to come alongside and not into the back of them.
      const lead = Math.min(1, d / 25);
      ax += p.vx * lead; ay += p.vy * lead;
    }
    const off = Math.atan2(ax - x, ay - y) - h, angle = Math.atan2(Math.sin(off), Math.cos(off));
    let steer = Math.max(-1, Math.min(1, angle * 1.7));
    // ---- how fast: slower into a bend, no faster than the player once near, and no faster than what is in front allows
    let want = top * Math.max(0.28, 1 - Math.abs(angle) * 0.85);
    // From level 3 it does not hold back from a player who is driving: it goes into them.
    const ram = chase && level >= RAM_LEVEL && !p.onFoot && p.speed > RAM_ABOVE;
    if (ram && direct) want = Math.max(want, Math.min(top, p.speed + 7));
    else if (chase && d < 16) want = Math.min(want, p.speed + (d < 8 ? 0 : 3.5));
    // (No faster toward a player who is going slowly than it can pull up from, short of them.)
    if (chase && !ram) want = Math.min(want, p.speed + Math.sqrt(10 * Math.max(0, d - 11)));
    // By a player who has stopped it stops too, a little way off when they are not on the road, and the crew walk the rest.
    if (chase && d < 12 && p.speed < STOPPED) want = 0;
    const L = car.shape.halfLength, look = 5 + Math.abs(v) * 0.9;
    const hit = streets.ray(x + sin * (L + 0.2), o.y + 0.55, o.z - cos * (L + 0.2), sin, 0, -cos, look, car);
    const free = want, pushing = c.pushing > 0;
    if (pushing) c.pushing -= dt;
    // (Pushing on: only something right against the bumper stops it, and then the backing out below takes over.)
    if (hit !== null && !(ram && d < look + 4)) want = Math.min(want, pushing ? Math.max(hit < 0.8 ? 0 : 4.5, (hit - 2.2) * 1.3) : Math.max(0, hit - 2.2) * 1.3);
    // People on foot in its way (step 13.7): it brakes for them as for a car standing there.
    for (const w of this.people.walkers) {
      const rx = w.x - x, ry = w.y - y;
      if (Math.abs(rx) > 40 || Math.abs(ry) > 40 || w.state === DOWN) continue;
      const along = rx * sin + ry * cos - L, across = rx * cos - ry * sin;
      if (along < -0.5 || along > look || Math.abs(across) > car.shape.halfWidth + 0.9) continue;
      want = Math.min(want, Math.max(0, along - 2) * 1.3);
    }
    // ---- the traffic: how far ahead the first car is in a strip `off` metres to the right of this car's line
    const W = car.shape.halfWidth, traffic = streets.traffic();
    let slowest = 0;
    const firstIn = (off: number, reach: number): number => {
      let first = Infinity;
      for (const t of traffic) {
        const rx = t.x - x, ry = t.y - y;
        if (Math.abs(rx) > 45 || Math.abs(ry) > 45) continue;
        const along = rx * sin + ry * cos - t.halfLength - L, across = rx * cos - ry * sin - off;
        if (along < -1.5 || along > reach || Math.abs(across) > t.halfWidth + W + 0.45) continue;
        if (along < first) { first = along; slowest = Math.max(0, t.v * Math.cos(t.heading - h)); }
      }
      return first;
    };
    /** Is the strip clear of traffic, and of anything solid on the way over to it? */
    const clear = (off: number): boolean => {
      if (firstIn(off, 24) < 24) return false;
      const fx = sin * 11 + cos * off, fz = -cos * 11 + sin * off, far = Math.hypot(fx, fz);
      return streets.ray(x + sin * (L + 0.2), o.y + 0.55, o.z - cos * (L + 0.2), fx / far, 0, fz / far, far, car) === null;
    };
    if (c.sideFor > 0) c.sideFor -= dt;
    const ahead = firstIn(0, look);
    if (ahead === Infinity) { if (c.sideFor <= 0) c.side = 0; }
    else if (chase && c.sideFor <= 0) {
      // Round it: the nearer strip first, and the side the way leads to before the other.
      const turn = angle >= 0 ? 1 : -1;
      c.side = 0;
      for (const off of [3.2 * turn, -3.2 * turn, 6.4 * turn, -6.4 * turn]) if (clear(off)) { c.side = off; c.sideFor = 1.6; break; }
    }
    if (c.side !== 0) {
      steer = Math.max(-1, Math.min(1, (angle * 0.4 + Math.atan2(c.side, 10)) * 1.7));
      want = Math.min(want, 15);
      const there = firstIn(c.side, look);
      if (there < Infinity && !pushing) want = Math.min(want, slowest + Math.max(0, there - 1.5) * 1.2);
    } else if (ahead < Infinity && !pushing) {
      // (Asked again: looking over the strips beside has changed `slowest`.)
      const first = firstIn(0, look);
      want = Math.min(want, slowest + Math.max(0, first - 1.5) * 1.2);
    }
    // In a chase it does not sit in a queue: held up for a second with the player still far off, it pushes on round for a few.
    if (chase && d > 14 && want < 2 && free > 4 && !pushing) { if ((c.held += dt) > 1) { c.held = 0; c.pushing = 4; } } else c.held = Math.max(0, c.held - dt);
    if (pushing) want = Math.min(want, 7);
    // ---- stuck against something: back out, turning the other way
    if (c.backing > 0) {
      c.backing -= dt;
      return { throttle: -1, steer: -steer, handbrake: false };
    }
    // (Wanting to go and not going, whatever it is that stands in the way: a wall, or a car standing across its nose.)
    const wants = free > 4 && !(chase && d < 12 && p.speed < STOPPED) && !(chase && d < 16 && p.speed < 1);
    if ((want > 2 || wants) && Math.abs(v) < 0.6) c.stuck += dt; else c.stuck = Math.max(0, c.stuck - dt * 2);
    if (c.stuck > 2.2) { c.stuck = 0; c.backing = 1.5; c.jams++; this.jams++; }
    const err = want - v;
    if (want <= 0.2 && Math.abs(v) < 0.7) return { throttle: 0, steer, handbrake: true };
    return { throttle: err > 0.4 ? 1 : err < -1.2 && v > 0.8 ? -1 : 0, steer, handbrake: false };
  }

  // ---------------------------------------------------------------- step 13.4: roadblocks

  /** Roadblocks: set ahead of a player who is driving, and cleared away behind them. */
  private roadblocks(dt: number, p: Suspect, level: number): void {
    const streets = this.streets, fighters = this.fighters();
    if (!streets || !fighters) return;
    this.blockWait -= dt;
    if (level >= BLOCK_LEVEL && !p.down && !p.onFoot && p.speed > BLOCK_ABOVE && !this.blocks.length && this.blockWait <= 0) this.blockWait = this.block(p) ? BLOCK_EVERY : 1.5;
    for (let i = this.blocks.length - 1; i >= 0; i--) {
      const b = this.blocks[i], d = Math.hypot(b.x - p.x, b.y - p.y);
      // (A car of it that the player has taken is theirs.)
      b.cars = b.cars.filter((car) => car.object.parent && !car.owned);
      for (const car of b.cars) car.pilot = BRAKE;
      if (b.cars.length && !((level < BLOCK_LEVEL || p.down || d > BLOCK_GONE) && (d > 320 || this.hidden(b.x, b.y)))) continue;
      for (const car of b.cars) streets.scrap(car);
      for (const o of this.officers) if (o.post === b) { o.post = null; if (Math.hypot(o.f.x - p.x, o.f.y - p.y) > 60) fighters.remove(o.f); }
      this.blocks.splice(i, 1);
    }
  }

  /** Stands patrol cars across a wide street ahead of the player, out of sight, with two officers behind them. */
  private block(p: Suspect): boolean {
    const streets = this.streets!, fighters = this.fighters()!, nav = this.nav, speed = Math.hypot(p.vx, p.vy);
    if (speed < 1) return false;
    const ux = p.vx / speed, uy = p.vy / speed, traffic = streets.traffic();
    for (let k = 0; k < 40; k++) {
      const at = nav.randomSpot(true, p.x + ux * BLOCK_AHEAD, p.y + uy * BLOCK_AHEAD, 0, 55, this.random, this.spot), s = this.spot;
      if (!at || nav.laneJunction[at.line] >= 0 || nav.laneBus[at.line] || !(nav.laneLeft[at.line] || nav.laneRight[at.line])) continue;
      const along = (s.x - p.x) * ux + (s.y - p.y) * uy;
      if (along < 90 || Math.abs(s.dx * ux + s.dy * uy) < 0.6 || !this.hidden(s.x, s.y) || !streets.ready(s.x, s.y)) continue;
      // How far the roadway runs to either side of this lane: lanes are looked for a lane's width apart.
      const x = s.x, y = s.y, z = s.z, dx = s.dx, dy = s.dy, rx = dy, ry = -dx;
      // (A strip with no lane on it, a middle line or a narrow island, does not end the roadway; two do.)
      let lo = 0, hi = 0;
      for (let off = 3.2, gap = 0; off <= 16 && gap < 2; off += 3.2) if (nav.fromLanes(x + rx * off, y + ry * off, z, 1.7) < 1.7) { hi = off; gap = 0; } else gap++;
      for (let off = -3.2, gap = 0; off >= -16 && gap < 2; off -= 3.2) if (nav.fromLanes(x + rx * off, y + ry * off, z, 1.7) < 1.7) { lo = off; gap = 0; } else gap++;
      const a = lo - 1.7, width = hi + 1.7 - a, n = Math.max(1, Math.min(3, Math.round(width / 4.6)));
      const spots: number[] = [];
      for (let i = 0; i < n; i++) spots.push(a + (width * (i + 0.5)) / n);
      if (spots.some((off) => traffic.some((c) => Math.hypot(c.x - x - rx * off, c.y - y - ry * off) < 8))) continue;
      const block: Block = { cars: [], x, y }, heading = Math.atan2(dx, dy) + Math.PI / 2;
      for (const off of spots) {
        const car = streets.car(x + rx * off, y + ry * off, z, heading, 0, false);
        if (!car) break;
        car.beacons = true;
        car.parked = false;
        car.pilot = BRAKE;
        block.cars.push(car);
      }
      if (!block.cars.length) return false;
      // The two officers stand behind the cars, on the side away from the player.
      const far = dx * ux + dy * uy > 0 ? 1 : -1;
      for (const off of [a + width * 0.3, a + width * 0.7]) {
        const look = Math.floor(this.random() * 4) * 256 + 8192 * (3 + Math.floor(this.random() * 3)) + OFFICER_LOOK;
        const f = fighters.spawn('foe', x + rx * off + dx * far * 2.6, y + ry * off + dy * far * 2.6, Math.atan2(-ux, -uy), dressFromLook(look), look, true);
        f.officer = true;
        this.officers.push({ f, way: null, next: 0, replan: 0, ride: null, post: block, wasX: f.x, wasY: f.y, stuck: 0, onlooker: { key: f, patrol: true, gone: () => f.state === OUT } });
      }
      this.blocks.push(block);
      this.blocksSet++;
      return true;
    }
    return false;
  }
}

const BRAKE = { throttle: 0, steer: 0, handbrake: true };

const pick = <T>(random: () => number, list: T[]): T => list[Math.floor(random() * list.length)];

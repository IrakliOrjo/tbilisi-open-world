// Step 7.1: people who walk the sidewalks.
//
// Each walker follows one walkway to its end, then picks another from those
// that meet there: busier ones more often, and rather onward than back the
// way they came. They keep to the right of the walkway, so two streams pass
// each other. Before a crossing over traffic they stop and look: at a zebra
// the cars give way to them; anywhere else they wait for a gap.
//
//
// At a bus stop people stand and wait. When a bus pulls up they walk to its
// doors and are gone; one or two get off and walk away (step 7.4).
//
// A shot, or a pistol pointed their way, frightens them (step 8.4): those near
// run from it, along the walkways and still minding the cars; those further
// off stop and look, then hurry away. After a while they walk again.
//
// Someone hit by a bullet (step 8.5) falls and stays down if it struck the head
// or the body; struck in an arm or a leg they stagger, then run (a leg slows
// them), and fall at the second hit.
//
// A punch (step 8.6) makes them stagger; the third knocks them to the ground,
// where they lie a few seconds, then get up and run. Those close by back off.
//
// Nothing here draws: crowd.ts does that from the positions worked out here.
import type { Nav, Spot } from './nav.ts';
import { PATH_CROSSING, PATH_LINK, PATH_STEPS } from './nav.ts';
import type { Car, TrafficSim } from './trafficSim.ts';
import { passerbyOf, pickKind } from './passersby.ts';

export const WALK = 0, WAIT = 1, STAND = 2, BOARD = 3, ALIGHT = 4, HURT = 5, DOWN = 6, FLOORED = 7;
export type BodyPart = 'head' | 'torso' | 'arm' | 'leg';
/** Where the doors of a bus and of a minibus are, in metres ahead of its middle. */
const DOORS = [[4.7, 0.35, -4.1], [0.8]];
/** Over this many metres before a crossing the people on a walkway draw in to its line. */
const NARROWS = 3;
/** A shot makes people within NEAR metres run, and people within HEARD metres stop and look. A running person does RUN m/s. */
const NEAR = 30, HEARD = 80, RUN = 4.3;
/** A raised pistol frightens those it points at, this far and this wide (radians either side). */
const POINTED = 16, POINTED_WIDE = 0.45;
// Step 8.8. A car going slower than KNOCK (m/s, about 11 km/h) only pushes someone aside; from there up to KILL (about
// 30 km/h) it knocks them down, and they get up again unless already hurt; faster than that, they stay down.
const KNOCK = 3, KILL = 8.5;

/** A car that people must get out of the way of (the one the player drives). Map metres; `heading` clockwise from north. */
/** A car on the move that people must get clear of. */
export interface Hazard { x: number; y: number; /** Its height, when known: a car on a bridge is no danger to people below. */ z?: number; heading: number; speed: number; halfLength: number; halfWidth: number; /** Driven by somebody else (step 13.3: the police): what it does is not the player's doing. */ others?: boolean }

export class Walker {
  id = 0;
  path = 0;
  /** 1 walking from the walkway's first point to its last, -1 the other way. */
  dir = 1;
  /** Metres from the walkway's first point. */
  s = 0;
  /** This walker's own pace, m/s, and the speed right now. */
  pace = 1.35;
  speed = 0;
  state = WALK;
  timer = 0;
  /** Where to go at the end of this walkway; -1 until chosen. */
  next = -1;
  /** How far to the right of the walkway's line (to the left when negative), and where in its width this walker likes to be. */
  side = 0;
  liking = 0;
  /** A step to the right (to the left when negative) round somebody in the way, which fades once they are past. */
  dodge = 0;
  // Where the walker is drawn: map x and y, height, heading clockwise from north.
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  /** A push off the walkway (stepping round the player, jumping clear of a car) that fades away. */
  pushX = 0;
  pushY = 0;
  /** Seconds left of hurrying. */
  hurry = 0;
  /** Seconds left of running from danger, and where the danger is. */
  fear = 0;
  dangerX = 0;
  dangerY = 0;
  /** Seconds left of standing and looking toward a shot heard from further off, and how long to hurry away after. */
  gaze = 0;
  after = 0;
  /** Two for someone unhurt; at nothing they are down. */
  health = 2;
  /** Seconds since being hit (HURT) or falling (DOWN), for the motion. */
  since = 0;
  /** Punches taken; and, knocked to the ground, how many seconds the getting up at the end takes. */
  punches = 0;
  rise = 0;
  /** Hit in a leg: cannot run properly. */
  limp = false;
  /** Where bullets struck, seven numbers each: the bone, then a point and a direction beside that bone (see crowd.ts). */
  wounds: number[] = [];
  /** Metres walked, for the stride; and how much of a walk (not a stand) the pose is, 0–1. */
  walked = 0;
  moving = 0;
  /** The crossing being walked over, or waited at; -1 for none. */
  crossing = -1;
  waitingAt = -1;
  /** Clothes and build, packed (see crowd.ts). */
  look = 0;
  /** For people standing at a bus stop: which one. */
  stop = -1;
  /** For people getting on a bus: the door they are walking to. */
  toX = 0;
  toY = 0;
  /** The game's correction to the height from the map file, once the real ground is known. */
  lift = 0;
  alive = true;
  /** Step 13.2: an officer on patrol. They do not run from danger; the game (police.ts) decides what they do about it. */
  officer = false;
}

const turnTo = (from: number, to: number, most: number): number => {
  const d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + Math.max(-most, Math.min(most, d));
};

export class PeopleSim {
  readonly walkers: Walker[] = [];
  /** Set by the game each frame: the player on foot (map x, y; null at the wheel), and cars to jump clear of. */
  player: { x: number; y: number } | null = null;
  hazards: Hazard[] = [];
  /** Set by the game each frame: a pistol held up (map x, y; where it points, clockwise from north), or null. */
  threat: { x: number; y: number; heading: number } | null = null;
  /** Do people step round each other (step 8.10)? Switched off only by the checks, to compare. */
  stepRound = true;
  /** Set by the game each frame: things that sit still on the walkways (the stray dogs), stepped round like someone standing. Map metres. */
  others: readonly { x: number; y: number; z: number }[] = [];
  /** How many people have been set running, for the checks. */
  frightened = 0;
  /** How many people have fallen, for the checks; and how long the stagger after a hit lasts, seconds. */
  fallen = 0;
  stagger = 0.9;
  /** How long falling to the ground takes, seconds (set from the motion); and how many people fists have floored. */
  fallTime = 1.6;
  floored = 0;
  /** How many people cars have knocked down, and how many of those did not get up, for the checks. */
  knocked = 0;
  killed = 0;
  /** The last of them, and how fast the car was going, for the checks. */
  lastKnocked: { who: Walker; speed: number; state: number } | null = null;
  /** Set by the game (step 13.1): one of the player's cars has knocked this walker down; `killed` when they will not get up. */
  onRunDown: ((w: Walker, killed: boolean) => void) | null = null;
  private readonly nav: Nav;
  private readonly traffic: TrafficSim | null;
  private readonly random: () => number;
  private nextId = 1;
  private readonly spot: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  private readonly peek: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  /** Bus stops that have their people. */
  private readonly served = new Map<number, Walker[]>();
  /** When the people of a stop last got on a bus. */
  private readonly emptied = new Map<number, number>();
  /** How many people have got on and off buses, for the checks. */
  boarded = 0;
  alighted = 0;
  private time = 0;

  /** Walkways (not crossings) whose first or last corner is at a crossing. */
  private readonly kerbA: Uint8Array;
  private readonly kerbB: Uint8Array;

  constructor(nav: Nav, traffic: TrafficSim | null, random: () => number) {
    this.nav = nav;
    this.traffic = traffic;
    this.random = random;
    const n = nav.paths.count, cross = (node: number): number => (nav.nodePaths[node].some((o) => nav.pathKind[o] === PATH_CROSSING) ? 1 : 0);
    this.kerbA = new Uint8Array(n);
    this.kerbB = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (nav.pathKind[i] === PATH_CROSSING) continue;
      this.kerbA[i] = cross(nav.pathA[i]);
      this.kerbB[i] = cross(nav.pathB[i]);
    }
  }

  private make(): Walker {
    const w = new Walker(), r = this.random;
    w.id = this.nextId++;
    w.pace = 1.1 + r() * 0.5;
    w.liking = r() * 0.8 - 0.1;
    // Shirt, trousers, skin, hair, build, sleeves: see crowd.ts for how the number is read.
    w.look = Math.floor(r() * 16) + 16 * Math.floor(r() * 16) + 256 * Math.floor(r() * 4) + 1024 * Math.floor(r() * 8) + 8192 * Math.floor(r() * 8) + 65536 * Math.floor(r() * 2);
    // Step 8.10, the shape of the body: three in five as before, one in five heavy, one in five slight.
    const shape = r();
    w.look += 131072 * (shape < 0.6 ? 0 : shape < 0.8 ? 1 : 2);
    // Most wear a body of their own (passersby.ts); an older one walks more slowly.
    w.look += pickKind(r());
    if (passerbyOf(w.look)?.old) w.pace = 0.75 + r() * 0.25;
    w.walked = r() * 10;
    return w;
  }

  /** Puts a new walker on a walkway, heading either way. */
  spawn(path: number, s: number): Walker {
    const w = this.make();
    w.path = path;
    w.s = s;
    w.dir = this.random() < 0.5 ? 1 : -1;
    w.speed = w.pace;
    w.moving = 1;
    this.place(w, 1);
    this.walkers.push(w);
    return w;
  }

  /**
   * Keeps about `target` walkers around a point (map metres), and people at
   * the bus stops near it. Call every frame.
   */
  populate(x: number, y: number, target: number, busy: number, hidden: (x: number, y: number) => boolean, tries = 10): void {
    let walking = 0;
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const w = this.walkers[i];
      if (w.state === DOWN) {
        // A body is taken away once the player is far off and not looking.
        const far = Math.hypot(w.x - x, w.y - y);
        if (far > 165 || (far > 60 && hidden(w.x, w.y))) this.remove(w);
        continue;
      }
      if (w.stop >= 0) continue;
      const d = Math.hypot(w.x - x, w.y - y);
      if (d > 165 || (walking >= target && d > 60 && hidden(w.x, w.y))) this.remove(w);
      else walking++;
    }
    for (let k = 0; k < tries && walking < target; k++) {
      const at = this.nav.randomSpot(false, x, y, 14, 135, this.random, this.peek);
      if (!at || !hidden(this.peek.x, this.peek.y)) continue;
      this.spawn(at.line, at.s);
      walking++;
    }
    this.stops(x, y, 150, busy, hidden);
  }

  remove(w: Walker): void {
    if (!w.alive) return;
    w.alive = false;
    this.leaveCrossing(w);
    const i = this.walkers.indexOf(w);
    if (i >= 0) this.walkers.splice(i, 1);
  }

  private leaveCrossing(w: Walker): void {
    const t = this.traffic;
    if (t && w.crossing >= 0) t.crossingBusy[w.crossing]--;
    if (t && w.waitingAt >= 0) t.crossingWaiting[w.waitingAt]--;
    w.crossing = w.waitingAt = -1;
  }

  /** No longer waiting at the kerb for the cars to stop. */
  private stopWaiting(w: Walker): void {
    if (this.traffic && w.waitingAt >= 0) this.traffic.crossingWaiting[w.waitingAt]--;
    w.waitingAt = -1;
    if (w.state === WAIT) w.state = WALK;
  }

  /** People waiting at the bus stops near a point; those at stops left far behind go. `share` 0–1 is how busy the hour is. */
  private stops(x: number, y: number, range: number, share: number, hidden: (x: number, y: number) => boolean): void {
    const stops = this.nav.stops;
    for (let i = 0; i * 4 < stops.length; i++) {
      const sx = stops[i * 4], sy = stops[i * 4 + 1], near = Math.hypot(sx - x, sy - y) < range;
      const have = this.served.get(i);
      if (have && !near) {
        for (const w of have) this.remove(w);
        this.served.delete(i);
        this.emptied.delete(i);
      } else if (near && (have ? have.length === 0 && this.time - (this.emptied.get(i) ?? 0) > 50 && hidden(sx, sy) : Math.hypot(sx - x, sy - y) < range - 15)) {
        // (After a bus has taken a stop's people, new ones turn up while nobody is looking.)
        const list: Walker[] = [], heading = stops[i * 4 + 3];
        // The same stop always has the same crowd: none to three, fewer at quiet hours.
        const n = Math.floor((((i * 7919) % 13) / 13) * 4 * share + 0.35);
        for (let k = 0; k < n; k++) {
          const w = this.make();
          const across = (k - (n - 1) / 2) * 0.95 + (this.random() - 0.5) * 0.3, out = 0.7 + this.random() * 0.5;
          // In front of the shelter, facing the street.
          w.x = sx + Math.cos(heading) * across + Math.sin(heading) * out;
          w.y = sy - Math.sin(heading) * across + Math.cos(heading) * out;
          w.z = stops[i * 4 + 2];
          w.heading = heading + (this.random() - 0.5) * 0.9;
          w.state = STAND;
          w.stop = i;
          w.timer = Infinity;
          list.push(w);
          this.walkers.push(w);
        }
        this.served.set(i, list);
      }
    }
  }

  /** A shot was fired at this spot (map metres). A fight is the same thing on a smaller scale: give smaller distances. */
  alarm(x: number, y: number, near = NEAR, heard = HEARD): void {
    for (const w of this.walkers) {
      if (w.state === BOARD || w.state === ALIGHT || w.state >= HURT || w.officer) continue;
      const d = Math.hypot(w.x - x, w.y - y);
      if (d < near) this.frighten(w, x, y, (near < NEAR ? 6 : 14) + this.random() * 8);
      else if (d < heard && w.fear <= 0) {
        w.dangerX = x; w.dangerY = y;
        w.after = 7 + this.random() * 6;
        // Out in the road, or waiting to cross, is no place to stop and stare.
        if (w.state === WALK && this.nav.pathKind[w.path] !== PATH_CROSSING) w.gaze = 1 + this.random() * 2;
        else if (w.state !== STAND || w.stop < 0) w.hurry = Math.max(w.hurry, 3);
      }
    }
  }

  /** Sets a walker running from a spot for some seconds. */
  private frighten(w: Walker, x: number, y: number, seconds: number): void {
    if (w.officer) return;
    if (w.fear <= 0) this.frightened++;
    w.fear = Math.max(w.fear, seconds);
    w.dangerX = x; w.dangerY = y;
    w.gaze = 0;
    if (w.state === STAND) {
      // Waiting for a bus: off along the nearest walkway. (With none near, they stay put.)
      if (w.stop >= 0 && !this.ontoPath(w)) return;
      w.state = WALK;
      w.timer = 0;
    }
    this.turnAway(w);
  }

  /**
   * The driver of a car gets out and runs from the danger at (fromX, fromY) (step 8.7). `doors` are the spots
   * beside the car where they could get out (map x, y); `z` is the height there. They take the door nearer the
   * nearest walkway, make for that walkway and keep to the walkways from there. With `careful` they do not step
   * out while a car is driving past the door. Null when they cannot get out now (ask again in a moment), or when
   * there is no walkway within reach: the driver is then not shown at all.
   */
  driver(doors: readonly (readonly [number, number])[], z: number, fromX: number, fromY: number, careful: boolean): Walker | null {
    let path: { line: number; s: number; d: number } | null = null, x = 0, y = 0;
    for (const [dx, dy] of doors) {
      const p = this.nav.nearestPath(dx, dy, 28, this.peek);
      if (p && this.nav.pathKind[p.line] !== PATH_CROSSING && (!path || p.d < path.d)) { path = p; x = dx; y = dy; }
    }
    if (!path) return null;
    // (Only a car that would brush the open door keeps them in. Once out they stand by their car until the cars
    // beside it have stopped for them or gone by: see `update`.)
    if (careful && this.passing(x, y, z, 0.5)) return null;
    const w = this.spawn(path.line, path.s);
    w.pushX = x - w.x;
    w.pushY = y - w.y;
    w.x = x;
    w.y = y;
    w.z = z;
    w.speed = 0;
    w.moving = 0;
    this.frighten(w, fromX, fromY, 22 + this.random() * 10);
    return w;
  }

  /** Is a car on the move about to drive past this spot, or driving past it now, with less than `margin` metres between its side and the spot? */
  private passing(x: number, y: number, z: number, margin: number, seconds = 1.5, notOn: readonly number[] | null = null): boolean {
    if (!this.traffic) return false;
    for (const c of this.traffic.cars) {
      if (c.v < 0.3 || Math.abs(c.x - x) > 45 || Math.abs(c.y - y) > 45 || Math.abs(c.z - z) > 4) continue;
      const ox = x - c.x, oy = y - c.y, sin = Math.sin(c.heading), cos = Math.cos(c.heading);
      const along = ox * sin + oy * cos, across = ox * cos - oy * sin;
      if (along > -c.halfLength - 1 && along < c.halfLength + 2 + c.v * seconds && Math.abs(across) < c.halfWidth + margin) {
        // (`notOn` is a crossing's own list of lanes, each followed by a place along it: cars on those know about the crossing.)
        let known = false;
        if (notOn) for (let i = 0; i < notOn.length; i += 2) if (notOn[i] === c.lane) { known = true; break; }
        if (!known) return true;
      }
    }
    return false;
  }

  /** The people who are out in the road right now, for the cars: walking over a crossing, or knocked down. */
  inTheRoad(): { x: number; y: number; z: number; r: number; vx: number; vy: number }[] {
    const out = [];
    for (const w of this.walkers) {
      if (w.state === FLOORED) out.push({ x: w.x, y: w.y, z: w.z, r: 0.7, vx: 0, vy: 0 });
      else if (w.state === BOARD || ((w.state === WALK || w.state === HURT) && this.nav.pathCrossing[w.path] >= 0)) out.push({ x: w.x, y: w.y, z: w.z, r: 0.35, vx: 0, vy: 0 });
    }
    return out;
  }

  /** Is this someone running back to their walkway from well off it: a driver who got out in the road? */
  inRoad(w: Walker): boolean {
    return w.fear > 0 && w.pushX * w.pushX + w.pushY * w.pushY > 1.4;
  }

  /** Someone standing at a bus stop, or walking to a bus door, is put on the nearest walkway. False when there is none near. */
  private ontoPath(w: Walker): boolean {
    const path = this.nav.nearestPath(w.x, w.y, 12, this.peek);
    if (!path || this.nav.pathKind[path.line] === PATH_CROSSING) return false;
    this.leaveStop(w);
    w.path = path.line;
    w.s = path.s;
    w.dir = 1;
    w.next = -1;
    w.side = 0;
    w.pushX = w.x - this.peek.x;
    w.pushY = w.y - this.peek.y;
    return true;
  }

  private leaveStop(w: Walker): void {
    const list = w.stop >= 0 ? this.served.get(w.stop) : undefined, i = list ? list.indexOf(w) : -1;
    if (i >= 0) list!.splice(i, 1);
    w.stop = -1;
  }

  /** Someone standing at (x, y) has punched this walker. */
  punch(w: Walker, x: number, y: number): void {
    if (w.state === DOWN || w.state === FLOORED) return;
    const loose = w.state === BOARD || w.stop >= 0;
    if (loose && !this.ontoPath(w)) return;
    this.stopWaiting(w);
    if (w.fear > 0) w.fear = 0; else this.frightened++;
    w.dangerX = x; w.dangerY = y;
    w.gaze = w.hurry = w.speed = 0;
    w.since = 0;
    // Knocked back a little, off the walkway if need be.
    const ox = w.x - x, oy = w.y - y, d = Math.hypot(ox, oy) || 1;
    w.pushX += (ox / d) * 0.3; w.pushY += (oy / d) * 0.3;
    w.x += (ox / d) * 0.3; w.y += (oy / d) * 0.3;
    if (++w.punches % 3 === 0) {
      w.state = FLOORED;
      w.rise = this.fallTime * 0.75;
      w.timer = this.fallTime + 3 + this.random() * 3 + w.rise;
      this.floored++;
    } else {
      w.state = HURT;
      w.timer = this.stagger;
    }
    // Those close by back off; those a little further stop and look.
    this.alarm(x, y, 7, 18);
  }

  /**
   * A car at (x, y), going `speed` m/s the way (sin, cos) points, has run into this walker (step 8.8).
   * They are put beside it, and thrown some way on if it was going fast enough to knock them down.
   */
  private runInto(w: Walker, x: number, y: number, sin: number, cos: number, halfWidth: number, speed: number): void {
    const ox = w.x - x, oy = w.y - y, across = ox * cos - oy * sin, side = across >= 0 ? 1 : -1;
    const loose = w.state === BOARD || w.stop >= 0;
    if (speed < KNOCK && loose) return;
    const aside = Math.max(0, halfWidth + 0.45 - Math.abs(across)) * side, on = speed < KNOCK ? 0 : Math.min(3.5, speed * 0.3);
    const mx = cos * aside + sin * on, my = -sin * aside + cos * on;
    if (speed < KNOCK) { w.pushX += mx; w.pushY += my; w.hurry = 0.9; return; }
    w.health -= speed >= KILL || w.state === FLOORED ? 2 : 1;
    // Whoever was waiting for a bus or walking to its door has no walkway to run along afterwards.
    if (loose && w.health > 0 && !this.ontoPath(w)) w.health = 0;
    this.leaveStop(w);
    if (w.health <= 0) this.leaveCrossing(w); else this.stopWaiting(w);
    if (w.fear > 0) w.fear = 0; else this.frightened++;
    w.dangerX = x; w.dangerY = y;
    w.gaze = w.hurry = w.speed = 0;
    w.since = 0;
    w.pushX += mx; w.pushY += my;
    w.x += mx; w.y += my;
    this.knocked++;
    this.lastKnocked = { who: w, speed, state: w.state };
    if (w.health <= 0) {
      w.state = DOWN;
      this.fallen++;
      this.killed++;
    } else {
      w.state = FLOORED;
      w.rise = this.fallTime * 0.75;
      w.timer = this.fallTime + 4 + this.random() * 4 + w.rise;
    }
    this.alarm(w.x, w.y, 9, 22);
  }

  /** A bullet fired from (x, y) has struck this walker in the given part of the body. */
  hit(w: Walker, part: BodyPart, x: number, y: number): void {
    if (w.state === DOWN) return;
    w.health -= part === 'head' || part === 'torso' || w.state === FLOORED ? 2 : 1;
    if (part === 'leg') w.limp = true;
    // Whoever was waiting for a bus or walking to its door has no walkway to run along yet.
    const loose = w.state === BOARD || w.stop >= 0;
    if (loose && w.health > 0 && !this.ontoPath(w)) w.health = 0;
    this.leaveStop(w);
    // Someone hit while walking over a crossing is still on it for the cars, until they fall: then they are a body in the road.
    if (w.health <= 0) this.leaveCrossing(w); else this.stopWaiting(w);
    if (w.fear > 0) w.fear = 0; else this.frightened++;
    w.dangerX = x; w.dangerY = y;
    w.gaze = w.hurry = w.speed = 0;
    w.since = 0;
    if (w.health <= 0) {
      w.state = DOWN;
      this.fallen++;
    } else {
      w.state = HURT;
      w.timer = this.stagger;
    }
  }

  /** Turns a walker round if the way it is going leads toward what it fears. Not in the middle of a road. */
  private turnAway(w: Walker): void {
    const nav = this.nav, t = this.traffic;
    if (nav.pathKind[w.path] === PATH_CROSSING) return;
    const p = nav.paths.at(w.path, w.s, this.peek);
    if ((p.dx * (w.x - w.dangerX) + p.dy * (w.y - w.dangerY)) * w.dir >= 0) return;
    if (w.state === WAIT) {
      if (t && w.waitingAt >= 0) t.crossingWaiting[w.waitingAt]--;
      w.waitingAt = -1;
      w.state = WALK;
    }
    w.dir = -w.dir;
    w.next = -1;
  }

  /** A bus has pulled up: the people at the stop beside its doors get on, and one or two get off and walk away. */
  private busArrived(bus: Car): void {
    const nav = this.nav, stops = nav.stops, sin = Math.sin(bus.heading), cos = Math.cos(bus.heading);
    const doors = DOORS[bus.halfLength > 4 ? 0 : 1], out = bus.halfWidth + 0.35;
    const door = (k: number): [number, number] => [bus.x + sin * doors[k] + cos * out, bus.y + cos * doors[k] - sin * out];
    let at = -1, near = bus.halfLength + 14;
    for (const i of this.served.keys()) {
      const dx = stops[i * 4] - bus.x, dy = stops[i * 4 + 1] - bus.y, d = Math.hypot(dx, dy);
      // The stop on the side the doors open to: the one across the street is for buses going the other way.
      if (d < near && dx * cos - dy * sin > 0) { at = i; near = d; }
    }
    if (at < 0) return;
    for (const w of this.served.get(at)!) {
      let best = 0, bd = Infinity;
      for (let k = 0; k < doors.length; k++) {
        const [x, y] = door(k), d = Math.hypot(x - w.x, y - w.y);
        if (d < bd) { bd = d; best = k; }
      }
      [w.toX, w.toY] = door(best);
      w.state = BOARD;
      w.stop = -1;
      // Whoever cannot reach the door before the bus goes gives up waiting and is let on anyway.
      w.timer = Math.max(4, bus.dwell - 1);
    }
    this.served.set(at, []);
    this.emptied.set(at, this.time);
    // Getting off: onto the sidewalk, or at an island in the middle of the avenue along it to the nearest crossing.
    const n = Math.floor(this.random() * 2.6);
    for (let k = 0; k < n; k++) {
      const [x, y] = door(Math.floor(this.random() * doors.length));
      const path = nav.nearestPath(x, y, 7, this.peek);
      if (!path || nav.pathKind[path.line] === PATH_CROSSING) {
        const along = nav.nearestCrossing(x, y, 45, this.peek, (px, py) => { const across = (px - x) * cos - (py - y) * sin; return across > -0.4 && across < 3.2; });
        if (!along) continue;
        const w = this.spawn(along.line, along.s);
        w.toX = w.x; w.toY = w.y;
        w.x = x; w.y = y;
        w.state = ALIGHT;
        this.alighted++;
        continue;
      }
      const w = this.spawn(path.line, path.s);
      // Starts at the door, off its walkway, and drifts onto it as it walks away.
      w.pushX = x - w.x;
      w.pushY = y - w.y;
      w.x = x;
      w.y = y;
      w.speed = 0.4;
      this.alighted++;
    }
  }

  /**
   * May a walker step out at this crossing and make the cars wait? At a zebra,
   * yes, but only for part of every minute: people cross in groups, and the
   * cars get their turn in between. (Any crossing can be walked whenever no
   * car is near; this is about stopping the ones that are.)
   */
  private walkTime(crossing: number, need: number): boolean {
    if (!this.nav.crossingMarked[crossing]) return false;
    const wide = this.nav.crossingLanes[crossing].length >= 6, cycle = wide ? 46 : 24, open = wide ? 15 : 9;
    const t = (this.time + crossing * 7.31) % cycle;
    // Not with the turn nearly over.
    return t < open && open - t > Math.min(need * 0.5, open - 2);
  }

  /**
   * At a crossing run by a light: must someone who needs `need` seconds to get
   * over wait? They set off only with time to get across (on a very wide
   * street, most of the way: the cars' amber and the pause after it cover the
   * rest).
   */
  private redMan(crossing: number, need: number): boolean {
    const t = this.traffic;
    return t !== null && this.nav.crossingSignal[crossing] >= 0 && this.nav.walkLeft(crossing, t.time) < Math.min(need + 2, 13);
  }

  /**
   * Must a walker at the corner ahead wait before stepping onto the walkway `next`? A red light, a car coming, or
   * the cars' turn: on that crossing, and, where it ends in the middle of the road with nothing but more crossing
   * to walk on, on the rest of the way over too. Nobody stops out there.
   */
  private mustWait(w: Walker, next: number): boolean {
    const nav = this.nav, t = this.traffic, P = nav.paths;
    if (!t || nav.pathKind[next] !== PATH_CROSSING) return false;
    const held = (c: number, need: number): boolean => c >= 0 && ((nav.crossingSignal[c] >= 0 && this.redMan(c, need)) || t.carsTurn(c) || t.unsafe(c, need));
    const need = P.length[next] / w.pace + 0.5;
    if (held(nav.pathCrossing[next], need)) return true;
    // Whatever the crossing says: not out under the wheels of a car that is about to drive over its first steps.
    // (Some crossings end a little way into a lane that was never told about them.)
    const from = nav.pathA[next] === this.ahead(w) ? 0 : P.length[next], way = from === 0 ? 1 : -1;
    for (let k = 0.4; k < 3 && k < P.length[next]; k += 1.1) {
      const p = P.at(next, from + way * k, this.spot);
      if (this.passing(p.x, p.y, p.z, 0.45)) return true;
    }
    // Nor, further over, into the way of a car on a lane that crossing knows nothing of, by the time they would be there.
    const own = nav.pathCrossing[next] >= 0 ? nav.crossingLanes[nav.pathCrossing[next]] : null;
    for (let k = 3.7; k < P.length[next]; k += 1.1) {
      const p = P.at(next, from + way * k, this.spot);
      if (this.passing(p.x, p.y, p.z, 0.45, Math.min(5, 1.5 + k / w.pace), own)) return true;
    }
    const far = nav.pathA[next] === this.ahead(w) ? nav.pathB[next] : nav.pathA[next], on = nav.nodePaths[far];
    if (on.length > 1 && on.every((o) => nav.pathKind[o] === PATH_CROSSING)) for (const o of on) if (o !== next && held(nav.pathCrossing[o], need + P.length[o] / w.pace)) return true;
    return false;
  }

  /** The corner a walker is heading for. */
  private ahead(w: Walker): number {
    return w.dir > 0 ? this.nav.pathB[w.path] : this.nav.pathA[w.path];
  }

  /** Which walkway to take from the corner ahead. `not` is one to leave out (a crossing given up on). */
  private choose(w: Walker, not = -1): number {
    const nav = this.nav, P = nav.paths, node = this.ahead(w), options = nav.nodePaths[node];
    const here = P.at(w.path, w.dir > 0 ? P.length[w.path] : 0, this.spot), hx = here.dx * w.dir, hy = here.dy * w.dir;
    let total = 0, pick = -1;
    const weights: number[] = [];
    for (const o of options) {
      let wgt = 0;
      if (o !== w.path && o !== not) {
        const kind = nav.pathKind[o];
        wgt = Math.max(0.03, nav.pathWeight[o]);
        if (kind === PATH_CROSSING) wgt *= nav.pathKind[w.path] === PATH_CROSSING ? 0.15 : nav.pathCrossing[o] >= 0 && !nav.crossingMarked[nav.pathCrossing[o]] ? 0.3 : 0.7;
        else if (kind === PATH_STEPS) wgt *= 0.7;
        // Rather onward than doubling back; and, running from something, away from it above all.
        const from = nav.pathA[o] === node, there = P.at(o, from ? 0 : P.length[o], this.peek);
        const onward = (there.dx * hx + there.dy * hy) * (from ? 1 : -1);
        if (w.fear > 0) {
          const ax = there.x - w.dangerX, ay = there.y - w.dangerY, al = Math.hypot(ax, ay) || 1;
          const away = ((there.dx * ax + there.dy * ay) / al) * (from ? 1 : -1);
          wgt = Math.max(wgt, 0.2) * (0.02 + ((away + 1) / 2) ** 3);
        } else wgt *= 0.2 + 0.8 * ((onward + 1) / 2) ** 2;
        // A short stub that leads nowhere is rarely worth it.
        const far = from ? nav.pathB[o] : nav.pathA[o];
        if (nav.nodePaths[far].length === 1 && P.length[o] < 40) wgt *= 0.1;
      }
      weights.push(wgt);
      total += wgt;
    }
    if (total <= 0) return w.path;
    let r = this.random() * total;
    for (let i = 0; i < options.length; i++) {
      r -= weights[i];
      if (weights[i] > 0 && r <= 0) { pick = options[i]; break; }
    }
    return pick < 0 ? w.path : pick;
  }

  /** Steps onto the chosen walkway from the corner ahead. */
  private enter(w: Walker, next: number): void {
    const nav = this.nav, node = this.ahead(w), t = this.traffic;
    if (t && w.crossing >= 0) { t.crossingBusy[w.crossing]--; w.crossing = -1; }
    if (next === w.path) w.dir = -w.dir;
    else {
      w.dir = nav.pathA[next] === node ? 1 : -1;
      w.path = next;
      w.s = w.dir > 0 ? 0 : nav.paths.length[next];
    }
    w.next = -1;
    const c = nav.pathCrossing[w.path];
    if (t && c >= 0) { w.crossing = c; t.crossingBusy[c]++; }
  }

  /**
   * Step 8.10: someone walking looks a couple of steps ahead, and if another person is in the way steps to one side:
   * to the right of someone coming the other way (who does the same), to the freer side of someone slower or standing.
   */
  private round(w: Walker, dt: number): void {
    const sin = Math.sin(w.heading), cos = Math.cos(w.heading);
    let near = 2.6, to = 0, found = false;
    for (const o of this.walkers) {
      if (o === w || o.state === DOWN || o.state === FLOORED) continue;
      const ox = o.x - w.x, oy = o.y - w.y;
      if (Math.abs(ox) > 2.6 || Math.abs(oy) > 2.6 || Math.abs(o.z - w.z) > 1.5) continue;
      const ahead = ox * sin + oy * cos, right = ox * cos - oy * sin;
      if (ahead < 0.05 || ahead >= near || Math.abs(right) > 0.62) continue;
      const facing = Math.sin(o.heading) * sin + Math.cos(o.heading) * cos;
      // Going the same way and no slower: nothing to step round.
      if (facing > 0.3 && o.speed >= w.speed - 0.15 && o.state === WALK) continue;
      near = ahead;
      // How far aside is enough to clear them, and which way.
      const way = facing < -0.3 ? (right > 0.12 ? -1 : 1) : right >= 0 ? -1 : 1;
      // (Measured from where they stand now, which already has the step so far in it.)
      to = Math.max(-0.9, Math.min(0.9, w.dodge + way * Math.max(0, 0.62 - way * -right) * (facing < -0.3 ? 0.6 : 1)));
      found = true;
    }
    // A dog sitting at the side of the way is gone round on its freer side, as someone standing would be.
    for (const o of this.others) {
      const ox = o.x - w.x, oy = o.y - w.y;
      if (Math.abs(ox) > 2.6 || Math.abs(oy) > 2.6 || Math.abs(o.z - w.z) > 1.5) continue;
      const ahead = ox * sin + oy * cos, right = ox * cos - oy * sin;
      if (ahead < 0.05 || ahead >= near || Math.abs(right) > 0.62) continue;
      near = ahead;
      const way = right >= 0 ? -1 : 1;
      to = Math.max(-0.9, Math.min(0.9, w.dodge + way * Math.max(0, 0.62 - way * -right)));
      found = true;
    }
    const d = to - w.dodge, most = (found ? 1.6 : 0.5) * dt;
    w.dodge += Math.max(-most, Math.min(most, d));
  }

  /** Works out where a walker is from its place on its walkway. `snap` 1 puts it there at once. */
  private place(w: Walker, snap: number): void {
    const nav = this.nav, p = nav.paths.at(w.path, w.s, this.spot);
    const dx = p.dx * w.dir, dy = p.dy * w.dir;
    // Where a walkway comes to a crossing people draw in to its line: its width there may reach over the kerb.
    let room = nav.pathRoom[w.path];
    if (this.kerbA[w.path]) room *= Math.min(1, Math.max(0.15, w.s / NARROWS));
    if (this.kerbB[w.path]) room *= Math.min(1, Math.max(0.15, (nav.paths.length[w.path] - w.s) / NARROWS));
    // To the right of the way it is going.
    // (A step round somebody may take them a little past the edge they keep to.)
    const most = room + 0.3 * (room / Math.max(0.01, nav.pathRoom[w.path]));
    const want = Math.max(-most, Math.min(most, Math.max(-room, Math.min(room, room * (0.25 + w.liking))) + w.dodge));
    w.side += (want - w.side) * Math.min(1, snap * 0.35 + (snap < 1 ? 0 : 1));
    const tx = p.x + dy * w.side + w.pushX, ty = p.y - dx * w.side + w.pushY;
    w.x += (tx - w.x) * snap;
    w.y += (ty - w.y) * snap;
    w.z += (p.z - w.z) * Math.min(1, snap * 1.5);
    if (snap >= 1) w.heading = Math.atan2(dx, dy);
  }

  update(dt: number): void {
    const nav = this.nav, P = nav.paths, t = this.traffic, player = this.player;
    this.time += dt;
    if (t) for (const car of t.cars) if (car.arrived) this.busArrived(car);
    let gone: Walker[] | null = null;
    const threat = this.threat, tsin = threat ? Math.sin(threat.heading) : 0, tcos = threat ? Math.cos(threat.heading) : 0;
    for (const w of this.walkers) {
      // ---- hit
      if (w.state === DOWN) { w.since += dt; continue; }
      if (w.state === HURT || w.state === FLOORED) {
        w.since += dt;
        w.moving += (0 - w.moving) * Math.min(1, 10 * dt);
        if ((w.timer -= dt) > 0) continue;
        // Over the shock: away from whoever fired, as fast as they still can.
        w.state = WALK;
        // (Hit while still on the island a bus let them off at, they were not yet counted as crossing: the cars must know.)
        const c = nav.pathCrossing[w.path];
        if (t && c >= 0 && w.crossing < 0) { w.crossing = c; t.crossingBusy[c]++; }
        this.frightened--;
        this.frighten(w, w.dangerX, w.dangerY, 25 + this.random() * 10);
      }
      // ---- run into by a car: the traffic's, or one the player drives or has sent sliding
      if (t) for (const c of t.cars) {
        // (Not by one on a bridge overhead, or on the road under the bridge they are on.)
        if (c.v < 0.5 || Math.abs(c.x - w.x) > 8 || Math.abs(c.y - w.y) > 8 || Math.abs(c.z - w.z) > 2.5) continue;
        const ox = w.x - c.x, oy = w.y - c.y, sin = Math.sin(c.heading), cos = Math.cos(c.heading);
        if (Math.abs(ox * sin + oy * cos) < c.halfLength + 0.2 && Math.abs(ox * cos - oy * sin) < c.halfWidth) { this.runInto(w, c.x, c.y, sin, cos, c.halfWidth, c.v); break; }
      }
      if (w.state === WALK || w.state === WAIT || w.state === STAND || w.state === BOARD || w.state === ALIGHT) for (const h of this.hazards) {
        if (h.speed < KNOCK || Math.abs(h.x - w.x) > 8 || Math.abs(h.y - w.y) > 8 || (h.z !== undefined && Math.abs(h.z - w.z) > 2.5)) continue;
        const ox = w.x - h.x, oy = w.y - h.y, sin = Math.sin(h.heading), cos = Math.cos(h.heading);
        if (Math.abs(ox * sin + oy * cos) < h.halfLength + 0.2 && Math.abs(ox * cos - oy * sin) < h.halfWidth) { this.runInto(w, h.x, h.y, sin, cos, h.halfWidth, h.speed); if (!h.others) this.onRunDown?.(w, (w.state as number) === DOWN); break; }
      }
      if (w.state === DOWN || w.state === FLOORED) continue;
      // ---- fright
      if (threat && w.fear < 3 && w.state !== BOARD && w.state !== ALIGHT) {
        const ox = w.x - threat.x, oy = w.y - threat.y, d = Math.hypot(ox, oy);
        if (d < POINTED && d > 0.3 && (ox * tsin + oy * tcos) / d > Math.cos(POINTED_WIDE)) this.frighten(w, threat.x, threat.y, 9 + this.random() * 6);
      }
      if (w.fear > 0) {
        w.fear -= dt;
        // Far enough away, the running stops.
        if (Math.hypot(w.x - w.dangerX, w.y - w.dangerY) > 120) w.fear = 0;
        w.hurry = Math.max(w.hurry, 0.4);
      } else if (w.gaze > 0 && w.state === WALK) {
        // Stopped, looking toward the noise; then off, the other way if need be.
        w.gaze -= dt;
        w.speed = 0;
        w.moving += (0 - w.moving) * Math.min(1, 6 * dt);
        w.heading = turnTo(w.heading, Math.atan2(w.dangerX - w.x, w.dangerY - w.y), 5 * dt);
        this.place(w, Math.min(1, 7 * dt));
        if (w.gaze <= 0) { w.hurry = w.after; this.turnAway(w); }
        continue;
      }
      if (w.state === BOARD) {
        // Straight to the door, and in.
        const dx = w.toX - w.x, dy = w.toY - w.y, d = Math.hypot(dx, dy), step = w.pace * 1.15 * dt;
        if (d <= Math.max(step, 0.3) || (w.timer -= dt) <= 0) { (gone ??= []).push(w); continue; }
        w.x += (dx / d) * step;
        w.y += (dy / d) * step;
        w.heading = turnTo(w.heading, Math.atan2(dx, dy), 6 * dt);
        w.speed = w.pace * 1.15;
        w.walked += step;
        w.moving += (1 - w.moving) * Math.min(1, 6 * dt);
        continue;
      }
      if (w.state === ALIGHT) {
        // Off the bus at an island: along it to the crossing, then over when the light and the cars allow.
        const dx = w.toX - w.x, dy = w.toY - w.y, d = Math.hypot(dx, dy), step = w.pace * dt;
        if (d > Math.max(step, 0.3)) {
          w.x += (dx / d) * step;
          w.y += (dy / d) * step;
          w.heading = turnTo(w.heading, Math.atan2(dx, dy), 6 * dt);
          w.speed = w.pace;
          w.walked += step;
          w.moving += (1 - w.moving) * Math.min(1, 6 * dt);
          continue;
        }
        const c = nav.pathCrossing[w.path], left = w.dir > 0 ? this.nav.paths.length[w.path] - w.s : w.s, need = left / w.pace + 0.5;
        if (t && c >= 0 && ((nav.crossingSignal[c] >= 0 && this.redMan(c, need)) || t.carsTurn(c) || t.unsafe(c, need))) {
          w.speed = 0;
          w.moving += (0 - w.moving) * Math.min(1, 6 * dt);
          continue;
        }
        w.state = WALK;
        if (t && c >= 0) { w.crossing = c; t.crossingBusy[c]++; }
        continue;
      }
      // ---- getting out of the way
      let slow = 1, shoved = false;
      for (const h of this.hazards) {
        const ox = w.x - h.x, oy = w.y - h.y;
        if (Math.abs(ox) > 14 || Math.abs(oy) > 14 || (h.z !== undefined && Math.abs(h.z - w.z) > 2.5)) continue;
        const sin = Math.sin(h.heading), cos = Math.cos(h.heading);
        const along = ox * sin + oy * cos, across = ox * cos - oy * sin, side = across >= 0 ? 1 : -1;
        const inside = Math.abs(along) < h.halfLength + 0.3 && Math.abs(across) < h.halfWidth + 0.3;
        // Someone facing the car sees it coming and is out of the way in time. Someone with their back to it hears it
        // only when it is nearly on them, and at any speed that is too late for most.
        const behind = Math.sin(w.heading) * sin + Math.cos(w.heading) * cos > 0.3;
        const warning = behind ? h.speed * 0.12 : 1.5 + h.speed * 0.9;
        const inPath = h.speed > 1.5 && along > -h.halfLength && along < h.halfLength + warning && Math.abs(across) < h.halfWidth + 0.9;
        if (!inside && !inPath) continue;
        // Sideways, off the line the car is taking; at once if it is already upon them.
        const move = inside ? h.halfWidth + 0.35 - Math.abs(across) : 3.6 * dt;
        w.pushX += cos * side * move;
        w.pushY -= sin * side * move;
        w.hurry = 0.9;
        shoved = true;
      }
      if (player && w.state !== STAND) {
        const ox = w.x - player.x, oy = w.y - player.y, d = Math.hypot(ox, oy);
        if (d < 0.8 && d > 1e-3) {
          // Round the player, not through them.
          w.pushX += (ox / d) * 1.6 * dt;
          w.pushY += (oy / d) * 1.6 * dt;
          shoved = true;
        }
        if (d < 1.5 && -(ox * Math.sin(w.heading) + oy * Math.cos(w.heading)) > 0.3) slow = 0.35;
      }
      // A driver out in the road lets a car that is driving past go by before running on across its way.
      if (this.inRoad(w) && this.passing(w.x, w.y, w.z, 1.7)) {
        w.speed = 0;
        w.moving += (0 - w.moving) * Math.min(1, 8 * dt);
        continue;
      }
      if (!shoved && (w.pushX !== 0 || w.pushY !== 0)) {
        // Back to the walkway at a stroll.
        // (Someone running from danger comes back to it at a run: a driver who has left a car in the road.)
        const d = Math.hypot(w.pushX, w.pushY), back = Math.min(d, (w.fear > 0 && d > 1.5 ? 3.2 : d > 1.5 ? 1.2 : 0.7) * dt);
        w.pushX -= (w.pushX / d) * back;
        w.pushY -= (w.pushY / d) * back;
      }
      w.hurry = Math.max(0, w.hurry - dt);

      if (w.state === STAND) {
        if (w.stop >= 0) {
          w.x += w.pushX; w.y += w.pushY;
          w.pushX = w.pushY = 0;
        } else if ((w.timer -= dt) <= 0) w.state = WALK;
        w.moving += (0 - w.moving) * Math.min(1, 6 * dt);
        w.speed = 0;
        if (w.stop < 0) this.place(w, Math.min(1, 7 * dt));
        continue;
      }

      const len = P.length[w.path];
      if (w.state === WAIT) {
        w.speed = 0;
        w.moving += (0 - w.moving) * Math.min(1, 6 * dt);
        w.timer += dt;
        const c = nav.pathCrossing[w.next], need = P.length[w.next] / w.pace + 0.5;
        // Cars are asked to stop only during the crossing's turn.
        const lit = c >= 0 && nav.crossingSignal[c] >= 0;
        // Cars are asked to stop only during the crossing's turn; at a light nobody asks, the light does it.
        const ask = t !== null && c >= 0 && !lit && this.walkTime(c, need) && !t.carsTurn(c);
        if (t && ask !== (w.waitingAt >= 0)) {
          t.crossingWaiting[c] += ask ? 1 : -1;
          w.waitingAt = ask ? c : -1;
        }
        if (!this.mustWait(w, w.next)) {
          if (t && w.waitingAt >= 0) t.crossingWaiting[c]--;
          w.waitingAt = -1;
          w.state = WALK;
          // (Someone standing a step or two back in the queue walks up to the kerb first, and looks again there.)
          if ((w.dir > 0 ? len - w.s : w.s) < 0.3) this.enter(w, w.next);
        } else if (w.timer > (lit ? 150 : nav.crossingMarked[c] ? 60 : 22)) {
          // Tired of waiting: another way (looked at afresh on the next step).
          if (t && w.waitingAt >= 0) t.crossingWaiting[c]--;
          w.waitingAt = -1;
          w.state = WALK;
          w.next = this.choose(w, w.next);
        } else {
          // Looking across. Not all on one spot: whoever came later stands a step back, and moves up as room is made.
          if (this.stepRound) {
            let taken = false;
            for (const o of this.walkers) {
              if (o === w || o.state !== WAIT || o.id > w.id || Math.abs(o.x - w.x) > 0.6 || Math.abs(o.y - w.y) > 0.6) continue;
              if (Math.hypot(o.x - w.x, o.y - w.y) < 0.55) { taken = true; break; }
            }
            const rem = w.dir > 0 ? len - w.s : w.s;
            if (taken && rem < Math.min(3, len - 0.1)) w.s -= w.dir * 0.7 * dt;
            else if (!taken && rem > 0) w.s += w.dir * Math.min(rem, 0.35 * dt);
          }
          const end = P.at(w.next, nav.pathA[w.next] === this.ahead(w) ? Math.min(2, P.length[w.next]) : Math.max(0, P.length[w.next] - 2), this.peek);
          w.heading = turnTo(w.heading, Math.atan2(end.x - w.x, end.y - w.y), 3 * dt);
        }
        this.place(w, Math.min(1, 7 * dt));
        continue;
      }

      // ---- walking
      const rem = w.dir > 0 ? len - w.s : w.s;
      if (w.next < 0 && rem < 5) w.next = this.choose(w);
      const stairs = nav.pathKind[w.path] === PATH_STEPS ? 0.6 : 1;
      const wanted = (w.fear > 0 ? RUN * (w.limp ? 0.5 : 1) * (0.75 + w.pace * 0.2) * (stairs < 1 ? 0.75 : 1) : w.hurry > 0 ? 3.2 : w.pace * stairs) * slow;
      w.speed += (wanted - w.speed) * Math.min(1, 5 * dt);
      const step = w.speed * dt;
      if (rem <= step && w.next >= 0) {
        // Looking before stepping off the kerb. Someone already in the middle of the road (a corner where only crossings meet) keeps going.
        const inRoad = nav.pathKind[w.path] === PATH_CROSSING && nav.nodePaths[this.ahead(w)].every((o) => nav.pathKind[o] === PATH_CROSSING);
        // Someone running from danger does not stand at a red light if there is another way to go.
        if (t && w.fear > 0 && w.next !== w.path && !inRoad && this.mustWait(w, w.next)) {
          const other = this.choose(w, w.next);
          if (other !== w.path && !this.mustWait(w, other)) w.next = other;
        }
        if (t && w.next !== w.path && !inRoad && this.mustWait(w, w.next)) {
          w.s = w.dir > 0 ? len : 0;
          w.state = WAIT;
          w.timer = 0;
          // Waiting on the island in the middle for the second half: the half just walked is clear again.
          if (w.crossing >= 0) { t.crossingBusy[w.crossing]--; w.crossing = -1; }
        } else {
          this.enter(w, w.next);
          // Now and then somebody stops for a moment: a phone, a shop window.
          if (w.fear <= 0 && w.hurry <= 0 && nav.pathKind[w.path] !== PATH_CROSSING && nav.pathKind[w.path] !== PATH_LINK && this.random() < 0.025) {
            w.state = STAND;
            w.timer = 2 + this.random() * 6;
          }
        }
      } else w.s += w.dir * Math.min(step, rem);
      w.walked += step;
      w.moving += (1 - w.moving) * Math.min(1, 6 * dt);
      if (this.stepRound) this.round(w, dt);
      this.place(w, Math.min(1, 7 * dt));
      const p = this.spot;
      w.heading = turnTo(w.heading, Math.atan2(p.dx * w.dir, p.dy * w.dir), 4.5 * dt);
    }
    if (gone) for (const w of gone) { this.remove(w); this.boarded++; }
  }
}

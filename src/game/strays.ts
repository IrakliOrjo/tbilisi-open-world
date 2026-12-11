// Phase 14: the stray dogs of the sidewalks. Vake has plenty: big dogs with a
// tag in one ear, asleep by shop doors and bus stops, trotting along the
// pavements alone or in threes, waiting at a crossing until somebody crosses
// and going over with them, and running after a marshrutka barking.
//
// A dog is at rest (sitting or asleep at the edge of a walkway), on the move
// along the walkways as the people are (nav.paths), waiting at a kerb, crossing
// behind a person, chasing a marshrutka along the pavement, or running from a
// shot. It never steps into the road by itself: only over a crossing, close
// behind someone who is walking over it, so the cars are already stopping.
// Two more dogs may follow one: they keep to its trail.
//
// New dogs are put down where the player cannot see, and those left far
// behind, or frightened, are taken away unseen, as with the people.
//
// Nothing here draws: pack.ts does that from the positions worked out here.
import type { Nav, Spot } from './nav.ts';
import { PATH_CROSSING, PATH_FOOT, PATH_LINK, PATH_SIDEWALK, PATH_STEPS, PATH_YARD } from './nav.ts';
import type { Posed } from './pack.ts';
import { DOWN, FLOORED, HURT, WALK as WALKING } from './peopleSim.ts';
import type { Walker } from './peopleSim.ts';
import { BODY_MINIBUS } from './trafficSim.ts';
import type { Car } from './trafficSim.ts';

/** A shot within NEAR metres sends a dog running; within HEARD it looks towards it. */
const NEAR = 35, HEARD = 80;
/** A dog watches someone on foot nearer than this, m; one asleep wakes for someone nearer than WAKE. */
const WATCH = 8, WAKE = 2.5;
/** No two dogs at rest nearer than this, and none this near a crossing's kerb; dogs lie this far from a bus stop's pole, m. */
const APART = 9, KERB = 6, STOP = [4, 7];
/** No dog at rest nearer the middle of a lane than this, m: half a lane is about 1.6 m, and a car's mirror reaches past it. */
const ROAD = 3;
/** How far round a dog's head turns (radians) when it looks fully aside: as baked in pack.ts. */
const TURN = 0.75;
/** The place of the model (breed) in a stray's looks: looks = size + 8 × shade + 64 × tag + 128 × breed (see pack.ts). */
export const BREED = 128;
/** Which of the models (of its kind) a stray wears. */
export const breedOf = (looks: number): number => Math.floor(looks / BREED);
/** Paces, m/s: an amble, a trot, flat out. */
export const AMBLE = 1.1, TROT = 2.6, RUN = 5.4;
/** Seconds a dog waits at a kerb for someone to cross with before it goes another way. */
const PATIENCE = 30;
/** A marshrutka nearer than this sets a dog off; it gives up when the bus is this far ahead or after this many seconds. */
const BUS_NEAR = 10, BUS_GONE = 28, BUS_TIME = 7;
/** Metres between the dogs of a group along the leader's trail. */
const GAP = 1.5;
/** How much of the leader's trail is kept: one point every STEP metres. */
const STEP = 0.3, TRAIL = 24;

export const REST = 0, ROAM = 1, KERB_WAIT = 2, CROSS = 3, CHASE = 4, FLEE = 5, FOLLOW = 6, HOMEWARD = 7;
/** Step 14.5: seconds a dog fed by the player follows them; how far behind it keeps, m; how far back the player's trail is kept. */
export const FED = 180;
const KEEP = 1.7, PLAYER_TRAIL = 80;
/** A dog this far above or below where it is making for has lost the ground (Population.sit looks 1.2 m up and 1.8 m down): metres. */
const LOST = 2.5;

export class Stray implements Posed {
  id = 0;
  /** Map metres; `z` the height it stands at (the walkway's, then the real ground's once the game has found it). */
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  /** Where in its idle this dog is: so they do not all breathe together. */
  phase = 0;
  look = 0;
  bow = 0;
  looks = 0;
  /** 0 standing still, 1 walking, 2 running, in between when changing pace: for the drawing. */
  gait = 0;
  /** How far through its stride, 0–1, for the drawing. */
  cycle = 0;
  /** How far the real ground is above the walkway's height here (found by the game), m. */
  lift = 0;
  /** 0–1: lying asleep; 0–1: barking. */
  sleep = 0;
  bark = 0;
  /** Where it would look now (-1 fully right … 1 fully left), and seconds until it looks somewhere else. */
  want = 0;
  glance = 0;
  /** Seconds of fright left. */
  fear = 0;
  dangerX = 0;
  dangerY = 0;
  /** Frightened: goes as soon as nobody is looking. */
  leaving = false;
  alive = true;

  state = REST;
  /** Asleep (at rest). */
  asleep = false;
  /** On the move: the walkway, which way along it (1 or -1), metres along it, and how far to the right of its line. */
  path = -1;
  dir = 1;
  s = 0;
  edge = 0;
  speed = 0;
  /** Seconds until it next changes its mind (gets up, lies down), or gives up waiting or chasing. */
  timer = 0;
  /** The crossing it is waiting to take; the person it is crossing behind; the marshrutka it is after. */
  next = -1;
  guide: Walker | null = null;
  bus: Car | null = null;
  /** The last bus that came by, chased or not: each is thought about once. */
  seen: Car | null = null;
  /** Step 14.5: a dog of the story's own name (Bombora); null for a stray. */
  name: string | null = null;
  /** Where a dog of the story lives (map metres; heading), and how far round it it follows the player about. */
  home: { x: number; y: number; z: number; heading: number; yard: number } | null = null;
  /** Seconds it will still follow the player who fed it; seconds of being stroked left. */
  fed = 0;
  stroked = 0;
  /** Following the player: the next point of the player's trail it walks to (counted from the first ever kept), and
   * seconds the player has stood still near it. */
  ti = 0;
  idle = 0;
  /** Followers: the dog it follows and its place behind (1, 2). Leaders: their trail, newest point last. */
  lead: Stray | null = null;
  rank = 0;
  trail: number[] = [];
  private walked = 0;

  /** Metres walked, for the stride and the trail. */
  moved(m: number): void {
    this.walked += m;
    this.cycle = (this.cycle + m / (this.gait > 1.5 ? 1.6 : 0.9)) % 1;
  }
  /** Records the trail every STEP metres walked. */
  mark(): void {
    const t = this.trail, n = t.length;
    if (n >= 2 && Math.hypot(this.x - t[n - 2], this.y - t[n - 1]) < STEP) return;
    t.push(this.x, this.y);
    if (t.length > TRAIL * 2) t.splice(0, 2);
  }
}

/** Someone the dogs watch (map metres). */
export interface Passer { x: number; y: number; z?: number }
/** A car that frightens a dog it comes near (the player's): map metres, m/s. */
export interface Danger { x: number; y: number; speed: number }
/** Somewhere in the road a dog is, for the cars: map metres. */
export interface DogInRoad { x: number; y: number; r: number; vx: number; vy: number; brief?: boolean }

export class Strays {
  readonly dogs: Stray[] = [];
  /** The dogs standing or lying still on the walkways, for the people to step round (kept up to date each frame). */
  readonly still: Stray[] = [];
  /** Set each frame: the player when on foot, and the cars that frighten dogs. */
  player: Passer | null = null;
  dangers: Danger[] = [];
  /** Set once by the game: the people (dogs cross behind them) and the traffic (dogs chase its marshrutkas). */
  walkers: readonly Walker[] = [];
  cars: readonly Car[] = [];
  /** Set by the game: shop doors near a point, three numbers each (x, y, the way the shop faces). */
  doors: (x: number, y: number, reach: number) => number[] = () => [];
  /** For the checks: dogs frightened, dogs gone after it, crossings made behind somebody and alone, kerbs given up, buses chased. */
  frightened = 0;
  left = 0;
  crossed = 0;
  crossedAlone = 0;
  gaveUp = 0;
  chased = 0;
  private nextId = 1;
  private readonly nav: Nav;
  private readonly random: () => number;
  private readonly spot: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  private readonly peek: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  /** For each walkway: 1 where its start, and its end, meet a crossing over the road. */
  private readonly kerb: Uint8Array;

  /** Cats (step 14.3): the same life on the walkways, but alone, untagged, and no marshrutka is worth running after. */
  readonly cats: boolean;
  /** How many dog (or cat) models there are to wear: each new one is given one of them (`breedOf`). Set when they load. */
  breeds = 1;

  constructor(nav: Nav, random: () => number, cats = false) {
    this.nav = nav;
    this.random = random;
    this.cats = cats;
    const n = nav.paths.count, crossing = (node: number): boolean => nav.nodePaths[node].some((o) => nav.pathKind[o] === PATH_CROSSING);
    this.kerb = new Uint8Array(n * 2);
    for (let i = 0; i < n; i++) {
      this.kerb[i * 2] = crossing(nav.pathA[i]) ? 1 : 0;
      this.kerb[i * 2 + 1] = crossing(nav.pathB[i]) ? 1 : 0;
    }
  }

  // ---------------------------------------------------------------- coming and going

  /** Keeps about `target` dogs around a point (map metres). `hidden` says where one may appear or go unseen. Call every frame. */
  populate(x: number, y: number, target: number, hidden: (x: number, y: number) => boolean, tries = 6): void {
    let staying = 0;
    for (let i = this.dogs.length - 1; i >= 0; i--) {
      const d = this.dogs[i], far = Math.hypot(d.x - x, d.y - y);
      // A dog of the story never goes; one following the player goes only when left far behind.
      if (d.home) continue;
      if (d.lead) { staying++; continue; }
      const gone = far > 170 || (d.state === FOLLOW ? false : (d.leaving && far > 12 && hidden(d.x, d.y) && d.state !== CROSS) || (staying >= target && far > 60 && hidden(d.x, d.y) && d.state !== CROSS));
      if (gone) {
        if (d.leaving && far <= 170) this.left++;
        this.remove(d);
      } else staying++;
    }
    for (let k = 0; k < tries && staying < target; k++) {
      const dog = this.random() < 0.45 ? this.placeResting(x, y, hidden) : this.placeRoaming(x, y, hidden);
      if (!dog) continue;
      staying++;
      // A stray dog often has company: lying beside it, or two more trotting after it. A cat keeps to itself.
      if (!this.cats && staying < target && this.random() < 0.3) {
        if (dog.state === REST) {
          const friend = this.make(), a = dog.heading + Math.PI / 2 + (this.random() - 0.5);
          const r = 0.9 + this.random() * 0.5;
          friend.x = dog.x + Math.sin(a) * r;
          friend.y = dog.y + Math.cos(a) * r;
          friend.z = dog.z;
          friend.heading = dog.heading + (this.random() - 0.5) * 1.6;
          friend.asleep = dog.asleep || this.random() < 0.4;
          if (hidden(friend.x, friend.y) && this.nav.fromLanes(friend.x, friend.y, friend.z, ROAD) >= ROAD) { this.dogs.push(friend); staying++; }
        } else for (let rank = 1; rank <= 2 && staying < target; rank++) {
          const f = this.make();
          f.lead = dog;
          f.rank = rank;
          f.state = ROAM;
          f.x = dog.x - Math.sin(dog.heading) * GAP * rank;
          f.y = dog.y - Math.cos(dog.heading) * GAP * rank;
          f.z = dog.z;
          f.heading = dog.heading;
          if (this.nav.fromLanes(f.x, f.y, f.z, ROAD) < ROAD) break;
          this.dogs.push(f);
          staying++;
        }
      }
    }
  }

  remove(d: Stray): void {
    if (!d.alive) return;
    d.alive = false;
    const i = this.dogs.indexOf(d);
    if (i >= 0) this.dogs.splice(i, 1);
    // Its followers go on alone, or with it if it went unseen far off.
    for (const f of this.dogs) if (f.lead === d) {
      f.lead = null;
      f.rank = 0;
      if (!this.onto(f, 6)) this.rest(f);
    }
  }

  private make(): Stray {
    const d = new Stray(), r = this.random;
    d.id = this.nextId++;
    d.phase = r() * 10;
    // Size, then fur shade (see pack.ts). Strays run bigger than the model: the larger sizes come up more often.
    // A cat keeps the colours of its model, or near them, and comes in the middle sizes.
    d.looks = this.cats ? 2 + Math.floor(r() * 4) + 8 * 4 * Math.floor(r() * 2) : Math.min(7, Math.floor(Math.sqrt(r()) * 8)) + 8 * Math.floor(r() * 8);
    // Two in five dogs have been caught, seen to and let go again: a tag in one ear (see pack.ts).
    if (!this.cats && r() < 0.4) d.looks += 64;
    // Which model it wears.
    d.looks += BREED * Math.floor(r() * this.breeds);
    d.glance = r() * 4;
    return d;
  }

  /** May a dog walk this walkway? (Not crossings, which are taken only behind somebody.) */
  private walkable(path: number): boolean {
    const k = this.nav.pathKind[path];
    return k === PATH_SIDEWALK || k === PATH_FOOT || k === PATH_YARD || k === PATH_STEPS || k === PATH_LINK;
  }

  /**
   * Puts a dog down at rest somewhere around (x, y), out of sight: by a shop door, near a bus stop, or at the edge
   * of a walkway away from the road. Null when the spot tried will not do.
   */
  private placeResting(x: number, y: number, hidden: (x: number, y: number) => boolean): Stray | null {
    const nav = this.nav, r = this.random, at = nav.randomSpot(false, x, y, 16, 130, r, this.peek);
    if (!at) return null;
    const kind = nav.pathKind[at.line], length = nav.paths.length[at.line];
    if (kind !== PATH_SIDEWALK && kind !== PATH_FOOT && kind !== PATH_YARD) return null;
    if (length < 4 || (this.kerb[at.line * 2] && at.s < KERB) || (this.kerb[at.line * 2 + 1] && length - at.s < KERB)) return null;
    const p = nav.paths.at(at.line, at.s, this.spot);
    let px = 0, py = 0, heading = 0;
    // By a shop door, facing out of it, where there is one near; else near a bus stop; else at the walkway's edge.
    const doors = this.doors(p.x, p.y, 25), stops = nav.stops;
    let stop = -1;
    for (let i = 0; i < stops.length; i += 4) if (Math.hypot(stops[i] - p.x, stops[i + 1] - p.y) < 25) { stop = i; break; }
    if (doors.length && r() < 0.7) {
      const k = Math.floor(r() * (doors.length / 3)) * 3, a = doors[k + 2], off = 0.9 + r() * 0.5, along = (r() - 0.5) * 2.4;
      px = doors[k] + Math.sin(a) * off + Math.cos(a) * along;
      py = doors[k + 1] + Math.cos(a) * off - Math.sin(a) * along;
      heading = a + (r() - 0.5) * 2.2;
    } else if (stop >= 0 && r() < 0.6) {
      // Along the walkway from the pole, at the back of it: the people waiting stand by the pole.
      const near = nav.nearestPath(stops[stop], stops[stop + 1], 8, this.spot);
      if (!near || !this.walkable(near.line)) return null;
      const s = near.s + (r() < 0.5 ? -1 : 1) * (STOP[0] + r() * (STOP[1] - STOP[0]));
      if (s < 0 || s > nav.paths.length[near.line]) return null;
      const q = nav.paths.at(near.line, s, this.spot), side = this.farSide(q, nav.pathRoom[near.line] * 0.85);
      px = q.x + q.dy * side;
      py = q.y - q.dx * side;
      heading = Math.atan2(-q.dy * Math.sign(side), q.dx * Math.sign(side)) + (r() - 0.5) * 1.4;
    } else {
      // To one side of the walkway, facing more or less across it: mostly the side away from the road (by the walls
      // and fences).
      const side = this.farSide(p, nav.pathRoom[at.line] * 0.85, 0.2);
      px = p.x + p.dy * side;
      py = p.y - p.dx * side;
      heading = Math.atan2(-p.dy * Math.sign(side || 1), p.dx * Math.sign(side || 1)) + (r() - 0.5) * 1.4;
    }
    if (!hidden(px, py) || nav.fromLanes(px, py, p.z, ROAD) < ROAD) return null;
    for (const o of this.dogs) if (Math.hypot(o.x - px, o.y - py) < APART) return null;
    for (let i = 0; i < stops.length; i += 4) if (Math.hypot(stops[i] - px, stops[i + 1] - py) < STOP[0]) return null;
    const d = this.make();
    d.x = px;
    d.y = py;
    d.z = p.z;
    d.heading = heading;
    d.state = REST;
    // In the day most lie in the sun asleep; the rest sit and watch.
    d.asleep = r() < 0.6;
    d.sleep = d.asleep ? 1 : 0;
    d.timer = 30 + r() * 120;
    this.dogs.push(d);
    return d;
  }

  /** Puts a dog down trotting along a walkway somewhere around (x, y), out of sight. */
  private placeRoaming(x: number, y: number, hidden: (x: number, y: number) => boolean): Stray | null {
    const nav = this.nav, r = this.random, at = nav.randomSpot(false, x, y, 20, 130, r, this.peek);
    if (!at || !this.walkable(at.line) || nav.pathKind[at.line] === PATH_STEPS) return null;
    const d = this.make();
    d.state = ROAM;
    d.path = at.line;
    d.s = at.s;
    d.dir = r() < 0.5 ? 1 : -1;
    d.timer = 20 + r() * 90;
    this.keepSide(d);
    this.place(d, 1);
    if (!hidden(d.x, d.y) || this.nav.fromLanes(d.x, d.y, d.z, ROAD) < ROAD) return null;
    for (const o of this.dogs) if (Math.hypot(o.x - d.x, o.y - d.y) < 4) return null;
    d.mark();
    this.dogs.push(d);
    return d;
  }

  /**
   * Which side of a walkway (+ right of its line, - left; times `out`) is further from the road; `chance` of
   * the other side anyway.
   */
  private farSide(p: Spot, out: number, chance = 0): number {
    const nav = this.nav;
    const road = (k: number): number => nav.fromLanes(p.x + p.dy * out * k, p.y - p.dx * out * k, p.z, 12);
    const right = road(1), left = road(-1);
    const side = right >= left ? 1 : -1;
    return (this.random() < chance ? -side : side) * out;
  }

  /** Keeps to the half of its walkway away from the road, a little in from the edge. */
  private keepSide(d: Stray): void {
    const p = this.nav.paths.at(d.path, d.s, this.peek);
    d.edge = this.farSide(p, this.nav.pathRoom[d.path] * (0.3 + this.random() * 0.35));
  }

  /** Gets a dog that has been lying or sitting onto the nearest walkway to walk on; false if there is none near. */
  private onto(d: Stray, reach: number): boolean {
    const near = this.nav.nearestPath(d.x, d.y, reach, this.spot);
    if (!near || !this.walkable(near.line)) return false;
    d.path = near.line;
    d.s = near.s;
    // The way it is facing, near enough.
    d.dir = Math.sin(d.heading) * this.spot.dx + Math.cos(d.heading) * this.spot.dy >= 0 ? 1 : -1;
    // Where it is across the walkway (it steps back onto the line from there).
    const p = this.spot;
    d.edge = Math.max(-1.5, Math.min(1.5, (d.x - p.x) * p.dy - (d.y - p.y) * p.dx));
    d.state = ROAM;
    d.asleep = false;
    return true;
  }

  private rest(d: Stray): void {
    d.state = REST;
    d.speed = 0;
    d.guide = null;
    d.bus = null;
    d.asleep = this.random() < 0.5;
    d.timer = 30 + this.random() * 120;
  }

  // ---------------------------------------------------------------- what scares them

  /** A shot was fired here (map metres). */
  alarm(x: number, y: number): void {
    for (const d of this.dogs) {
      const far = Math.hypot(d.x - x, d.y - y);
      if (far < NEAR) this.frighten(d, x, y, 8 + this.random() * 6);
      else if (far < HEARD && d.fear <= 0) {
        d.asleep = false;
        d.want = this.towards(d, x, y);
        d.glance = 2 + this.random() * 2;
      }
    }
  }

  private frighten(d: Stray, x: number, y: number, seconds: number): void {
    // A dog of the story cowers where it is, or keeps by the player, and stays.
    if (d.home) { d.fear = Math.max(d.fear, seconds); d.asleep = false; return; }
    d.fed = 0;
    if (!d.leaving) this.frightened++;
    d.fear = Math.max(d.fear, seconds);
    d.dangerX = x;
    d.dangerY = y;
    d.leaving = true;
    d.asleep = false;
    d.bus = null;
    // In the middle of a crossing it keeps going over (fast); anywhere else it runs.
    if (d.state === CROSS || d.lead) return;
    if ((d.state === REST || d.state === FOLLOW) && !this.onto(d, 8)) { d.state = REST; return; }
    d.state = FLEE;
    d.guide = null;
    // Away from it.
    const p = this.nav.paths.at(d.path, d.s, this.peek), along = (p.x - x) * p.dx + (p.y - y) * p.dy;
    d.dir = along >= 0 ? 1 : -1;
  }

  /** How far round (-1 right … 1 left, as `look`) a dog has to turn its head to see a spot. */
  private towards(d: Stray, x: number, y: number): number {
    let rel = Math.atan2(x - d.x, y - d.y) - d.heading;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    // (Clockwise is to its right; a spot behind it is looked at over the nearer shoulder, as far as the head goes.)
    return Math.max(-1, Math.min(1, -rel / TURN));
  }

  // ---------------------------------------------------------------- the way on

  private ahead(d: Stray): number {
    return d.dir > 0 ? this.nav.pathB[d.path] : this.nav.pathA[d.path];
  }

  /**
   * Which walkway to take from the corner ahead: onward rather than back, away from danger when frightened,
   * along a bus's way when chasing. Crossings only when `crossings`. -1 for none (turn back).
   */
  private choose(d: Stray, crossings: boolean, towardsX = 0, towardsY = 0, not = -1): number {
    const nav = this.nav, P = nav.paths, node = this.ahead(d), options = nav.nodePaths[node];
    const here = P.at(d.path, d.dir > 0 ? P.length[d.path] : 0, this.spot), hx = here.dx * d.dir, hy = here.dy * d.dir;
    const aim = towardsX || towardsY ? Math.hypot(towardsX, towardsY) : 0;
    let total = 0;
    const weights: number[] = [];
    for (const o of options) {
      let w = 0;
      const crossing = nav.pathKind[o] === PATH_CROSSING;
      if (o !== d.path && o !== not && (crossing ? crossings : this.walkable(o))) {
        w = Math.max(0.05, nav.pathWeight[o]);
        if (crossing) w *= 0.6;
        else if (nav.pathKind[o] === PATH_STEPS) w *= 0.4;
        const from = nav.pathA[o] === node, there = P.at(o, from ? 0 : P.length[o], this.peek), sign = from ? 1 : -1;
        if (aim > 0) w = Math.max(w, 0.2) * (0.02 + (((there.dx * towardsX + there.dy * towardsY) / aim * sign + 1) / 2) ** 4);
        else w *= 0.15 + 0.85 * (((there.dx * hx + there.dy * hy) * sign + 1) / 2) ** 2;
        const far = from ? nav.pathB[o] : nav.pathA[o];
        if (nav.nodePaths[far].length === 1 && P.length[o] < 30) w *= 0.1;
      }
      weights.push(w);
      total += w;
    }
    if (total <= 0) return -1;
    let r = this.random() * total;
    for (let i = 0; i < options.length; i++) {
      r -= weights[i];
      if (weights[i] > 0 && r <= 0) return options[i];
    }
    return -1;
  }

  /** Steps onto a walkway from the corner ahead (or turns back on the same one). */
  private enter(d: Stray, next: number): void {
    const nav = this.nav, node = this.ahead(d);
    if (next < 0 || next === d.path) d.dir = -d.dir;
    else {
      d.dir = nav.pathA[next] === node ? 1 : -1;
      d.path = next;
      d.s = d.dir > 0 ? 0 : nav.paths.length[next];
      if (nav.pathKind[next] === PATH_CROSSING) d.edge = 0;
      else this.keepSide(d);
    }
  }

  /** Where a dog on a walkway is, from its place on it. `snap` 1 puts it there at once; less, eases it across. */
  private place(d: Stray, snap: number): void {
    const p = this.nav.paths.at(d.path, d.s, this.spot);
    // Drawn in towards the line where the walkway meets a crossing: its width there may reach over the kerb.
    const len = this.nav.paths.length[d.path], into = Math.min(d.s, len - d.s);
    const edge = (this.kerb[d.path * 2] && d.s < 4) || (this.kerb[d.path * 2 + 1] && len - d.s < 4) ? d.edge * Math.max(0.15, into / 4) : d.edge;
    const tx = p.x + p.dy * edge, ty = p.y - p.dx * edge;
    d.x += (tx - d.x) * snap;
    d.y += (ty - d.y) * snap;
    d.z += (p.z + d.lift - d.z) * Math.min(1, snap * 1.5);
  }

  /** Walks a dog `v` m/s along its walkway for `dt`; true when it has come to the corner at the end. */
  private walk(d: Stray, v: number, dt: number): boolean {
    const len = this.nav.paths.length[d.path];
    d.speed += (v - d.speed) * Math.min(1, 3 * dt);
    d.s += d.dir * d.speed * dt;
    const end = d.dir > 0 ? d.s >= len : d.s <= 0;
    if (end) d.s = d.dir > 0 ? len : 0;
    const x = d.x, y = d.y;
    this.place(d, Math.min(1, 6 * dt));
    this.face(d, x, y, dt);
    return end;
  }

  /** Turns a dog to the way it has just moved, and counts the stride. */
  private face(d: Stray, x: number, y: number, dt: number): void {
    const mx = d.x - x, my = d.y - y, m = Math.hypot(mx, my);
    if (m > 0.002) {
      const want = Math.atan2(mx, my);
      let turn = want - d.heading;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      d.heading += turn * Math.min(1, 10 * dt);
    }
    d.moved(m);
    const pace = m / Math.max(dt, 1e-4);
    d.gait += (Math.min(2, pace < 0.15 ? 0 : pace < TROT ? 1 : 1 + (pace - TROT) / (RUN - TROT)) - d.gait) * Math.min(1, 6 * dt);
  }

  // ---------------------------------------------------------------- each frame

  update(dt: number): void {
    const player = this.player;
    this.still.length = 0;
    this.trace(player);
    // Leaders first: their followers walk their trails.
    for (const d of this.dogs) if (!d.lead) this.think(d, dt, player);
    for (const d of this.dogs) if (d.lead) this.follow(d, dt, player);
    for (const d of this.dogs) {
      // Being stroked: it looks up at the player and leans its head into the hand.
      if (d.stroked > 0) {
        d.stroked -= dt;
        if (player) d.want = this.towards(d, player.x, player.y);
      }
      d.look += (d.want - d.look) * Math.min(1, 2.5 * dt);
      const bow = d.fear > 0 && (d.state === REST || d.home) ? 1 : d.stroked > 0 ? 0.35 : 0;
      d.bow += (bow - d.bow) * Math.min(1, (d.fear > 0 ? 8 : 1.5) * dt);
      // Following the player and left standing a while, it lies down by them.
      const asleep = (d.asleep && d.state === REST) || (d.state === FOLLOW && d.idle > 12);
      d.sleep += ((asleep ? 1 : 0) - d.sleep) * Math.min(1, (asleep ? 0.8 : 4) * dt);
      d.bark += ((d.bus || (d.lead?.bus ?? null) ? (Math.sin(d.phase * 7 + d.cycle * 6.283) > -0.2 ? 1 : 0) : 0) - d.bark) * Math.min(1, 12 * dt);
      if ((d.state === REST || d.state === FOLLOW) && d.speed < 0.05) this.still.push(d);
    }
  }

  /** What a dog that leads (or is alone) does this frame. */
  private think(d: Stray, dt: number, player: Passer | null): void {
    const r = this.random, nav = this.nav;
    for (const c of this.dangers) if (c.speed > 3 && Math.hypot(c.x - d.x, c.y - d.y) < 7) this.frighten(d, c.x, c.y, 4 + r() * 3);
    if (d.fear > 0) d.fear -= dt;
    // A marshrutka going by: half the dogs awake run after it, barking.
    if (!this.cats && !d.bus && !d.leaving && !d.home && (d.state === REST || d.state === ROAM)) {
      for (const c of this.cars) {
        if (c.body !== BODY_MINIBUS || c.v < 2.5 || c === d.seen || Math.abs(c.x - d.x) > BUS_NEAR || Math.abs(c.y - d.y) > BUS_NEAR) continue;
        if (Math.hypot(c.x - d.x, c.y - d.y) > BUS_NEAR) continue;
        d.seen = c;
        if ((d.asleep ? 0.3 : 0.65) > r() && (d.state === ROAM || this.onto(d, 6))) {
          d.bus = c;
          d.state = CHASE;
          d.timer = BUS_TIME;
          this.chased++;
          const p = nav.paths.at(d.path, d.s, this.peek);
          d.dir = p.dx * Math.sin(c.heading) + p.dy * Math.cos(c.heading) >= 0 ? 1 : -1;
        }
        break;
      }
    }
    switch (d.state) {
      case REST: {
        d.speed = 0;
        // A dog of the story gets up for the player coming into its yard, and follows them about it.
        if (d.home) {
          if (player && this.inYard(d, player, 0) && Math.hypot(player.x - d.x, player.y - d.y) < 9) { this.startFollowing(d); break; }
          d.timer = 60;
          // (Lying in its place, it is on the ground as that really is there: its place's height is that from now on.)
          if (Math.hypot(d.home.x - d.x, d.home.y - d.y) < 0.5) d.home.z = d.z;
        }
        d.gait += (0 - d.gait) * Math.min(1, 6 * dt);
        if (d.asleep) {
          d.want = 0;
          if (player && Math.hypot(player.x - d.x, player.y - d.y) < WAKE) { d.asleep = false; d.timer = Math.max(d.timer, 6); }
        } else if (d.fear > 0) d.want = 0;
        else this.lookAbout(d, dt, player);
        // In time it gets up and wanders off (not while anyone looks: a dog getting up is fine to see, but one
        // frightened has already gone).
        if ((d.timer -= dt) <= 0 && d.fear <= 0) {
          if (!this.onto(d, 6)) d.timer = 20 + r() * 40;
          else d.timer = 25 + r() * 90;
        }
        break;
      }
      case ROAM: {
        this.lookAbout(d, dt, player);
        if (this.walk(d, d.leaving ? TROT : AMBLE + (d.id % 3) * 0.35, dt)) {
          const next = this.choose(d, !d.leaving);
          // Over the road only with somebody: it waits at the kerb when someone is coming to cross or already
          // waiting there, now and then on its own for a while; otherwise it goes on along this side.
          const company = next >= 0 && nav.pathKind[next] === PATH_CROSSING ? this.coming(next, this.ahead(d)) : false;
          if (next >= 0 && nav.pathKind[next] === PATH_CROSSING && (company || r() < 0.12)) {
            d.state = KERB_WAIT;
            d.next = next;
            d.timer = company ? PATIENCE : 10 + r() * 12;
          } else this.enter(d, next >= 0 && nav.pathKind[next] === PATH_CROSSING ? this.choose(d, false, 0, 0, next) : next);
        }
        // Time for a lie-down: at the edge of the walkway, away from the road, if no other dog is lying there.
        if ((d.timer -= dt) <= 0 && !d.leaving) {
          const len = nav.paths.length[d.path];
          const nearKerb = (this.kerb[d.path * 2] && d.s < KERB) || (this.kerb[d.path * 2 + 1] && len - d.s < KERB);
          if (nearKerb || nav.pathKind[d.path] === PATH_STEPS || this.dogs.some((o) => o !== d && !o.lead && o.state === REST && Math.hypot(o.x - d.x, o.y - d.y) < 4)) d.timer = 5;
          else this.lieDown(d);
        }
        break;
      }
      case KERB_WAIT: {
        d.speed = 0;
        d.gait += (0 - d.gait) * Math.min(1, 6 * dt);
        const node = this.ahead(d), guide = this.guideAt(d.next, node);
        // Looking across, or at whoever comes.
        if (guide) {
          d.guide = guide;
          d.state = CROSS;
          this.enter(d, d.next);
          d.next = -1;
          this.crossed++;
          break;
        }
        this.lookAbout(d, dt, player);
        if ((d.timer -= dt) <= 0 || d.leaving) {
          this.gaveUp++;
          const other = this.choose(d, false, 0, 0, d.next);
          d.next = -1;
          d.state = ROAM;
          this.enter(d, other);
        }
        break;
      }
      case CROSS: {
        this.cross(d, dt);
        break;
      }
      case CHASE: {
        const c = d.bus!;
        const ahead = !c.alive ? Infinity : (c.x - d.x) * Math.sin(c.heading) + (c.y - d.y) * Math.cos(c.heading);
        d.want = Math.max(-1, Math.min(1, this.towards(d, c.x, c.y)));
        if ((d.timer -= dt) <= 0 || ahead > BUS_GONE || Math.hypot(c.x - d.x, c.y - d.y) > BUS_GONE + 6) {
          d.bus = null;
          d.state = ROAM;
          d.timer = 10 + r() * 30;
          break;
        }
        // Alongside it or a little behind, as fast as it goes (as fast as a dog can).
        const v = Math.min(RUN + 0.8, Math.max(TROT, c.v + (ahead > 2 ? 1.2 : -0.5)));
        if (this.walk(d, v, dt)) {
          // Onward along the bus's way, never into the road: at the kerb it stands and barks.
          const next = this.choose(d, false, Math.sin(c.heading), Math.cos(c.heading));
          if (next < 0) { d.speed = 0; d.dir = -d.dir; d.timer = Math.min(d.timer, 1.5); }
          else this.enter(d, next);
        }
        break;
      }
      case FOLLOW: {
        d.fed = Math.max(0, d.fed - dt);
        if (d.home) {
          // Round its yard (a little further once out of it), or anywhere while it has been fed.
          if (!player || (d.fed <= 0 && !this.inYard(d, player, 8))) { d.state = HOMEWARD; break; }
        } else if (d.fed <= 0 || !player || Math.hypot(player.x - d.x, player.y - d.y) > 40) {
          // Fed and followed long enough, or left behind: back to its own life.
          d.fed = 0;
          if (!this.onto(d, 8)) this.rest(d);
          break;
        }
        this.followPlayer(d, dt, player);
        break;
      }
      case HOMEWARD: {
        const h = d.home!;
        if (player && this.inYard(d, player, 0)) { this.startFollowing(d); break; }
        const x = d.x, y = d.y, far = Math.hypot(h.x - d.x, h.y - d.y);
        // (With nobody to follow, in a scene or the player driving off, it goes at a trot: out of the way.)
        d.speed += ((player || far < 1.5 ? AMBLE : TROT) - d.speed) * Math.min(1, 3 * dt);
        const go = Math.min(far, d.speed * dt);
        if (far > 0.01) { d.x += ((h.x - d.x) / far) * go; d.y += ((h.y - d.y) / far) * go; }
        // (Its place's height is the terrain's, which a yard's own ground can be well off: see followPlayer.)
        if (Math.abs(h.z - d.z) > LOST) d.z += (h.z - d.z) * Math.min(1, 2 * dt);
        this.face(d, x, y, dt);
        d.want = 0;
        if (far < 0.2) {
          // Back in its place: round, and down.
          d.heading = h.heading;
          this.rest(d);
          d.asleep = true;
        }
        break;
      }
      case FLEE: {
        d.want = 0;
        if (this.walk(d, d.fear > 0 ? RUN : TROT, dt)) {
          const next = this.choose(d, false, d.fear > 0 ? d.x - d.dangerX : 0, d.fear > 0 ? d.y - d.dangerY : 0);
          this.enter(d, next);
        }
        if (d.fear <= 0) { d.state = ROAM; d.timer = 60; }
        break;
      }
    }
    if (d.state !== REST && d.state !== KERB_WAIT) d.mark();
  }

  /** Turns the head now and then, and towards someone on foot close by. */
  private lookAbout(d: Stray, dt: number, player: Passer | null): void {
    const r = this.random;
    if (player && Math.hypot(player.x - d.x, player.y - d.y) < WATCH) {
      d.want = this.towards(d, player.x, player.y);
      d.glance = 1 + r() * 2;
    } else if ((d.glance -= dt) <= 0) {
      // Mostly ahead; now and then a look to one side.
      const k = r();
      d.want = k < 0.45 ? 0 : k < 0.72 ? 0.5 + r() * 0.5 : -(0.5 + r() * 0.5);
      d.glance = 2.5 + r() * 6;
    }
  }

  private lieDown(d: Stray): void {
    // Over to the edge first: it lies where it stands, moved to the side of the walkway away from the road.
    const p = this.nav.paths.at(d.path, d.s, this.peek), side = this.farSide(p, this.nav.pathRoom[d.path] * 0.85);
    const x = p.x + p.dy * side, y = p.y - p.dx * side;
    if (this.nav.fromLanes(x, y, p.z, ROAD) < ROAD) { d.timer = 5; return; }
    d.x = x;
    d.y = y;
    this.rest(d);
  }

  /** Is anybody about to cross by walkway `path` from corner `node`: waiting at it, or walking up to it? */
  private coming(path: number, node: number): boolean {
    const nav = this.nav, fromA = nav.pathA[path] === node, p = nav.paths.at(path, fromA ? 0 : nav.paths.length[path], this.peek);
    const crossing = nav.pathCrossing[path];
    for (const w of this.walkers) {
      if (Math.abs(w.x - p.x) > 15 || Math.abs(w.y - p.y) > 15) continue;
      const far = Math.hypot(w.x - p.x, w.y - p.y);
      if ((w.next === path && far < 15) || (crossing >= 0 && w.waitingAt === crossing && far < 5)) return true;
    }
    return false;
  }

  /**
   * Someone setting off over crossing walkway `path` from corner `node`, a dog's companion over it: walking, not
   * hurt, still on the first few metres.
   */
  private guideAt(path: number, node: number): Walker | null {
    const nav = this.nav, fromA = nav.pathA[path] === node, len = nav.paths.length[path];
    for (const w of this.walkers) {
      // (Not every crossing is one the cars are told about: a lane-less one counts too.)
      if (w.path !== path || w.state !== WALKING) continue;
      if ((w.dir > 0) !== fromA) continue;
      const done = fromA ? w.s : len - w.s;
      if (done > 0.2 && done < 3.5) return w;
    }
    return null;
  }

  /** Over a crossing, a metre or so behind the person it went with; alone, quickly, if they are no longer there. */
  private cross(d: Stray, dt: number): void {
    const g = d.guide;
    const with_ = g !== null && g.alive && g.path === d.path && g.dir === d.dir && g.state !== HURT && g.state !== DOWN && g.state !== FLOORED;
    let done: boolean;
    if (with_) {
      const want = g.s - d.dir * 1.1, gap = (want - d.s) * d.dir;
      done = this.walk(d, Math.max(0, Math.min(RUN, g.speed + gap * 1.5)), dt);
    } else {
      // (Left with more than a couple of metres still to go: the person turned back, or fell.)
      if (g) { d.guide = null; if ((d.dir > 0 ? this.nav.paths.length[d.path] - d.s : d.s) > 2.5) this.crossedAlone++; }
      done = this.walk(d, d.fear > 0 ? RUN : TROT + 0.6, dt);
    }
    if (!done) return;
    d.guide = null;
    const nav = this.nav, node = this.ahead(d);
    // Out in the middle of the road nobody stops: from an island with only crossings off it, on over with the same
    // person, or alone and quickly.
    if (nav.nodePaths[node].every((o) => nav.pathKind[o] === PATH_CROSSING)) {
      const onward = g && g.alive && g.path !== d.path && nav.pathKind[g.path] === PATH_CROSSING ? g.path : this.choose(d, true);
      if (onward >= 0 && onward !== d.path) {
        d.guide = g && g.path === onward ? g : null;
        if (!d.guide) this.crossedAlone++;
        this.enter(d, onward);
        return;
      }
    }
    // Over: on along the walkways. (Never back over the road alone, unless there is no other way on.)
    let next = this.choose(d, false);
    if (next < 0) {
      next = this.choose(d, true);
      if (next >= 0) this.crossedAlone++;
    }
    d.state = d.fear > 0 ? FLEE : ROAM;
    this.enter(d, next);
  }

  /** A follower walks the trail of the dog it follows, GAP metres apart, and stops and lies down when it does. */
  private follow(d: Stray, dt: number, player: Passer | null): void {
    const lead = d.lead!, t = lead.trail;
    d.fear = Math.max(d.fear - dt, lead.fear);
    d.leaving = lead.leaving;
    if (lead.state === REST) {
      // Settles where it is, near the leader.
      if (d.state !== REST) { d.state = REST; d.asleep = lead.asleep || this.random() < 0.5; }
      d.speed = 0;
      d.gait += (0 - d.gait) * Math.min(1, 6 * dt);
      if (d.asleep) d.want = 0; else this.lookAbout(d, dt, player);
      return;
    }
    d.state = lead.state === CROSS ? CROSS : ROAM;
    d.asleep = false;
    // The point GAP × rank metres back along the trail from the leader.
    let want = GAP * d.rank, px = lead.x, py = lead.y, tx = px, ty = py;
    for (let i = t.length - 2; i >= 0; i -= 2) {
      const step = Math.hypot(t[i] - px, t[i + 1] - py);
      if (step >= want) { const k = want / step; tx = px + (t[i] - px) * k; ty = py + (t[i + 1] - py) * k; want = 0; break; }
      want -= step;
      px = tx = t[i];
      py = ty = t[i + 1];
    }
    const x = d.x, y = d.y, gap = Math.hypot(tx - x, ty - y);
    // Catches up quickly when behind; never runs past.
    const most = Math.max(lead.speed * 1.3, gap > 1 ? TROT : AMBLE) * dt;
    const k = gap > most ? most / gap : 1;
    d.x += (tx - x) * k;
    d.y += (ty - y) * k;
    d.z += (lead.z - d.z) * Math.min(1, 4 * dt);
    d.speed = Math.hypot(d.x - x, d.y - y) / Math.max(dt, 1e-4);
    this.face(d, x, y, dt);
    if (lead.bus) d.want = this.towards(d, lead.bus.x, lead.bus.y);
    else this.lookAbout(d, dt, player);
    // On a crossing as its leader is: it is in the road too.
    d.path = lead.path;
  }

  // ---------------------------------------------------------------- step 14.5: the player and the dogs

  /** The player's trail: three numbers a point (x, map y, height of the feet), one every STEP metres walked. */
  private readonly steps: number[] = [];
  /** How many points have been dropped off the start of the trail. */
  private stepBase = 0;
  /** For the checks: strokes and feeds. */
  strokes = 0;
  feeds = 0;

  /** Keeps the player's trail, which a dog following them walks: where the player has been, it can go. */
  private trace(player: Passer | null): void {
    if (!player) return;
    const t = this.steps, n = t.length;
    const z = player.z ?? (n ? t[n - 1] : 0);
    if (n && Math.hypot(player.x - t[n - 3], player.y - t[n - 2]) > 5) {
      // A jump (a teleport, out of a car somewhere else): the old trail leads nowhere now.
      this.stepBase += n / 3;
      t.length = 0;
    }
    if (n && t.length && Math.hypot(player.x - t[t.length - 3], player.y - t[t.length - 2]) < STEP) return;
    t.push(player.x, player.y, z);
    if (t.length > PLAYER_TRAIL * 3) { t.splice(0, 3); this.stepBase++; }
  }

  /** Is the player in (or within `more` metres of) a dog's yard? */
  private inYard(d: Stray, player: Passer, more: number): boolean {
    const h = d.home!;
    return Math.hypot(player.x - h.x, player.y - h.y) < h.yard + more;
  }

  private startFollowing(d: Stray): void {
    d.state = FOLLOW;
    d.asleep = false;
    d.leaving = false;
    d.guide = null;
    d.bus = null;
    d.idle = 0;
    // From the newest point of the trail: it is near the player already.
    d.ti = this.stepBase + Math.max(0, this.steps.length / 3 - 1);
  }

  /** Walks a dog along the player's trail to KEEP metres behind them; it stands (and in time lies down) when they stop. */
  private followPlayer(d: Stray, dt: number, player: Passer | null): void {
    const P = this.steps, n = P.length / 3;
    if (!player || !n) { d.speed = 0; return; }
    let k = Math.max(0, d.ti - this.stepBase);
    // Further along the trail than the point it is making for? (It cut a corner, or the player doubled back.)
    for (let i = k + 1; i < n; i++) if (Math.hypot(P[i * 3] - d.x, P[i * 3 + 1] - d.y) < Math.hypot(P[k * 3] - d.x, P[k * 3 + 1] - d.y) - 0.05) k = i;
    let rem = 0, px = d.x, py = d.y;
    for (let i = k; i < n; i++) { rem += Math.hypot(P[i * 3] - px, P[i * 3 + 1] - py); px = P[i * 3]; py = P[i * 3 + 1]; }
    rem += Math.hypot(player.x - px, player.y - py);
    const x = d.x, y = d.y, keep = d.home ? KEEP + 0.2 : KEEP;
    if (rem > keep + 0.25 && Math.hypot(player.x - d.x, player.y - d.y) > keep) {
      const v = rem > 9 ? RUN : rem > 4 ? TROT : 1.6;
      d.speed += (v - d.speed) * Math.min(1, 4 * dt);
      let go = Math.min(d.speed * dt, rem - keep);
      while (go > 1e-4) {
        const tx = k < n ? P[k * 3] : player.x, ty = k < n ? P[k * 3 + 1] : player.y, dd = Math.hypot(tx - d.x, ty - d.y);
        if (dd <= go) { d.x = tx; d.y = ty; go -= dd; if (k >= n) break; k++; } else { d.x += ((tx - d.x) / dd) * go; d.y += ((ty - d.y) / dd) * go; go = 0; }
      }
      d.ti = this.stepBase + k;
      d.idle = 0;
    } else {
      d.speed = 0;
      d.idle += dt;
    }
    // The ground under it is found every few frames (Population.sit), and that is its height. The trail's height only
    // carries it where it has lost the ground altogether (further off than that looks): pulling to the trail always set
    // the two against each other, and the dog shook up and down wherever the player had been off the ground when the
    // trail was laid (getting out of a car, put on a mark, in a jump).
    const tz = k < n ? P[k * 3 + 2] : (player.z ?? d.z);
    if (Math.abs(tz - d.z) > LOST) d.z += (tz - d.z) * Math.min(1, 6 * dt);
    d.lift = 0;
    this.face(d, x, y, dt);
    if (d.speed === 0 && d.idle < 12) d.want = this.towards(d, player.x, player.y);
    else if (d.speed > 0) d.want = 0;
  }

  /** The dog nearest a point (map metres) within `reach` that will let itself be stroked or fed: one not running off, over a road or after a bus. */
  near(x: number, y: number, reach: number): Stray | null {
    let best: Stray | null = null, d0 = reach;
    for (const d of this.dogs) {
      if (d.fear > 0 || d.leaving || d.state === CROSS || d.state === CHASE || d.state === FLEE) continue;
      const far = Math.hypot(d.x - x, d.y - y);
      if (far < d0) { d0 = far; best = d; }
    }
    return best;
  }

  /** The player strokes a dog: it wakes, stops where it is for a while, and leans into the hand. */
  stroke(d: Stray): void {
    d.asleep = false;
    d.stroked = 2.5;
    d.idle = 0;
    if (d.state === ROAM || d.state === KERB_WAIT) {
      d.state = REST;
      d.speed = 0;
      d.next = -1;
      d.timer = 10 + this.random() * 10;
    }
    this.strokes++;
  }

  /** The player feeds a dog: it follows them for FED seconds (its friends, if it has any, follow it). */
  feed(d: Stray): void {
    if (d.lead) { d.lead = null; d.rank = 0; }
    d.fed = FED;
    d.fear = 0;
    this.startFollowing(d);
    this.feeds++;
  }

  /** Puts down a dog of the story at its home (map metres), asleep: it never goes, and follows the player round its yard. */
  addHome(name: string, x: number, y: number, z: number, heading: number, yard: number, looks: number): Stray {
    const d = this.make();
    d.name = name;
    d.home = { x, y, z, heading, yard };
    d.x = x;
    d.y = y;
    d.z = z;
    d.heading = heading;
    d.looks = looks;
    d.state = REST;
    d.asleep = true;
    d.sleep = 1;
    d.timer = 60;
    this.dogs.push(d);
    return d;
  }

  /** The dogs out in the road (on a crossing), for the cars to stop for as they do for people. */
  inTheRoad(out: DogInRoad[] = []): DogInRoad[] {
    const nav = this.nav;
    for (const d of this.dogs) {
      // (One following the player, or going home, goes where they went: in the road too, sometimes.)
      const loose = d.state === FOLLOW || d.state === HOMEWARD;
      if (loose ? nav.fromLanes(d.x, d.y, d.z, 2) >= 2 : d.state !== CROSS && !(d.path >= 0 && nav.pathKind[d.path] === PATH_CROSSING && d.state !== REST)) continue;
      out.push({ x: d.x, y: d.y, r: 0.5, vx: Math.sin(d.heading) * d.speed, vy: Math.cos(d.heading) * d.speed, brief: true });
    }
    return out;
  }
}

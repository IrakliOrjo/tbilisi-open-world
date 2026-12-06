// Pets: the stray dogs of the sidewalks. Vake has plenty: big dogs with a tag
// in one ear, lying or sitting by shop doors and in the yards, watching people
// go by. Here they sit at the edge of a walkway, now and then look about,
// turn their heads to follow someone on foot who comes close, and cower at a
// shot or a car mounting the sidewalk. One that has been frightened is gone
// the next time nobody is looking at it.
//
// The dog model sits (see pack.ts): there is no walking yet, so they keep
// their places. New ones are put down where the player cannot see, and those
// left far behind are taken away, as with the people.
//
// Nothing here draws: pack.ts does that from the positions worked out here.
import type { Nav, Spot } from './nav.ts';
import { PATH_CROSSING, PATH_FOOT, PATH_SIDEWALK, PATH_YARD } from './nav.ts';
import type { Posed } from './pack.ts';

/** A shot within NEAR metres makes a dog cower and leave; within HEARD it looks towards it. */
const NEAR = 35, HEARD = 80;
/** A dog watches someone on foot nearer than this, m. */
const WATCH = 8;
/** No two dogs (other than a pair put down together) nearer than this, and none this near a crossing or a bus stop, m. */
const APART = 9, KERB = 6, STOP = 5;
/** No dog nearer the middle of a lane than this, m: half a lane is about 1.6 m, and a car's mirror reaches past it. */
const ROAD = 3;
/** How far round a dog's head turns (radians) when it looks fully aside: as baked in pack.ts. */
const TURN = 0.75;

export class Stray implements Posed {
  id = 0;
  /** Map metres; `z` the height it sits at (the walkway's, then the real ground's once the game has found it). */
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  /** Where in its idle this dog is: so they do not all breathe together. */
  phase = 0;
  look = 0;
  bow = 0;
  looks = 0;
  /** Where it would look now (-1 fully right … 1 fully left), and seconds until it looks somewhere else. */
  want = 0;
  glance = 0;
  /** Seconds of cowering left. */
  fear = 0;
  /** Frightened: goes as soon as nobody is looking. */
  leaving = false;
  alive = true;
}

/** Someone the dogs watch (map metres). */
export interface Passer { x: number; y: number }
/** A car that frightens a dog it comes near (the player's): map metres, m/s. */
export interface Danger { x: number; y: number; speed: number }

export class Strays {
  readonly dogs: Stray[] = [];
  /** Set each frame: the player when on foot, and the cars that frighten dogs. */
  player: Passer | null = null;
  dangers: Danger[] = [];
  /** For the checks: dogs frightened so far, and dogs that have left after it. */
  frightened = 0;
  left = 0;
  private nextId = 1;
  private readonly nav: Nav;
  private readonly random: () => number;
  private readonly spot: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  private readonly peek: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  /** For each walkway: 1 where its start, and its end, meet a crossing over the road. */
  private readonly kerb: Uint8Array;

  constructor(nav: Nav, random: () => number) {
    this.nav = nav;
    this.random = random;
    const n = nav.paths.count, crossing = (node: number): boolean => nav.nodePaths[node].some((o) => nav.pathKind[o] === PATH_CROSSING);
    this.kerb = new Uint8Array(n * 2);
    for (let i = 0; i < n; i++) {
      this.kerb[i * 2] = crossing(nav.pathA[i]) ? 1 : 0;
      this.kerb[i * 2 + 1] = crossing(nav.pathB[i]) ? 1 : 0;
    }
  }

  /** Keeps about `target` dogs around a point (map metres). `hidden` says where one may appear or go unseen. Call every frame. */
  populate(x: number, y: number, target: number, hidden: (x: number, y: number) => boolean, tries = 6): void {
    let staying = 0;
    for (let i = this.dogs.length - 1; i >= 0; i--) {
      const d = this.dogs[i], far = Math.hypot(d.x - x, d.y - y);
      if (far > 170 || (d.leaving && far > 12 && hidden(d.x, d.y)) || (staying >= target && far > 60 && hidden(d.x, d.y))) {
        if (d.leaving && far <= 170) this.left++;
        this.remove(d);
      } else staying++;
    }
    for (let k = 0; k < tries && staying < target; k++) {
      const dog = this.place(x, y, hidden);
      if (!dog) continue;
      staying++;
      // A stray often has company.
      if (staying < target && this.random() < 0.3) {
        const friend = this.make(), a = dog.heading + Math.PI / 2 + (this.random() - 0.5);
        const r = 0.9 + this.random() * 0.5;
        friend.x = dog.x + Math.sin(a) * r;
        friend.y = dog.y + Math.cos(a) * r;
        friend.z = dog.z;
        friend.heading = dog.heading + (this.random() - 0.5) * 1.6;
        if (hidden(friend.x, friend.y) && this.nav.fromLanes(friend.x, friend.y, friend.z, ROAD) >= ROAD) { this.dogs.push(friend); staying++; }
      }
    }
  }

  remove(d: Stray): void {
    if (!d.alive) return;
    d.alive = false;
    const i = this.dogs.indexOf(d);
    if (i >= 0) this.dogs.splice(i, 1);
  }

  private make(): Stray {
    const d = new Stray(), r = this.random;
    d.id = this.nextId++;
    d.phase = r() * 10;
    // Size, then fur shade (see pack.ts). Strays run bigger than the model: the larger sizes come up more often.
    d.looks = Math.min(7, Math.floor(Math.sqrt(r()) * 8)) + 8 * Math.floor(r() * 8);
    d.glance = r() * 4;
    return d;
  }

  /** Puts a dog down at the edge of a walkway somewhere around (x, y), out of sight; null when the spot tried will not do. */
  private place(x: number, y: number, hidden: (x: number, y: number) => boolean): Stray | null {
    const nav = this.nav, at = nav.randomSpot(false, x, y, 16, 130, this.random, this.peek);
    if (!at) return null;
    const kind = nav.pathKind[at.line], length = nav.paths.length[at.line];
    if (kind !== PATH_SIDEWALK && kind !== PATH_FOOT && kind !== PATH_YARD) return null;
    if (length < 4 || (this.kerb[at.line * 2] && at.s < KERB) || (this.kerb[at.line * 2 + 1] && length - at.s < KERB)) return null;
    const p = nav.paths.at(at.line, at.s, this.spot);
    // To one side of the walkway, facing more or less across it: mostly the side away from the road (by the walls
    // and fences), and never near enough a lane for a car to run through it.
    const room = nav.pathRoom[at.line], out = Math.max(0, room * 0.85);
    const road = (k: number): number => nav.fromLanes(p.x + p.dy * out * k, p.y - p.dx * out * k, p.z, 12);
    const right = road(1), left = road(-1);
    const side = this.random() < 0.8 ? (right >= left ? 1 : -1) : this.random() < 0.5 ? 1 : -1;
    if ((side > 0 ? right : left) < ROAD) return null;
    const px = p.x + p.dy * out * side, py = p.y - p.dx * out * side;
    if (!hidden(px, py)) return null;
    for (const o of this.dogs) if (Math.hypot(o.x - px, o.y - py) < APART) return null;
    const stops = nav.stops;
    for (let i = 0; i < stops.length; i += 4) if (Math.hypot(stops[i] - px, stops[i + 1] - py) < STOP) return null;
    const d = this.make();
    d.x = px;
    d.y = py;
    d.z = p.z;
    // Facing in towards the walkway (and whatever is beyond it), give or take.
    d.heading = Math.atan2(-p.dy * side, p.dx * side) + (this.random() - 0.5) * 1.4;
    this.dogs.push(d);
    return d;
  }

  /** A shot was fired here (map metres). */
  alarm(x: number, y: number): void {
    for (const d of this.dogs) {
      const far = Math.hypot(d.x - x, d.y - y);
      if (far < NEAR) this.frighten(d, 8 + this.random() * 6);
      else if (far < HEARD && d.fear <= 0) {
        d.want = this.towards(d, x, y);
        d.glance = 2 + this.random() * 2;
      }
    }
  }

  private frighten(d: Stray, seconds: number): void {
    if (!d.leaving) this.frightened++;
    d.fear = Math.max(d.fear, seconds);
    d.leaving = true;
  }

  /** How far round (-1 right … 1 left, as `look`) a dog has to turn its head to see a spot. */
  private towards(d: Stray, x: number, y: number): number {
    let rel = Math.atan2(x - d.x, y - d.y) - d.heading;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    // (Clockwise is to its right; a spot behind it is looked at over the nearer shoulder, as far as the head goes.)
    return Math.max(-1, Math.min(1, -rel / TURN));
  }

  update(dt: number): void {
    const player = this.player, r = this.random;
    for (const d of this.dogs) {
      for (const c of this.dangers) if (c.speed > 3 && Math.hypot(c.x - d.x, c.y - d.y) < 7) this.frighten(d, 4 + r() * 3);
      if (d.fear > 0) {
        d.fear -= dt;
        d.want = 0;
      } else if (player && Math.hypot(player.x - d.x, player.y - d.y) < WATCH) {
        d.want = this.towards(d, player.x, player.y);
        d.glance = 1 + r() * 2;
      } else if ((d.glance -= dt) <= 0) {
        // Mostly ahead; now and then a look to one side.
        const k = r();
        d.want = k < 0.45 ? 0 : k < 0.72 ? 0.5 + r() * 0.5 : -(0.5 + r() * 0.5);
        d.glance = 2.5 + r() * 6;
      }
      d.look += (d.want - d.look) * Math.min(1, 2.5 * dt);
      d.bow += ((d.fear > 0 ? 1 : 0) - d.bow) * Math.min(1, (d.fear > 0 ? 8 : 1.5) * dt);
    }
  }
}

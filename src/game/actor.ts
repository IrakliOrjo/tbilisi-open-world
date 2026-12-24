// Step 15.3: one kind of named person for the story. An actor stands at a
// spot and turns to face someone, walks to a mark along the walkways, sits on
// a bench, gets into a car and out of it, and drives a car along the lanes
// through the traffic. Tako at her garage, Nika on the avenue and Temo on his
// bench are actors with an everyday routine (cast.ts); a mission borrows them
// and tells them what to do (missions/steps.ts). Actors are not solid and
// nobody can hurt them yet.
import * as THREE from 'three/webgpu';
import type { CharacterState } from './character.ts';
import { tuckLegs } from './figure/humanoid.ts';
import { Gesturer } from './figure/gestures.ts';
import type { PlayOptions } from './figure/gestures.ts';
import { loadFigure } from './figure/load.ts';
import type { Figure } from './figure/load.ts';
import { reach } from './figure/reach.ts';
import type { Physics } from './physics.ts';
import type { Vehicle } from './vehicle.ts';
import type { World } from './world.ts';

/** Seats of a car: 0 the driver's, 1 beside it, 2 and 3 behind them. */
export type Seat = 0 | 1 | 2 | 3;

/** What an actor at the wheel needs to know of the street. Map metres (x east, y north) unless said. */
export interface Streets {
  /** The way along the lanes from a car at (x, y) pointing `heading` to (tx, ty): flat [x, y, height, …], or null. */
  lanes(x: number, y: number, tx: number, ty: number, heading: number): number[] | null;
  /** The way along the walkways, the same. */
  walkways(x: number, y: number, tx: number, ty: number): number[] | null;
  /** The cars of the traffic. */
  traffic(): readonly { x: number; y: number; v: number; heading: number; halfLength: number; halfWidth: number }[];
  /** The people of the street. */
  walkers(): readonly { x: number; y: number }[];
  /** The player, and whether they are on foot. */
  player(): { x: number; y: number; onFoot: boolean };
}

/** Walking and hurrying, m/s; how fast they turn when standing and when walking, 1/s. */
export const WALK = 1.35, HURRY = 3.2;
const TURN_STANDING = 2.5, TURN_WALKING = 5;
/** Walking, they face the point this far ahead along the way, m. */
const AHEAD = 1.5;
/** Stepping round people: how far ahead they are looked for, the room left between two, and how fast one steps aside (m, m, m/s). */
const LOOK = 2.6, ROOM = 0.75, SIDESTEP = 0.9;

/** Somebody to step round: an actor, or the player. */
export interface Other { readonly id: string; readonly x: number; readonly y: number; readonly walking: boolean }
/** A scripted driver: cruising speed m/s, and how hard they are willing to brake, m/s². */
export const CRUISE = 10;

/**
 * How a thing is carried in both hands, in front of the body (a chair). The thing's own origin is held `ahead`
 * metres in front of the carrier and `up` metres above their hips, tipped back towards them by `tilt` radians and
 * facing the way they face; the hands go to `grips` (left, right), points of the thing's own space. With it they
 * walk no faster than `pace`, m/s.
 */
export interface Hold { ahead: number; up: number; tilt: number; grips: [THREE.Vector3, THREE.Vector3]; pace: number }
const BRAKING = 2.2;
const BRAKE = { throttle: 0, steer: 0, handbrake: true };
const smooth = (v: number): number => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };

export class Actor {
  readonly figure: Figure;
  /** Their gestures, and the nod and shake of the head. */
  readonly gestures: Gesturer;
  readonly object: THREE.Object3D;
  /** Where they are, map metres; `z` the height of their feet. Radians clockwise from north. */
  x = 0;
  y = 0;
  z = 0;
  facing = 0;
  /** Standing, they turn to this spot when it gives one, else to `home`. */
  look: (() => { x: number; y: number } | null) | null = null;
  home = 0;
  /** Seconds since they last had somewhere to be: for the routines. */
  idle = 0;
  /** What the driver is holding back for now ("wall", "person", "car", or ""): for the checks. */
  heldBy = '';
  /** Times the driver had to back out of a jam: for the checks. */
  jams = 0;
  private placed = false;
  private ground: number | null = null;
  private groundIn = 0;
  private readonly state: CharacterState = { speed: 0, running: false, grounded: true, verticalSpeed: 0 };
  // ---- walking
  private way: number[] | null = null;
  private arc: number[] = [];
  private s = 0;
  private pace = WALK;
  private onArrive: (() => void) | null = null;
  /** The others about on foot, to step round while walking: set by the cast. */
  others: (() => Iterable<Other>) | null = null;
  /** Which way the way runs here (map metres, a unit), and how far to its right they are walking, to pass somebody. */
  private wayX = 0;
  private wayY = 1;
  private aside = 0;
  private sideways = 0;
  // ---- sitting on a bench
  private bench: { object: THREE.Object3D; along: number; height: number; settle: number } | null = null;
  // ---- carrying something
  private load: { object: THREE.Object3D; hold: Hold } | null = null;
  // ---- in a car
  private ride: { car: Vehicle; seat: Seat; stage: 'in' | 'seated' | 'out'; t: number; length: number; from: THREE.Vector3; to: THREE.Vector3 } | null = null;
  private bound: { car: Vehicle; seat: Seat } | null = null;
  private trip: { x: number; y: number; top: number; via: { x: number; y: number }[]; way: number[] | null; next: number; replan: number; stuck: number; backing: number; square: number } | null = null;
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();

  readonly id: string;
  /** Who made the model, for the credits line. */
  readonly credit: string;
  private readonly world: World;
  private readonly physics: Physics;
  private readonly streets: Streets;

  private constructor(id: string, figure: Figure, gestures: Gesturer, credit: string, scene: THREE.Scene, world: World, physics: Physics, streets: Streets) {
    this.id = id;
    this.figure = figure;
    this.gestures = gestures;
    this.object = figure.object;
    this.credit = credit;
    this.world = world;
    this.physics = physics;
    this.streets = streets;
    this.object.visible = false;
    scene.add(this.object);
  }

  /** Loads the character public/characters/<id>, or one of the named people as a stand-in while they have no model. They are not seen until put somewhere. */
  static async load(id: string, scene: THREE.Scene, world: World, physics: Physics, streets: Streets): Promise<Actor> {
    const figure = await loadFigure(id), credit = figure.report.credit ?? '';
    // A stand-in carries the name of who they are standing in for over their head (step 16.1).
    return new Actor(id, figure, await Gesturer.for(figure), credit, scene, world, physics, streets);
  }

  /** Lets go of the model and its pictures: they are not seen again. */
  dispose(): void {
    this.leaveCar();
    this.unseat();
    this.placed = false;
    this.object.removeFromParent();
    this.figure.animator.mixer.stopAllAction();
    this.figure.animator.mixer.uncacheRoot(this.object);
    const pictures = new Set<THREE.Texture>();
    this.object.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      mesh.skeleton?.dispose();
      for (const m of [mesh.material].flat()) {
        for (const v of Object.values(m)) if ((v as THREE.Texture | null)?.isTexture) pictures.add(v as THREE.Texture);
        m.dispose();
      }
    });
    for (const t of pictures) t.dispose();
  }

  // ---------------------------------------------------------------- standing

  /** Stands them at a spot, facing `heading`, at once: whatever they were doing is over. */
  place(x: number, y: number, heading: number): void {
    this.leaveCar();
    this.unseat();
    this.gestures.stop(0);
    this.way = null;
    this.onArrive = null;
    this.bound = null;
    this.x = x;
    this.y = y;
    this.facing = this.home = heading;
    this.ground = null;
    this.groundIn = 0;
    this.z = this.world.heightAt(x, -y);
    this.placed = true;
    this.object.visible = true;
    this.idle = 0;
  }

  /** Turns to face a spot from now on while standing (null: back to the way they were put). */
  face(at: { x: number; y: number } | (() => { x: number; y: number } | null) | null): void {
    this.look = typeof at === 'function' ? at : at ? () => at : null;
  }

  // ---------------------------------------------------------------- walking

  /**
   * Sets off for a spot along the walkways (straight there when it is close, or no walkway joins the two); `then` is
   * called on arriving. False when they are in a car or on a bench.
   */
  walkTo(x: number, y: number, pace = WALK, then: (() => void) | null = null): boolean {
    if (this.ride || this.bench || !this.placed) return false;
    const far = Math.hypot(x - this.x, y - this.y);
    let way = far > 8 ? this.streets.walkways(this.x, this.y, x, y) : null;
    // (A way far longer than the straight line is a way round the block for the sake of a kerb: not worth it close by.)
    if (!way || way.length < 6) way = [this.x, this.y, NaN, x, y, NaN];
    this.way = way;
    this.arc = [0];
    for (let k = 3; k < way.length; k += 3) this.arc.push(this.arc[this.arc.length - 1] + Math.hypot(way[k] - way[k - 3], way[k + 1] - way[k - 2]));
    this.s = 0;
    this.aside = this.sideways = 0;
    this.pace = this.load ? Math.min(pace, this.load.hold.pace) : pace;
    this.onArrive = then;
    this.bound = null;
    return true;
  }

  get walking(): boolean {
    return this.way !== null;
  }

  /** Stops where they are: no more walking, and at a wheel the brakes go on (step 15.8: caught, or forced to stop). */
  halt(): void {
    this.way = null;
    this.onArrive = null;
    this.bound = null;
    if (this.trip) { this.trip = null; if (this.ride) this.ride.car.pilot = null; }
  }

  /** Where they are just now, in a car or out of it, and which way they are heading (map metres, radians). */
  get whereabouts(): { x: number; y: number; heading: number } {
    const car = this.ride && this.ride.stage !== 'out' ? this.ride.car : null;
    return car ? { x: car.object.position.x, y: -car.object.position.z, heading: car.heading } : { x: this.x, y: this.y, heading: this.facing };
  }

  /** How far they still have to walk, metres. */
  get toGo(): number {
    return this.way ? this.arc[this.arc.length - 1] - this.s : 0;
  }

  /** Where `s` metres along the way is: x, map y, height (NaN where the way does not say). */
  private along(s: number, out: number[]): number[] {
    const a = this.arc, w = this.way!;
    s = Math.max(0, Math.min(a[a.length - 1], s));
    let lo = 0, hi = a.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (a[mid] <= s) lo = mid; else hi = mid;
    }
    const span = a[hi] - a[lo], t = span > 1e-6 ? (s - a[lo]) / span : 0;
    for (let i = 0; i < 3; i++) out[i] = w[lo * 3 + i] + (w[hi * 3 + i] - w[lo * 3 + i]) * t;
    return out;
  }

  // ---------------------------------------------------------------- a bench

  /**
   * Seats them on a bench at once: `object` is the bench (its front facing its own -z), `along` how far from its middle
   * they sit and `height` how high its seat is.
   */
  sit(object: THREE.Object3D, along: number, height: number): void {
    this.leaveCar();
    this.way = null;
    this.onArrive = null;
    const o = this.object, a = this.figure.animator;
    o.rotation.set(0, object.rotation.y, 0);
    o.position.copy(object.position);
    // The end of "sitting down" held; `settle` then moves them so the hips rest on the seat.
    a.hold('enterCar', 0.01);
    a.mixer.update(30);
    this.bench = { object, along, height, settle: 1 };
    this.x = o.position.x;
    this.y = -o.position.z;
    this.z = o.position.y;
    this.facing = this.home = -object.rotation.y;
    this.placed = true;
  }

  get sitting(): boolean {
    return this.bench !== null;
  }

  private unseat(): void {
    if (!this.bench) return;
    this.bench = null;
    this.figure.animator.hold(null, 0.2);
  }

  /**
   * Moves them so they sit on the seat, for the pose they are in now: the tops of the thighs (where the legs join the
   * body, which on a long-legged figure is well below the hips bone) rest a thigh's half-thickness above the slats,
   * and the back is against the bench's back. So the thighs lie on the seat, not in it, and the feet reach the ground.
   */
  private settle(): void {
    const o = this.object, b = this.bench!, h = this.figure.rig.humanoid;
    o.updateMatrixWorld(true);
    // (Without a skeleton to read, the stand-in's seated thighs: 0.5 m up and 0.26 m back from the feet.)
    const now = h
      ? this.a.setFromMatrixPosition(h.left.upperLeg.matrixWorld).add(this.b.setFromMatrixPosition(h.right.upperLeg.matrixWorld)).multiplyScalar(0.5)
      : this.a.set(0, 0.5, 0.26).applyEuler(o.rotation).add(o.position);
    const thigh = 0.085 * (this.figure.rig.height / 1.75);
    const want = this.b.set(-b.along, b.height + 0.02 + thigh, 0.08).applyEuler(b.object.rotation).add(b.object.position);
    o.position.add(want.sub(now));
  }

  // ---------------------------------------------------------------- cars

  /** The spot on the ground beside the door of a seat, in the world. */
  private door(car: Vehicle, seat: Seat, out: THREE.Vector3, side = seat % 2 ? 1 : -1): THREE.Vector3 {
    return car.object.localToWorld(out.set(side * (car.shape.halfWidth + 0.5), 0, this.row(car, seat)));
  }

  private row(car: Vehicle, seat: Seat): number {
    return seat < 2 ? car.shape.seat : car.shape.rear ?? car.shape.seat;
  }

  /** Where someone sits in a seat, in the world: the feet, as the seated figure has them. */
  private chair(car: Vehicle, seat: Seat, out: THREE.Vector3): THREE.Vector3 {
    return car.object.localToWorld(out.set((seat % 2 ? 1 : -1) * 0.36, car.shape.sit, this.row(car, seat)));
  }

  /**
   * Gets into a seat of a car: walks to its door first when not beside it, then sits down. With `now` they are sitting
   * there at once (a checkpoint puts them back so).
   */
  board(car: Vehicle, seat: Seat, now = false): void {
    this.unseat();
    if (this.ride?.car === car && this.ride.seat === seat && this.ride.stage !== 'out') return;
    this.leaveCar();
    const a = this.figure.animator;
    const sitDown = (): void => {
      this.way = null;
      this.bound = null;
      this.ride = { car, seat, stage: now ? 'seated' : 'in', t: 0, length: a.length('enterCar') || 0.6, from: this.object.position.clone(), to: new THREE.Vector3() };
      a.hold(now ? 'drive' : 'enterCar', now ? 0 : 0.15);
      this.placed = true;
      this.object.visible = true;
    };
    if (now || !this.placed) { sitDown(); return; }
    const d = this.door(car, seat, this.a), far = Math.hypot(d.x - this.x, -d.z - this.y);
    if (far < 0.7) sitDown();
    else {
      // Straight to the door (the car is close: a mission stands them near it).
      this.way = [this.x, this.y, NaN, d.x, -d.z, NaN];
      this.arc = [0, far];
      this.s = 0;
      this.aside = this.sideways = 0;
      this.pace = far > 12 ? HURRY : WALK;
      this.onArrive = sitDown;
      this.bound = { car, seat };
    }
  }

  /** The car and seat they are walking to, to get in: null once they are in, or have been sent somewhere else. */
  get boarding(): { car: Vehicle; seat: Seat } | null {
    return this.bound;
  }

  /** Gets out of the car they are sitting in (once it has all but stopped). */
  alight(): void {
    const r = this.ride;
    if (!r || r.stage !== 'seated') return;
    this.trip = null;
    if (r.seat === 0) r.car.pilot = null;
    const car = r.car, own = r.seat % 2 ? 1 : -1, a = this.figure.animator;
    // Out by their own door, or the other side's when something stands there, or over the boot.
    const clear = (side: number): boolean => {
      const o = car.object.localToWorld(this.a.set(0, 1, this.row(car, r.seat))), d = this.b.set(side, 0, 0).applyQuaternion(car.object.quaternion);
      return this.physics.raycast(o.x, o.y, o.z, d.x, d.y, d.z, car.shape.halfWidth + 1, car.collider) === null;
    };
    const side = clear(own) ? own : clear(-own) ? -own : 0;
    const spot = side ? this.door(car, r.seat, this.a, side) : car.object.localToWorld(this.a.set(own * 0.6, 0, car.shape.halfLength + 0.7));
    const down = this.physics.raycast(spot.x, spot.y + 1.3, spot.z, 0, -1, 0, 4, car.collider);
    r.to.set(spot.x, down === null ? spot.y : spot.y + 1.3 - down, spot.z);
    r.stage = 'out';
    r.t = 0;
    r.length = Math.min(1.3, a.length('exitCar') || 0.6);
    a.hold('exitCar', 0.1);
  }

  /** The car they are in (getting in, sitting, or getting out) and where, or null. */
  get riding(): { car: Vehicle; seat: Seat; stage: 'in' | 'seated' | 'out' } | null {
    return this.ride;
  }

  /** The player is taking this seat of this car: whoever of us sits there gets out. */
  makeRoom(car: Vehicle, seat: Seat): void {
    if (this.ride?.car === car && this.ride.seat === seat) { if (this.ride.stage === 'seated') this.alight(); else if (this.ride.stage === 'in') this.leaveCar(); }
  }

  /** Out of any car at once, standing beside it. */
  private leaveCar(): void {
    const r = this.ride;
    if (!r) return;
    if (r.seat === 0) r.car.pilot = null;
    this.trip = null;
    const d = this.door(r.car, r.seat, this.a);
    this.ride = null;
    this.x = d.x;
    this.y = -d.z;
    this.z = d.y;
    this.ground = null;
    this.groundIn = 0;
    this.facing = r.car.heading;
    this.object.visible = true;
    this.object.rotation.set(0, -this.facing, 0);
    tuckLegs(this.figure.rig.humanoid ?? null, false);
    this.figure.animator.hold(null, 0);
  }

  /**
   * At the wheel, drives to a spot along the lanes at up to `top` m/s, braking for the traffic, for people and for
   * whatever stands in the way, and stops there. `via`: spots to drive straight to first, in turn (out of a yard no
   * lane runs into: the lanes are looked for from the last of them). False when they are not sitting at a wheel.
   */
  driveTo(x: number, y: number, top = CRUISE, via: { x: number; y: number }[] = []): boolean {
    if (!this.ride || this.ride.seat !== 0 || this.ride.stage === 'out') return false;
    this.trip = { x, y, top, via: [...via], way: null, next: 3, replan: 0, stuck: 0, backing: 0, square: 0 };
    return true;
  }

  /** Their car has been put somewhere else: they go on to where they were going from there, by the lanes (no spots to pass first). */
  driveOn(): void {
    if (this.trip) Object.assign(this.trip, { via: [], way: null, next: 3, replan: 0, stuck: 0, backing: 0, square: 0 });
  }

  /** True while they are on their way somewhere at the wheel. */
  get driving(): boolean {
    return this.trip !== null;
  }

  /** What their hands and feet do at the wheel this frame; null once they have arrived and stopped. */
  private pedals(dt: number): { throttle: number; steer: number; handbrake: boolean } | null {
    const t = this.trip!, car = this.ride!.car, o = car.object.position, x = o.x, y = -o.z, h = car.heading, v = car.speed;
    if (this.world.groundState(x, o.z) !== 'ready') return BRAKE;
    const sin = Math.sin(h), cos = Math.cos(h), d = Math.hypot(t.x - x, t.y - y);
    if (d < 6) {
      if (Math.abs(v) < 0.4) return null;
      return BRAKE;
    }
    // ---- where to: a spot to pass first; else the next point of the way along the lanes; or the spot itself when close or when no lane leads there
    while (t.via.length && Math.hypot(t.via[0].x - x, t.via[0].y - y) < 4.5) { t.via.shift(); t.way = null; }
    const first = t.via[0];
    if (!first && ((t.replan -= dt) <= 0 || !t.way)) {
      t.replan = 2.5;
      t.way = this.streets.lanes(x, y, t.x, t.y, h);
      t.next = 3;
    }
    let ax = t.x, ay = t.y;
    const way = t.way;
    if (first) { ax = first.x; ay = first.y; }
    else if (way && way.length >= 6 && d > 12) {
      const reach = Math.max(6, Math.abs(v) * 0.6);
      while (t.next < way.length - 3 && Math.hypot(way[t.next] - x, way[t.next + 1] - y) < reach) t.next += 3;
      ax = way[t.next]; ay = way[t.next + 1];
    }
    const off = Math.atan2(ax - x, ay - y) - h, angle = Math.atan2(Math.sin(off), Math.cos(off));
    const steer = Math.max(-1, Math.min(1, angle * 1.7));
    // ---- how fast: slower into a bend, slow enough to stop at the spot, and no faster than what is in front allows
    // (Between the spots of a yard it goes slowly, but not so slowly round a tight turn that it never gets round.)
    let want = first ? Math.min(t.top, 5) * Math.max(0.5, 1 - Math.abs(angle) * 0.85) : t.top * Math.max(0.28, 1 - Math.abs(angle) * 0.85);
    want = Math.min(want, Math.sqrt(2 * BRAKING * Math.max(0, d - 6)) + 0.8);
    const free = want, L = car.shape.halfLength, W = car.shape.halfWidth, look = 6 + Math.abs(v) * 1.2;
    // What stands in the way is looked for where the nose is going: a little round the bend it is turning into.
    const bend = h + Math.max(-0.45, Math.min(0.45, angle)), bs = Math.sin(bend), bc = Math.cos(bend);
    const hit = this.physics.raycast(x + sin * (L + 0.2), o.y + 0.55, o.z - cos * (L + 0.2), bs, 0, -bc, look, car.collider);
    this.heldBy = '';
    const hold = (to: number, by: string): void => { if (to < want) { want = to; if (to < 1) this.heldBy = by; } };
    if (hit !== null) hold(Math.max(0, hit - 2.5) * 1.1, 'wall');
    // People in its way, the player on foot among them.
    const p = this.streets.player();
    const person = (px: number, py: number): void => {
      const rx = px - x, ry = py - y;
      if (Math.abs(rx) > 40 || Math.abs(ry) > 40) return;
      const along = rx * sin + ry * cos - L, across = rx * cos - ry * sin;
      if (along > -0.5 && along < look && Math.abs(across) < W + 1) hold(Math.max(0, along - 2.5) * 1.1, 'person');
    };
    for (const w of this.streets.walkers()) person(w.x, w.y);
    if (p.onFoot) person(p.x, p.y);
    // The traffic: the first car ahead in this car's strip, and how fast it is going the same way.
    for (const c of this.streets.traffic()) {
      const rx = c.x - x, ry = c.y - y;
      if (Math.abs(rx) > 45 || Math.abs(ry) > 45) continue;
      const along = rx * sin + ry * cos - c.halfLength - L, across = rx * cos - ry * sin;
      if (along < -1.5 || along > look || Math.abs(across) > c.halfWidth + W + 0.4) continue;
      hold(Math.max(0, c.v * Math.cos(c.heading - h)) + Math.max(0, along - 2.5) * 1.1, 'car');
    }
    // ---- wanting to go and not going. A kerb met at an angle with the wheels turned hard holds a car: first the wheels
    // are straightened and it pushes on over; if that does not free it, it backs out, turning the other way.
    if (t.backing > 0) {
      t.backing -= dt;
      return { throttle: -1, steer: -steer, handbrake: false };
    }
    if (Math.min(free, want) > 1 && Math.abs(v) < 0.4) t.stuck += dt; else t.stuck = Math.max(0, t.stuck - dt * 2);
    if (t.stuck > 1.5 && t.square <= 0 && t.stuck < 3.5) t.square = 1.4;
    if (t.stuck > 3.8) { t.stuck = 0; t.backing = 1.6; this.jams++; }
    if (t.square > 0) {
      t.square -= dt;
      return { throttle: 1, steer: steer * 0.2, handbrake: false };
    }
    const err = want - v;
    if (want <= 0.2 && Math.abs(v) < 0.7) return { throttle: 0, steer, handbrake: true };
    return { throttle: err > 0.4 ? 1 : err < -1 && v > 0.8 ? -1 : 0, steer, handbrake: false };
  }

  // ---------------------------------------------------------------- gestures

  /**
   * Plays one of the shared gestures (public/gestures) where they stand or sit; null stops it. Walking off, getting
   * into a car or being put somewhere ends it. Returns its length in seconds, 0 when it cannot be played.
   */
  gesture(id: string | null, options: PlayOptions = {}): number {
    if (id === null) { this.gestures.stop(); return 0; }
    if (this.way || this.load || (this.ride && this.ride.stage !== 'seated')) return 0;
    return this.gestures.play(id, options);
  }

  // ---------------------------------------------------------------- carrying

  /**
   * Takes a thing up in both hands and keeps it there, standing and walking (the legs walk as ever; the arms are
   * laid on it each frame); null lets go of it, and it stays where it is until somebody puts it somewhere.
   */
  carry(object: THREE.Object3D | null, hold?: Hold): void {
    this.load = object && hold ? { object, hold } : null;
    if (this.load) this.gestures.stop(0.2);
  }

  /** What they carry, or null. */
  get carrying(): THREE.Object3D | null {
    return this.load?.object ?? null;
  }

  /** Holds the load before the body, as the body stands this frame, and lays the hands on it. */
  private bear(): void {
    const l = this.load!, o = this.object, h = this.figure.rig.humanoid, hold = l.hold;
    o.updateMatrixWorld(true);
    const sin = Math.sin(this.facing), cos = Math.cos(this.facing);
    // (It rides on the hips, so it rises and falls with the step.)
    const hips = h ? this.a.setFromMatrixPosition(h.hips.matrixWorld).y : o.position.y + 0.55 * this.figure.rig.height;
    l.object.position.set(o.position.x + sin * hold.ahead, hips + hold.up, o.position.z - cos * hold.ahead);
    l.object.rotation.set(hold.tilt, -this.facing, 0, 'YXZ');
    l.object.visible = o.visible;
    l.object.updateMatrixWorld(true);
    if (!h) return;
    // (A figure faces its own -z: its left hand is at -x.)
    [h.left, h.right].forEach((limb, i) => {
      const grip = this.a.copy(hold.grips[i]).applyMatrix4(l.object.matrixWorld);
      reach(limb, grip, this.b.set(i ? 0.7 : -0.7, -1, 0.5).applyQuaternion(o.quaternion));
    });
  }

  // ---------------------------------------------------------------- each frame

  update(dt: number): void {
    if (!this.placed) return;
    const o = this.object, r = this.ride;
    this.state.speed = 0;
    if (r) this.carried(dt);
    else if (this.bench) {
      // (The seated pose takes a few frames to blend in: they are settled onto the seat meanwhile.)
      if (this.bench.settle > 0) { this.bench.settle -= dt; this.figure.update(dt, this.state); this.settle(); o.visible = true; return; }
    } else if (this.way) this.step(dt);
    else this.stand(dt);
    this.idle = r || this.way ? 0 : this.idle + dt;
    if (this.gestures.playing && (this.way || (r && r.stage !== 'seated'))) this.gestures.stop(0.2);
    this.figure.update(dt, this.state);
    this.gestures.update(dt);
    if (this.ride?.stage === 'seated') tuckLegs(this.figure.rig.humanoid ?? null, true);
    if (!this.ride && !this.bench) {
      o.position.set(this.x, this.z, -this.y);
      o.rotation.set(0, -this.facing, 0);
    }
    if (this.load) this.bear();
  }

  /** The ground under them: what the physics finds (a kerb, a yard's paving) once it is loaded, else the terrain. */
  private footing(dt: number, every: number): void {
    if ((this.groundIn -= dt) > 0) return;
    this.groundIn = every;
    const top = this.world.heightAt(this.x, -this.y) + 3, hit = this.physics.raycast(this.x, top, -this.y, 0, -1, 0, 8, undefined, true);
    this.ground = hit === null ? null : top - hit;
  }

  private stand(dt: number): void {
    this.footing(dt, 1);
    this.z = this.ground ?? this.world.heightAt(this.x, -this.y);
    const at = this.look?.() ?? null;
    const want = at && Math.hypot(at.x - this.x, at.y - this.y) > 0.3 ? Math.atan2(at.x - this.x, at.y - this.y) : this.home;
    this.turn(want, TURN_STANDING * dt);
  }

  private turn(want: number, share: number): void {
    this.facing += Math.atan2(Math.sin(want - this.facing), Math.cos(want - this.facing)) * Math.min(1, share);
  }

  private readonly here = [0, 0, 0];
  private readonly there = [0, 0, 0];

  private step(dt: number): void {
    const length = this.arc[this.arc.length - 1];
    let here = this.along(this.s, this.here), ahead = this.along(this.s + AHEAD, this.there);
    const far = Math.hypot(ahead[0] - here[0], ahead[1] - here[1]);
    if (far > 0.05) { this.wayX = (ahead[0] - here[0]) / far; this.wayY = (ahead[1] - here[1]) / far; }
    const waits = this.mind(here[0], here[1], length - this.s, dt);
    if (!waits) this.s = Math.min(length, this.s + this.pace * dt);
    here = this.along(this.s, this.here);
    ahead = this.along(this.s + AHEAD, this.there);
    // (To the right of a way running (x, y) is (y, -x).)
    this.x = here[0] + this.wayY * this.aside;
    this.y = here[1] - this.wayX * this.aside;
    // The walkways carry their height; a straight walk across a yard takes the ground's.
    if (Number.isNaN(here[2])) { this.footing(dt, 0.2); this.z = this.ground ?? this.world.heightAt(this.x, -this.y); } else this.z = here[2];
    // They face the way they are going: along the way, and a little across it while stepping aside.
    const go = !waits && Math.hypot(ahead[0] - here[0], ahead[1] - here[1]) > 0.05 ? this.pace : 0;
    const vx = this.wayX * go + this.wayY * this.sideways, vy = this.wayY * go - this.wayX * this.sideways;
    if (Math.hypot(vx, vy) > 0.2) this.turn(Math.atan2(vx, vy), TURN_WALKING * dt);
    this.state.speed = waits ? Math.abs(this.sideways) : this.pace;
    this.state.running = this.pace > 2.4;
    if (this.s >= length) {
      const then = this.onArrive;
      this.way = null;
      this.onArrive = null;
      this.home = this.facing;
      this.ground = null;
      this.groundIn = 0;
      this.state.running = false;
      then?.();
    }
  }

  /**
   * Minds the others while walking, from where they are on the way with `left` metres still to go: steps aside for
   * whoever is in the way ahead (and back onto the way after), so nobody is walked through. True when they should
   * wait this frame: somebody is walking across right in front. Of two who meet so, the one whose name comes first
   * waits; everybody waits for the player.
   */
  private mind(x: number, y: number, left: number, dt: number): boolean {
    let want = 0, waits = false;
    if (this.others) {
      const rx = this.wayY, ry = -this.wayX;
      let nearest = LOOK;
      for (const o of this.others()) {
        if (o === this) continue;
        const ox = o.x - x, oy = o.y - y, f = ox * this.wayX + oy * this.wayY, r = ox * rx + oy * ry;
        if (f < -0.4 || f > LOOK || Math.abs(r) > ROOM + 0.3) continue;
        if (o.walking && f > 0.1 && f < 1.1 && Math.abs(r - this.aside) < 0.6 && o.id > this.id) waits = true;
        // Past them on the side that is nearer (to the left of somebody dead ahead: two who meet both do, and pass).
        if (f < nearest) { nearest = f; want = r >= 0 ? Math.min(0, r - ROOM) : Math.max(0, r + ROOM); }
      }
    }
    // Back on the way by its end: the mark is where they are to stand.
    const most = Math.max(0, left - 0.1);
    want = Math.max(-most, Math.min(most, want));
    const was = this.aside;
    this.aside += Math.max(-SIDESTEP * dt, Math.min(SIDESTEP * dt, want - this.aside));
    this.aside = Math.max(-most, Math.min(most, this.aside));
    this.sideways = dt > 0 ? (this.aside - was) / dt : 0;
    return waits;
  }

  /** Getting into a car, sitting in it, or getting out: carried along with it, seen through its glass. */
  private carried(dt: number): void {
    const r = this.ride!, car = r.car, o = this.object, a = this.figure.animator;
    r.t += dt;
    const seat = this.chair(car, r.seat, this.b), p = this.a;
    let upright = true;
    if (r.stage === 'in') {
      const k = smooth(r.t / r.length);
      p.copy(r.from).lerp(seat, k);
      // (The figure passes through the side of the car, which has no door to open: out of sight meanwhile.)
      o.visible = k < 0.55 || k > 0.92;
      upright = k <= 0.92;
      if (r.t >= r.length) { r.stage = 'seated'; a.hold('drive', 0.2); }
    }
    if (r.stage === 'seated') {
      p.copy(seat);
      o.visible = true;
      upright = false;
      if (r.seat === 0) {
        const pedals = this.trip ? this.pedals(dt) : null;
        if (this.trip && !pedals) this.trip = null;
        car.pilot = pedals;
      }
    } else if (r.stage === 'out') {
      const k = smooth(r.t / r.length);
      p.copy(seat).lerp(r.to, k);
      o.visible = k < 0.08 || k > 0.45;
      if (r.t >= r.length) {
        this.ride = null;
        this.x = r.to.x;
        this.y = -r.to.z;
        this.z = r.to.y;
        this.facing = this.home = car.heading;
        this.ground = null;
        this.groundIn = 0;
        o.visible = true;
        o.position.copy(r.to);
        o.rotation.set(0, -this.facing, 0);
        tuckLegs(this.figure.rig.humanoid ?? null, false);
        a.hold(null, 0.2);
        return;
      }
    }
    this.x = p.x;
    this.y = -p.z;
    this.z = p.y;
    this.facing = car.heading;
    o.position.copy(p);
    if (upright) { o.rotation.set(0, -car.heading, 0); tuckLegs(this.figure.rig.humanoid ?? null, false); } else o.quaternion.copy(car.object.quaternion);
  }
}

// Phase 7: the people and cars that make the streets feel lived in.
//
// This file ties the pieces together. The two simulations (trafficSim.ts,
// peopleSim.ts) decide where every car and walker is; here they are told
// about the player, kept topped up around the camera (step 7.3: new ones
// appear only where nobody is looking, and those left far behind are
// dropped), given something solid to bump into, and handed to the code that
// draws them.
//
// Step 8.7: a car of the traffic is a picture moved along a lane. When the
// player rams it, shoots it while it stands, or gets into it, it is swapped on
// the spot for a real car that the physics engine moves (the same kind as the
// car the player drives), and its driver gets out and runs.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three/webgpu';
import type { Atmosphere } from './atmosphere.ts';
import { BusService } from './buses.ts';
import { SignalHeads } from './signalHeads.ts';
import { Blood } from './blood.ts';
import { CAR_SHAPES, CAR_SIZE, Cars } from './cars.ts';
import type { CarParts } from './cars.ts';
import type { Character } from './character.ts';
import { listAnimals } from './animal.ts';
import { ANIMALS, arrive } from './arrivals.ts';
import { animalsThere } from './kinds.ts';
import { Crowd } from './crowd.ts';
import { gap } from './driving.ts';
import type { Driving } from './driving.ts';
import { randomStream } from './instancing.ts';
import { BEAMS, nightAmount, setBeam } from './light.ts';
import type { Nav } from './nav.ts';
import { Pack, RANGE as PETS_SEEN } from './pack.ts';
import { ALIGHT, BOARD, DOWN, FLOORED, PeopleSim } from './peopleSim.ts';
import type { Hazard, Walker } from './peopleSim.ts';
import type { Physics } from './physics.ts';
import { Strays, breedOf } from './strays.ts';
import type { Stray } from './strays.ts';
import { TrafficSim } from './trafficSim.ts';
import type { Car, Obstacle } from './trafficSim.ts';
import { Vehicle } from './vehicle.ts';
import type { World } from './world.ts';

export interface PopulationOptions {
  /** How much traffic and how many people, against the usual amount: 0 for none, 1 as designed, 2 for twice as much. */
  traffic: number;
  people: number;
  /** Stray dogs, the same way. */
  dogs: number;
}

/** Cars and walkers around the player at the busiest hour. */
const CARS = 40, WALKERS = 70;
/** Stray dogs around the player, at any hour. */
const DOGS = 12;
/** Street cats kept about the player. */
const CATS = 6;
/** The nearest cars are solid; the rest are only drawn. */
const SOLID = 10, SOLID_RANGE = 45;
/** Cars and people this near have their height taken from the real ground under them. */
const GROUNDED = 60;
/** The player's car makes a car of the traffic real when it is closing on it faster than this, m/s (a nudge in a queue does not). */
const RAM = 1.5;
/** A meeting of two cars is foreseen this far ahead, s, tried every so many metres of the way; they meet when their outlines would come this near, m. */
const FORESEE = { ahead: 0.12, step: 0.4, near: 0.15 };
/** A meeting foreseen is a real one when, in the next `watch` seconds, the car at the wheel is knocked with the two outlines within `near` metres of each other; how hard the knock was is added up for `after` seconds more. */
const TOUCH = { near: 0.3, watch: 1, after: 0.3 };
/** A car that was run into drives on after standing this long, s; one that cannot (off its lane, across it) is given up on after this long. */
const STRUCK = { stand: 4, giveUp: 45 };
/** A traffic car slower than this can be taken, m/s. */
const TAKE_SPEED = 2;
/** How high above the road a car's headlamps are, metres. */
const LAMP_HEIGHT = 0.65;

/** The four corners of a car seen from above (game x and z), for `apart`. */
function corners(x: number, z: number, heading: number, halfLength: number, halfWidth: number): [number, number][] {
  const s = Math.sin(heading), c = Math.cos(heading);
  return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]): [number, number] => [x + s * halfLength * a + c * halfWidth * b, z - c * halfLength * a + s * halfWidth * b]);
}

/** How busy the streets are at an hour of the day, 0–1: [traffic, people]. */
function busy(hours: number): [number, number] {
  const ramp = (from: number, to: number): number => Math.min(1, Math.max(0, (hours - from) / (to - from)));
  const day = ramp(5.5, 8.5) * (1 - ramp(20, 24.5));
  return [0.14 + 0.86 * day, 0.06 + 0.94 * ramp(6.5, 9.5) * (1 - ramp(19.5, 23.5))];
}

/** A box that stands in for one car of the traffic in the physics world. */
interface Solid { body: RAPIER.RigidBody; collider: RAPIER.Collider | null; type: number; car: Car | null }

/** The models of the dogs or of the cats: their folders in public/animals, each one's drawing once it is there, and those asked for and those that could not be made. */
interface Wardrobe { kind: 'dog' | 'cat'; ids: string[]; packs: (Pack | null)[]; asked: Set<number>; failed?: Set<number> }

export class Population {
  readonly traffic: TrafficSim | null;
  readonly people: PeopleSim | null;
  /** The bus timetable (step 7.4); null when there is no traffic or the map has no bus lines. */
  readonly buses: BusService | null;
  /** The traffic lights that are drawn (step 7.5). */
  readonly lights: SignalHeads | null;
  crowd: Crowd | null = null;
  /** Set by the game: a passer-by's model has loaded (passersby.ts), and this is who made it, for the credits line. */
  onMaker: ((credit: string) => void) | null = null;
  /** The stray dogs (pets). They are about once it is known what models there are. */
  readonly strays: Strays | null;
  /** The dogs' models, one Pack each (public/animals, animals.json "dog"): fetched when a dog that wears it is near enough to be drawn (step O3.4). */
  private readonly dogPacks: Wardrobe = { kind: 'dog', ids: [], packs: [], asked: new Set() };
  /** Step 14.3: the street cats, as the dogs but fewer, and their models. */
  readonly cats: Strays | null;
  private readonly catPacks: Wardrobe = { kind: 'cat', ids: [], packs: [], asked: new Set() };
  /** The dogs and cats standing or lying still, for the people to step round. */
  private readonly stillAnimals: { x: number; y: number; z: number }[] = [];
  /** Is this spot (map metres) where somebody could appear without the player seeing it happen? Kept up to date each frame (step 13.2: the patrols). */
  outOfSight: (x: number, y: number) => boolean = () => false;
  private readonly blood: Blood;
  /** Called when the solid box of a car in traffic is taken from it (the car has gone too far off): what was stuck to the box must go. */
  solidFreed: ((body: number) => void) | null = null;
  /** Called when a car in traffic is made real: what was stuck to its solid box (the first body) now belongs to the real car (the second). */
  solidMoved: ((from: number, to: number) => void) | null = null;
  /** For the checks: how many cars of the traffic have been made real, and how many drivers have got out and run. */
  madeReal = 0;
  driversOut = 0;
  /**
   * Cars taken out of the traffic whose drivers are still inside: each gets out once the car has come to rest and
   * nothing is driving past the door. `at` is the time it was hit; `from` is what the driver runs from (map x, y; the player when null).
   */
  private readonly shaken: { car: Vehicle; at: number; from: [number, number] | null }[] = [];
  /**
   * Cars of the traffic that were run into, their drivers still at the wheel: when it was hit, since when it has
   * stood (-1: still moving), when to try next to put it back in the traffic, and what it looks like.
   */
  private readonly struck: { car: Vehicle; at: number; still: number; next: number; body: number; paint: number; plate: number }[] = [];
  /** Told when a car is run into: the real car it has become, and whether it was parked (nobody in it). */
  /**
   * Told when a car at the wheel has run into another car: called when the car at the wheel is knocked (the same
   * knock that is heard) with the two outlines all but touching, not when the meeting is only foreseen: a car
   * brushed past without a bump is nobody's damage. `kmh`: how hard the knock was, by how suddenly it changed the
   * way the car at the wheel was going (a scrape along a parked car is a small knock; running into its back is the
   * whole speed).
   */
  onRam: ((car: Vehicle, parked: boolean, kmh: number) => void) | null = null;
  /** Cars made real because a meeting was foreseen: watched for a moment to see whether they are really touched. */
  private foreseen: { car: Vehicle; parked: boolean; at: number; knocked: number; hit: number }[] = [];
  /** For the checks: meetings foreseen, and those that ended in a touch. */
  readonly meetings = { foreseen: 0, touched: 0 };
  /** For the checks: parked cars shoved out of their places, and struck cars that drove on. */
  shoved = 0;
  rejoined = 0;
  private readonly spot = new THREE.Vector3();
  private readonly scene: THREE.Scene;
  private readonly world: World;
  private readonly physics: Physics;
  private readonly character: Character;
  private readonly driving: Driving;
  private readonly atmosphere: Atmosphere;
  private readonly options: PopulationOptions;
  private readonly solids: Solid[] = [];
  /** The height of the real ground under each nearby car and walker, less what the map file says. */
  private readonly carLift = new Map<Car, number>();
  private first = true;
  private readonly last = new THREE.Vector3(1e9, 0, 1e9);
  private time = 0;
  private tick = 0;
  private readonly forward = new THREE.Vector3();

  constructor(scene: THREE.Scene, physics: Physics, world: World, nav: Nav, character: Character, driving: Driving, atmosphere: Atmosphere, options: PopulationOptions) {
    this.scene = scene;
    this.world = world;
    this.physics = physics;
    this.character = character;
    this.driving = driving;
    this.atmosphere = atmosphere;
    this.options = options;
    const random = randomStream(Math.floor(Math.random() * 1e9));
    this.traffic = options.traffic > 0 ? new TrafficSim(nav, random) : null;
    this.people = options.people > 0 ? new PeopleSim(nav, this.traffic, random) : null;
    this.strays = options.dogs > 0 ? new Strays(nav, random) : null;
    this.cats = options.dogs > 0 ? new Strays(nav, random, true) : null;
    // People step round the dogs and cats sitting or lying on the walkways (stillAnimals, refilled each frame).
    // The dogs cross the road behind people, chase the traffic's marshrutkas and lie by the shop doors; the cats do
    // all but the chasing.
    if (this.strays) {
      for (const s of [this.strays, this.cats!]) {
        if (this.people) s.walkers = this.people.walkers;
        if (this.traffic) s.cars = this.traffic.cars;
        s.doors = (x, y, reach) => world.life.doorsNear(x, y, reach);
      }
      if (this.people) this.people.others = this.stillAnimals;
    }
    this.buses = this.traffic && nav.routes.length ? new BusService(nav, this.traffic, random) : null;
    if (this.buses) world.life.cars.addBuses(scene, this.buses.signs);
    this.lights = this.traffic ? new SignalHeads(scene, nav) : null;
    if (this.traffic) {
      for (let i = 0; i < SOLID; i++) {
        const body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -1000, 0));
        this.solids.push({ body, collider: null, type: -1, car: null });
      }
    }
    // People appear once their poses have been worked out.
    this.blood = new Blood(scene, physics);
    if (this.strays) {
      // Every model of each kind (fewer at the lowest quality level). A stray wears one of them (strays.ts `breedOf`).
      listAnimals().then((list) => {
        for (const [w, strays] of [[this.dogPacks, this.strays!], [this.catPacks, this.cats!]] as const) {
          const ids = list[w.kind] ?? [];
          w.ids = ids.slice(0, animalsThere(ids.length));
          w.packs = w.ids.map(() => null);
          strays.breeds = Math.max(1, w.ids.length);
        }
      }).catch((e) => console.warn('No dogs or cats: the list of animals could not be read.', e));
    }
    if (this.people) Crowd.create(scene).then((crowd) => {
      this.crowd = crowd;
      if (this.people) { this.people.stagger = crowd.stagger; this.people.fallTime = crowd.fallTime; }
      crowd.eachMaker((credit) => this.onMaker?.(credit));
    }, (e) => console.warn('No pedestrians: the crowd could not be made.', e));
  }

  /** Call every frame before the physics step. */
  update(dt: number, camera: THREE.PerspectiveCamera): void {
    const { traffic, people, character, driving } = this;
    this.time += dt;
    this.tick++;
    const p = character.position, px = p.x, py = -p.z;
    const [carShare, peopleShare] = busy(this.atmosphere.hours);

    // ---- where new cars and people may appear: out of sight, or far enough off not to be noticed
    const eye = camera.position, f = camera.getWorldDirection(this.forward), fl = Math.hypot(f.x, f.z) || 1, fx = f.x / fl, fz = f.z / fl;
    const halfView = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) + 0.2, edge = Math.cos(halfView);
    // Arriving somewhere new (the start, a jump to a named place): the streets are filled at once, near and far.
    const first = this.first || Math.hypot(p.x - this.last.x, p.z - this.last.z) > 120;
    this.last.copy(p);
    const unseen = (far: number) => (x: number, y: number): boolean => {
      const dx = x - eye.x, dz = -y - eye.z, d = Math.hypot(dx, dz);
      if (first) return d > 30;
      return d > far || (d > 14 && (dx * fx + dz * fz) / d < edge);
    };
    // Only where the ground has arrived, or they would be seen hanging over nothing.
    const ready = (x: number, y: number): boolean => this.world.groundState(x, -y) !== 'none';
    const far = unseen(80);
    this.outOfSight = (x, y) => far(x, y) && ready(x, y);

    // ---- what the traffic and the people need to know about the player
    const mine: Vehicle[] = driving.car ? [driving.car, ...driving.left] : driving.left;
    const obstacles: Obstacle[] = [], hazards: Hazard[] = [];
    const onFoot = driving.stage === 'foot';
    if (onFoot) obstacles.push({ x: px, y: py, z: p.y, r: 0.45, vx: 0, vy: 0, soft: true });
    // Nobody drives over someone lying in the road.
    // Nor over a driver who has left a car in the road and is still running for the sidewalk.
    // They wait for such a driver; they do not set out to go round one, as they do round a body.
    const bystanders: Obstacle[] = [];
    if (people) for (const w of people.walkers) {
      if (w.state === DOWN || w.state === FLOORED) obstacles.push({ x: w.x, y: w.y, z: w.z, r: 0.7, vx: 0, vy: 0 });
      else if (people.inRoad(w)) obstacles.push({ x: w.x, y: w.y, z: w.z, r: 0.7, vx: 0, vy: 0, brief: true });
      // Nor does a car going round something swing over the people a bus has let off on an island.
      else if (w.state === ALIGHT || w.state === BOARD) bystanders.push({ x: w.x, y: w.y, r: 0.6, vx: 0, vy: 0 });
    }
    for (const car of mine) {
      const o = car.object.position, v = car.body.linvel(), h = car.heading, reach = car.shape.halfLength - 0.9;
      for (let k = -1; k <= 1; k++) obstacles.push({ x: o.x + Math.sin(h) * reach * k, y: -o.z + Math.cos(h) * reach * k, z: o.y, r: 1, vx: v.x, vy: -v.z });
      const speed = car.speed;
      // (Not only the car at the wheel: one that has been rammed and is still sliding knocks people over too.)
      if (Math.abs(speed) > 1.5) hazards.push({ x: o.x, y: -o.z, z: o.y, heading: speed >= 0 ? h : h + Math.PI, speed: Math.abs(speed), halfLength: car.shape.halfLength, halfWidth: car.shape.halfWidth, others: car.pilot !== null });
    }

    if (traffic) {
      traffic.obstacles = obstacles;
      traffic.bystanders = bystanders;
      traffic.crossers = people ? people.inTheRoad() : [];
      // A dog crossing the road behind somebody is stopped for as they are (step 14.2).
      if (this.strays && this.dogPacks.ids.length) for (const o of this.strays.inTheRoad(traffic.crossers)) obstacles.push(o);
      if (this.cats && this.catPacks.ids.length) for (const o of this.cats.inTheRoad(traffic.crossers)) obstacles.push(o);
      const hidden = unseen(150);
      this.buses?.update(dt, px, py, this.atmosphere.hours, (x, y) => hidden(x, y) && ready(x, y));
      traffic.populate(px, py, Math.round(CARS * carShare * this.options.traffic), (x, y) => hidden(x, y) && ready(x, y), first ? 3000 : 10);
      traffic.update(dt);
      this.lights?.update(traffic.time);
      this.ground(traffic.cars, px, py);
      this.solid(traffic.cars, px, py, p.y);
      this.rams();
      this.touches();
      if (onFoot) this.shove(traffic.cars);
      this.world.life.cars.drawMoving(traffic.cars, (c) => this.carLift.get(c as Car) ?? 0, (nightAmount.value as number) > 0.3);
    }
    this.afterwards(unseen(150), px, py);
    this.headlamps(p);
    if (people) {
      people.player = onFoot ? { x: px, y: py } : null;
      people.hazards = hazards;
      const hidden = unseen(80);
      people.populate(px, py, Math.round(WALKERS * peopleShare * this.options.people), peopleShare, (x, y) => hidden(x, y) && ready(x, y), first ? 3000 : 10);
      people.update(dt);
      this.stand(people.walkers, px, py);
      this.crowd?.draw(people.walkers, camera, this.time);
      if (this.crowd) this.blood.update(people.walkers, this.crowd, this.time, p.x, p.z);
    }
    const strays = this.strays;
    if (strays && this.dogPacks.ids.length) {
      // (While a scene plays the dogs take no notice of the player: one following goes home, out of the shots.)
      strays.player = onFoot ? { x: px, y: py, z: p.y } : null;
      strays.dangers = hazards;
      const hidden = unseen(80);
      strays.populate(px, py, Math.round(DOGS * this.options.dogs), (x, y) => hidden(x, y) && ready(x, y), first ? 3000 : 6);
      strays.update(dt);
      this.sit(strays, px, py);
      this.drawPacks(this.dogPacks, strays.dogs, camera);
    }
    const cats = this.cats;
    if (cats && this.catPacks.ids.length) {
      cats.player = onFoot ? { x: px, y: py, z: p.y } : null;
      cats.dangers = hazards;
      cats.populate(px, py, Math.round(CATS * this.options.dogs), (x, y) => unseen(80)(x, y) && ready(x, y), first ? 3000 : 6);
      cats.update(dt);
      this.sit(cats, px, py);
      this.drawPacks(this.catPacks, cats.dogs, camera);
    }
    // The people step round the dogs and cats that are still.
    this.stillAnimals.length = 0;
    if (strays) for (const d of strays.still) this.stillAnimals.push(d);
    if (cats) for (const d of cats.still) this.stillAnimals.push(d);
    this.first = false;
  }

  // ---------------------------------------------------------------- step 8.7: cars of the traffic made real

  /**
   * Takes a car out of the traffic and stands a real one in its place, moving as it was: from here on the
   * physics engine moves it, and it can be pushed, spun, shot at and driven. Buses stay what they are (null).
   */
  private makeReal(car: Car): Vehicle | null {
    const traffic = this.traffic, shape = CAR_SHAPES[car.body];
    if (!traffic || !car.alive || !shape) return null;
    const cars = this.world.life.cars, sin = Math.sin(car.heading), cos = Math.cos(car.heading);
    const real = new Vehicle(this.physics, cars.makeLive(car.body, car.paint, car.plate), shape, car.body,
      car.x, car.z + (this.carLift.get(car) ?? 0) + 0.02, -car.y, car.heading, car.pitch);
    real.body.setLinvel({ x: sin * car.v, y: Math.sin(car.pitch) * car.v, z: -cos * car.v }, true);
    real.abandoned = true;
    // Its solid box goes; the bullet marks on it stay with the car.
    const s = this.solids.find((x) => x.car === car);
    if (s) {
      this.solidMoved?.(s.body.handle, real.body.handle);
      s.car = null;
      s.body.setTranslation({ x: 0, y: -1000, z: 0 }, false);
    }
    traffic.remove(car);
    this.carLift.delete(car);
    this.driving.adopt(real);
    this.madeReal++;
    return real;
  }

  /**
   * The driver of a car that has been made real gets out and runs from (fromX, fromY) (map metres): by the driver's
   * door on the left, or by the other one when `keepOff` (the player, game space) is standing at that door.
   */
  private driverOut(car: Vehicle, fromX: number, fromY: number, keepOff: THREE.Vector3 | null = null): boolean {
    if (!this.people) return false;
    const mine = keepOff ? Math.sign(car.object.worldToLocal(this.spot.copy(keepOff)).x) : 0, doors: [number, number][] = [];
    let z = 0;
    for (const side of [-1, 1]) {
      if (side === mine) continue;
      const door = car.object.localToWorld(this.spot.set(side * (car.shape.halfWidth + 0.55), 0, car.shape.seat));
      doors.push([door.x, -door.z]);
      z = door.y;
    }
    // With the player at the other door the driver does not wait for a gap in the traffic.
    if (!this.people.driver(doors, z, fromX, fromY, keepOff === null)) return false;
    this.driversOut++;
    return true;
  }

  /**
   * A bullet fired from (x, z) has struck this solid box. If it stands for a car of the traffic, the car speeds
   * away when it is on the move; when it is standing or crawling the driver gets out and runs, and the car is left.
   */
  carShot(box: RAPIER.Collider, x: number, z: number): void {
    const s = this.solids.find((q) => q.car && q.collider && q.collider.handle === box.handle);
    if (!s || !s.car || !this.traffic || this.traffic.struck(s.car)) return;
    const real = this.makeReal(s.car);
    if (real) this.shaken.push({ car: real, at: this.time, from: [x, -z] });
  }

  /**
   * Is a car of the traffic standing (or all but) within `reach` of the point `p` (game space)? With `make` it
   * becomes a real car for the player to get into, and its driver gets out on the other side and runs.
   */
  takeable(p: THREE.Vector3, reach: number, make: boolean): Vehicle | boolean {
    if (!this.traffic) return false;
    let best: Car | null = null, bestGap = reach;
    for (const car of this.traffic.cars) {
      if (car.v > TAKE_SPEED || !CAR_SHAPES[car.body] || Math.abs(car.x - p.x) > 8 || Math.abs(car.y + p.z) > 8 || Math.abs(car.z + (this.carLift.get(car) ?? 0) - p.y) > 2) continue;
      const g = gap(p.x, p.z, car.x, -car.y, car.heading, car.halfWidth, car.halfLength);
      if (g < bestGap) { best = car; bestGap = g; }
    }
    if (!best) return false;
    if (!make) return true;
    const real = this.makeReal(best);
    if (!real) return false;
    // The driver gets out by the other door from the one the player stands at.
    this.driverOut(real, p.x, -p.z, p);
    return real;
  }

  /**
   * The player's car, or a real car that has been sent rolling, is about to run into a car of the traffic: that
   * car is made real a moment before they touch, so the two meet as two real cars and both are thrown about.
   * The same for a parked car, which till then is a box that cannot be moved, and for a real car that has come to
   * rest and been fixed where it stands: each is let go, so that it is shoved as a standing car is.
   */
  private rams(): void {
    const d = this.driving, movers: Vehicle[] = [];
    if (d.car && d.stage === 'driving') movers.push(d.car);
    for (const v of d.left) if (v.moving && !v.body.isSleeping()) movers.push(v);
    if (!movers.length) return;
    /** Is the mover about to meet a car standing or moving at (x, z), with that heading, size and speed? */
    const meets = (m: Vehicle, x: number, y: number, z: number, heading: number, halfLength: number, halfWidth: number, vx: number, vz: number): boolean => {
      const o = m.object.position, lv = m.body.linvel();
      if (Math.hypot(lv.x, lv.z) < RAM || Math.abs(y - o.y) > 2.5) return false;
      const dx = x - o.x, dz = z - o.z, far = Math.hypot(dx, dz);
      if (far > halfLength + m.shape.halfLength + 4 || far < 1e-3) return false;
      const closing = ((lv.x - vx) * dx + (lv.z - vz) * dz) / far;
      if (closing < RAM) return false;
      // Where the two outlines will be over the next moment, each car going on as it goes now: do they touch (a
      // corner of one on the other)? A car passed close by at speed is near and closing, and is not met.
      const h = m.heading, rx = lv.x - vx, rz = lv.z - vz;
      const theirs = corners(x, z, heading, halfLength, halfWidth), own = corners(0, 0, h, m.shape.halfLength, m.shape.halfWidth);
      const steps = Math.max(1, Math.ceil((Math.hypot(rx, rz) * FORESEE.ahead) / FORESEE.step));
      for (let i = 0; i <= steps; i++) {
        const t = (FORESEE.ahead * i) / steps, ox = o.x + rx * t, oz = o.z + rz * t;
        for (const [cx, cz] of theirs) if (gap(cx, cz, ox, oz, h, m.shape.halfWidth, m.shape.halfLength) <= FORESEE.near) return true;
        for (const [cx, cz] of own) if (gap(ox + cx, oz + cz, x, z, heading, halfWidth, halfLength) <= FORESEE.near) return true;
      }
      return false;
    };
    for (const s of this.solids) {
      const car = s.car;
      if (!car || !CAR_SHAPES[car.body]) continue;
      const cvx = Math.sin(car.heading) * car.v, cvz = -Math.cos(car.heading) * car.v;
      for (const m of movers) {
        if (!meets(m, car.x, car.z, -car.y, car.heading, car.halfLength, car.halfWidth, cvx, cvz)) continue;
        const livery = { body: car.body, paint: car.paint, plate: car.plate };
        const real = this.makeReal(car);
        // (Its driver stays at the wheel, and drives on when the car has stood a while: see `afterwards`.)
        if (real) {
          this.struck.push({ car: real, at: this.time, still: -1, next: 0, ...livery });
          if (m === d.car) this.foresee(real, false, m);
        }
        break;
      }
    }
    // A real car fixed where it came to rest.
    for (const v of d.left) {
      if (v.moving || v.pilot) continue;
      const o = v.object.position;
      if (this.world.groundState(o.x, o.z) !== 'ready') continue;
      if (movers.some((m) => m !== v && meets(m, o.x, o.y, o.z, v.heading, v.shape.halfLength, v.shape.halfWidth, 0, 0))) v.setMoving(true);
    }
    // The parked car in the way of the car at the wheel.
    const m = movers[0];
    if (m !== d.car) return;
    const o = m.object.position, lv = m.body.linvel(), fast = Math.hypot(lv.x, lv.z);
    if (fast < RAM) return;
    const cars = this.world.life.cars, ahead = m.shape.halfLength + 1.2;
    const parked = cars.nearest(o.x + (lv.x / fast) * ahead, o.z + (lv.z / fast) * ahead, 4.5), shape = parked ? CAR_SHAPES[parked.body] : null;
    if (!parked || !shape || !meets(m, parked.x, parked.ground, -parked.y, parked.heading, shape.halfLength, shape.halfWidth, 0, 0)) return;
    this.world.life.takeCar(parked);
    const real = new Vehicle(this.physics, cars.makeLive(parked.body, parked.paint, parked.plate), shape, parked.body, parked.x, parked.ground + 0.02, -parked.y, parked.heading, parked.pitch);
    real.abandoned = true;
    d.adopt(real);
    this.shoved++;
    this.foresee(real, true, m);
  }

  private foresee(car: Vehicle, parked: boolean, m: Vehicle): void {
    this.foreseen.push({ car, parked, at: this.time, knocked: m.knocked, hit: -1 });
    this.meetings.foreseen++;
  }

  /** Of the meetings foreseen: has the car at the wheel really touched the other one? Watched for a second, then forgotten. */
  private touches(): void {
    if (!this.foreseen.length) return;
    const m = this.driving.stage === 'driving' ? this.driving.car : null;
    this.foreseen = this.foreseen.filter((f) => {
      if (!m) return false;
      if (f.hit >= 0) {
        // Knocked: a moment later, how hard it was in all.
        if (this.time - f.hit < TOUCH.after) return true;
        this.onRam?.(f.car, f.parked, (m.knocked - f.knocked) * 3.6);
        return false;
      }
      if (this.time - f.at > TOUCH.watch) return false;
      const a = m.object.position, b = f.car.object.position;
      let apart = Infinity;
      for (const [cx, cz] of corners(b.x, b.z, f.car.heading, f.car.shape.halfLength, f.car.shape.halfWidth)) apart = Math.min(apart, gap(cx, cz, a.x, a.z, m.heading, m.shape.halfWidth, m.shape.halfLength));
      for (const [cx, cz] of corners(a.x, a.z, m.heading, m.shape.halfLength, m.shape.halfWidth)) apart = Math.min(apart, gap(cx, cz, b.x, b.z, f.car.heading, f.car.shape.halfWidth, f.car.shape.halfLength));
      if (apart > TOUCH.near || m.knocked <= f.knocked) return true;
      this.meetings.touched++;
      f.hit = this.time;
      return true;
    });
  }

  /**
   * What follows: the driver of a car that was rammed gets out once it has come to rest, and a car nobody has
   * driven since its driver left is cleared away when the player is far off and not looking, as bodies are.
   */
  private afterwards(hidden: (x: number, y: number) => boolean, px: number, py: number): void {
    const d = this.driving;
    // A car that was run into: once it has stood a few seconds its driver drives on, if it stands in a lane and
    // more or less along it. One knocked across the road or onto its side stays where it is.
    for (let i = this.struck.length - 1; i >= 0; i--) {
      const q = this.struck[i], car = q.car;
      if (!d.left.includes(car) || !car.abandoned || car.upright < 0.9 || this.time - q.at > STRUCK.giveUp) { this.struck.splice(i, 1); continue; }
      if (car.moving && Math.abs(car.speed) > 0.3) { q.still = -1; continue; }
      if (q.still < 0) q.still = this.time;
      if (this.time - q.still < STRUCK.stand || this.time < q.next) continue;
      q.next = this.time + 1;
      const o = car.object.position;
      if (!this.traffic?.rejoin(o.x, -o.z, o.y, car.heading, q.body, q.paint, q.plate)) continue;
      d.discard(car);
      this.struck.splice(i, 1);
      this.rejoined++;
    }
    for (let i = this.shaken.length - 1; i >= 0; i--) {
      const { car, at, from } = this.shaken[i];
      const gone = !d.left.includes(car);
      if (!gone && Math.abs(car.speed) > 1.2 && this.time - at < 5) continue;
      // (Not when the player has already got in, nor when the car has ended on its side or roof.)
      const out = gone || !car.abandoned || car.upright < 0.5 || this.driverOut(car, from ? from[0] : px, from ? from[1] : py);
      // With cars streaming past the door, the driver sits tight a few seconds more, then is given up on.
      if (out || this.time - at > 9) this.shaken.splice(i, 1);
    }
    for (let i = d.left.length - 1; i >= 0; i--) {
      const car = d.left[i], o = car.object.position, far = Math.hypot(o.x - px, o.z + py);
      if (car.abandoned && (far > 165 || (far > 60 && hidden(o.x, -o.z))) && !this.shaken.some((q) => q.car === car) && !this.struck.some((q) => q.car === car)) d.discard(car);
      // A real car is five things to draw, and each is drawn again for every shadow picture: further off, its wheels
      // and then its body stop casting shadows (found in step 8.11: twelve such cars nearly doubled the drawing work).
      const parts = car.parts as CarParts, wheels = far < 22, body = far < 55;
      if (parts.body.castShadow !== body) parts.body.castShadow = body;
      if (parts.wheels[0].castShadow !== wheels) for (const w of parts.wheels) w.castShadow = wheels;
    }
  }

  /** At night the cars nearest the player light the road ahead of them, the driven car first; and its lamps are lit. */
  private headlamps(p: THREE.Vector3): void {
    const night = nightAmount.value as number, strength = Math.min(1, Math.max(0, (night - 0.3) / 0.25));
    const d = this.driving, cars = this.world.life.cars, driven = d.stage === 'driving' ? d.car : null;
    // A patrol car keeps its beacons going whether anyone is in it or not.
    for (const car of d.left) cars.setLamps(car.parts as CarParts, false, false, car.beacons);
    if (d.car) cars.setLamps(d.car.parts as CarParts, driven !== null && night > 0.3, driven !== null && d.car.braking, d.car.beacons);
    let n = 0;
    if (strength > 0 && driven) {
      const f = this.forward.set(0, 0, -1).applyQuaternion(driven.object.quaternion), o = driven.object.position;
      const up = this.spot.set(0, 1, 0).applyQuaternion(driven.object.quaternion), l = driven.shape.halfLength;
      setBeam(n++, o.x + f.x * l + up.x * LAMP_HEIGHT, o.y + f.y * l + up.y * LAMP_HEIGHT, o.z + f.z * l + up.z * LAMP_HEIGHT, f.x, f.y - 0.02, f.z, strength * 1.15);
    }
    if (strength > 0 && this.traffic) {
      // The few nearest: kept in order of distance as they are found.
      const near: { car: Car; d: number }[] = [];
      for (const car of this.traffic.cars) {
        const far = Math.hypot(car.x - p.x, car.y + p.z);
        if (far > 140 || (near.length >= BEAMS - n && far >= near[near.length - 1].d)) continue;
        let k = near.length;
        while (k > 0 && near[k - 1].d > far) k--;
        near.splice(k, 0, { car, d: far });
        if (near.length > BEAMS - n) near.pop();
      }
      for (const { car } of near) {
        const sin = Math.sin(car.heading), cos = Math.cos(car.heading), cp = Math.cos(car.pitch), sp = Math.sin(car.pitch), l = car.halfLength;
        const y = car.z + (this.carLift.get(car) ?? 0) + LAMP_HEIGHT + sp * l;
        setBeam(n++, car.x + sin * cp * l, y, -car.y - cos * cp * l, sin * cp, sp - 0.02, -cos * cp, strength);
      }
    }
    for (; n < BEAMS; n++) setBeam(n, 0, -1e4, 0, 0, 0, -1, 0);
  }

  /** The car in traffic a solid box stands for: its kind and where it is drawn. Null for any other box. */
  trafficCar(box: RAPIER.Collider, into: THREE.Matrix4): number | null {
    const s = this.solids.find((x) => x.car && x.collider && x.collider.handle === box.handle);
    if (!s || !s.car) return null;
    const c = s.car;
    Cars.placed(c.x, c.z + (this.carLift.get(c) ?? 0), -c.y, -c.heading, c.pitch, into);
    return c.body;
  }

  /**
   * A bullet flies from `from` along `direction` and would stop after `reach` metres: does it meet somebody first?
   * If so they are hit, and the answer is how far the bullet got.
   */
  bullet(from: THREE.Vector3, direction: THREE.Vector3, reach: number): number | null {
    const people = this.people, crowd = this.crowd;
    if (!people || !crowd) return null;
    let best = reach, who: Walker | null = null, how: ReturnType<Crowd['strike']> = null;
    for (const w of people.walkers) {
      // Only those the line passes close to are looked at bone by bone.
      const ox = w.x - from.x, oy = w.z + w.lift + 0.9 - from.y, oz = -w.y - from.z;
      const along = ox * direction.x + oy * direction.y + oz * direction.z;
      if (along < -2.5 || along > best + 2.5 || ox * ox + oy * oy + oz * oz - along * along > 6.5) continue;
      const strike = crowd.strike(w, this.time, from, direction, best);
      if (strike && strike.distance < best) { best = strike.distance; who = w; how = strike; }
    }
    if (!who || !how) return null;
    people.hit(who, how.part, from.x, -from.z);
    if (who.wounds.length < 7 * 4) who.wounds.push(...how.wound);
    return best;
  }

  /**
   * Is a moving car upon this spot (game space)? The traffic's, or a real one that is rolling with nobody at the wheel.
   * The answer is how fast it is going and which way (step 8.9: the player is hit).
   */
  carUpon(x: number, z: number, driven = false): { speed: number; dx: number; dz: number; player: boolean } | null {
    // (The reach is a little more than the player's own width: the solid box of the car slides them off its corner as it arrives.)
    const y = -z, reach = 0.5;
    if (this.traffic) for (const c of this.traffic.cars) {
      if (c.v < 1 || Math.abs(c.x - x) > 9 || Math.abs(c.y - y) > 9) continue;
      const ox = x - c.x, oy = y - c.y, sin = Math.sin(c.heading), cos = Math.cos(c.heading);
      if (Math.abs(ox * sin + oy * cos) < c.halfLength + reach && Math.abs(ox * cos - oy * sin) < c.halfWidth + reach) return { speed: c.v, dx: sin, dz: -cos, player: false };
    }
    // With `driven`, the car the player drives as well (step 12.6: for someone else on foot).
    const d = this.driving, cars = driven && d.car && d.stage === 'driving' ? [d.car, ...d.left] : d.left;
    for (const car of cars) {
      const o = car.object.position, v = car.body.linvel(), speed = Math.hypot(v.x, v.z);
      if (speed < 1 || Math.abs(o.x - x) > 9 || Math.abs(o.z - z) > 9) continue;
      if (gap(x, z, o.x, o.z, car.heading, car.shape.halfWidth, car.shape.halfLength) < reach) return { speed, dx: v.x / speed, dz: v.z / speed, player: car === d.car };
    }
    return null;
  }

  /** A shot was fired here (game space): people near run, people further off stop and look. */
  shot(x: number, z: number): void {
    this.people?.alarm(x, -z);
    this.traffic?.alarm(x, -z);
    this.strays?.alarm(x, -z);
  }

  /** The real ground can be a hand's breadth off the map file's height (a kerb, a bridge deck): nearby cars are set on it. */
  private ground(cars: readonly Car[], px: number, py: number): void {
    const lift = this.carLift;
    if (this.tick % 240 === 0) for (const car of lift.keys()) if (!car.alive) lift.delete(car);
    for (const car of cars) {
      if (Math.abs(car.x - px) > GROUNDED || Math.abs(car.y - py) > GROUNDED) continue;
      const hit = this.physics.raycast(car.x, car.z + 1.5, -car.y, 0, -1, 0, 3.5, undefined, true);
      if (hit === null) continue;
      const want = 1.5 - hit, had = lift.get(car);
      lift.set(car, had === undefined ? want : had + (want - had) * 0.25);
    }
  }

  private stand(walkers: readonly Walker[], px: number, py: number): void {
    for (const w of walkers) {
      // Half of them each frame is plenty: people do not change height quickly.
      if ((w.id + this.tick) % 2 || Math.abs(w.x - px) > GROUNDED || Math.abs(w.y - py) > GROUNDED) continue;
      const hit = this.physics.raycast(w.x, w.z + w.lift + 1.2, -w.y, 0, -1, 0, 3, undefined, true);
      if (hit !== null) w.lift += (1.2 - hit) * 0.5;
    }
  }

  /**
   * Each model draws the animals that wear it. A model is asked for when an animal that wears it is near enough to be
   * drawn; until it is there that animal is not seen, and if it cannot be made it wears the first there is.
   */
  private drawPacks(w: Wardrobe, animals: readonly Stray[], camera: THREE.PerspectiveCamera): void {
    const eye = camera.position, { packs, asked } = w;
    for (const a of animals) {
      const b = breedOf(a.looks);
      if (b < packs.length && !asked.has(b) && Math.hypot(a.x - eye.x, -a.y - eye.z) < PETS_SEEN) {
        asked.add(b);
        arrive(ANIMALS, async () => {
          try { packs[b] = await Pack.create(this.scene, w.ids[b]); } catch (e) { w.failed = (w.failed ?? new Set()).add(b); console.warn(`The ${w.kind} ${w.ids[b]} could not be made ready.`, e); }
        });
      }
    }
    const first = packs.findIndex((p) => p);
    packs.forEach((pack, i) => {
      if (pack) pack.draw(animals, camera, this.time, (a) => { const b = breedOf(a.looks); return b === i || (i === first && (b >= packs.length || !!w.failed?.has(b))); });
    });
  }

  /** Sets the nearby dogs (or cats) on the real ground: a walkway's height can be a kerb's height off it. */
  private sit(strays: Strays, px: number, py: number): void {
    for (const d of strays.dogs) {
      if ((d.id + this.tick) % 4 || Math.abs(d.x - px) > GROUNDED || Math.abs(d.y - py) > GROUNDED) continue;
      const hit = this.physics.raycast(d.x, d.z + 1.2, -d.y, 0, -1, 0, 3, undefined, true);
      if (hit === null) continue;
      // (One on the move keeps the difference, as its walkway's height changes under it.)
      const off = (1.2 - hit) * 0.5;
      d.z += off;
      d.lift += off;
    }
  }

  /** Gives the nearest cars a solid box each, moved along with them, so the player and the player's car bump into them. */
  private solid(cars: readonly Car[], px: number, py: number, height: number): void {
    const near: { car: Car; d: number }[] = [];
    for (const car of cars) {
      const d = Math.hypot(car.x - px, car.y - py);
      if (d < SOLID_RANGE && Math.abs(car.z - height) < 12) near.push({ car, d });
    }
    near.sort((a, b) => a.d - b.d);
    near.length = Math.min(near.length, SOLID);
    const wanted = new Set(near.map((n) => n.car));
    for (const s of this.solids) {
      if (s.car && !wanted.has(s.car)) {
        s.car = null;
        this.solidFreed?.(s.body.handle);
        s.body.setTranslation({ x: 0, y: -1000, z: 0 }, false);
      }
      if (s.car) wanted.delete(s.car);
    }
    const place = (s: Solid, jump: boolean): void => {
      const car = s.car!, h = CAR_SIZE[car.body][2];
      const at = { x: car.x, y: car.z + (this.carLift.get(car) ?? 0) + h / 2 + 0.12, z: -car.y };
      const turn = { x: 0, y: Math.sin(-car.heading / 2), z: 0, w: Math.cos(-car.heading / 2) };
      if (jump) { s.body.setTranslation(at, true); s.body.setRotation(turn, true); }
      s.body.setNextKinematicTranslation(at);
      s.body.setNextKinematicRotation(turn);
    };
    for (const s of this.solids) if (s.car) place(s, false);
    for (const car of wanted) {
      const s = this.solids.find((x) => !x.car);
      if (!s) break;
      s.car = car;
      if (s.type !== car.body) {
        if (s.collider) this.physics.world.removeCollider(s.collider, false);
        const [halfLength, halfWidth, h] = CAR_SIZE[car.body];
        s.collider = this.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(halfWidth, h / 2 - 0.1, halfLength), s.body);
        s.type = car.body;
      }
      place(s, true);
    }
  }

  /** A moving car does not pass through the player on foot: they are pushed out to its side. */
  private shove(cars: readonly Car[]): void {
    const c = this.character, p = c.position;
    for (const car of cars) {
      if (car.v < 0.4 || Math.abs(car.x - p.x) > 4 || Math.abs(car.y + p.z) > 4 || Math.abs(car.z - p.y) > 2.5) continue;
      const ox = p.x - car.x, oy = -p.z - car.y, sin = Math.sin(car.heading), cos = Math.cos(car.heading);
      const along = ox * sin + oy * cos, across = ox * cos - oy * sin;
      const over = car.halfWidth + 0.35 - Math.abs(across);
      if (Math.abs(along) > car.halfLength + 0.3 || over <= 0) continue;
      const side = across >= 0 ? 1 : -1;
      c.teleport(p.x + cos * side * over, p.y, p.z + sin * side * over);
    }
  }

  /** For the line of figures on screen. */
  get counts(): { cars: number; walkers: number; buses: number; dogs: number; cats: number } {
    const buses = this.traffic?.cars.reduce((n, c) => n + (c.line ? 1 : 0), 0) ?? 0;
    return { cars: (this.traffic?.cars.length ?? 0) - buses, walkers: this.people?.walkers.length ?? 0, buses, dogs: this.strays?.dogs.length ?? 0, cats: this.cats?.dogs.length ?? 0 };
  }
}

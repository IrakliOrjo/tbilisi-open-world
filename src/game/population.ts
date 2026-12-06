// Phase 7: the people and cars that make the streets feel lived in.
//
// This file ties the pieces together. The two simulations (trafficSim.ts,
// peopleSim.ts) decide where every car and walker is; here they are told
// about the player, kept topped up around the camera (step 7.3: new ones
// appear only where nobody is looking, and those left far behind are
// dropped), given something solid to bump into, and handed to the code that
// draws them.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three/webgpu';
import type { Atmosphere } from './atmosphere.ts';
import { BusService } from './buses.ts';
import { SignalHeads } from './signalHeads.ts';
import { Blood } from './blood.ts';
import { CAR_SIZE, Cars } from './cars.ts';
import type { Character } from './character.ts';
import { Crowd } from './crowd.ts';
import type { Driving } from './driving.ts';
import { randomStream } from './instancing.ts';
import { nightAmount } from './light.ts';
import type { Nav } from './nav.ts';
import { DOWN, FLOORED, PeopleSim } from './peopleSim.ts';
import type { Hazard, Walker } from './peopleSim.ts';
import type { Physics } from './physics.ts';
import { TrafficSim } from './trafficSim.ts';
import type { Car, Obstacle } from './trafficSim.ts';
import type { Vehicle } from './vehicle.ts';
import type { World } from './world.ts';

export interface PopulationOptions {
  /** How much traffic and how many people, against the usual amount: 0 for none, 1 as designed, 2 for twice as much. */
  traffic: number;
  people: number;
}

/** Cars and walkers around the player at the busiest hour. */
const CARS = 40, WALKERS = 70;
/** The nearest cars are solid; the rest are only drawn. */
const SOLID = 10, SOLID_RANGE = 45;
/** Cars and people this near have their height taken from the real ground under them. */
const GROUNDED = 60;

/** How busy the streets are at an hour of the day, 0–1: [traffic, people]. */
function busy(hours: number): [number, number] {
  const ramp = (from: number, to: number): number => Math.min(1, Math.max(0, (hours - from) / (to - from)));
  const day = ramp(5.5, 8.5) * (1 - ramp(20, 24.5));
  return [0.14 + 0.86 * day, 0.06 + 0.94 * ramp(6.5, 9.5) * (1 - ramp(19.5, 23.5))];
}

/** A box that stands in for one car of the traffic in the physics world. */
interface Solid { body: RAPIER.RigidBody; collider: RAPIER.Collider | null; type: number; car: Car | null }

export class Population {
  readonly traffic: TrafficSim | null;
  readonly people: PeopleSim | null;
  /** The bus timetable (step 7.4); null when there is no traffic or the map has no bus lines. */
  readonly buses: BusService | null;
  /** The traffic lights that are drawn (step 7.5). */
  readonly lights: SignalHeads | null;
  crowd: Crowd | null = null;
  /** Set by the game each frame: where the player's raised pistol points (radians clockwise from north), or null. */
  pistolRaised: number | null = null;
  private readonly blood: Blood;
  /** Called when the solid box of a car in traffic is taken from it (the car has gone too far off): what was stuck to the box must go. */
  solidFreed: ((body: number) => void) | null = null;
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
    this.world = world;
    this.physics = physics;
    this.character = character;
    this.driving = driving;
    this.atmosphere = atmosphere;
    this.options = options;
    const random = randomStream(Math.floor(Math.random() * 1e9));
    this.traffic = options.traffic > 0 ? new TrafficSim(nav, random) : null;
    this.people = options.people > 0 ? new PeopleSim(nav, this.traffic, random) : null;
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
    if (this.people) Crowd.create(scene).then((crowd) => { this.crowd = crowd; if (this.people) { this.people.stagger = crowd.stagger; this.people.fallTime = crowd.fallTime; } }, (e) => console.warn('No pedestrians: the crowd could not be made.', e));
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

    // ---- what the traffic and the people need to know about the player
    const mine: Vehicle[] = driving.car ? [driving.car, ...driving.left] : driving.left;
    const obstacles: Obstacle[] = [], hazards: Hazard[] = [];
    const onFoot = driving.stage === 'foot';
    if (onFoot) obstacles.push({ x: px, y: py, r: 0.45, vx: 0, vy: 0 });
    // Nobody drives over someone lying in the road.
    if (people) for (const w of people.walkers) if (w.state === DOWN || w.state === FLOORED) obstacles.push({ x: w.x, y: w.y, r: 0.7, vx: 0, vy: 0 });
    for (const car of mine) {
      const o = car.object.position, v = car.body.linvel(), h = car.heading, reach = car.shape.halfLength - 0.9;
      for (let k = -1; k <= 1; k++) obstacles.push({ x: o.x + Math.sin(h) * reach * k, y: -o.z + Math.cos(h) * reach * k, r: 1, vx: v.x, vy: -v.z });
      const speed = car.speed;
      if (car === driving.car && Math.abs(speed) > 1.5) hazards.push({ x: o.x, y: -o.z, heading: speed >= 0 ? h : h + Math.PI, speed: Math.abs(speed), halfLength: car.shape.halfLength, halfWidth: car.shape.halfWidth });
    }

    if (traffic) {
      traffic.obstacles = obstacles;
      const hidden = unseen(150);
      this.buses?.update(dt, px, py, this.atmosphere.hours, (x, y) => hidden(x, y) && ready(x, y));
      traffic.populate(px, py, Math.round(CARS * carShare * this.options.traffic), (x, y) => hidden(x, y) && ready(x, y), first ? 3000 : 10);
      traffic.update(dt);
      this.lights?.update(traffic.time);
      this.ground(traffic.cars, px, py);
      this.solid(traffic.cars, px, py, p.y);
      if (onFoot) this.shove(traffic.cars);
      this.world.life.cars.drawMoving(traffic.cars, (c) => this.carLift.get(c as Car) ?? 0, (nightAmount.value as number) > 0.3);
    }
    if (people) {
      people.player = onFoot ? { x: px, y: py } : null;
      people.hazards = hazards;
      people.threat = onFoot && this.pistolRaised !== null ? { x: px, y: py, heading: this.pistolRaised } : null;
      const hidden = unseen(80);
      people.populate(px, py, Math.round(WALKERS * peopleShare * this.options.people), peopleShare, (x, y) => hidden(x, y) && ready(x, y), first ? 3000 : 10);
      people.update(dt);
      this.stand(people.walkers, px, py);
      this.crowd?.draw(people.walkers, camera, this.time);
      if (this.crowd) this.blood.update(people.walkers, this.crowd, this.time, p.x, p.z);
    }
    this.first = false;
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

  /** A shot was fired here (game space): people near run, people further off stop and look. */
  shot(x: number, z: number): void {
    this.people?.alarm(x, -z);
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
  get counts(): { cars: number; walkers: number; buses: number } {
    const buses = this.traffic?.cars.reduce((n, c) => n + (c.line ? 1 : 0), 0) ?? 0;
    return { cars: (this.traffic?.cars.length ?? 0) - buses, walkers: this.people?.walkers.length ?? 0, buses };
  }
}

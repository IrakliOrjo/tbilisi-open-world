// Step 6.1: a car that drives.
//
// The body is one solid box that the physics engine moves. The wheels are not
// solid: each is a ray cast down from the body, a spring that holds the body
// up where the ray meets the ground, and grip where it touches. That is what
// lets the car ride over kerbs and sit level on Vake's slopes without the
// wheels ever snagging on an edge.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three/webgpu';
import type { CarShape } from './cars.ts';
import { forget } from './forget.ts';
import type { Physics } from './physics.ts';

export interface DriveInput {
  /** 1 is the accelerator to the floor, -1 the brake (and reverse, once stopped). */
  throttle: number;
  /** -1 full left … 1 full right. */
  steer: number;
  handbrake: boolean;
}

/** The numbers every car shares. What differs from one kind to the next is in HANDLING. */
export const TUNING = {
  reverse: 3.2,
  reverseSpeed: 9,
  handbrake: 7,
  /** What slows a car that is coasting, m/s² at rest plus a share that grows with speed. */
  rolling: 0.25,
  drag: 0.0011,
  /** Springs: stiffness (in HANDLING) is per kilogram of car, so every body sags alike. */
  compression: 2.6,
  restLength: 0.32,
  travel: 0.2,
  /** Rear grip with the handbrake on, as a share of the kind's grip. */
  locked: 0.57,
  /** Largest angle of the front wheels, radians. */
  lock: 0.6,
  steerRate: 2.6,
};

/** Step 11.2: how one kind of car drives. */
export interface Handling {
  /** Kilograms, and the height of the centre of mass above the ground (low, so a car slides before it rolls). */
  mass: number;
  centre: number;
  /** Push at the driven wheels per kilogram of car: the acceleration from rest, m/s². */
  drive: number;
  /** Top speed, m/s. */
  topSpeed: number;
  /** Braking, m/s² (limited by grip in the end). */
  brake: number;
  /** How hard the tyres hold the road. */
  grip: number;
  /** The sideways pull (m/s²) that limits how far the wheels turn at speed: low for a car that leans, high for a sharp one. */
  cornering: number;
  /** Spring stiffness per kilogram, and how fast a spring settles: soft and floaty, or firm. */
  stiffness: number;
  relaxation: number;
  /** Which wheels the engine turns. A rear-driven car with little grip steps its tail out. */
  driven: 'front' | 'rear' | 'all';
  /** How much a knock hurts it: 1 for an ordinary car, less for something built like a lorry (step 11.4). */
  frailty: number;
  /** Step S.4: what its engine sounds like (see carSound.ts). */
  engine: EngineKind;
  /** Step T1.2: how hard the car slows by itself when the accelerator is let go, m/s² (a hybrid or electric car charging its battery). Left out: it only coasts. */
  liftOff?: number;
}

/** The engines there are to hear: a small petrol four, a tired old one, a smooth six, a V8, and diesels of four and six. The taxi is a hybrid. */
export type EngineKind = 'petrol4' | 'old4' | 'six' | 'v8' | 'diesel4' | 'diesel6' | 'hybrid';

/** The kinds a model car can say it drives like, in its vehicle.json ("handling": "taxi"), and what each means. */
export const HANDLINGS: Record<string, Handling> = {
  saloon: { mass: 1250, centre: 0.36, drive: 4.6, topSpeed: 36, brake: 11, grip: 1.85, cornering: 8.5, stiffness: 34, relaxation: 3.4, driven: 'front', frailty: 1, engine: 'petrol4' },
  hatchback: { mass: 1100, centre: 0.36, drive: 4.5, topSpeed: 34, brake: 11, grip: 1.85, cornering: 8.8, stiffness: 34, relaxation: 3.4, driven: 'front', frailty: 1.05, engine: 'petrol4' },
  suv: { mass: 1900, centre: 0.46, drive: 4.3, topSpeed: 36, brake: 10.5, grip: 1.8, cornering: 7.8, stiffness: 34, relaxation: 3.4, driven: 'all', frailty: 0.85, engine: 'six' },
  /** The old boxy saloon: slow to get going, little grip, its tail driven: it slides. */
  'old-saloon': { mass: 1050, centre: 0.38, drive: 3.1, topSpeed: 33, brake: 8.5, grip: 1.45, cornering: 7.2, stiffness: 30, relaxation: 3.0, driven: 'rear', frailty: 1.15, engine: 'old4' },
  /** The hybrid taxi: an ordinary city car (step T1.1: 0 to 100 km/h in about 10 s with the pedal on the floor), soft on its springs; it slows when the pedal is let go. */
  taxi: { mass: 1400, centre: 0.38, drive: 4.2, topSpeed: 42, brake: 11, grip: 1.8, cornering: 8.0, stiffness: 27, relaxation: 2.6, driven: 'front', frailty: 1, engine: 'hybrid', liftOff: 1.4 },
  /** The old German saloon: heavy and steady, its tail driven, a long way to the top. */
  german: { mass: 1450, centre: 0.38, drive: 4.2, topSpeed: 42, brake: 10.5, grip: 1.85, cornering: 8.2, stiffness: 33, relaxation: 3.4, driven: 'rear', frailty: 0.9, engine: 'six' },
  pickup: { mass: 2000, centre: 0.55, drive: 3.9, topSpeed: 35, brake: 9.5, grip: 1.65, cornering: 6.8, stiffness: 38, relaxation: 3.6, driven: 'all', frailty: 0.8, engine: 'v8' },
  /** The black luxury four-by-four: heavy, strong, and it leans. */
  luxury: { mass: 2500, centre: 0.55, drive: 4.9, topSpeed: 42, brake: 10.5, grip: 1.8, cornering: 7.2, stiffness: 34, relaxation: 3.4, driven: 'all', frailty: 0.75, engine: 'v8' },
  van: { mass: 2500, centre: 0.62, drive: 3.3, topSpeed: 33, brake: 9, grip: 1.6, cornering: 6.4, stiffness: 38, relaxation: 3.6, driven: 'rear', frailty: 0.85, engine: 'diesel4' },
  minibus: { mass: 3500, centre: 0.7, drive: 2.8, topSpeed: 28, brake: 8, grip: 1.6, cornering: 5.8, stiffness: 40, relaxation: 3.8, driven: 'rear', frailty: 0.8, engine: 'diesel4' },
  police: { mass: 1500, centre: 0.36, drive: 5.4, topSpeed: 46, brake: 12, grip: 1.95, cornering: 9, stiffness: 36, relaxation: 3.6, driven: 'front', frailty: 0.9, engine: 'petrol4' },
  truck: { mass: 8000, centre: 0.9, drive: 1.9, topSpeed: 24, brake: 7, grip: 1.55, cornering: 4.6, stiffness: 42, relaxation: 4, driven: 'rear', frailty: 0.5, engine: 'diesel6' },
  bus: { mass: 12000, centre: 0.9, drive: 1.6, topSpeed: 22, brake: 7, grip: 1.55, cornering: 4.4, stiffness: 42, relaxation: 4, driven: 'rear', frailty: 0.5, engine: 'diesel6' },
};

/**
 * How each body drives, by body number: the three cars drawn in code, the bus and the minibus, Phase 11's kinds drawn
 * in code (old saloon, German saloon, van, a 4.5 t tow truck, a 12 t tipper); the model cars are added as they load.
 */
export const HANDLING: Handling[] = [HANDLINGS.saloon, HANDLINGS.hatchback, HANDLINGS.suv, HANDLINGS.bus, HANDLINGS.minibus,
  HANDLINGS['old-saloon'], HANDLINGS.german, HANDLINGS.van,
  { ...HANDLINGS.truck, mass: 4500, centre: 0.8, drive: 2.5, topSpeed: 27, frailty: 0.6 },
  { ...HANDLINGS.truck, mass: 12000, centre: 1.0, drive: 1.55, topSpeed: 23, brake: 6.5, frailty: 0.45 }];

/** The handling a model car asks for, or a guess from its weight and height when it names none. */
export function handlingFor(asked: string | Partial<Handling> | undefined, mass: number, height: number): Handling {
  const guess = mass >= 6000 ? 'truck' : mass >= 3000 ? 'minibus' : height > 1.75 ? (mass > 2200 ? 'luxury' : 'suv') : mass < 1150 ? 'hatchback' : 'saloon';
  const base = HANDLINGS[typeof asked === 'string' ? asked : guess] ?? HANDLINGS[guess];
  // The car's own weight wins over the kind's; a tall car carries its weight higher.
  return { ...base, ...(typeof asked === 'object' ? asked : {}), mass, centre: Math.max(base.centre, height * 0.24) };
}

/**
 * Step 11.4: wear. Below SMOKING a car smokes; below WORN it smokes grey, loses a quarter of its power and its steering
 * pulls (radians, more the nearer it is to dying); at 0 the engine dies and the smoke turns black. A flat tyre holds
 * the road this much less, is this much smaller, and pulls the car towards its side.
 */
export const WORN = 0.35, SMOKING = 0.6;
const PULL_WORN = 0.02, PULL_FLAT = 0.01, FLAT_GRIP = 0.55, FLAT_SIZE = 0.8;
/**
 * A knock is a change in the car's motion faster than driving makes (m/s in one frame, or this many m/s² over a longer
 * frame); what is over that is taken off the condition by `knockDamage`. Up and down counts for half: a car lands
 * on its springs. Measured against a car standing across the road: 3 % at 20 km/h, 11 % at 35, 16 % at 50, 74 % at 90.
 */
const KNOCK_FLOOR = 1.5, KNOCK_ACCEL = 20;
export const knockDamage = (excess: number): number => 0.0008 * excess * excess + 0.008 * excess;
/** A bullet into the body, and into the engine (in front of the front axle). */
const BULLET = 0.03, BULLET_ENGINE = 0.06;

const UP = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);

/**
 * Step 15.2: what a mission says is wrong with a car, beyond its wear. `pull`: the steering drags this many radians to
 * one side whenever the wheel is let go (negative: to the left). `brakes`: the share of its braking that is left.
 * `wipers`: they start by themselves (drawn by wipers.ts). `miles`: the speed is shown in miles an hour.
 */
export interface Faults { pull: number; brakes: number; wipers: boolean; /** Its screen shows miles an hour (an import that was never set up). */ miles: boolean }

export interface VehicleParts { body: THREE.Object3D; wheels: THREE.Object3D[] }

export class Vehicle {
  /** The car as drawn: its origin is on the ground under the middle of the car, nose towards -z. */
  readonly object = new THREE.Group();
  readonly shape: CarShape;
  /** Which kind of car (see cars.ts). */
  readonly kind: number;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  /** Forward speed in m/s; negative in reverse. */
  speed = 0;
  /** How far the front wheels are turned, radians, positive to the right. */
  steering = 0;
  /** True while nobody is driving: the brakes are on. */
  parked = true;
  /** A car of the traffic whose driver has left it and which the player has never driven: it is cleared away once out of sight. */
  abandoned = false;
  /** The player has been at its wheel (step 13.1: getting into it again is no theft). */
  owned = false;
  /** Step 13.3: somebody other than the player is at the wheel (the police), and this is what their hands and feet are doing. */
  pilot: DriveInput | null = null;
  /** The drawn parts, as they were handed in. */
  readonly parts: VehicleParts;
  /** How this kind drives (step 11.2). */
  readonly handling: Handling;
  /** Step 11.5: a patrol car's beacons are flashing (B at the wheel of one). */
  beacons = false;
  /** The brake pedal is down while the car moves the other way: its brake lights are lit. */
  braking = false;
  /** Step 11.4: what shape the car is in, from 1 (sound) to 0 (the engine has died). */
  condition = 1;
  /** Step S1.4: nothing to drive it with (an empty battery): the motor gives no push, the brakes and the wheel still work. */
  noPower = false;
  /** Which tyres are flat: front left, front right, back left, back right. */
  readonly flat = [false, false, false, false];
  /** Step S4.3: how much of their grip the tyres keep on the road as it is now: 1 dry, less in the rain. */
  wet = 1;
  /** Step 15.2: a car of a mission; it is never cleared away with the cars left standing. */
  story = false;
  /** Step 15.2: what a mission has made wrong with it. */
  readonly faults: Faults = { pull: 0, brakes: 1, wipers: false, miles: false };
  /** Step S.4: what the driver's foot is doing (forward positive), and whether the handbrake is on, as of the last step. */
  throttle = 0;
  handbraking = false;
  /** How fast the car slides sideways, m/s, with its wheels on the ground (0 in the air): the tyres squeal. */
  slide = 0;
  /** Step S.4: every car's knocks (how hard, m/s beyond what brakes can do) and burst tyres, for the sounds. */
  static heard: { knock?: (car: Vehicle, strength: number) => void; burst?: (car: Vehicle, wheel: number) => void } = {};
  /** Told of each knock and bullet: how much it took (a share of the whole), and what did it. */
  onDamage: ((amount: number, cause: 'crash' | 'bullet' | 'tyre') => void) | null = null;
  /** Every knock this car has had, added up: how hard each was, m/s beyond what brakes can do. */
  knocked = 0;
  /** The way a worn car's steering pulls when nothing else does: -1 left, 1 right. */
  private readonly drift = Math.random() < 0.5 ? -1 : 1;
  /** The car's motion after the last step, to find a knock by; null when it was just placed or let go. */
  private before: { x: number; y: number; z: number } | null = null;
  private readonly physics: Physics;
  private readonly controller: RAPIER.DynamicRayCastVehicleController;
  private readonly wheels: THREE.Object3D[];
  private readonly hub: number;
  private readonly mass: number;
  private readonly sag: number;
  private stillFor = 0;
  private overFor = 0;
  private solid = true;
  private fresh = true;
  private readonly kept = { linear: { x: 0, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } };
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();

  /** Stands the car on the ground at (x, y, z), with its nose towards `heading` (radians clockwise from north) and lifted by `pitch`. */
  constructor(physics: Physics, parts: VehicleParts, shape: CarShape, bodyType: number, x: number, y: number, z: number, heading: number, pitch = 0) {
    this.physics = physics;
    this.parts = parts;
    this.shape = shape;
    this.kind = bodyType;
    const T = TUNING, H = this.handling = HANDLING[bodyType] ?? HANDLING[0];
    const mass = this.mass = H.mass;
    const centre = H.centre;
    const { halfWidth: w, halfLength: l, height: h } = shape;
    const q = this.q.setFromEuler(new THREE.Euler(pitch, -heading, 0, 'YXZ'));
    // The box clears the ground by more than a kerb's height; below it there are only the wheels.
    const bottom = 0.34, top = h - 0.06;
    this.body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z).setRotation(q)
      .setAdditionalMassProperties(mass, { x: 0, y: centre, z: 0 },
        { x: (mass / 12) * (h * h + 4 * l * l), y: (mass / 12) * (4 * w * w + 4 * l * l), z: (mass / 12) * (4 * w * w + h * h) * 1.6 },
        { x: 0, y: 0, z: 0, w: 1 })
      .setLinearDamping(0.02).setAngularDamping(0.35).setCcdEnabled(true).setCanSleep(true));
    this.collider = physics.world.createCollider(RAPIER.ColliderDesc.roundCuboid(w - 0.1, (top - bottom) / 2 - 0.08, l - 0.12, 0.08)
      .setTranslation(0, (bottom + top) / 2, 0).setDensity(0).setFriction(0.35).setRestitution(0.08), this.body);

    const c = this.controller = physics.world.createVehicleController(this.body);
    c.indexUpAxis = 1;
    c.setIndexForwardAxis = 2;
    // With every spring carrying a quarter of the car, this is how far each is squeezed at rest.
    this.sag = 9.81 / (4 * H.stiffness);
    this.hub = shape.wheel + T.restLength - this.sag;
    for (const zAxle of shape.axles) {
      for (const side of [-1, 1]) {
        c.addWheel({ x: side * shape.track, y: this.hub, z: zAxle }, { x: 0, y: -1, z: 0 }, { x: 1, y: 0, z: 0 }, T.restLength, shape.wheel);
        const i = c.numWheels() - 1;
        c.setWheelSuspensionStiffness(i, H.stiffness);
        c.setWheelSuspensionCompression(i, T.compression);
        c.setWheelSuspensionRelaxation(i, H.relaxation);
        c.setWheelMaxSuspensionTravel(i, T.travel);
        c.setWheelMaxSuspensionForce(i, mass * 9.81 * 3);
        c.setWheelFrictionSlip(i, H.grip);
        c.setWheelSideFrictionStiffness(i, 1);
      }
    }
    this.object.add(parts.body);
    this.wheels = parts.wheels;
    for (const wheel of this.wheels) this.object.add(wheel);
    this.sync();
  }

  /** Where the nose points, radians clockwise from north. */
  get heading(): number {
    const f = this.v.set(0, 0, -1).applyQuaternion(this.object.quaternion);
    return Math.atan2(f.x, -f.z);
  }

  /** How upright the car is: 1 on its wheels, 0 on its side, -1 on its roof. */
  get upright(): number {
    return this.v.copy(UP).applyQuaternion(this.object.quaternion).y;
  }

  get wheelsOnGround(): number {
    let n = 0;
    for (let i = 0; i < 4; i++) if (this.controller.wheelIsInContact(i)) n++;
    return n;
  }

  /** Call before every physics step. With `input` null nobody is at the wheel and the brakes hold the car. */
  drive(dt: number, input: DriveInput | null): void {
    if (!this.solid) return;
    // The physics engine works out a new body's weight on its first step. Asked to move the car before
    // that, it divides by a weight of nothing and the car is lost for good, so the first step is sat out.
    if (this.fresh) { this.fresh = false; return; }
    const T = TUNING, H = this.handling, c = this.controller, m = this.mass;
    // A car at rest is put to sleep by the physics engine, and stays asleep until a pedal or the wheel is touched.
    const touched = input !== null && (input.throttle !== 0 || input.steer !== 0);
    if (touched) this.body.wakeUp();
    else if (this.body.isSleeping()) return;
    const speed = this.speed, fast = Math.abs(speed);
    let engine = 0, brake = 0, handbrake = false, wantSteer = 0;
    this.braking = false;
    this.throttle = input ? Math.max(-1, Math.min(1, input.throttle)) : 0;
    this.handbraking = !!input?.handbrake;
    if (input) {
      let t = Math.max(-1, Math.min(1, input.throttle));
      // With nothing to drive it the pedals can only brake: the car slows as with the pedal let go, and stands.
      if (this.noPower) t = speed > 0.6 ? Math.min(0, t) : speed < -0.6 ? Math.max(0, t) : 0;
      handbrake = input.handbrake;
      if (t > 0) {
        // Rolling backwards with the accelerator down: the brakes first.
        if (speed < -0.6) { brake = H.brake * t * this.faults.brakes; this.braking = true; }
        else engine = H.drive * t * Math.max(0, 1 - (fast / H.topSpeed) ** 2);
      } else if (t < 0) {
        if (speed > 0.6) { brake = H.brake * -t * this.faults.brakes; this.braking = true; }
        else engine = T.reverse * t * Math.max(0, 1 - (fast / T.reverseSpeed) ** 2);
      }
      // The faster the car, the less the wheels may turn, so that a full push on the key is a firm corner and not a spin.
      const wheelbase = this.shape.axles[1] - this.shape.axles[0];
      const limit = Math.min(T.lock, Math.atan((H.cornering * wheelbase) / Math.max(1, speed * speed)));
      wantSteer = Math.max(-1, Math.min(1, input.steer)) * limit;
      // Step T1.2: with the pedal let go a car that charges its battery slows as if braked lightly, fading out at a crawl.
      if (t === 0 && !handbrake) brake = T.rolling + T.drag * speed * speed + (speed > 0 ? (H.liftOff ?? 0) * Math.min(1, fast / 4) : 0);
      // Standing with no pedal pressed: hold the car, so it does not creep down a hill.
      if (t === 0 && fast < 0.5) brake = H.brake;
    } else {
      brake = H.brake;
      handbrake = true;
    }
    // Step 11.4: a worn car is weaker and its steering pulls; a dead one has no engine at all; a flat tyre drags
    // the car towards its side. The pull is felt only while moving and with the wheel let go, as a real one is.
    const flats = this.flat.reduce((n, f) => n + (f ? 1 : 0), 0);
    if (this.condition <= 0 || this.noPower) engine = 0;
    else engine *= (this.condition < WORN ? 0.75 : 1) * 0.85 ** flats;
    if (input && fast > 2 && Math.abs(input.steer) < 0.2) {
      let pull = this.condition < WORN ? this.drift * PULL_WORN * (1 - this.condition / WORN) : 0;
      for (let i = 0; i < 4; i++) if (this.flat[i]) pull += (i % 2 ? 1 : -1) * (i < 2 ? PULL_FLAT : PULL_FLAT / 2);
      pull += this.faults.pull;
      wantSteer += pull;
    }
    if (flats && input && input.throttle === 0) brake += 0.6 * flats;
    const d = wantSteer - this.steering, rate = T.steerRate * dt * (wantSteer === 0 ? 1.6 : 1);
    this.steering += Math.max(-rate, Math.min(rate, d));
    // The engine's push, shared among the wheels it turns.
    const drivenFront = H.driven !== 'rear', drivenRear = H.driven !== 'front', share = engine * m / (drivenFront && drivenRear ? 4 : 2);
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      c.setWheelEngineForce(i, (front ? drivenFront : drivenRear) ? share : 0);
      // The engine takes a force; a brake is given as the most it may take off the car's motion in one step. The handbrake holds the back pair.
      c.setWheelBrake(i, ((brake * m) / 4 + (!front && handbrake ? (T.handbrake * m) / 2 : 0)) * dt);
      c.setWheelFrictionSlip(i, H.grip * this.wet * (!front && handbrake && input ? T.locked : 1) * (this.flat[i] ? FLAT_GRIP : 1));
      if (front) c.setWheelSteering(i, -this.steering);
    }
    c.updateVehicle(dt, RAPIER.QueryFilterFlags.ONLY_FIXED);
    // Air drag, felt mostly near top speed.
    if (engine !== 0 && fast > 1) {
      const v = this.body.linvel(), k = Math.max(0, 1 - T.drag * fast * dt);
      this.body.setLinvel({ x: v.x * k, y: v.y, z: v.z * k }, false);
    }
  }

  /** Call after the physics step: moves the drawn car to where the physics put it. */
  sync(dt = 0): void {
    const p = this.body.translation(), r = this.body.rotation();
    this.object.position.set(p.x, p.y, p.z);
    this.object.quaternion.set(r.x, r.y, r.z, r.w);
    const c = this.controller;
    // A sleeping body keeps the last speed it was given, though it is not moving.
    const asleep = this.body.isSleeping(), v = asleep ? { x: 0, y: 0, z: 0 } : this.body.linvel();
    const f = this.v.set(0, 0, -1).applyQuaternion(this.object.quaternion);
    this.speed = v.x * f.x + v.y * f.y + v.z * f.z;
    for (let i = 0; i < 4; i++) {
      const wheel = this.wheels[i];
      if (!wheel) continue;
      const side = i % 2 ? 1 : -1, zAxle = this.shape.axles[i < 2 ? 0 : 1];
      const length = c.wheelIsInContact(i) ? c.wheelSuspensionLength(i) ?? TUNING.restLength : TUNING.restLength;
      wheel.position.set(side * this.shape.track, this.hub - length, zAxle);
      wheel.quaternion.setFromAxisAngle(UP, i < 2 ? -this.steering : 0).multiply(this.q.setFromAxisAngle(X, -(c.wheelRotation(i) ?? 0)));
    }
    this.stillFor = Math.hypot(v.x, v.y, v.z) < 0.08 ? this.stillFor + dt : 0;
    this.overFor = this.upright < 0.35 && Math.hypot(v.x, v.y, v.z) < 1 ? this.overFor + dt : 0;
    // A knock: the motion changed faster than brakes or engine can change it.
    const b = this.before;
    if (dt > 0 && b) {
      const dv = Math.hypot(v.x - b.x, v.z - b.z) + 0.5 * Math.abs(v.y - b.y);
      const excess = dv - Math.max(KNOCK_FLOOR, KNOCK_ACCEL * dt);
      if (excess > 0) {
        Vehicle.heard.knock?.(this, excess);
        this.knocked += excess;
        this.damage(knockDamage(excess) * this.handling.frailty, 'crash');
      }
    }
    // Sideways: the motion across the car (its right is +x in its own frame).
    if (asleep || this.wheelsOnGround < 2) this.slide = 0;
    else {
      const r = this.v.set(1, 0, 0).applyQuaternion(this.object.quaternion);
      this.slide = v.x * r.x + v.y * r.y + v.z * r.z;
    }
    this.before = dt > 0 ? { x: v.x, y: v.y, z: v.z } : null;
  }

  /** Takes `amount` off the condition (never below 0). */
  damage(amount: number, cause: 'crash' | 'bullet' | 'tyre'): void {
    if (amount <= 0) return;
    const was = this.condition;
    this.condition = Math.max(0, this.condition - amount);
    if (this.condition !== was || cause === 'tyre') this.onDamage?.(was - this.condition, cause);
  }

  /** A bullet struck the car at `at` (world space): a tyre it meets goes flat; anything else wears the car, the engine more. */
  shot(at: THREE.Vector3): void {
    const p = this.object.worldToLocal(this.v.copy(at)), s = this.shape;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const x = w ? w.position.x : (i % 2 ? 1 : -1) * s.track, y = w ? w.position.y : s.wheel, z = w ? w.position.z : s.axles[i < 2 ? 0 : 1];
      // On the tyre: within its circle seen from the side, and out at the side of the car where the tyre is.
      if (Math.hypot(p.y - y, p.z - z) < s.wheel * 1.08 && Math.abs(p.x) > Math.abs(x) - 0.2) {
        if (!this.flat[i]) this.deflate(i);
        return;
      }
    }
    this.damage(p.z < s.axles[0] ? BULLET_ENGINE : BULLET, 'bullet');
  }

  /** Lets the air out of tyre `i`. */
  deflate(i: number): void {
    this.flat[i] = true;
    Vehicle.heard.burst?.(this, i);
    this.controller.setWheelRadius(i, this.shape.wheel * FLAT_SIZE);
    const w = this.wheels[i];
    if (w) w.scale.set(1, FLAT_SIZE, FLAT_SIZE);
    this.damage(0.02, 'tyre');
  }

  /** As good as it was (Tako's garage). */
  repair(): void {
    this.condition = 1;
    for (let i = 0; i < 4; i++) {
      this.flat[i] = false;
      this.controller.setWheelRadius(i, this.shape.wheel);
      this.wheels[i]?.scale.set(1, 1, 1);
    }
  }

  /** The engine has died: the car rolls and steers, and goes no further on its own. */
  get dead(): boolean {
    return this.condition <= 0;
  }

  /** Seconds the car has been standing still. */
  get rested(): number {
    return this.stillFor;
  }

  /** Seconds the car has been lying on its side or roof. */
  get overturned(): number {
    return this.overFor;
  }

  /** Puts the car somewhere else, standing still and level. */
  place(x: number, y: number, z: number, heading = this.heading): void {
    this.q.setFromAxisAngle(UP, -heading);
    this.body.setTranslation({ x, y, z }, true);
    this.body.setRotation(this.q, true);
    this.halt();
    this.overFor = 0;
    this.sync();
  }

  halt(): void {
    this.before = null;
    this.kept.linear = { x: 0, y: 0, z: 0 };
    this.kept.angular = { x: 0, y: 0, z: 0 };
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  /**
   * A car that stands where no ground is loaded must not fall: it is fixed in
   * place until `moving` is asked for again. A car left parked is fixed too,
   * and costs nothing while it stands.
   */
  setMoving(moving: boolean): void {
    if (moving === this.solid) return;
    this.solid = moving;
    // Whatever speed it had is given back when it is let go again.
    if (!moving) { this.kept.linear = this.body.linvel(); this.kept.angular = this.body.angvel(); }
    this.body.setBodyType(moving ? RAPIER.RigidBodyType.Dynamic : RAPIER.RigidBodyType.Fixed, true);
    if (moving) {
      this.body.setLinvel(this.kept.linear, true);
      this.body.setAngvel(this.kept.angular, true);
      this.stillFor = 0;
      this.before = null;
    }
  }

  get moving(): boolean {
    return this.solid;
  }

  /** Takes the car out of the world for good. */
  dispose(): void {
    this.physics.world.removeVehicleController(this.controller);
    this.physics.world.removeRigidBody(this.body);
    this.object.removeFromParent();
    forget(this.object);
  }
}

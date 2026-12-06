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
import type { Physics } from './physics.ts';

export interface DriveInput {
  /** 1 is the accelerator to the floor, -1 the brake (and reverse, once stopped). */
  throttle: number;
  /** -1 full left … 1 full right. */
  steer: number;
  handbrake: boolean;
}

/** The numbers that decide how a car feels. One set serves all three bodies; the heavy four-by-four differs by its mass and height. */
export const TUNING = {
  mass: [1250, 1100, 1900],
  /** Height of the centre of mass above the ground. Low, so the car slides before it rolls. */
  centre: [0.36, 0.36, 0.46],
  /** Push at the driven wheels per kilogram of car: the acceleration from rest, m/s². */
  drive: 4.6,
  reverse: 3.2,
  topSpeed: 36,
  reverseSpeed: 9,
  /** Braking, m/s² (limited by grip in the end). */
  brake: 11,
  handbrake: 7,
  /** What slows a car that is coasting, m/s² at rest plus a share that grows with speed. */
  rolling: 0.25,
  drag: 0.0011,
  /** Springs: stiffness is per kilogram of car, so every body sags the same. */
  stiffness: 34,
  compression: 2.6,
  relaxation: 3.4,
  restLength: 0.32,
  travel: 0.2,
  grip: 1.85,
  /** Rear grip with the handbrake on. */
  gripLocked: 1.05,
  /** Largest angle of the front wheels, radians, and the sideways pull (m/s²) that limits it at speed. */
  lock: 0.6,
  cornering: 8.5,
  steerRate: 2.6,
};

const UP = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);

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
  /** The drawn parts, as they were handed in. */
  readonly parts: VehicleParts;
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
    const T = TUNING;
    const mass = this.mass = T.mass[bodyType] ?? T.mass[0];
    const centre = T.centre[bodyType] ?? T.centre[0];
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
    this.sag = 9.81 / (4 * T.stiffness);
    this.hub = shape.wheel + T.restLength - this.sag;
    for (const zAxle of shape.axles) {
      for (const side of [-1, 1]) {
        c.addWheel({ x: side * shape.track, y: this.hub, z: zAxle }, { x: 0, y: -1, z: 0 }, { x: 1, y: 0, z: 0 }, T.restLength, shape.wheel);
        const i = c.numWheels() - 1;
        c.setWheelSuspensionStiffness(i, T.stiffness);
        c.setWheelSuspensionCompression(i, T.compression);
        c.setWheelSuspensionRelaxation(i, T.relaxation);
        c.setWheelMaxSuspensionTravel(i, T.travel);
        c.setWheelMaxSuspensionForce(i, mass * 9.81 * 3);
        c.setWheelFrictionSlip(i, T.grip);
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
    const T = TUNING, c = this.controller, m = this.mass;
    // A car at rest is put to sleep by the physics engine, and stays asleep until a pedal or the wheel is touched.
    const touched = input !== null && (input.throttle !== 0 || input.steer !== 0);
    if (touched) this.body.wakeUp();
    else if (this.body.isSleeping()) return;
    const speed = this.speed, fast = Math.abs(speed);
    let engine = 0, brake = 0, handbrake = false, wantSteer = 0;
    if (input) {
      const t = Math.max(-1, Math.min(1, input.throttle));
      handbrake = input.handbrake;
      if (t > 0) {
        // Rolling backwards with the accelerator down: the brakes first.
        if (speed < -0.6) brake = T.brake * t;
        else engine = T.drive * t * Math.max(0, 1 - (fast / T.topSpeed) ** 2);
      } else if (t < 0) {
        if (speed > 0.6) brake = T.brake * -t;
        else engine = T.reverse * t * Math.max(0, 1 - (fast / T.reverseSpeed) ** 2);
      }
      // The faster the car, the less the wheels may turn, so that a full push on the key is a firm corner and not a spin.
      const wheelbase = this.shape.axles[1] - this.shape.axles[0];
      const limit = Math.min(T.lock, Math.atan((T.cornering * wheelbase) / Math.max(1, speed * speed)));
      wantSteer = Math.max(-1, Math.min(1, input.steer)) * limit;
      if (t === 0 && !handbrake) brake = T.rolling + T.drag * speed * speed;
      // Standing with no pedal pressed: hold the car, so it does not creep down a hill.
      if (t === 0 && fast < 0.5) brake = T.brake;
    } else {
      brake = T.brake;
      handbrake = true;
    }
    const d = wantSteer - this.steering, rate = T.steerRate * dt * (wantSteer === 0 ? 1.6 : 1);
    this.steering += Math.max(-rate, Math.min(rate, d));
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      // Front-wheel drive; the brakes work on all four, the handbrake on the back pair.
      c.setWheelEngineForce(i, front ? (engine * m) / 2 : 0);
      // The engine takes a force; a brake is given as the most it may take off the car's motion in one step.
      c.setWheelBrake(i, ((brake * m) / 4 + (!front && handbrake ? (T.handbrake * m) / 2 : 0)) * dt);
      c.setWheelFrictionSlip(i, !front && handbrake && input ? T.gripLocked : T.grip);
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
  }
}

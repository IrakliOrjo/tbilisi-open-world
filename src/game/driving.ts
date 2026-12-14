// Getting into the player's own car (the taxi), driving it, and getting out.
// Nobody else's car can be taken: the cars parked along the streets and those
// of the traffic are not the player's.
import * as THREE from 'three/webgpu';
import type { Character, MoveInput } from './character.ts';
import { tuckLegs } from './figure/humanoid.ts';
import { Figure } from './figure/load.ts';
import type { FollowCamera } from './followCamera.ts';
import type { Physics } from './physics.ts';
import { Vehicle } from './vehicle.ts';
import type { World } from './world.ts';

/** On foot; walking to the door and sitting down; at the wheel; climbing out. */
export type Stage = 'foot' | 'in' | 'driving' | 'out';

/** How close to a car's side the player must stand to get in, metres. */
const REACH = 1.6;
/** Getting out is only possible below this speed, m/s. */
const EXIT_SPEED = 2.5;
/** Cars the player has driven and left, and cars of the traffic that were knocked out of it or left by their drivers, are kept, up to this many. */
const KEPT = 12;
const CAMERA = { distance: 7.6, eye: 1.45 };
/**
 * Step T1: the driver's feet. A key is all or nothing, a foot is not: the accelerator key alone is a calm city pedal
 * (`calm` of the whole), pressed over `press` of a second per unit and let go faster; it eases off between the two
 * `fade` speeds (m/s), so the car settles near 80 km/h. With the run key held it goes to the floor. The brake key
 * starts as a light touch (`touch`) and grows to the whole brake while held.
 */
const FEET = { calm: 0.7, press: 1.0, release: 4, fade: [16.7, 25], least: 0.05, touch: 0.3, squeeze: 0.9 };
const smooth = (v: number): number => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };

/** Distance from a point to the outline of a car seen from above. */
export function gap(px: number, pz: number, cx: number, cz: number, heading: number, halfWidth: number, halfLength: number): number {
  const dx = px - cx, dz = pz - cz, s = Math.sin(heading), c = Math.cos(heading);
  // Along the car (towards its nose) and across it (towards its right side).
  const along = dx * s - dz * c, across = dx * c + dz * s;
  return Math.hypot(Math.max(0, Math.abs(along) - halfLength), Math.max(0, Math.abs(across) - halfWidth));
}

export class Driving {
  stage: Stage = 'foot';
  /** The car being driven, entered or left; null on foot. */
  car: Vehicle | null = null;
  /** Cars that were driven and left standing. */
  readonly left: Vehicle[] = [];
  /** True when a car is within reach on foot, or the car is slow enough to get out of. */
  canToggle = false;
  private readonly scene: THREE.Scene;
  private readonly physics: Physics;
  private readonly world: World;
  private readonly character: Character;
  private readonly follow: FollowCamera;
  private readonly figure: Figure | null;
  private readonly onFoot = { distance: 4.6, eye: 1.55 };
  private time = 0;
  private length = 0;
  private walk = 0;
  private side = -1;
  private readonly from = new THREE.Vector3();
  private fromFacing = 0;
  private readonly to = new THREE.Vector3();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  /** The last place the driven car stood safely on loaded ground: x, y, z, heading. */
  private readonly safe = [0, 0, 0, 0];
  private safeIn = 0;
  private lookIn = 0;
  /** Step T2: while set, the driven car stands with its brakes on whatever the keys say (a passenger is getting in or out). */
  hold = false;
  /** How far down the accelerator and the brake are, 0 to 1. */
  private gas = 0;
  private brakeFoot = 0;

  constructor(scene: THREE.Scene, physics: Physics, world: World, character: Character, follow: FollowCamera) {
    this.scene = scene;
    this.physics = physics;
    this.world = world;
    this.character = character;
    this.follow = follow;
    this.figure = character.visual instanceof Figure ? character.visual : null;
  }

  /** What the camera follows: the car when there is one in use, else the character. */
  get focus(): THREE.Vector3 {
    return this.stage === 'driving' || this.stage === 'in' ? this.car!.object.position : this.character.position;
  }

  /** Speed of the driven car in km/h, for the screen. */
  get kmh(): number {
    return this.car ? Math.abs(this.car.speed) * 3.6 : 0;
  }

  /** The key for getting in and out was pressed. */
  toggle(): void {
    if (this.stage === 'foot') this.getIn();
    else if (this.stage === 'driving') this.getOut();
  }

  /** The player's own car within reach of where they stand (nobody else's can be taken), or null. */
  private pick(): Vehicle | null {
    const p = this.character.position;
    let best: Vehicle | null = null, bestGap = REACH;
    for (const car of this.left) {
      if (!car.owned) continue;
      const o = car.object.position, g = gap(p.x, p.z, o.x, o.z, car.heading, car.shape.halfWidth, car.shape.halfLength);
      if (g < bestGap && Math.abs(o.y - p.y) < 2 && car.upright > 0.5) { best = car; bestGap = g; }
    }
    return best;
  }

  private getIn(): void {
    const car = this.pick();
    if (!car) return;
    const i = this.left.indexOf(car);
    if (i >= 0) this.left.splice(i, 1);
    this.car = car;
    car.parked = true;
    car.abandoned = false;
    car.setMoving(true);
    const c = this.character, p = c.position;
    c.setCarried(true);
    // The door on the side the player is standing at.
    const local = car.object.worldToLocal(this.a.copy(p));
    this.side = local.x > 0 ? 1 : -1;
    this.from.copy(p);
    this.fromFacing = c.facing;
    this.to.copy(this.door(car, this.side));
    this.walk = Math.min(0.7, Math.hypot(this.to.x - p.x, this.to.z - p.z) / 2.2);
    this.length = this.figure?.animator.length('enterCar') || 0.6;
    this.time = 0;
    this.stage = 'in';
    this.onFoot.distance = this.follow.distance;
    this.onFoot.eye = this.follow.eye;
    // Further back and higher up behind a long or tall vehicle (a van, a minibus, a truck), so the road ahead shows over it.
    const shape = car.shape;
    this.follow.distance = Math.max(this.follow.distance, CAMERA.distance + Math.max(0, shape.halfLength - 2.3) * 1.6);
    this.follow.eye = CAMERA.eye + Math.max(0, shape.height - 1.5) * 0.8;
    this.follow.handOver();
  }

  private getOut(): void {
    const car = this.car!;
    if (Math.abs(car.speed) > EXIT_SPEED) return;
    car.parked = true;
    // Out on the driver's side unless something stands there; then the other side; then over the boot.
    const clear = (side: number): boolean => {
      const o = car.object.localToWorld(this.a.set(0, 1, car.shape.seat)), d = this.b.set(side, 0, 0).applyQuaternion(car.object.quaternion);
      return this.physics.raycast(o.x, o.y, o.z, d.x, d.y, d.z, car.shape.halfWidth + 1, car.collider) === null;
    };
    this.side = clear(-1) ? -1 : clear(1) ? 1 : 0;
    const spot = this.side ? this.door(car, this.side) : car.object.localToWorld(this.a.set(0, 0, car.shape.halfLength + 0.7));
    // The ground there may be higher or lower than the road the car stands on.
    const down = this.physics.raycast(spot.x, spot.y + 1.3, spot.z, 0, -1, 0, 4, car.collider);
    this.to.set(spot.x, down === null ? spot.y : spot.y + 1.3 - down, spot.z);
    this.length = Math.min(1.3, this.figure?.animator.length('exitCar') || 0.6);
    this.time = 0;
    this.stage = 'out';
    this.figure?.animator.hold('exitCar', 0.1);
    this.follow.distance = this.onFoot.distance;
    this.follow.eye = this.onFoot.eye;
    this.follow.handOver();
  }

  /** Out of the car at once, with no motion: the player is about to be put somewhere else (step 8.9). The car stays where it is. */
  bail(): void {
    const car = this.car;
    if (!car || this.stage === 'foot') return;
    car.parked = true;
    this.character.visual.object.visible = true;
    this.standUp();
    this.figure?.animator.hold(null, 0);
    this.character.setCarried(false);
    this.left.push(car);
    this.car = null;
    this.lookIn = 0;
    if (this.stage !== 'out') {
      this.follow.distance = this.onFoot.distance;
      this.follow.eye = this.onFoot.eye;
      this.follow.handOver();
    }
    this.stage = 'foot';
    this.tidy();
  }

  /** At the wheel of `car` at once, with no motion (step 15.1: a retry from a checkpoint reached by car). */
  board(car: Vehicle): void {
    if (this.stage === 'driving' && this.car === car) return;
    if (this.stage !== 'foot') this.bail();
    const i = this.left.indexOf(car);
    if (i >= 0) this.left.splice(i, 1);
    car.owned = true;
    car.abandoned = false;
    this.car = car;
    car.setMoving(true);
    car.parked = false;
    this.character.setCarried(true);
    this.onFoot.distance = this.follow.distance;
    this.onFoot.eye = this.follow.eye;
    this.follow.distance = Math.max(this.follow.distance, CAMERA.distance + Math.max(0, car.shape.halfLength - 2.3) * 1.6);
    this.follow.eye = CAMERA.eye + Math.max(0, car.shape.height - 1.5) * 0.8;
    this.follow.handOver();
    this.stage = 'driving';
    this.character.visual.object.visible = true;
    const s = this.seat(car);
    this.character.carry(0, s.x, s.y, s.z, car.heading);
    this.sitUp(car);
    this.figure?.animator.hold('drive', 0);
    this.remember(car);
  }

  /** The spot on the ground beside a door (`side` -1 left, 1 right), in the world. */
  private door(car: Vehicle, side: number): THREE.Vector3 {
    return car.object.localToWorld(this.b.set(side * (car.shape.halfWidth + 0.5), 0, car.shape.seat));
  }

  private seat(car: Vehicle): THREE.Vector3 {
    return car.object.localToWorld(this.b.set(-0.36, car.shape.sit, car.shape.seat));
  }

  /** Seated, the figure leans and pitches with the car (step 12.5: it can be seen through the glass). */
  private sitUp(car: Vehicle): void {
    this.character.visual.object.quaternion.copy(car.object.quaternion);
    tuckLegs(this.figure?.rig.humanoid ?? null, true);
  }

  /** Standing again: upright, with legs. */
  private standUp(): void {
    this.character.visual.object.rotation.set(0, -this.character.facing, 0);
    tuckLegs(this.figure?.rig.humanoid ?? null, false);
  }

  /** Puts the driven car somewhere else (the number keys). */
  place(x: number, y: number, z: number, heading: number): void {
    if (!this.car || this.stage !== 'driving') return;
    this.car.setMoving(true);
    this.car.place(x, y, z, heading);
    this.safe[0] = x; this.safe[1] = y; this.safe[2] = z; this.safe[3] = heading;
  }

  /**
   * Call every frame before the physics step. `input` is the same as for
   * walking: forward and back are the pedals, left and right the wheel, jump
   * the handbrake.
   */
  update(dt: number, input: MoveInput, cameraHeading: number): void {
    const c = this.character, car = this.car, visual = c.visual.object;
    this.time += dt;
    if (this.stage === 'foot') {
      c.update(dt, input, cameraHeading, this.world);
      // Looking for a car within reach is not needed every frame.
      if ((this.lookIn -= dt) <= 0) {
        this.lookIn = 0.2;
        this.canToggle = this.pick() !== null;
      }
    } else if (car && this.stage === 'in') {
      this.canToggle = false;
      const facing = car.heading;
      if (this.time < this.walk) {
        // A few steps to the door, turning to face the way the car faces.
        const k = this.time / this.walk, turn = Math.atan2(Math.sin(facing - this.fromFacing), Math.cos(facing - this.fromFacing));
        const to = this.door(car, this.side);
        c.carry(dt, this.from.x + (to.x - this.from.x) * k, this.from.y + (to.y - this.from.y) * k, this.from.z + (to.z - this.from.z) * k, this.fromFacing + turn * k, 1.6);
        if (this.time + dt >= this.walk) this.figure?.animator.hold('enterCar', 0.15);
      } else {
        // Sitting down while sliding across into the seat. The car has no door to open, so the figure goes out of sight as it passes through the side.
        const k = smooth((this.time - this.walk) / this.length);
        const p = this.a.copy(this.door(car, this.side)).lerp(this.seat(car), k);
        c.carry(dt, p.x, p.y, p.z, facing);
        visual.visible = k < 0.55 || k > 0.92;
        if (k > 0.92) this.sitUp(car);
        if (this.time >= this.walk + this.length) {
          this.stage = 'driving';
          car.parked = false;
          visual.visible = true;
          this.sitUp(car);
          this.figure?.animator.hold('drive', 0.2);
          this.remember(car);
        }
      }
    } else if (car && this.stage === 'driving') {
      const o = car.object.position, ground = this.world.groundState(o.x, o.z);
      if (ground === 'none' || o.y < this.world.heightAt(o.x, o.z) - 8) {
        // Off the edge of the built district, or through a hole in it: back to the last good spot.
        car.setMoving(true);
        car.place(this.safe[0], this.safe[1] + 0.3, this.safe[2], this.safe[3]);
      } else car.setMoving(ground === 'ready');
      if (car.overturned > 2) car.place(o.x, o.y + 0.8, o.z);
      if ((this.safeIn -= dt) <= 0 && ground === 'ready' && car.wheelsOnGround === 4 && car.upright > 0.8) this.remember(car);
      this.canToggle = Math.abs(car.speed) <= EXIT_SPEED;
      this.follow.trail(dt, car.heading, car.speed);
      const s = this.seat(car);
      c.carry(dt, s.x, s.y, s.z, car.heading);
      this.sitUp(car);
    } else if (car && this.stage === 'out') {
      this.canToggle = false;
      const k = smooth(this.time / this.length);
      const p = this.a.copy(this.seat(car)).lerp(this.to, k);
      c.carry(dt, p.x, p.y, p.z, car.heading);
      // Upright again, whatever the car's lean.
      this.standUp();
      visual.visible = k < 0.08 || k > 0.45;
      if (this.time >= this.length) {
        visual.visible = true;
        this.figure?.animator.hold(null, 0.2);
        c.setCarried(false);
        c.teleport(this.to.x, this.to.y, this.to.z, car.heading);
        this.left.push(car);
        this.car = null;
        this.stage = 'foot';
        this.lookIn = 0;
        this.tidy();
      }
    }
  }

  /** What the keys make the feet do this frame (see FEET): the throttle the car is given, 1 to -1. */
  private feet(dt: number, input: MoveInput, speed: number): number {
    const F = FEET, f = Math.max(-1, Math.min(1, input.forward));
    if (f > 0) {
      this.brakeFoot = 0;
      // Rolling backwards: the car brakes first, and that is not eased.
      if (speed < -0.6) return f;
      const fade = Math.max(F.least, Math.min(1, 1 - (speed - F.fade[0]) / (F.fade[1] - F.fade[0])));
      const want = (input.run ? 1 : F.calm * fade) * f;
      this.gas = want > this.gas ? Math.min(want, this.gas + F.press * dt) : Math.max(want, this.gas - F.release * dt);
      return this.gas;
    }
    if (f < 0) {
      this.gas = 0;
      this.brakeFoot = this.brakeFoot === 0 ? F.touch : Math.min(1, this.brakeFoot + F.squeeze * dt);
      return this.brakeFoot * f;
    }
    this.brakeFoot = 0;
    return (this.gas = Math.max(0, this.gas - F.release * dt));
  }

  private remember(car: Vehicle): void {
    const o = car.object.position;
    this.safe[0] = o.x; this.safe[1] = o.y; this.safe[2] = o.z; this.safe[3] = car.heading;
    this.safeIn = 0.5;
  }

  /** A car that has just stopped being part of the traffic: from now on it is one of the real cars standing about. */
  adopt(car: Vehicle): void {
    this.scene.add(car.object);
    this.left.push(car);
    this.tidy();
  }

  /** Takes away for good a car that was left standing. */
  discard(car: Vehicle): void {
    const i = this.left.indexOf(car);
    if (i < 0) return;
    this.left.splice(i, 1);
    car.dispose();
  }

  /** Keeps only the nearest few of the cars left behind. */
  private tidy(): void {
    if (this.left.length <= KEPT) return;
    const p = this.character.position;
    this.left.sort((a, b) => a.object.position.distanceToSquared(p) - b.object.position.distanceToSquared(p));
    // (Not one with somebody at its wheel, nor a mission's.)
    const far = this.left.splice(KEPT);
    for (const car of far) if (car.pilot || car.story) this.left.push(car); else car.dispose();
  }

  /** Moves the physics world on, with every real car driven or held by its brakes. */
  step(dt: number, input: MoveInput): void {
    const car = this.car;
    const pedals = car && !car.parked ? (this.hold ? { throttle: 0, steer: 0, handbrake: true } : { throttle: this.feet(dt, input, car.speed), steer: input.right, handbrake: input.jump }) : null;
    if (!pedals) this.gas = this.brakeFoot = 0;
    for (const other of this.left) {
      const o = other.object.position;
      // A car that has come to rest, or whose ground has been unloaded, is fixed where it stands.
      const ready = this.world.groundState(o.x, o.z) === 'ready';
      if (other.moving && ((other.rested > 1.5 && !other.pilot) || !ready)) other.setMoving(false);
      // (A car with somebody at its wheel sets off again.)
      else if (!other.moving && other.pilot && ready) other.setMoving(true);
    }
    this.physics.step(dt, (step) => {
      car?.drive(step, pedals);
      for (const other of this.left) other.drive(step, other.pilot);
    });
    car?.sync(dt);
    for (const other of this.left) if (other.moving) other.sync(dt);
  }
}

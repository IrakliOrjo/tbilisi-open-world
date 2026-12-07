// Step 1.7: the player. Movement and collision live here; what the player
// looks like is a separate "visual" that can be swapped: a model loaded from
// public/characters (figure/load.ts), or the built-in figure (mannequin.ts).
import * as THREE from 'three/webgpu';
import type { Physics } from './physics.ts';
import type { World } from './world.ts';

/** What a character model is told each frame so it can animate itself. */
export interface CharacterState {
  /** Horizontal speed, m/s. */
  speed: number;
  running: boolean;
  grounded: boolean;
  verticalSpeed: number;
}

/**
 * The plug-in point for the character you design. Anything that provides an
 * object to draw (feet at its origin, facing -z) and an update function can
 * replace the placeholder mannequin.
 */
export interface CharacterVisual {
  readonly object: THREE.Object3D;
  update(dt: number, state: CharacterState): void;
}

export interface MoveInput {
  /** -1…1, forward and right relative to the camera. */
  forward: number;
  right: number;
  run: boolean;
  jump: boolean;
}

const WALK = 1.6, RUN = 5.6, ACCEL = 14, JUMP = 4.6, GRAVITY = -14;

export class Character {
  /** Feet position. */
  readonly position = new THREE.Vector3();
  /** Facing, radians clockwise from north. */
  facing = 0;
  /** Multiplies walking and running speed: above 1 is for getting around the map quickly while checking it. */
  speedScale = 1;
  /** While set (radians clockwise from north), the character faces this way whichever way it walks, and does not run: it is aiming. */
  aimHeading: number | null = null;
  readonly state: CharacterState = { speed: 0, running: false, grounded: true, verticalSpeed: 0 };
  readonly visual: CharacterVisual;
  /** Height of the eyes above the feet, for the camera to look at. */
  readonly eyeHeight: number;
  readonly collider;
  /** Capsule centre above the feet. */
  private readonly center: number;
  private readonly body;
  private readonly controller;
  private readonly velocity = new THREE.Vector3();

  /** `body` is the upright pill shape that stands for the character in collisions, in metres. */
  constructor(physics: Physics, visual: CharacterVisual, body: { radius: number; height: number } = { radius: 0.3, height: 1.7 }) {
    this.visual = visual;
    const radius = Math.min(body.radius, body.height / 2 - 0.05);
    this.center = body.height / 2;
    this.eyeHeight = body.height * 0.91;
    const R = physics.rapier;
    this.body = physics.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
    this.collider = physics.world.createCollider(R.ColliderDesc.capsule(body.height / 2 - radius, radius), this.body);
    const c = physics.world.createCharacterController(0.03);
    c.setUp({ x: 0, y: 1, z: 0 });
    c.enableAutostep(0.4, 0.15, false);
    c.enableSnapToGround(0.4);
    c.setMaxSlopeClimbAngle((52 * Math.PI) / 180);
    c.setMinSlopeSlideAngle((58 * Math.PI) / 180);
    this.controller = c;
  }

  teleport(x: number, y: number, z: number, facing = this.facing): void {
    this.position.set(x, y, z);
    this.facing = facing;
    this.velocity.set(0, 0, 0);
    this.body.setTranslation({ x, y: y + this.center, z }, false);
    this.syncVisual();
  }

  /** Takes the character out of the physics world for good (a fighter cleared away). */
  dispose(physics: Physics): void {
    physics.world.removeCharacterController(this.controller);
    physics.world.removeRigidBody(this.body);
  }

  /** A shove (a car has run into them): this much speed, m/s, which walking then wears off. */
  push(vx: number, vz: number): void {
    this.velocity.x += vx;
    this.velocity.z += vz;
  }

  /** A carried character (one getting into a car, or sitting in it) does not walk, fall or bump into things. */
  setCarried(carried: boolean): void {
    this.collider.setEnabled(!carried);
    this.velocity.set(0, 0, 0);
  }

  /** Moves a carried character. `speed` only chooses the animation: 0 stands, more walks. */
  carry(dt: number, x: number, y: number, z: number, facing: number, speed = 0): void {
    this.position.set(x, y, z);
    this.facing = facing;
    this.body.setNextKinematicTranslation({ x, y: y + this.center, z });
    const s = this.state;
    s.speed = speed;
    s.running = false;
    s.grounded = true;
    s.verticalSpeed = 0;
    this.visual.update(dt, s);
    this.syncVisual();
  }

  /** `cameraHeading` is where the camera looks, radians clockwise from north. */
  update(dt: number, input: MoveInput, cameraHeading: number, world: World): void {
    const p = this.position, v = this.velocity;
    // Wanted horizontal velocity, relative to the camera.
    const sin = Math.sin(cameraHeading), cos = Math.cos(cameraHeading);
    let wx = sin * input.forward + cos * input.right, wz = -cos * input.forward + sin * input.right;
    const wl = Math.hypot(wx, wz);
    const moving = wl > 0.01;
    const run = input.run && this.aimHeading === null;
    const top = (run ? RUN : WALK) * this.speedScale;
    if (moving) { wx = (wx / wl) * top; wz = (wz / wl) * top; } else { wx = wz = 0; }
    const blend = Math.min(1, (ACCEL * this.speedScale * dt) / Math.max(1, top));
    v.x += (wx - v.x) * blend;
    v.z += (wz - v.z) * blend;

    const ground = world.groundState(p.x, p.z);
    let grounded = this.state.grounded;
    if (ground === 'ready') {
      v.y += GRAVITY * dt;
      if (grounded && input.jump) v.y = JUMP;
      this.controller.computeColliderMovement(this.collider, { x: v.x * dt, y: v.y * dt, z: v.z * dt });
      const m = this.controller.computedMovement();
      grounded = this.controller.computedGrounded();
      if (grounded && v.y < 0) v.y = 0;
      // Resting on an edge without counting as grounded: do not let the fall speed build up.
      else if (v.y < 0 && m.y > v.y * dt * 0.5) v.y = Math.max(v.y, -2);
      p.x += m.x;
      p.y += m.y;
      p.z += m.z;
      // Fell through a gap: put the player back on the ground.
      const floor = world.heightAt(p.x, p.z);
      if (p.y < floor - 6) { p.y = floor + 1.5; v.y = 0; }
    } else if (ground === 'none') {
      // Beyond the detailed area there is no collision: glide over the coarse terrain.
      p.x += v.x * dt;
      p.z += v.z * dt;
      p.y = world.heightAt(p.x, p.z);
      v.y = 0;
      grounded = true;
    } else {
      // The ground here is still loading: wait in place.
      v.set(0, 0, 0);
    }
    this.body.setNextKinematicTranslation({ x: p.x, y: p.y + this.center, z: p.z });

    if (this.aimHeading !== null) {
      const d = this.aimHeading - this.facing;
      this.facing += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, 20 * dt);
    } else if (moving && ground !== 'pending') {
      const want = Math.atan2(wx, -wz);
      let d = want - this.facing;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.facing += d * Math.min(1, 12 * dt);
    }
    const s = this.state;
    s.speed = Math.hypot(v.x, v.z);
    s.running = run && moving;
    s.grounded = grounded;
    s.verticalSpeed = v.y;
    this.visual.update(dt, s);
    this.syncVisual();
  }

  private syncVisual(): void {
    this.visual.object.position.copy(this.position);
    this.visual.object.rotation.y = -this.facing;
  }
}

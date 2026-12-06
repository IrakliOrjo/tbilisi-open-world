// Third-person camera: orbits the character with the mouse and pulls in when
// something is in the way.
import * as THREE from 'three/webgpu';
import type { Collider, Physics } from './physics.ts';

export class FollowCamera {
  readonly camera: THREE.PerspectiveCamera;
  /** Where the camera looks, radians clockwise from north. */
  heading = 0;
  /** How far the camera sits above the character's eye line, radians. */
  tilt = 0.2;
  distance = 4.6;
  /** Height above the character's feet that the camera looks at. */
  eye = 1.55;
  /** Set while the player aims: the camera comes in close over the right shoulder. */
  aiming = false;
  /** How far the camera has moved to the aiming view, 0–1. */
  aim = 0;
  private current = 4.6;
  private readonly target = new THREE.Vector3();
  /** Seconds since the player last turned the camera by hand. */
  private untouched = 10;
  private eyeNow = 1.55;
  /** What is left of the jump when the camera changes what it follows; it fades away. */
  private readonly offset = new THREE.Vector3();
  private readonly last = new THREE.Vector3();
  private handover = false;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
  }

  rotate(dx: number, dy: number): void {
    if (dx !== 0 || dy !== 0) this.untouched = 0;
    this.heading += dx;
    this.tilt = Math.min(1.35, Math.max(-0.5, this.tilt + dy));
  }

  zoom(factor: number): void {
    this.distance = Math.min(14, Math.max(1.8, this.distance * factor));
  }

  /** Call when the camera is about to follow something else (from the character to a car and back): it glides over. */
  handOver(): void {
    this.handover = true;
  }

  /**
   * The chase camera: swings round behind a car going in `heading` once the
   * player has left the mouse alone for a moment. Standing still, it stays
   * where it was put.
   */
  trail(dt: number, heading: number, speed: number): void {
    if (this.untouched < 1.4 || Math.abs(speed) < 1.5) return;
    const d = Math.atan2(Math.sin(heading - this.heading), Math.cos(heading - this.heading));
    // Quicker the faster the car goes, so the road ahead is always in view.
    this.heading += d * Math.min(1, (1.6 + Math.abs(speed) * 0.12) * dt);
    this.tilt += (0.24 - this.tilt) * Math.min(1, 1.2 * dt);
  }

  /** `throughProps`: only the ground and buildings pull the camera in, not every lamp post it passes (for driving). */
  update(dt: number, feet: THREE.Vector3, physics: Physics, exclude: Collider, floorAt: (x: number, z: number) => number, throughProps = false): void {
    this.untouched += dt;
    this.eyeNow += (this.eye - this.eyeNow) * Math.min(1, 6 * dt);
    this.aim += ((this.aiming ? 1 : 0) - this.aim) * Math.min(1, 12 * dt);
    const side = 0.6 * this.aim;
    this.target.set(feet.x + Math.cos(this.heading) * side, feet.y + this.eyeNow + 0.08 * this.aim, feet.z + Math.sin(this.heading) * side);
    if (this.handover) {
      this.offset.add(this.last).sub(this.target);
      this.handover = false;
    }
    this.last.copy(this.target);
    this.offset.multiplyScalar(Math.exp(-6 * dt));
    this.target.add(this.offset);
    const ch = Math.cos(this.heading), sh = Math.sin(this.heading), ct = Math.cos(this.tilt), st = Math.sin(this.tilt);
    // Direction from the target back to the camera.
    const dx = -sh * ct, dy = st, dz = ch * ct;
    const distance = this.distance + (Math.min(this.distance, 2) - this.distance) * this.aim;
    const hit = physics.raycast(this.target.x, this.target.y, this.target.z, dx, dy, dz, distance + 0.3, exclude, throughProps);
    const allowed = hit === null ? distance : Math.max(0.5, hit - 0.3);
    // Pull in at once, ease back out.
    this.current = allowed < this.current ? allowed : this.current + (allowed - this.current) * Math.min(1, 4 * dt);
    const c = this.camera.position;
    c.set(this.target.x + dx * this.current, this.target.y + dy * this.current, this.target.z + dz * this.current);
    c.y = Math.max(c.y, floorAt(c.x, c.z) + 0.25);
    this.camera.lookAt(this.target);
  }

  /** How far the camera sits from what it looks at just now. */
  get reach(): number {
    return this.current;
  }
}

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
  private current = 4.6;
  private readonly target = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
  }

  rotate(dx: number, dy: number): void {
    this.heading += dx;
    this.tilt = Math.min(1.35, Math.max(-0.5, this.tilt + dy));
  }

  zoom(factor: number): void {
    this.distance = Math.min(14, Math.max(1.8, this.distance * factor));
  }

  update(dt: number, feet: THREE.Vector3, physics: Physics, exclude: Collider, floorAt: (x: number, z: number) => number): void {
    this.target.set(feet.x, feet.y + this.eye, feet.z);
    const ch = Math.cos(this.heading), sh = Math.sin(this.heading), ct = Math.cos(this.tilt), st = Math.sin(this.tilt);
    // Direction from the target back to the camera.
    const dx = -sh * ct, dy = st, dz = ch * ct;
    const hit = physics.raycast(this.target.x, this.target.y, this.target.z, dx, dy, dz, this.distance + 0.3, exclude);
    const allowed = hit === null ? this.distance : Math.max(0.5, hit - 0.3);
    // Pull in at once, ease back out.
    this.current = allowed < this.current ? allowed : this.current + (allowed - this.current) * Math.min(1, 4 * dt);
    const c = this.camera.position;
    c.set(this.target.x + dx * this.current, this.target.y + dy * this.current, this.target.z + dz * this.current);
    c.y = Math.max(c.y, floorAt(c.x, c.z) + 0.25);
    this.camera.lookAt(this.target);
  }
}

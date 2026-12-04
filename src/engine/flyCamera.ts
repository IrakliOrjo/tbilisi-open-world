// Free-fly camera for inspecting the world, with an optional walk mode that
// keeps the eye 1.7 m above the ground.
import type * as THREE_NS from 'three';

export interface FlyCameraOptions {
  /** Ground height at a position in 3D space (x, z). */
  ground(x: number, z: number): number;
  domElement: HTMLElement;
}

const EYE = 1.7;

export class FlyCamera {
  readonly camera: THREE_NS.PerspectiveCamera;
  /** Compass heading in degrees: 0 = north, 90 = east. */
  heading = 0;
  /** Degrees above (+) or below (-) the horizon. */
  pitch = 0;
  walk = false;
  /** Base flying speed, metres per second. */
  speed = 60;
  private keys = new Set<string>();
  private opts: FlyCameraOptions;

  constructor(camera: THREE_NS.PerspectiveCamera, opts: FlyCameraOptions) {
    this.camera = camera;
    this.opts = opts;
    const el = opts.domElement;
    el.addEventListener('click', () => {
      if (document.pointerLockElement !== el) void el.requestPointerLock();
    });
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== el) return;
      this.heading = (this.heading + e.movementX * 0.12 + 360) % 360;
      this.pitch = Math.max(-89, Math.min(89, this.pitch - e.movementY * 0.12));
    });
    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.speed = Math.max(5, Math.min(600, this.speed * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    }, { passive: false });
  }

  get locked(): boolean {
    return document.pointerLockElement === this.opts.domElement;
  }

  /** Moves the camera to map coordinates (x east, y north), `height` metres above the ground. */
  place(x: number, y: number, height: number, heading: number, pitch: number): void {
    this.camera.position.set(x, this.opts.ground(x, -y) + height, -y);
    this.heading = heading;
    this.pitch = pitch;
    this.apply();
  }

  update(dt: number): void {
    const k = this.keys;
    const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const r = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const u = (k.has('KeyE') || k.has('Space') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
    const fast = k.has('ShiftLeft') || k.has('ShiftRight');
    const h = (this.heading * Math.PI) / 180, p = (this.pitch * Math.PI) / 180;
    const pos = this.camera.position;
    if (this.walk) {
      const v = (fast ? 7 : 1.6) * dt * 3; // brisk: 4.8 m/s walking, 21 m/s with Shift, for covering ground while checking
      pos.x += (Math.sin(h) * f + Math.cos(h) * r) * v;
      pos.z += (-Math.cos(h) * f + Math.sin(h) * r) * v;
      pos.y = this.opts.ground(pos.x, pos.z) + EYE;
    } else {
      const v = this.speed * (fast ? 4 : 1) * dt;
      pos.x += (Math.sin(h) * Math.cos(p) * f + Math.cos(h) * r) * v;
      pos.z += (-Math.cos(h) * Math.cos(p) * f + Math.sin(h) * r) * v;
      pos.y += (Math.sin(p) * f + u) * v;
      pos.y = Math.max(pos.y, this.opts.ground(pos.x, pos.z) + EYE);
    }
    this.apply();
  }

  private apply(): void {
    const h = (this.heading * Math.PI) / 180, p = (this.pitch * Math.PI) / 180;
    const pos = this.camera.position;
    this.camera.lookAt(pos.x + Math.sin(h) * Math.cos(p), pos.y + Math.sin(p), pos.z - Math.cos(h) * Math.cos(p));
  }
}

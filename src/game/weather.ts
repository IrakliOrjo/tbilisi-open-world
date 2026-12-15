// Step S4.3: rain. On some days it rains for a few hours: more people want a taxi (demand.ts) and the road is
// slippery (the taxi's tyres hold less: vehicle.ts `wet`). This file is what is seen and heard of it, kept plain:
// streaks falling round the camera, a grey sky (atmosphere.ts `overcast`) and the hiss of it. Wet roads that
// shine are step L.4, not this.
import * as THREE from 'three/webgpu';
import type { Loop, Sound } from './sound.ts';

/** The streaks: how many, the box round the camera they fall in (m across, m high), how fast they fall and how far they lean (m/s), and how long one is (s of falling). */
const DROPS = { count: 1500, across: 44, high: 26, fall: 24, lean: 3, length: 0.035 };
/** Seconds for the rain to come on in full, and to stop. */
const EASE = 25;
/**
 * How much of its dry grip a tyre keeps on a wet road. The game's tyres hold far more than the brakes ask of them, so
 * it takes this little before the road is felt: measured on 2026-12-14, the taxi stops from 50 km/h in about 12 m
 * dry, and the same down to 0.5; at 0.4 it takes about 17 m.
 */
export const WET_GRIP = 0.42;

export class Rain {
  /** How hard it rains, 0 to 1: it comes on and stops over some seconds. */
  amount = 0;
  private readonly lines: THREE.LineSegments;
  private readonly spots: Float32Array;
  private readonly at: THREE.BufferAttribute;
  private readonly material: THREE.LineBasicMaterial;
  private readonly sound: Sound | null;
  private loop: Loop | null = null;

  constructor(scene: THREE.Scene, sound: Sound | null = null) {
    this.sound = sound;
    const n = DROPS.count;
    // Where each drop is, in the box (0 to 1 each way); the picture is two points a drop.
    this.spots = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) this.spots[i] = Math.random();
    this.at = new THREE.BufferAttribute(new Float32Array(n * 6), 3);
    this.at.setUsage(THREE.DynamicDrawUsage);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this.at);
    this.material = new THREE.LineBasicMaterial({ color: 0xb9c8d6, transparent: true, opacity: 0, depthWrite: false, fog: false });
    this.lines = new THREE.LineSegments(geometry, this.material);
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    this.lines.renderOrder = 5;
    scene.add(this.lines);
  }

  /** Call every frame. `inCar`: heard from inside a car, duller. */
  update(dt: number, raining: boolean, camera: THREE.Camera, inCar: boolean): void {
    const step = dt / EASE;
    this.amount = raining ? Math.min(1, this.amount + step) : Math.max(0, this.amount - step);
    const on = this.amount > 0.001;
    if (this.lines.visible !== on) this.lines.visible = on;
    if (on && !this.loop) this.loop = this.sound?.loop('rain', { volume: 0 }) ?? null;
    this.loop?.set({ volume: this.amount * (inCar ? 0.6 : 1) });
    if (!on) return;
    this.material.opacity = 0.34 * this.amount;
    const S = this.spots, P = this.at.array as Float32Array, D = DROPS, c = camera.position;
    const fall = (D.fall * dt) / D.high, lean = (D.lean * dt) / D.across, tail = D.fall * D.length, tailX = D.lean * D.length;
    for (let i = 0, n = D.count; i < n; i++) {
      const k = i * 3;
      let x = S[k] + lean, y = S[k + 1] - fall * (0.85 + 0.3 * S[k + 2]);
      if (y < 0) { y += 1; x = Math.random(); S[k + 2] = Math.random(); }
      if (x > 1) x -= 1;
      S[k] = x; S[k + 1] = y;
      // The box goes with the camera: each drop keeps its place in the world as the camera moves, wrapped at the box's sides.
      const wx = c.x + (((x * D.across - c.x) % D.across) + D.across) % D.across - D.across / 2;
      const wz = c.z + (((S[k + 2] * D.across - c.z) % D.across) + D.across) % D.across - D.across / 2;
      const wy = c.y + y * D.high - D.high * 0.4;
      const j = i * 6;
      P[j] = wx; P[j + 1] = wy; P[j + 2] = wz;
      P[j + 3] = wx - tailX; P[j + 4] = wy + tail; P[j + 5] = wz;
    }
    this.at.needsUpdate = true;
  }
}

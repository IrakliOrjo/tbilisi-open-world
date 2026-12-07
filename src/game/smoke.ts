// Step 11.4: smoke from a worn engine. Pale wisps once a car is past its best, thick grey once it is worn out,
// black once the engine has died. A few dozen soft puffs drawn together, each turned to face the camera.
import * as THREE from 'three/webgpu';
import { instancedBufferAttribute, texture, uv } from 'three/tsl';
import { SMOKING, WORN } from './vehicle.ts';
import type { Vehicle } from './vehicle.ts';

const PUFFS = 120;
/** Only cars nearer than this smoke (metres). */
const RANGE = 120;

interface Puff { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; shade: number }

/** A soft round puff, densest in the middle. */
function puffPicture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class Smoke {
  private readonly mesh: THREE.InstancedMesh;
  private readonly fade: THREE.InstancedBufferAttribute;
  private readonly puffs: Puff[] = [];
  /** Puffs owed to each car, carried over between frames. */
  private readonly owed = new WeakMap<Vehicle, number>();
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly colour = new THREE.Color();

  constructor(scene: THREE.Scene) {
    const geometry = new THREE.PlaneGeometry(1, 1);
    this.fade = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS), 1);
    this.fade.setUsage(THREE.DynamicDrawUsage);
    const material = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0, transparent: true, depthWrite: false });
    material.opacityNode = texture(puffPicture(), uv()).a.mul(instancedBufferAttribute(this.fade));
    this.mesh = new THREE.InstancedMesh(geometry, material, PUFFS);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 3), 3);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    scene.add(this.mesh);
  }

  /** How many puffs there are now: for the checks. */
  get count(): number {
    return this.puffs.length;
  }

  /** Each frame, with the real cars there are and the camera. */
  update(dt: number, cars: readonly Vehicle[], camera: THREE.Camera): void {
    for (const car of cars) {
      if (car.condition >= SMOKING || car.object.position.distanceTo(camera.position) > RANGE) continue;
      // Puffs a second: a thin trail, then thicker, then a black column.
      const rate = car.dead ? 16 : car.condition < WORN ? 10 : 4;
      let owed = (this.owed.get(car) ?? Math.random()) + rate * dt;
      for (; owed >= 1; owed--) this.emit(car);
      this.owed.set(car, owed);
    }
    let n = 0;
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const f = this.puffs[i];
      f.age += dt;
      if (f.age >= f.life) { this.puffs.splice(i, 1); continue; }
      // Rising, slowing, spreading.
      const drag = Math.exp(-1.4 * dt);
      f.vx *= drag; f.vz *= drag; f.vy = f.vy * drag + 0.6 * dt;
      f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
    }
    for (const f of this.puffs) {
      const k = f.age / f.life, size = f.size * (0.35 + 1.4 * k);
      this.m.compose(this.p.set(f.x, f.y, f.z), camera.quaternion, this.s.set(size, size, 1));
      this.mesh.setMatrixAt(n, this.m);
      this.mesh.setColorAt(n, this.colour.setScalar(f.shade));
      // In quickly, out slowly.
      this.fade.setX(n, Math.min(1, k * 6) * (1 - k) * 0.75);
      n++;
    }
    this.mesh.count = n;
    if (n) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor!.needsUpdate = true;
      this.fade.needsUpdate = true;
    }
  }

  private emit(car: Vehicle): void {
    if (this.puffs.length >= PUFFS) this.puffs.shift();
    const s = car.shape;
    // From under the bonnet, a little behind the nose.
    const at = car.object.localToWorld(this.p.set((Math.random() - 0.5) * s.halfWidth, s.height * 0.62, -s.halfLength + 0.55 + Math.random() * 0.4));
    const v = car.body.linvel(), dead = car.dead, worn = car.condition < WORN;
    this.puffs.push({
      x: at.x, y: at.y, z: at.z,
      // A moving car leaves its smoke behind: the puff keeps only a little of the car's speed.
      vx: v.x * 0.25 + (Math.random() - 0.5) * 0.4, vy: 0.5 + Math.random() * 0.5, vz: v.z * 0.25 + (Math.random() - 0.5) * 0.4,
      age: 0, life: dead ? 3.2 : worn ? 2.4 : 1.6,
      size: dead ? 1.3 : worn ? 1.0 : 0.7,
      shade: dead ? 0.06 : worn ? 0.28 : 0.85,
    });
  }
}

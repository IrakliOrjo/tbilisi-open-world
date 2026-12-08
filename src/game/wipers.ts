// Step 15.2: windscreen wipers that start by themselves (a mission's fault:
// the Poti car). Two dark blades lying on the windscreen of one real car,
// which now and then sweep a few times for no reason. Where the windscreen is
// comes from the car's glass (glass.ts): the front edge of its glasshouse seen
// from the side.
import * as THREE from 'three/webgpu';
import type { Vehicle } from './vehicle.ts';

/** One sweep there and back, seconds; how far a blade turns, radians. */
const SWEEP = 1.15, ARC = 1.5;
const MATERIAL = new THREE.MeshStandardMaterial({ color: '#0c0c0d', roughness: 0.6 });

export class Wipers {
  private readonly blades: THREE.Object3D[] = [];
  private readonly group = new THREE.Group();
  /** Seconds until they next start, and sweeps still to make. */
  private rest = 4 + Math.random() * 4;
  private sweeps = 0;
  private phase = 0;
  /** How many times they have started by themselves: for the checks. */
  starts = 0;

  constructor(car: Vehicle) {
    const g = car.shape.glass, o = g.outline;
    // The windscreen seen from the side: from the frontmost point of the glasshouse up to its neighbour.
    let b = 0;
    for (let i = 1; i < o.length; i++) if (o[i][0] < o[b][0]) b = i;
    const next = o[(b + 1) % o.length], prev = o[(b + o.length - 1) % o.length], top = next[1] > prev[1] ? next : prev;
    const [z0, y0] = o[b], uy = top[1] - y0, uz = top[0] - z0, len = Math.hypot(uy, uz);
    const x = new THREE.Vector3(1, 0, 0), up = new THREE.Vector3(0, uy / len, uz / len), inward = new THREE.Vector3().crossVectors(x, up);
    this.group.setRotationFromMatrix(new THREE.Matrix4().makeBasis(x, up, inward));
    // A little up the glass from its foot, and just proud of it.
    this.group.position.set(0, y0, z0).addScaledVector(up, 0.06).addScaledVector(inward, -0.035);
    // Each blade rests pointing to the car's right and stays on the glass: the driver's from the left edge to the middle, the other from the middle on.
    const blade = Math.min(len * 0.82, g.half * 0.8);
    for (const at of [-g.half * 0.85, -g.half * 0.05]) {
      const pivot = new THREE.Group();
      pivot.position.x = at;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(blade, 0.028, 0.022), MATERIAL);
      arm.position.x = blade / 2;
      pivot.add(arm);
      pivot.rotation.z = 0.06;
      this.group.add(pivot);
      this.blades.push(pivot);
    }
    car.object.add(this.group);
  }

  /** Each frame. */
  update(dt: number): void {
    if (this.sweeps <= 0) {
      if ((this.rest -= dt) > 0) return;
      this.sweeps = 2 + Math.floor(Math.random() * 4);
      this.phase = 0;
      this.starts++;
    }
    this.phase += dt / SWEEP;
    if (this.phase >= 1) {
      this.phase = 0;
      if (--this.sweeps <= 0) this.rest = 7 + Math.random() * 12;
    }
    const a = 0.06 + ARC * 0.5 * (1 - Math.cos(this.phase * Math.PI * 2));
    for (const b of this.blades) b.rotation.z = a;
  }

  remove(): void {
    this.group.removeFromParent();
    for (const b of this.blades) (b.children[0] as THREE.Mesh).geometry.dispose();
  }
}

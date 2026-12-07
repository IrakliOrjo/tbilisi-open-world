// Step 8.5: what a bullet leaves on a person. A small dark red mark where it
// struck, which stays on that spot of the body whatever the body does, and a
// stain that spreads on the ground under someone who has fallen. Nothing more
// than that is shown.
import * as THREE from 'three/webgpu';
import type { Crowd } from './crowd.ts';
import { DOWN } from './peopleSim.ts';
import type { Walker } from './peopleSim.ts';
import type { Physics } from './physics.ts';

const MARKS = 96, STAINS = 24;
/** A stain starts this long after the fall, takes this long to spread, and ends this wide (radius, metres). */
export const STAIN_AFTER = 1.6;
const STAIN_SPREAD = 9, STAIN_WIDE = 0.42;
/** Marks and stains are drawn on people nearer than this. */
export const RANGE = 70;

/** The two kinds of thing drawn, as many of each as `marks` and `stains` (step 12.6: the fighters have their own). */
export function bloodMeshes(scene: THREE.Scene, marks: number, stains: number): { marks: THREE.InstancedMesh; stains: THREE.InstancedMesh } {
  const flat = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 };
  const made = {
    marks: new THREE.InstancedMesh(new THREE.CircleGeometry(1, 10), new THREE.MeshBasicMaterial({ color: 0x3a0606, opacity: 0.92, side: THREE.DoubleSide, ...flat }), marks),
    stains: new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20), new THREE.MeshBasicMaterial({ color: 0x2e0505, opacity: 0.8, ...flat }), stains),
  };
  for (const mesh of [made.marks, made.stains]) {
    mesh.count = 0;
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  return made;
}

/** How wide a stain is (radius, metres) `since` seconds after the fall, for someone of stain size `size`. */
export function stainRadius(since: number, size: number): number {
  return STAIN_WIDE * size * Math.sqrt(Math.min(1, Math.max(0, since - STAIN_AFTER) / STAIN_SPREAD));
}

/** The size of the `i`th mark on person `id`. */
export function markSize(id: number, i: number): number {
  return 0.022 + ((id * 7 + i * 3) % 5) * 0.003;
}

export class Blood {
  private readonly marks: THREE.InstancedMesh;
  private readonly stains: THREE.InstancedMesh;
  private readonly physics: Physics;
  /** Where the stain of each fallen person lies, once found. */
  private readonly lying = new WeakMap<Walker, { at: THREE.Vector3; turn: THREE.Quaternion; size: number } | null>();
  private readonly at = new THREE.Vector3();
  private readonly facing = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private static readonly OUT = new THREE.Vector3(0, 0, 1);

  constructor(scene: THREE.Scene, physics: Physics) {
    this.physics = physics;
    ({ marks: this.marks, stains: this.stains } = bloodMeshes(scene, MARKS, STAINS));
  }

  /** Each frame: puts the marks and stains where the people who carry them are now. (px, pz) is the player. */
  update(walkers: readonly Walker[], crowd: Crowd, time: number, px: number, pz: number): void {
    let marks = 0, stains = 0;
    for (const w of walkers) {
      // (Someone a car has knocked down for good carries no marks, but the stain spreads under them all the same.)
      if ((w.wounds.length === 0 && w.state !== DOWN) || Math.abs(w.x - px) > RANGE || Math.abs(-w.y - pz) > RANGE) continue;
      for (let i = 0; i * 7 < w.wounds.length && marks < MARKS; i++) {
        crowd.woundAt(w, time, i, this.at, this.facing);
        this.at.addScaledVector(this.facing, 0.012);
        const size = markSize(w.id, i);
        this.marks.setMatrixAt(marks++, this.m.compose(this.at, this.q.setFromUnitVectors(Blood.OUT, this.facing), this.s.set(size, size, size)));
      }
      if (w.state !== DOWN || w.since < STAIN_AFTER || stains >= STAINS) continue;
      let lying = this.lying.get(w);
      if (lying === undefined) {
        // Under the middle of the body, lying the way the ground does there.
        crowd.hipsAt(w, time, this.at);
        const hit = this.physics.raycastHit(this.at.x, this.at.y + 0.8, this.at.z, 0, -1, 0, 3);
        lying = hit && hit.normal.y > 0.5
          ? { at: new THREE.Vector3(this.at.x, this.at.y + 0.8 - hit.distance + 0.012, this.at.z), turn: new THREE.Quaternion().setFromUnitVectors(Blood.OUT, this.facing.set(hit.normal.x, hit.normal.y, hit.normal.z)), size: 0.8 + ((w.id * 13) % 7) * 0.06 }
          : null;
        this.lying.set(w, lying);
      }
      if (!lying) continue;
      const r = stainRadius(w.since, lying.size);
      this.stains.setMatrixAt(stains++, this.m.compose(lying.at, lying.turn, this.s.set(r, r * 0.86, r)));
    }
    this.marks.count = marks;
    this.stains.count = stains;
    this.marks.instanceMatrix.needsUpdate = this.stains.instanceMatrix.needsUpdate = true;
  }
}

// Physics world (Rapier). Static geometry is added as triangle meshes; the
// character is a capsule moved by Rapier's kinematic character controller.
import RAPIER from '@dimforge/rapier3d-compat';

export type Collider = RAPIER.Collider;

export class Physics {
  readonly world: RAPIER.World;
  readonly rapier = RAPIER;

  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  }

  static async create(): Promise<Physics> {
    await RAPIER.init();
    return new Physics();
  }

  /** Adds a fixed triangle mesh. Positions are world-space [x, y, z, …]. */
  addTrimesh(positions: Float32Array, indices: Uint32Array): Collider | null {
    if (indices.length < 3) return null;
    return this.world.createCollider(RAPIER.ColliderDesc.trimesh(positions, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES));
  }

  remove(collider: Collider): void {
    this.world.removeCollider(collider, false);
  }

  /** Distance to the first thing hit along a ray, or null. */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, exclude?: Collider): number | null {
    const hit = this.world.castRay(new RAPIER.Ray({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz }), max, true, undefined, undefined, exclude);
    return hit ? hit.timeOfImpact : null;
  }

  step(dt: number): void {
    this.world.timestep = dt;
    this.world.step();
  }
}

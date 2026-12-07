// Physics world (Rapier). Static geometry is added as triangle meshes; the
// character is a capsule moved by Rapier's kinematic character controller.
import RAPIER from '@dimforge/rapier3d-compat';

export type Collider = RAPIER.Collider;

export class Physics {
  readonly world: RAPIER.World;
  readonly rapier = RAPIER;
  /**
   * Colliders that rays pass through: the people who fight (step 12.1) are solid to walk into, but a bullet is
   * stopped by their bodies as drawn, not by the plain capsule round them, and the camera does not bump into them.
   */
  readonly ghosts = new Set<number>();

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

  /** A fixed upright post standing on (x, y, z): tree trunks and lamp posts. */
  addPost(x: number, y: number, z: number, height: number, radius: number): Collider {
    return this.world.createCollider(RAPIER.ColliderDesc.cylinder(height / 2, radius).setTranslation(x, y + height / 2, z));
  }

  /** A fixed box centred on (x, y, z) and turned about the vertical axis. Before turning, hx runs east and hz south. */
  addBox(x: number, y: number, z: number, hx: number, hy: number, hz: number, turn: number): Collider {
    return this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z)
      .setRotation({ x: 0, y: Math.sin(turn / 2), z: 0, w: Math.cos(turn / 2) }));
  }

  remove(collider: Collider): void {
    this.world.removeCollider(collider, false);
  }

  /**
   * Distance to the first thing hit along a ray, or null. With `groundOnly`
   * only the ground and buildings count, not posts, trunks, cars or furniture.
   */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, exclude?: Collider, groundOnly = false): number | null {
    const ghosts = this.ghosts;
    const hit = this.world.castRay(new RAPIER.Ray({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz }), max, true, undefined, undefined, exclude, undefined,
      groundOnly ? (c) => c.shape.type === RAPIER.ShapeType.TriMesh : ghosts.size ? (c) => !ghosts.has(c.handle) : undefined);
    return hit ? hit.timeOfImpact : null;
  }

  /** Like raycast, and also tells what was hit and which way its surface faces there. */
  raycastHit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, exclude?: Collider, only?: (collider: Collider) => boolean): { distance: number; normal: { x: number; y: number; z: number }; collider: Collider } | null {
    const ghosts = this.ghosts;
    const pass = ghosts.size ? (c: Collider): boolean => !ghosts.has(c.handle) && (!only || only(c)) : only;
    const hit = this.world.castRayAndGetNormal(new RAPIER.Ray({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz }), max, true, undefined, undefined, exclude, undefined, pass);
    return hit ? { distance: hit.timeOfImpact, normal: hit.normal, collider: hit.collider } : null;
  }

  /**
   * Moves the world on by `dt`. Long frames are cut into steps of at most a
   * sixtieth of a second, because cars on springs misbehave with long steps;
   * `before` is called ahead of each step with its length.
   */
  step(dt: number, before?: (step: number) => void): void {
    const n = Math.max(1, Math.ceil(dt * 60 - 0.05)), step = dt / n;
    for (let i = 0; i < n; i++) {
      before?.(step);
      this.world.timestep = step;
      this.world.step();
    }
  }
}

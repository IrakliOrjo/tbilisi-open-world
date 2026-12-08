// Tako (story tab, the cast): 27, runs the garage where cars are repaired and
// resprayed. Her model was made with Meshy (public/characters/tako). She
// stands beside the mark in her yard and turns to look at the player when he
// comes near, and back at the mark when he goes. She is not solid and nobody
// can hurt her yet.
import type * as THREE from 'three/webgpu';
import { loadFigure } from './figure/load.ts';
import type { Figure } from './figure/load.ts';
import type { CharacterState } from './character.ts';
import type { Physics } from './physics.ts';
import { storyPlace } from './spots.ts';
import type { World } from './world.ts';

/** Where she stands, map metres from the garage's mark (x east, y north), clear of a car driven onto it. */
export const TAKO_FROM_MARK = { x: 0, y: -3.6 };
/** She looks at the player from this close, metres. */
const LOOKS = 14;

export class Tako {
  readonly figure: Figure;
  readonly object: THREE.Object3D;
  /** Who made the model, for the credits line. */
  readonly credit: string;
  /** Where she stands, map metres, and the mark she looks at when nobody is near. */
  readonly x: number;
  readonly y: number;
  private readonly mark: { x: number; y: number };
  /** Radians clockwise from north. */
  facing: number;
  private ground: number | null = null;
  private groundAgain = 0;
  private readonly state: CharacterState = { speed: 0, running: false, grounded: true, verticalSpeed: 0 };
  private readonly world: World;
  private readonly physics: Physics;

  private constructor(figure: Figure, credit: string, world: World, physics: Physics) {
    this.figure = figure;
    this.object = figure.object;
    this.credit = credit;
    this.world = world;
    this.physics = physics;
    const mark = storyPlace('tako');
    this.mark = { x: mark.x, y: mark.y };
    this.x = mark.x + TAKO_FROM_MARK.x;
    this.y = mark.y + TAKO_FROM_MARK.y;
    this.facing = Math.atan2(this.mark.x - this.x, this.mark.y - this.y);
  }

  static async load(world: World, physics: Physics): Promise<Tako> {
    const [figure, credit] = await Promise.all([
      loadFigure('tako'),
      fetch('/characters/tako/character.json').then((r) => r.json() as Promise<{ credit?: string }>).then((c) => c.credit ?? '', () => ''),
    ]);
    return new Tako(figure, credit, world, physics);
  }

  /** Each frame; the player at (px, game z pz). */
  update(dt: number, px: number, pz: number): void {
    // The ground under her: what the physics finds (a kerb, a yard's paving) once the tile is in, else the terrain.
    this.groundAgain -= dt;
    if (this.groundAgain <= 0) {
      this.groundAgain = 1;
      const top = this.world.heightAt(this.x, -this.y) + 3, hit = this.physics.raycast(this.x, top, -this.y, 0, -1, 0, 8, undefined, true);
      this.ground = hit === null ? null : top - hit;
    }
    const near = Math.hypot(px - this.x, -pz - this.y) < LOOKS;
    const want = near ? Math.atan2(px - this.x, -pz - this.y) : Math.atan2(this.mark.x - this.x, this.mark.y - this.y);
    const turn = Math.atan2(Math.sin(want - this.facing), Math.cos(want - this.facing));
    this.facing += turn * Math.min(1, 2.5 * dt);
    this.figure.update(dt, this.state);
    this.object.position.set(this.x, this.ground ?? this.world.heightAt(this.x, -this.y), -this.y);
    this.object.rotation.y = -this.facing;
  }
}

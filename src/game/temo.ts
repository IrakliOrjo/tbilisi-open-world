// Temo dzia (Uncle Temur, story tab, the cast): 68, who sits on his bench in
// the courtyard and rules the yard from it. His model was made with Meshy
// (public/characters/temo). The bench is built here, a plain park bench of
// wooden slats on iron legs, solid, just behind the spot where the player
// rests and saves; Temo sits on one half of it, facing that spot, in the
// seated pose borrowed from the stand-in (its "sitting down" held at its end).
// He is not solid and nobody can hurt him yet.
import * as THREE from 'three/webgpu';
import { vec3 } from 'three/tsl';
import { loadFigure } from './figure/load.ts';
import type { Figure } from './figure/load.ts';
import type { CharacterState } from './character.ts';
import { lit } from './light.ts';
import type { Physics } from './physics.ts';
import { storyPlace } from './spots.ts';
import type { World } from './world.ts';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** The bench's middle stands this far behind the resting spot (metres, against the courtyard's heading); it faces the spot. */
const BENCH_BACK = 1.7;
/** The bench: length, seat height and depth, back height (metres). */
const LENGTH = 1.8, SEAT = 0.45, DEPTH = 0.46, BACK = 0.85;
/** Temo sits this far along the bench from its middle (to his left), leaving room beside him. */
const HIS_PLACE = 0.42;

export class Temo {
  readonly figure: Figure;
  readonly object: THREE.Object3D;
  /** Who made the model, for the credits line. */
  readonly credit: string;
  /** The bench's middle, map metres, and the way it faces (radians clockwise from north). */
  readonly x: number;
  readonly y: number;
  readonly heading: number;
  /** Set down once the ground under the bench has loaded. */
  bench: THREE.Group | null = null;
  /** Seconds he is still being settled onto the seat (the seated pose takes a few frames to blend in). */
  private settling = 0;
  private readonly state: CharacterState = { speed: 0, running: false, grounded: true, verticalSpeed: 0 };

  private readonly scene: THREE.Scene;
  private readonly world: World;
  private readonly physics: Physics;

  private constructor(figure: Figure, credit: string, scene: THREE.Scene, world: World, physics: Physics) {
    this.scene = scene;
    this.world = world;
    this.physics = physics;
    this.figure = figure;
    this.object = figure.object;
    this.credit = credit;
    const spot = storyPlace('courtyard');
    this.heading = (spot.heading * Math.PI) / 180;
    this.x = spot.x - Math.sin(this.heading) * BENCH_BACK;
    this.y = spot.y - Math.cos(this.heading) * BENCH_BACK;
    this.object.visible = false;
  }

  static async load(scene: THREE.Scene, world: World, physics: Physics): Promise<Temo> {
    const [figure, credit] = await Promise.all([
      loadFigure('temo'),
      fetch('/characters/temo/character.json').then((r) => r.json() as Promise<{ credit?: string }>).then((c) => c.credit ?? '', () => ''),
    ]);
    return new Temo(figure, credit, scene, world, physics);
  }

  /** Each frame (cheap once he is seated). */
  update(dt: number): void {
    if (!this.bench) {
      if (this.world.groundState(this.x, -this.y) !== 'ready') return;
      this.build();
    }
    this.figure.update(dt, this.state);
    if (this.settling > 0) {
      this.settling -= dt;
      this.settle();
      this.object.visible = true;
    }
  }

  private build(): void {
    const top = this.world.heightAt(this.x, -this.y) + 3;
    const hit = this.physics.raycast(this.x, top, -this.y, 0, -1, 0, 8, undefined, true);
    const ground = hit === null ? top - 3 : top - hit;
    const turn = -this.heading;
    // The bench (its front facing -z, the way it faces once turned), solid up to its back.
    this.physics.addBox(this.x, ground + BACK / 2, -this.y, LENGTH / 2, BACK / 2, DEPTH / 2, turn);
    const bench = benchModel();
    bench.position.set(this.x, ground, -this.y);
    bench.rotation.y = turn;
    this.scene.add(bench);
    this.bench = bench;

    // Temo, seated: the end of "sitting down" held; settle() then moves him so his hips rest on his half of the seat.
    const o = this.object, a = this.figure.animator;
    o.rotation.y = turn;
    o.position.set(this.x, ground, -this.y);
    a.hold('enterCar', 0.01);
    a.mixer.update(30);
    this.scene.add(o);
    this.settling = 1;
  }

  /** Moves him so his hips are on the seat, where he sits, for the pose he is in now. */
  private settle(): void {
    const o = this.object, bench = this.bench!;
    o.updateMatrixWorld(true);
    const hips = this.figure.rig.humanoid?.hips;
    // (Without a skeleton to read, the stand-in's seated hips: 0.6 m up and 0.26 m back from the feet.)
    const now = hips ? new THREE.Vector3().setFromMatrixPosition(hips.matrixWorld) : new THREE.Vector3(0, 0.6, 0.26).applyEuler(o.rotation).add(o.position);
    const want = new THREE.Vector3(-HIS_PLACE, SEAT + 0.05, 0.02).applyEuler(bench.rotation).add(bench.position);
    o.position.add(want.sub(now));
  }
}

const box = new THREE.BoxGeometry(1, 1, 1);

function paint(hex: string, roughness = 0.8, metalness = 0): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness, metalness });
  const c: Node = vec3(...new THREE.Color(hex).toArray());
  m.colorNode = c;
  return lit(m, c);
}

/** A park bench: green-painted slats on two dark iron frames, its front facing -z. */
function benchModel(): THREE.Group {
  const g = new THREE.Group();
  const part = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0): void => {
    const mesh = new THREE.Mesh(box, m);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    mesh.rotation.x = tilt;
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
  };
  const wood = paint('#3f5a3a', 0.75), iron = paint('#1d1d1f', 0.5, 0.4);
  // The seat: four slats.
  for (let i = 0; i < 4; i++) part(wood, LENGTH, 0.035, 0.095, 0, SEAT, -DEPTH / 2 + 0.06 + i * 0.112);
  // The back: three slats, leaning back a little.
  for (let i = 0; i < 3; i++) part(wood, LENGTH, 0.09, 0.03, 0, SEAT + 0.14 + i * 0.12, DEPTH / 2 - 0.02 + i * 0.025, -0.2);
  // Two iron frames: front and back legs, the rail under the seat, the post up the back.
  for (const x of [-LENGTH / 2 + 0.15, LENGTH / 2 - 0.15]) {
    part(iron, 0.05, SEAT, 0.05, x, SEAT / 2, -DEPTH / 2 + 0.05);
    part(iron, 0.05, SEAT, 0.05, x, SEAT / 2, DEPTH / 2 - 0.05);
    part(iron, 0.05, 0.05, DEPTH, x, SEAT - 0.04, 0);
    part(iron, 0.05, BACK - SEAT + 0.05, 0.05, x, SEAT + (BACK - SEAT) / 2, DEPTH / 2 + 0.01, -0.2);
  }
  return g;
}

// Phase 3: everything that stands in the streets. Trees and lamps are known
// for the whole district from the start; parked cars, sign boards and the
// boxes you bump into arrive with each tile of ground.
import * as THREE from 'three/webgpu';
import { Cars, CAR_SIZE } from './cars.ts';
import type { ParkedCar } from './cars.ts';
import { viewer } from './instancing.ts';
import { Lamps } from './lamps.ts';
import { LampField } from './light.ts';
import type { Collider, Physics } from './physics.ts';
import { PLATE, disposeBoards, makeBoards } from './signs.ts';
import { disposePaint, makePaint } from './paint.ts';
import { Trees, trunkRadius } from './trees.ts';
import { loadKinds } from './vehicles.ts';
import type { VehicleKind } from './vehicles.ts';
import type { Manifest, TileProps } from './types.ts';

export class StreetLife {
  readonly trees: Trees;
  readonly lamps: Lamps;
  readonly cars: Cars;
  private readonly field: LampField;
  private readonly scene: THREE.Scene;
  private readonly physics: Physics;
  private readonly anisotropy: number;
  private readonly boards = new Map<string, THREE.Mesh>();
  private readonly paint = new Map<string, THREE.Mesh>();
  /** The box you bump into for each parked car, and which cars stand in each tile. */
  private readonly carBoxes = new Map<string, Collider>();
  /** Which parked car a box belongs to, by the box's number: x, ground, z, turn, tilt, body. */
  private readonly boxCars = new Map<number, number[]>();
  private readonly tileCars = new Map<string, string[]>();
  /** Step 14.2: the shop doors of each tile (where a sign hangs over the street), three numbers each: x, map y, the way out. */
  private readonly doors = new Map<string, number[]>();

  private constructor(scene: THREE.Scene, physics: Physics, manifest: Manifest, trees: Float32Array, lamps: Float32Array, anisotropy: number, vehicles: VehicleKind[]) {
    this.scene = scene;
    this.physics = physics;
    this.anisotropy = anisotropy;
    this.trees = new Trees(scene, trees, manifest.trees, manifest.tileSize);
    this.lamps = new Lamps(scene, lamps, manifest.lamps, manifest.tileSize);
    this.cars = new Cars(scene, vehicles);
    // The player's own, before any other.
    this.cars.want('taxi');
    this.field = new LampField(lamps, manifest.lamps, manifest.tileSize);
  }

  static async load(base: string, manifest: Manifest, scene: THREE.Scene, physics: Physics, anisotropy: number): Promise<StreetLife> {
    const [trees, lamps, vehicles] = await Promise.all([
      fetch(`${base}/${manifest.trees.file}`).then((r) => r.arrayBuffer()),
      fetch(`${base}/${manifest.lamps.file}`).then((r) => r.arrayBuffer()),
      loadKinds(),
    ]);
    return new StreetLife(scene, physics, manifest, new Float32Array(trees), new Float32Array(lamps), anisotropy, vehicles);
  }

  /** Call every frame with the camera position. */
  update(camera: THREE.Vector3): void {
    (viewer.value as THREE.Vector3).copy(camera);
    this.trees.update(camera.x, camera.z);
    this.cars.update(camera.x, camera.z);
    this.lamps.update(camera.x, camera.z);
    this.field.update(camera.x, camera.z);
  }

  /** A tile of ground has arrived: shows its cars and signs, and returns the solid things standing in it. */
  addTile(id: string, props: TileProps | undefined): Collider[] {
    const solid: Collider[] = [], physics = this.physics;
    const [t0, tn] = this.trees.inTile(id);
    for (let n = t0; n < t0 + tn; n++) {
      const t = this.trees.trunk(n);
      solid.push(physics.addPost(t.x, t.g - 0.3, t.z, Math.min(4, t.h * 0.4), Math.max(0.1, trunkRadius(t.species, t.h) * 0.85)));
    }
    const [l0, ln] = this.lamps.inTile(id);
    for (let n = l0; n < l0 + ln; n++) {
      const l = this.lamps.post(n);
      solid.push(physics.addPost(l.x, l.g - 0.3, l.z, Math.min(l.h, 5), 0.11));
    }
    if (!props) return solid;
    const boxes = props.solids ?? [], cars = props.cars ?? [];
    for (let i = 0; i + 6 < boxes.length; i += 7) {
      // x, map y, bottom, top, half-size along, half-size across, heading.
      const y0 = boxes[i + 2], y1 = boxes[i + 3];
      solid.push(physics.addBox(boxes[i], (y0 + y1) / 2, -boxes[i + 1], boxes[i + 4], (y1 - y0) / 2, boxes[i + 5], -boxes[i + 6]));
    }
    // Parked cars keep their boxes apart from the rest: one can be driven away while its tile stays.
    // A few of them are the rare cars made from model files (a G-Class).
    this.cars.adopt(cars);
    const here: string[] = [];
    for (let i = 0; i + 6 < cars.length; i += 7) {
      const car = `${cars[i]},${cars[i + 1]}`;
      if (this.cars.isGone(car)) continue;
      const [halfLength, halfWidth, height] = CAR_SIZE[cars[i + 5]] ?? CAR_SIZE[0];
      const box = physics.addBox(cars[i], cars[i + 2] + height / 2 + 0.1, -cars[i + 1], halfWidth, height / 2 - 0.1, halfLength, -cars[i + 3]);
      this.carBoxes.set(car, box);
      this.boxCars.set(box.handle, [cars[i], cars[i + 2], -cars[i + 1], -cars[i + 3], cars[i + 4], cars[i + 5]]);
      here.push(car);
    }
    this.tileCars.set(id, here);
    this.cars.setTile(id, cars);
    const doors: number[] = [];
    for (const b of props.boards ?? []) if (b.k !== PLATE) doors.push(b.x, b.y, b.a);
    this.doors.set(id, doors);
    const mesh = makeBoards(props.boards ?? [], this.anisotropy);
    if (mesh) {
      this.boards.set(id, mesh);
      this.scene.add(mesh);
    }
    const paint = makePaint(props.paint ?? [], this.anisotropy);
    if (paint) {
      this.paint.set(id, paint);
      this.scene.add(paint);
    }
    return solid;
  }

  /** Shop doors within `reach` of a point (map metres): three numbers each, x, map y and the way out of the shop. */
  doorsNear(x: number, y: number, reach: number): number[] {
    const out: number[] = [];
    for (const list of this.doors.values()) for (let i = 0; i < list.length; i += 3) {
      if (Math.abs(list[i] - x) < reach && Math.abs(list[i + 1] - y) < reach) out.push(list[i], list[i + 1], list[i + 2]);
    }
    return out;
  }

  /** The parked car a solid box stands for: its kind and where it is drawn. Null for any other box. */
  parkedCar(box: Collider, into: THREE.Matrix4): number | null {
    const c = this.boxCars.get(box.handle);
    if (!c) return null;
    Cars.placed(c[0], c[1], c[2], c[3], c[4], into);
    return c[5];
  }

  /** A parked car is about to be driven: it is no longer drawn in its place, nor solid there. */
  takeCar(car: ParkedCar): void {
    this.cars.take(car.id);
    const box = this.carBoxes.get(car.id);
    if (box) { this.boxCars.delete(box.handle); this.physics.remove(box); }
    this.carBoxes.delete(car.id);
  }

  removeTile(id: string): void {
    for (const car of this.tileCars.get(id) ?? []) {
      const box = this.carBoxes.get(car);
      if (box) { this.boxCars.delete(box.handle); this.physics.remove(box); }
      this.carBoxes.delete(car);
    }
    this.tileCars.delete(id);
    this.cars.setTile(id, null);
    this.doors.delete(id);
    const mesh = this.boards.get(id);
    if (mesh) {
      this.scene.remove(mesh);
      disposeBoards(mesh);
      this.boards.delete(id);
    }
    const paint = this.paint.get(id);
    if (paint) {
      this.scene.remove(paint);
      disposePaint(paint);
      this.paint.delete(id);
    }
  }
}

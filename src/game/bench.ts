// The courtyard bench: a plain park bench of wooden slats on iron legs, solid,
// just behind the spot where the player rests and saves. Temo dzia sits on
// one half of it (cast.ts).
import * as THREE from 'three/webgpu';
import { vec3 } from 'three/tsl';
import { lit } from './light.ts';
import type { Physics } from './physics.ts';
import type { World } from './world.ts';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** The bench: length, seat height and depth, back height (metres). */
const LENGTH = 1.8, DEPTH = 0.46, BACK = 0.85;
export const SEAT = 0.45;

/**
 * Stands a bench with its middle at (x, map y), facing `heading` (radians clockwise from north), on the ground there.
 * Null while that ground is not loaded yet: ask again later.
 */
export function buildBench(scene: THREE.Scene, world: World, physics: Physics, x: number, y: number, heading: number): THREE.Group | null {
  if (world.groundState(x, -y) !== 'ready') return null;
  const top = world.heightAt(x, -y) + 3;
  const hit = physics.raycast(x, top, -y, 0, -1, 0, 8, undefined, true);
  const ground = hit === null ? top - 3 : top - hit;
  // Its front faces -z, the way it faces once turned; solid up to its back.
  physics.addBox(x, ground + BACK / 2, -y, LENGTH / 2, BACK / 2, DEPTH / 2, -heading);
  const bench = benchModel();
  bench.position.set(x, ground, -y);
  bench.rotation.y = -heading;
  scene.add(bench);
  return bench;
}

/** A unit box, scaled into every part of the things drawn here and in props.ts and yardGate.ts. */
export const box = new THREE.BoxGeometry(1, 1, 1);

/** A plain paint that answers to the lamps. */
export function paint(hex: string, roughness = 0.8, metalness = 0): THREE.MeshStandardNodeMaterial {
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

/**
 * Mission 1: the chair that keeps a parking space in the yard. An old kitchen chair, not solid (a car may nudge
 * through it). Stands at (x, map y) with its back to `heading`; null while that ground is not loaded yet.
 */
export function buildChair(scene: THREE.Scene, world: World, physics: Physics, x: number, y: number, heading: number): THREE.Group | null {
  if (world.groundState(x, -y) !== 'ready') return null;
  const top = world.heightAt(x, -y) + 3;
  const hit = physics.raycast(x, top, -y, 0, -1, 0, 8, undefined, true);
  const g = new THREE.Group();
  const part = (m: THREE.Material, w: number, h: number, d: number, px: number, py: number, pz: number): void => {
    const mesh = new THREE.Mesh(box, m);
    mesh.scale.set(w, h, d);
    mesh.position.set(px, py, pz);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
  };
  const wood = paint('#8a6a45', 0.8), seat = paint('#7a2f2a', 0.7);
  for (const sx of [-0.18, 0.18]) for (const sz of [-0.18, 0.18]) part(wood, 0.04, sz > 0 ? 0.92 : 0.44, 0.04, sx, sz > 0 ? 0.46 : 0.22, sz);
  part(seat, 0.42, 0.04, 0.42, 0, 0.45, 0);
  part(wood, 0.4, 0.09, 0.03, 0, 0.84, 0.18);
  part(wood, 0.4, 0.07, 0.03, 0, 0.66, 0.18);
  g.position.set(x, hit === null ? top - 3 : top - hit, -y);
  g.rotation.y = -heading;
  scene.add(g);
  return g;
}

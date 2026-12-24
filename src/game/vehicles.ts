// Cars made from model files (public/vehicles/<id>/, put there by `npm run add:vehicle`): a G-Class
// among the cars drawn in code. The file is already turned, scaled and measured, and its wheels are
// cut free; here each one gets a body number after the buses and is made known to the driving, the
// traffic and the bumping. Rare: `share` says what part of the cars in the street it is.
import * as THREE from 'three/webgpu';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { CAR_SHAPES, CAR_SIZE } from './cars.ts';
import { BODY_MINIBUS, BODY_MODEL, BODY_VAN, addModelBody } from './trafficSim.ts';
import { HANDLING, handlingFor } from './vehicle.ts';
import type { Handling } from './vehicle.ts';
import { sitHeight } from './glass.ts';
import type { Glass } from './glass.ts';
import { breath } from './arrivals.ts';
import { carThere, kinds } from './kinds.ts';
import { off } from './off.ts';
import { fitPictures, modelLoader } from './pictures.ts';

export const VEHICLES = '/vehicles';

/** What vehicle.json says. Lengths in metres, nose towards -z, the middle of the car at x = z = 0. */
export interface VehicleConfig {
  name: string;
  model: string;
  length: number;
  halfWidth: number;
  height: number;
  /** Radius of a tyre, and where the front and back axles are along the car. */
  wheel: number;
  axles: [number, number];
  /** How far out from the middle the middle of each tyre is, and how wide a tyre is. */
  track: number;
  tyre?: number;
  /** How far behind the middle of the car the driver sits. */
  seat: number;
  mass: number;
  share: number;
  credit: string;
  /** Where its own lamps are in its picture, found by looking at it (the import cannot tell). Left out, the import's
   * headlamp discs and the red at its tail serve. */
  lamps?: { head?: LampArea[]; tail?: LampArea[] };
  /** Step 12.5: where its glass is (see glass.ts); how high a seated figure's feet are put, and how far back the rear seats are (none: false). Left out, worked out from the glass. */
  glass?: Glass;
  sit?: number;
  rear?: number | false;
  /** How it drives (step 11.2): one of the kinds in HANDLINGS ("taxi", "pickup", …), or numbers of its own. Left out, it is guessed from the weight and height. */
  handling?: string | Partial<Handling>;
  /** Takes the place of a kind drawn in code: "minibus" makes it the minibus of the bus lines (the marshrutka), with the minibus's body number. */
  replaces?: 'minibus';
}

/**
 * A lamp on each side of the car, mirrored: how far out from the middle (|x|) and how high (y) it is, in metres,
 * within `depth` metres of the car's nose or tail (default 0.6). Inside it, the parts of the picture that `pick`
 * says are the lamp glow when the lights are on: "grey" what has little colour (the glass and chrome of a lamp
 * on coloured paint), "dim" what is neither white nor coloured (a lamp on white paint), "light" what is not dark
 * (a lamp on black paint), "bright" only what is bright (a lamp on grey or silver paint), "dark" only what is darker than
 * light paint (the glass of a lamp on silver paint; with a second area picking "bright", the whole lamp), "red" what
 * is red, "all" everything.
 */
export interface LampArea {
  x: [number, number];
  y: [number, number];
  depth?: number;
  pick?: 'grey' | 'dim' | 'light' | 'bright' | 'dark' | 'red' | 'all';
}

/** A kind of car that has a model file: known from the start, by its vehicle.json; the model itself comes when it is needed (cars.ts). */
export interface VehicleKind {
  id: string;
  /** Its body number, as the parked cars and the traffic know it. */
  body: number;
  config: VehicleConfig;
  /** The kind drawn in code (its body number) that stands for it until its model is there: one of about its size. */
  standIn: number;
}

export interface VehicleModel extends VehicleKind {
  /** The body without its wheels; a left and a right wheel, each centred on its hub, axle along x. */
  shell: THREE.BufferGeometry;
  left: THREE.BufferGeometry;
  right: THREE.BufferGeometry;
  /**
   * The same three with far fewer triangles, for a car some way off (see `carDetail`): a model car has about 25,000
   * triangles, and some two hundred of them stand parked in the streets that are loaded.
   */
  far: { shell: THREE.BufferGeometry; left: THREE.BufferGeometry; right: THREE.BufferGeometry };
  /** Its colour picture; how rough (green) and how much metal (blue) each part is, as glTF has them; its fine bumps. */
  map: THREE.Texture | null;
  shine: THREE.Texture | null;
  bumps: THREE.Texture | null;
}

/**
 * How far from the camera (m) a model car is still drawn with all its triangles; main.ts sets it from the quality
 * level (quality.ts). Beyond it the light model is drawn, and its triangle counts are these.
 */
export const carDetail = { near: 70, shell: 2200, wheel: 120 };

/** The same model with at most about `triangles` triangles: the same corners, pictures and all, fewer of them used. */
function lighter(g: THREE.BufferGeometry, triangles: number): THREE.BufferGeometry {
  const index = g.index, position = g.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!index || !position || index.count / 3 <= triangles) return g;
  // (Read corner by corner: in the file the corners' places lie in one list with their other numbers.)
  const places = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) { places[i * 3] = position.getX(i); places[i * 3 + 1] = position.getY(i); places[i * 3 + 2] = position.getZ(i); }
  const all = Uint32Array.from(index.array);
  let [kept] = MeshoptSimplifier.simplify(all, places, 3, triangles * 3, 0.05);
  // A model in many small pieces, or with many seams in its picture (a wheel is both), gives up few triangles that
  // way: then the pieces too small to see are dropped and the seams may be crossed. At the distance nobody can tell.
  if (kept.length > triangles * 3 * 1.4) [kept] = MeshoptSimplifier.simplify(all, places, 3, triangles * 3, 0.12, ['Permissive', 'Prune']);
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) out.setAttribute(name, g.getAttribute(name));
  out.setIndex(new THREE.BufferAttribute(kept, 1));
  return out;
}

export async function listVehicles(): Promise<string[]> {
  if (off('cars')) return [];
  const r = await fetch(`${VEHICLES}/vehicles.json`);
  if (!r.ok) return [];
  return (await r.json()) as string[];
}

/** Fetches a kind's model and makes it ready to draw. */
export async function loadVehicle(kind: VehicleKind): Promise<VehicleModel> {
  const { id, config } = kind;
  const gltf = await modelLoader().loadAsync(`${VEHICLES}/${id}/${config.model}`);
  const part = (name: string): THREE.Mesh => {
    const m = gltf.scene.getObjectByName(name) as THREE.Mesh | undefined;
    if (!m?.isMesh) throw new Error(`${id}: the model has no "${name}".`);
    return m;
  };
  const shell = part('body');
  const material = shell.material as THREE.MeshStandardMaterial, map = material.map ?? null, shine = material.roughnessMap ?? null, bumps = material.normalMap ?? null;
  if (map) map.anisotropy = 4;
  await fitPictures([map, shine, bumps]);
  await MeshoptSimplifier.ready;
  const left = part('wheel-left').geometry, right = part('wheel-right').geometry;
  await breath();
  const light = lighter(shell.geometry, carDetail.shell);
  await breath();
  const far = { shell: light, left: lighter(left, carDetail.wheel), right: lighter(right, carDetail.wheel) };
  await breath();
  return { ...kind, shell: shell.geometry, left, right, far, map, shine, bumps };
}

function standInFor(c: VehicleConfig): number {
  if (c.replaces === 'minibus') return BODY_MINIBUS;
  if (c.handling === 'van') return BODY_VAN;
  // (The three common cars of cars.ts: saloon, hatchback, four-by-four.)
  return c.height > 1.75 ? 2 : c.length < 4.3 ? 1 : 0;
}

/**
 * Every kind of car in public/vehicles that this visit has (kinds.ts), made known by its body number to the driving,
 * the traffic and the bumping: only what vehicle.json says, not the models. One that cannot be read is left out.
 */
export async function loadKinds(): Promise<VehicleKind[]> {
  const ids = await listVehicles().catch(() => []);
  // A car's body number is its place in the list after BODY_MODEL; one that takes the place of the minibus first finds out from its file.
  const all = (await Promise.all(ids.map(async (id, k): Promise<VehicleKind | null> => {
    try {
      const config = (await (await fetch(`${VEHICLES}/${id}/vehicle.json`)).json()) as VehicleConfig;
      return { id, config, body: config.replaces === 'minibus' ? BODY_MINIBUS : BODY_MODEL + k, standIn: standInFor(config) };
    } catch (e) {
      console.warn(`The car "${id}" could not be read and is left out.`, e);
      return null;
    }
  }))).filter((m): m is VehicleKind => m !== null);
  const here = all.filter((k) => carThere(k.id));
  if (kinds.few) {
    // The kinds that are here are as many cars together as all the kinds would be.
    const sum = (list: VehicleKind[]): number => list.reduce((n, k) => n + k.config.share, 0), more = sum(all) / (sum(here) || 1);
    for (const k of here) k.config.share *= more;
  }
  for (const k of here) register(k.body, k.config);
  return here;
}

/** Every car with its model, for the pages that look at one (tools/vehicle.ts). */
export async function loadVehicles(): Promise<VehicleModel[]> {
  const all = await Promise.all((await loadKinds()).map((k) => loadVehicle(k).catch((e: unknown) => { console.warn(`The car "${k.id}" could not be loaded.`, e); return null; })));
  return all.filter((m): m is VehicleModel => m !== null);
}

/** The tables the driving, the traffic and the bumping read, extended by one body. */
export function register(body: number, c: VehicleConfig): void {
  CAR_SIZE[body] = [c.length / 2, c.halfWidth, c.height];
  // Without its glass marked, the whole band from the waist up is taken for glass, which only the bullets use (the car keeps its painted windows).
  const glass: Glass = c.glass ?? { outline: [[-c.length * 0.2, c.height * 0.6], [-c.length * 0.1, c.height * 0.92], [c.length * 0.35, c.height * 0.92], [c.length * 0.4, c.height * 0.6]], half: c.halfWidth - 0.2 };
  const top = Math.max(...glass.outline.map((p) => p[1])), rear = c.rear === false ? null : c.rear ?? c.seat + 0.85;
  CAR_SHAPES[body] = { halfLength: c.length / 2, halfWidth: c.halfWidth, height: c.height, wheel: c.wheel, axles: c.axles, track: c.track, seat: c.seat, glass, sit: c.sit ?? sitHeight(top), rear };
  HANDLING[body] = handlingFor(c.handling, c.mass, c.height);
  addModelBody(body, c.length / 2, c.halfWidth, c.axles[1] - c.axles[0], c.share);
}

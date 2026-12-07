// Cars made from model files (public/vehicles/<id>/, put there by `npm run add:vehicle`): a G-Class
// among the cars drawn in code. The file is already turned, scaled and measured, and its wheels are
// cut free; here each one gets a body number after the buses and is made known to the driving, the
// traffic and the bumping. Rare: `share` says what part of the cars in the street it is.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CAR_SHAPES, CAR_SIZE } from './cars.ts';
import { BODY_MODEL, addModelBody } from './trafficSim.ts';
import { HANDLING, handlingFor } from './vehicle.ts';
import type { Handling } from './vehicle.ts';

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
  /** How it drives (step 11.2): one of the kinds in HANDLINGS ("taxi", "pickup", …), or numbers of its own. Left out, it is guessed from the weight and height. */
  handling?: string | Partial<Handling>;
}

export interface VehicleModel {
  id: string;
  /** Its body number, as the parked cars and the traffic know it. */
  body: number;
  config: VehicleConfig;
  /** The body without its wheels; a left and a right wheel, each centred on its hub, axle along x. */
  shell: THREE.BufferGeometry;
  left: THREE.BufferGeometry;
  right: THREE.BufferGeometry;
  /** Its colour picture; how rough (green) and how much metal (blue) each part is, as glTF has them; its fine bumps. */
  map: THREE.Texture | null;
  shine: THREE.Texture | null;
  bumps: THREE.Texture | null;
}

export async function listVehicles(): Promise<string[]> {
  const r = await fetch(`${VEHICLES}/vehicles.json`);
  if (!r.ok) return [];
  return (await r.json()) as string[];
}

async function loadVehicle(id: string, body: number): Promise<VehicleModel> {
  const config = (await (await fetch(`${VEHICLES}/${id}/vehicle.json`)).json()) as VehicleConfig;
  const gltf = await new GLTFLoader().loadAsync(`${VEHICLES}/${id}/${config.model}`);
  const part = (name: string): THREE.Mesh => {
    const m = gltf.scene.getObjectByName(name) as THREE.Mesh | undefined;
    if (!m?.isMesh) throw new Error(`${id}: the model has no "${name}".`);
    return m;
  };
  const shell = part('body');
  const material = shell.material as THREE.MeshStandardMaterial, map = material.map ?? null, shine = material.roughnessMap ?? null, bumps = material.normalMap ?? null;
  if (map) map.anisotropy = 4;
  return { id, body, config, shell: shell.geometry, left: part('wheel-left').geometry, right: part('wheel-right').geometry, map, shine, bumps };
}

/** Loads every car in public/vehicles and makes each known by its body number. One that cannot be loaded is left out. */
export async function loadVehicles(): Promise<VehicleModel[]> {
  const ids = await listVehicles().catch(() => []);
  const loaded = await Promise.all(ids.map((id, k) => loadVehicle(id, BODY_MODEL + k).catch((e: unknown) => {
    console.warn(`The car "${id}" could not be loaded and is left out.`, e);
    return null;
  })));
  const models = loaded.filter((m): m is VehicleModel => m !== null);
  for (const m of models) register(m.body, m.config);
  return models;
}

/** The tables the driving, the traffic and the bumping read, extended by one body. */
export function register(body: number, c: VehicleConfig): void {
  CAR_SIZE[body] = [c.length / 2, c.halfWidth, c.height];
  CAR_SHAPES[body] = { halfLength: c.length / 2, halfWidth: c.halfWidth, height: c.height, wheel: c.wheel, axles: c.axles, track: c.track, seat: c.seat };
  HANDLING[body] = handlingFor(c.handling, c.mass, c.height);
  addModelBody(body, c.length / 2, c.halfWidth, c.axles[1] - c.axles[0], c.share);
}

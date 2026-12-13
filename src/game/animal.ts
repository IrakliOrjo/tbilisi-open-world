// Pets: loading a dog or cat from public/animals/<id>/ (put there by
// `npm run add:animal`). The model comes as made: whatever size and facing
// its maker gave it. pack.ts measures it and fits it to the street.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { fitPictures } from './pictures.ts';

export const ANIMALS = '/animals';
export type AnimalKind = 'dog' | 'cat';

/** What animal.json says. */
export interface AnimalConfig {
  name: string;
  kind: AnimalKind;
  model: string;
  /** Nose to tail tip, metres, for an animal of the usual size. */
  length: number;
  clips: string[];
  credit: string;
}

export interface Animal {
  id: string;
  config: AnimalConfig;
  /** The whole model as loaded. */
  root: THREE.Object3D;
  /** The one skinned body (a model of several is not used). */
  mesh: THREE.SkinnedMesh;
  /** The colour picture, if it has one. */
  map: THREE.Texture | null;
  /** Standing or sitting still (breathing, looking about), walking and running: whichever the file has. */
  idle: THREE.AnimationClip | null;
  walk: THREE.AnimationClip | null;
  run: THREE.AnimationClip | null;
}

/** Which animals of each kind there are. */
export async function listAnimals(): Promise<Partial<Record<AnimalKind, string[]>>> {
  const r = await fetch(`${ANIMALS}/animals.json`);
  if (!r.ok) return {};
  return (await r.json()) as Partial<Record<AnimalKind, string[]>>;
}

export async function loadAnimal(id: string): Promise<Animal> {
  const r = await fetch(`${ANIMALS}/${id}/animal.json`);
  if (!r.ok) throw new Error(`There is no animal "${id}" in public${ANIMALS}.`);
  const config = (await r.json()) as AnimalConfig;
  const gltf = await new GLTFLoader().loadAsync(`${ANIMALS}/${id}/${config.model}`);
  const root = gltf.scene;
  await fitPictures(root);
  let mesh: THREE.SkinnedMesh | null = null;
  root.traverse((o) => { if (!mesh && (o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh; });
  if (!mesh) throw new Error(`${id}: the model has no skeleton.`);
  const skinned = mesh as THREE.SkinnedMesh;
  const clip = (want: RegExp): THREE.AnimationClip | undefined => gltf.animations.find((a) => want.test(a.name));
  const idle = clip(/idle|sit|breath/i) ?? null, walk = clip(/walk/i) ?? null, run = clip(/run|gallop|trot/i) ?? walk;
  if (!idle && !walk) throw new Error(`${id}: the model has neither an idle nor a walk (it has ${gltf.animations.map((a) => a.name).join(', ') || 'no animations'}).`);
  const material = skinned.material as THREE.MeshStandardMaterial;
  return { id, config, root, mesh: skinned, map: material.map ?? null, idle, walk, run };
}
